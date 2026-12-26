const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const db = require('../db');
const ui = require('../ui');
const { sortTable } = require('./general');
const { lbStandings } = require('./lb');
const { ts, bar, trunc, readSet } = require('../util');

// ------------------------------------------------------------ helpers
const clip = (s, n = 1000) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const sgn = (n) => (n > 0 ? '+' : '') + n;
const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '—');
const MEDAL = ['🥇', '🥈', '🥉', '4️⃣', '5️⃣'];
const names = async () => new Map((await db.clubsLite()).map((c) => [c.id, c]));
const nm = (map, id) => (map.get(id) ? map.get(id).name : id);
const setsTxt = (m) => (m.pts || []).map((s) => { const [h, a] = readSet(s); return `${h}-${a}`; }).join(', ');

async function pickClub(i, opt = 'time') {
  const arg = i.options.getString(opt);
  if (arg) {
    const c = await db.resolveClub(arg);
    return { club: c, err: c ? null : 'Não encontrei esse time.' };
  }
  const m = await db.memberByUser(i.user.id);
  const c = m ? await db.club(m.club_id) : null;
  return { club: c, err: c ? null : 'Você não está em nenhum time. Escolha um time na opção `time`.' };
}

/** Campanha de um time a partir de uma lista de partidas (ordenada por rodada). */
function fold(matches, id) {
  const t = { pts: 0, j: 0, v: 0, d: 0, sp: 0, sc: 0, pp: 0, pc: 0, form: [], bestWin: 0, worstLoss: 0 };
  let w = 0, l = 0;
  for (const m of matches) {
    if (m.status !== 'finalizada' || (m.home !== id && m.away !== id)) continue;
    const home = m.home === id, f = home ? m.hs : m.aw, a = home ? m.aw : m.hs;
    t.j++; t.sp += f; t.sc += a;
    for (const s of m.pts || []) { const [h, x] = readSet(s); t.pp += home ? h : x; t.pc += home ? x : h; }
    if (f > a) { t.v++; t.pts += a === 0 ? 3 : 2; w++; l = 0; } else { t.d++; t.pts += f === 0 ? 0 : 1; l++; w = 0; }
    t.form.push(f > a);
    t.bestWin = Math.max(t.bestWin, w); t.worstLoss = Math.max(t.worstLoss, l);
  }
  t.sd = t.sp - t.sc;
  t.apr = t.j ? (t.pts / (t.j * 3)) * 100 : 0;
  return t;
}
const formTxt = (t, n = 5) => (t.form.length ? t.form.slice(-n).map((x) => (x ? '🟢' : '🔴')).join(' ') : '—');

// ------------------------------------------------------------ /rodada
async function roundView(n) {
  const [ms, map] = [await db.matchesOfRound(n), await names()];
  const gts = new Map((await db.gametimesOf(ms.map((m) => m.id))).map((g) => [g.match_id, g]));
  const done = ms.filter((m) => m.status === 'finalizada').length;
  const lines = ms.map((m) => {
    const h = nm(map, m.home), a = nm(map, m.away);
    if (m.status === 'finalizada') {
      const w = m.hs > m.aw;
      return `✅ ${w ? `**${h}**` : h} **${m.hs}×${m.aw}** ${w ? a : `**${a}**`}${setsTxt(m) ? `\n┗ ${setsTxt(m)}` : ''}`;
    }
    const g = gts.get(m.id);
    return g ? `🕘 **${h}** 🆚 **${a}**\n┗ ${ts(Date.parse(g.at), 'f')} (${ts(Date.parse(g.at), 'R')})` : `⏳ **${h}** 🆚 **${a}**\n┗ horário a marcar`;
  });
  const e = ui.embed().setTitle(`📅 Rodada ${n} de 38`)
    .setDescription(clip(lines.join('\n') || 'Sem partidas nesta rodada.', 4000))
    .addFields(
      { name: 'Progresso', value: `${bar(done, Math.max(ms.length, 1))} **${done}/${ms.length}** concluídos`, inline: true },
      { name: 'Pontos na tabela', value: '2×0 = 3 • 2×1 = 2\n1×2 = 1 • 0×2 = 0', inline: true },
    );
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`rd:${n - 1}`).setLabel('Anterior').setEmoji('◀️').setStyle(ButtonStyle.Secondary).setDisabled(n <= 1),
    new ButtonBuilder().setCustomId(`rd:${n + 1}`).setLabel('Próxima').setEmoji('▶️').setStyle(ButtonStyle.Secondary).setDisabled(n >= 38),
  );
  return { embeds: [e], components: [row] };
}
async function rodada(i) {
  await i.deferReply();
  const n = i.options.getInteger('numero') || (await db.currentRound());
  return i.editReply(await roundView(n));
}
async function rodadaButton(i, n) {
  const k = Math.min(38, Math.max(1, Number(n) || 1));
  return i.update(await roundView(k));
}

// ------------------------------------------------------------ /calendario
async function calendario(i) {
  await i.deferReply();
  const { club, err } = await pickClub(i);
  if (err) return i.editReply(ui.fail(err));
  const [all, map] = [await db.allMatches(), await names()];
  const mine = all.filter((m) => m.home === club.id || m.away === club.id);
  const gts = new Map((await db.gametimesOf(mine.map((m) => m.id))).map((g) => [g.match_id, g]));
  const t = fold(mine, club.id);
  const done = mine.filter((m) => m.status === 'finalizada'), pend = mine.filter((m) => m.status !== 'finalizada');
  const res = done.slice(-6).reverse().map((m) => {
    const home = m.home === club.id, f = home ? m.hs : m.aw, a = home ? m.aw : m.hs;
    return `${f > a ? '🟢' : '🔴'} R${m.round} • ${home ? '🏠' : '✈️'} **${nm(map, home ? m.away : m.home)}** • **${f}×${a}**${setsTxt(m) ? ` (${setsTxt(m)})` : ''}`;
  });
  const nxt = pend.slice(0, 8).map((m) => {
    const home = m.home === club.id, g = gts.get(m.id);
    return `R${m.round} • ${home ? '🏠' : '✈️'} **${nm(map, home ? m.away : m.home)}** • ${g ? `${ts(Date.parse(g.at), 'f')} (${ts(Date.parse(g.at), 'R')})` : '*horário a marcar*'}`;
  });
  const lg = ui.logo(club, 'logo');
  const e = ui.embed(ui.teamColor(club)).setTitle(`🗓️ Calendário • ${club.name}`)
    .setDescription(`**${t.j}/38** jogos • ${t.v}V ${t.d}D • **${t.pts} pts** • forma ${formTxt(t)}`);
  if (lg.url) e.setThumbnail(lg.url);
  e.addFields(
    { name: `⏭️ Próximos jogos (${pend.length} restantes)`, value: clip(nxt.join('\n') || 'Temporada concluída.') },
    { name: '🧾 Últimos resultados', value: clip(res.join('\n') || 'Ainda sem jogos finalizados.') },
    { name: '🏠 Em casa', value: `${pend.filter((m) => m.home === club.id).length} jogo(s) restante(s)`, inline: true },
    { name: '✈️ Fora', value: `${pend.filter((m) => m.away === club.id).length} jogo(s) restante(s)`, inline: true },
  );
  return i.editReply({ embeds: [e], files: ui.files(lg) });
}

// ------------------------------------------------------------ /h2h
function summ(list, aId) {
  const r = { wa: 0, wb: 0, sa: 0, sb: 0 };
  for (const m of list) {
    const aHome = m.home === aId, fa = aHome ? m.hs : m.aw, fb = aHome ? m.aw : m.hs;
    r.sa += fa; r.sb += fb;
    if (fa > fb) r.wa++; else r.wb++;
  }
  return r;
}
async function h2h(i) {
  await i.deferReply();
  const a = await db.resolveClub(i.options.getString('time1')), b = await db.resolveClub(i.options.getString('time2'));
  if (!a || !b) return i.editReply(ui.fail('Não encontrei um dos times.'));
  if (a.id === b.id) return i.editReply(ui.fail('Escolha dois times diferentes.'));
  const map = await names();
  const lg = (await db.matchesBetween(a.id, b.id)).filter((m) => m.status === 'finalizada');
  const lb = (await db.finishedLb()).filter((m) => (m.home === a.id && m.away === b.id) || (m.home === b.id && m.away === a.id));
  const line = (m, tag) => `${tag} • **${nm(map, m.home)}** ${m.hs}×${m.aw} **${nm(map, m.away)}**${setsTxt(m) ? ` (${setsTxt(m)})` : ''}`;
  const rank = sortTable(await db.standings());
  const pos = (id) => { const k = rank.findIndex((r) => r.club_id === id); return k < 0 ? '—' : `${k + 1}º • ${rank[k].pts} pts`; };
  const e = ui.embed().setTitle(`⚔️ ${a.name} × ${b.name}`);
  const sl = summ(lg, a.id), sb = summ(lb, a.id);
  e.addFields(
    { name: `📊 ${a.name}`, value: `Liga: **${pos(a.id)}**`, inline: true },
    { name: `📊 ${b.name}`, value: `Liga: **${pos(b.id)}**`, inline: true },
    { name: '\u200b', value: '\u200b', inline: true },
    { name: '🏆 Liga', value: lg.length ? `${a.name} **${sl.wa}** × **${sl.wb}** ${b.name}\nSets: ${sl.sa} × ${sl.sb}` : 'Ainda não se enfrentaram na liga.' },
  );
  if (lg.length) e.addFields({ name: 'Jogos da liga', value: clip(lg.map((m) => line(m, `R${m.round}`)).join('\n')) });
  e.addFields({ name: '🥇 LB', value: lb.length ? `${a.name} **${sb.wa}** × **${sb.wb}** ${b.name}\nSets: ${sb.sa} × ${sb.sb}` : 'Ainda não se enfrentaram no LB.' });
  if (lb.length) e.addFields({ name: 'Jogos LB', value: clip(lb.slice(-6).reverse().map((m) => line(m, `LB #${m.id}`)).join('\n')) });
  const total = summ([...lg, ...lb], a.id);
  e.setDescription(lg.length + lb.length ? `Total geral: **${a.name} ${total.wa}** × **${total.wb} ${b.name}** em ${lg.length + lb.length} jogo(s).` : 'Os dois times ainda não se enfrentaram.');
  return i.editReply({ embeds: [e] });
}

// ------------------------------------------------------------ /mvps
async function mvps(i) {
  await i.deferReply();
  const [lg, lb] = [await db.allMvps(), await db.finishedLb()];
  const cnt = { overall: new Map(), offensive: new Map(), defensive: new Map() };
  const add = (k, id, src) => { if (!id) return; const x = cnt[k].get(id) || { lg: 0, lb: 0 }; x[src]++; cnt[k].set(id, x); };
  for (const r of lg) { add('overall', r.overall, 'lg'); add('offensive', r.offensive, 'lg'); add('defensive', r.defensive, 'lg'); }
  for (const m of lb) { add('overall', m.mvp_overall, 'lb'); add('offensive', m.mvp_off, 'lb'); add('defensive', m.mvp_def, 'lb'); }
  const top = (k) => {
    const rows = [...cnt[k].entries()].map(([id, x]) => ({ id, ...x, tot: x.lg + x.lb })).sort((a, b) => b.tot - a.tot || b.lg - a.lg).slice(0, 5);
    return rows.length ? rows.map((r, n) => `${MEDAL[n]} <@${r.id}> — **${r.tot}** (liga ${r.lg} • LB ${r.lb})`).join('\n') : 'Ainda não há MVPs registrados.';
  };
  const e = ui.embed().setTitle('🏆 Ranking de MVPs • SLL')
    .setDescription('Soma dos MVPs de partidas da **liga** e do **LB**. O MVP é informado pelo FO no envio do resultado.')
    .addFields(
      { name: '👑 MVP geral', value: top('overall') },
      { name: '⚔️ MVP ofensivo', value: top('offensive') },
      { name: '🛡️ MVP defensivo', value: top('defensive') },
    );
  return i.editReply({ embeds: [e] });
}

// ------------------------------------------------------------ /estatisticas
async function estatisticas(i) {
  await i.deferReply();
  const [all, clubs] = [await db.allMatches(), await db.clubsLite()];
  const fin = all.filter((m) => m.status === 'finalizada');
  if (!fin.length) return i.editReply(ui.info('📊 Ainda não há jogos finalizados. As estatísticas aparecem depois da primeira rodada.'));
  const rows = clubs.map((c) => ({ c, ...fold(fin, c.id) })).filter((r) => r.j > 0);
  const best = (key, fmt, min = false) => {
    const sorted = [...rows].sort((a, b) => (min ? a[key] - b[key] : b[key] - a[key]) || b.j - a.j);
    const r = sorted[0];
    return `**${r.c.name}** — ${fmt(r)}`;
  };
  let sets = 0, s20 = 0, s21 = 0, ptsTotal = 0, nSets = 0, big = null;
  for (const m of fin) {
    sets += m.hs + m.aw;
    if (m.hs === 0 || m.aw === 0) s20++; else s21++;
    for (const s of m.pts || []) {
      const [h, a] = readSet(s);
      ptsTotal += h + a; nSets++;
      if (!big || Math.abs(h - a) > big.diff) big = { diff: Math.abs(h - a), h, a, m };
    }
  }
  const map = new Map(clubs.map((c) => [c.id, c.name]));
  const e = ui.embed().setTitle('📊 Estatísticas da liga • SLL')
    .setDescription(`**${fin.length}** de **${all.length}** jogos disputados (${pct(fin.length, all.length)} da temporada)\n${bar(Math.round((fin.length / all.length) * 10), 10)}`)
    .addFields(
      { name: '🏆 Mais vitórias', value: best('v', (r) => `${r.v} V`), inline: true },
      { name: '📈 Melhor aproveitamento', value: best('apr', (r) => `${r.apr.toFixed(0)}%`), inline: true },
      { name: '🏐 Mais sets vencidos', value: best('sp', (r) => `${r.sp} set(s)`), inline: true },
      { name: '➕ Melhor saldo de sets', value: best('sd', (r) => sgn(r.sd)), inline: true },
      { name: '🛡️ Menos sets sofridos', value: best('sc', (r) => `${r.sc} set(s)`, true), inline: true },
      { name: '🔥 Maior sequência de vitórias', value: best('bestWin', (r) => `${r.bestWin} seguida(s)`), inline: true },
      { name: '🧊 Pior sequência de derrotas', value: best('worstLoss', (r) => `${r.worstLoss} seguida(s)`), inline: true },
      { name: '🎯 Jogos 2×0 / 2×1', value: `${s20} (${pct(s20, fin.length)}) / ${s21} (${pct(s21, fin.length)})`, inline: true },
      { name: '🔢 Sets jogados', value: `${sets}`, inline: true },
    );
  if (nSets) e.addFields({ name: '📐 Pontos por set', value: `Média de **${(ptsTotal / nSets).toFixed(1)}** pontos por set (${nSets} sets com placar)`, inline: true });
  if (big) e.addFields({ name: '💥 Maior diferença em um set', value: `${big.h}-${big.a} • ${map.get(big.m.home) || '?'} × ${map.get(big.m.away) || '?'} (R${big.m.round})`, inline: true });
  return i.editReply({ embeds: [e] });
}

// ------------------------------------------------------------ /proximo
async function proximo(i) {
  await i.deferReply();
  const { club, err } = await pickClub(i);
  if (err) return i.editReply(ui.fail(err));
  const next = await db.nextMatchOf(club.id);
  const lg = ui.logo(club, 'logo');
  const e = ui.embed(ui.teamColor(club)).setTitle(`⏭️ Próximo jogo • ${club.name}`);
  if (lg.url) e.setThumbnail(lg.url);
  if (!next) {
    e.setDescription('Não há jogos pendentes da liga para este time.');
  } else {
    const oppId = next.home === club.id ? next.away : next.home;
    const opp = await db.club(oppId), gt = await db.gametime(next.id);
    const rank = sortTable(await db.standings());
    const pos = (id) => { const k = rank.findIndex((r) => r.club_id === id); return k < 0 ? null : { n: k + 1, ...rank[k] }; };
    const [mine, theirs] = [pos(club.id), pos(oppId)];
    const oppAll = await db.finishedMatchesOf(oppId);
    const oppT = fold(oppAll, oppId);
    const prior = (await db.matchesBetween(club.id, oppId)).filter((m) => m.status === 'finalizada');
    const sm = summ(prior, club.id);
    const fo = (await db.members(oppId)).find((m) => m.role === 'fo');
    e.setDescription(`## ${club.name} 🆚 ${opp.name}`);
    e.addFields(
      { name: '🏟️ Rodada', value: `${next.round}ª de 38 • ${next.home === club.id ? '🏠 em casa' : '✈️ fora'}`, inline: true },
      { name: '🕘 Horário', value: gt ? `${ts(Date.parse(gt.at), 'F')}\n${ts(Date.parse(gt.at), 'R')}` : 'Ainda não marcado. O FO usa `/gametime`.', inline: true },
      { name: '👑 FO do adversário', value: fo ? `<@${fo.discord_id}>` : '—', inline: true },
      { name: `📊 ${club.name}`, value: mine ? `**${mine.n}º** • ${mine.pts} pts • ${mine.v}V ${mine.d}D` : 'Sem jogos ainda', inline: true },
      { name: `📊 ${opp.name}`, value: theirs ? `**${theirs.n}º** • ${theirs.pts} pts • ${theirs.v}V ${theirs.d}D` : 'Sem jogos ainda', inline: true },
      { name: '🔥 Forma do adversário', value: formTxt(oppT), inline: true },
      { name: '⚔️ Confronto direto na liga', value: prior.length ? `${club.name} **${sm.wa}** × **${sm.wb}** ${opp.name} (sets ${sm.sa}×${sm.sb})` : 'Primeiro confronto da temporada.' },
    );
  }
  const lbs = (await db.pendingLb()).filter((m) => m.home === club.id || m.away === club.id);
  if (lbs.length) {
    const map = await names();
    const gts = new Map((await db.gametimesOf(lbs.map((m) => `lb:${m.id}`))).map((g) => [g.match_id, g]));
    e.addFields({ name: '🥇 Partidas LB agendadas', value: clip(lbs.map((m) => {
      const g = gts.get(`lb:${m.id}`);
      return `**${nm(map, m.home)}** 🆚 **${nm(map, m.away)}** • ${g ? `${ts(Date.parse(g.at), 'f')} (${ts(Date.parse(g.at), 'R')})` : '*sem horário*'}`;
    }).join('\n')) });
  }
  return i.editReply({ embeds: [e], files: ui.files(lg) });
}

// ------------------------------------------------------------ /lbstats
async function lbstats(i) {
  await i.deferReply();
  const { club, err } = await pickClub(i);
  if (err) return i.editReply(ui.fail(err));
  const [fin, clubs, map] = [await db.finishedLb(), await db.clubsLite(), await names()];
  const rows = lbStandings(fin, clubs);
  const k = rows.findIndex((r) => r.club_id === club.id);
  const mine = fin.filter((m) => m.home === club.id || m.away === club.id).sort((a, b) => a.id - b.id);
  const lg = ui.logo(club, 'logo');
  const e = ui.embed(0x38bdf8).setTitle(`🥇 LB • ${club.name}`);
  if (lg.url) e.setThumbnail(lg.url);
  if (!mine.length) {
    e.setDescription('Este time ainda não tem partidas LB registradas. Marque com `/lb` e poste com `/lbresults`.');
  } else {
    const r = rows[k];
    const form = mine.slice(-5).map((m) => ((m.home === club.id ? m.hs > m.aw : m.aw > m.hs) ? '🟢' : '🔴')).join(' ');
    const recent = mine.slice(-6).reverse().map((m) => {
      const home = m.home === club.id, f = home ? m.hs : m.aw, a = home ? m.aw : m.hs;
      return `${f > a ? '🟢' : '🔴'} LB #${m.id} • vs **${nm(map, home ? m.away : m.home)}** • **${f}×${a}**${setsTxt(m) ? ` (${setsTxt(m)})` : ''}`;
    });
    const opps = new Map();
    for (const m of mine) { const o = m.home === club.id ? m.away : m.home; opps.set(o, (opps.get(o) || 0) + 1); }
    const fav = [...opps.entries()].sort((a, b) => b[1] - a[1])[0];
    e.setDescription(`**${k + 1}º** de ${rows.length} no ranking LB • **${r.pts} pts**`);
    e.addFields(
      { name: 'Campanha', value: `${r.j} J • ${r.v} V • ${r.d} D`, inline: true },
      { name: 'Sets', value: `${r.sp} pró • ${r.sc} contra • SD ${sgn(r.sd)}`, inline: true },
      { name: 'Aproveitamento', value: `${((r.pts / (r.j * 3)) * 100).toFixed(0)}%`, inline: true },
      { name: 'Forma', value: form, inline: true },
      { name: 'Adversário mais frequente', value: fav ? `${nm(map, fav[0])} (${fav[1]}x)` : '—', inline: true },
      { name: '🧾 Últimos resultados LB', value: clip(recent.join('\n')) },
    );
  }
  const pend = (await db.pendingLb()).filter((m) => m.home === club.id || m.away === club.id);
  if (pend.length) e.addFields({ name: '📅 LB agendados', value: `${pend.length} partida(s). Veja os horários em \`/lbjogos\`.` });
  return i.editReply({ embeds: [e], files: ui.files(lg) });
}

// ------------------------------------------------------------ /lbjogos
async function lbjogos(i) {
  await i.deferReply();
  const arg = i.options.getString('time');
  const club = arg ? await db.resolveClub(arg) : null;
  if (arg && !club) return i.editReply(ui.fail('Não encontrei esse time.'));
  const map = await names();
  const mineOnly = (m) => !club || m.home === club.id || m.away === club.id;
  const pend = (await db.pendingLb()).filter(mineOnly);
  const gts = new Map((await db.gametimesOf(pend.map((m) => `lb:${m.id}`))).map((g) => [g.match_id, g]));
  const up = pend.map((m) => ({ m, g: gts.get(`lb:${m.id}`) })).sort((a, b) => (a.g ? Date.parse(a.g.at) : Infinity) - (b.g ? Date.parse(b.g.at) : Infinity)).slice(0, 10);
  const rec = (await db.recentLb(60)).filter(mineOnly).slice(0, 8);
  const e = ui.embed(0x38bdf8).setTitle(club ? `🥇 Partidas LB • ${club.name}` : '🥇 Partidas LB • SLL')
    .setDescription('Partidas LB **não valem** para a liga. Elas contam só para o `/lbtop`.')
    .addFields(
      { name: '📅 Próximas', value: clip(up.map(({ m, g }) => `**${nm(map, m.home)}** 🆚 **${nm(map, m.away)}**\n┗ ${g ? `${ts(Date.parse(g.at), 'f')} (${ts(Date.parse(g.at), 'R')})` : 'sem horário'}`).join('\n') || 'Nenhuma partida LB marcada. O FO usa `/lb`.') },
      { name: '🧾 Últimos resultados', value: clip(rec.map((m) => `LB #${m.id} • **${nm(map, m.home)}** ${m.hs}×${m.aw} **${nm(map, m.away)}**${setsTxt(m) ? `\n┗ ${setsTxt(m)}` : ''}`).join('\n') || 'Nenhum resultado LB ainda.') },
    );
  return i.editReply({ embeds: [e] });
}

module.exports = { rodada, rodadaButton, calendario, h2h, mvps, estatisticas, proximo, lbstats, lbjogos, fold, summ };
