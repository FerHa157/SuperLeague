const BRT_MS = 3 * 3600e3; // Brasília = GMT-3 (sem horário de verão)
const pad = (n) => String(n).padStart(2, '0');
const nowBRT = () => new Date(Date.now() - BRT_MS);
/** Dia da semana em Brasília: 0 = domingo ... 6 = sábado. */
const brtWeekday = () => nowBRT().getUTCDay();

/** Momento (ms UTC) de HH:MM no horário de Brasília, daqui a `offsetDays` dias. */
function atBRT(offsetDays, h, m) {
  const n = nowBRT();
  return Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate() + offsetDays, h + 3, m);
}

/** "2027-01-09T19:00" no horário de Brasília (formato usado pelo site). */
function toLocalISO(ms) {
  const d = new Date(ms - BRT_MS);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

/** Segunda-feira 00:00 (Brasília) da semana atual, em ms UTC. */
function weekStartBRT() {
  const n = nowBRT();
  const sinceMonday = (n.getUTCDay() + 6) % 7;
  return Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate() - sinceMonday, 3, 0);
}

function parseHorario(s) {
  const t = String(s || '').trim().toLowerCase().replace(/\s+/g, '');
  const m = /^(\d{1,2})(?:[:h](\d{2})?)?$/.exec(t);
  if (!m) return null;
  const h = Number(m[1]);
  const mi = m[2] ? Number(m[2]) : 0;
  if (h > 23 || mi > 59) return null;
  return { h, m: mi };
}

const WHEN = { hoje: 0, amanha: 1, depois: 2 };
const WHEN_LABEL = { hoje: 'hoje', amanha: 'amanhã', depois: 'em 2 dias' };

const ts = (ms, f = 'F') => `<t:${Math.floor(ms / 1000)}:${f}>`;

function hueColor(hue) {
  const h = Number.isFinite(Number(hue)) ? Number(hue) : 48;
  const s = 0.75, l = 0.5;
  const a = s * Math.min(l, 1 - l);
  const k = (n) => (n + h / 30) % 12;
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const to = (x) => Math.round(255 * x);
  return (to(f(0)) << 16) | (to(f(8)) << 8) | to(f(4));
}

function parseSet(s) {
  const m = /^\s*(\d{1,2})\s*[-x×:]\s*(\d{1,2})\s*$/i.exec(String(s || ''));
  if (!m) return null;
  const a = Number(m[1]), b = Number(m[2]);
  if (a === b) return null;
  return [a, b];
}

/** Valida set1/set2/set3 (placar do time A primeiro). Retorna {error} ou {sets, winsA, winsB}. */
function validateSets(s1, s2, s3) {
  const p1 = parseSet(s1), p2 = parseSet(s2);
  if (!p1) return { error: 'Set 1 inválido. Use o formato `25-22` (seu time primeiro).' };
  if (!p2) return { error: 'Set 2 inválido. Use o formato `25-22` (seu time primeiro).' };
  const split = (p1[0] > p1[1]) !== (p2[0] > p2[1]);
  const sets = [p1, p2];
  if (s3 !== null && s3 !== undefined && String(s3).trim() !== '') {
    if (!split) return { error: 'O set 3 só é jogado quando o placar está 1x1 depois de dois sets.' };
    const p3 = parseSet(s3);
    if (!p3) return { error: 'Set 3 inválido. Use o formato `15-12` (seu time primeiro).' };
    sets.push(p3);
  } else if (split) {
    return { error: 'O placar está 1x1: informe também o set 3.' };
  }
  const winsA = sets.filter((x) => x[0] > x[1]).length;
  return { sets, winsA, winsB: sets.length - winsA };
}

/** Pontos na tabela: 2x0 = 3, 2x1 = 2, 1x2 = 1, 0x2 = 0. */
function tablePoints(mine, theirs) {
  if (mine > theirs) return theirs === 0 ? 3 : 2;
  return mine === 0 ? 0 : 1;
}

const bar = (n, max) => '▰'.repeat(Math.max(0, Math.min(n, max))) + '▱'.repeat(Math.max(0, max - n));
const trunc = (s, n) => (String(s).length > n ? String(s).slice(0, n - 1) + '…' : String(s));
const slug = (s) =>
  String(s || 'jogador').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 20) || 'jogador';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Lê o placar de um set salvo pelo site ou pelo bot, em qualquer um dos formatos. */
function readSet(s) {
  if (Array.isArray(s)) return [Number(s[0]) || 0, Number(s[1]) || 0];
  if (s && typeof s === 'object') return [Number(s.h ?? s.home ?? 0) || 0, Number(s.a ?? s.away ?? 0) || 0];
  return [0, 0];
}

module.exports = {
  BRT_MS, nowBRT, brtWeekday, atBRT, toLocalISO, weekStartBRT, parseHorario, WHEN, WHEN_LABEL, ts, hueColor,
  parseSet, validateSets, tablePoints, bar, trunc, slug, sleep, readSet,
};
