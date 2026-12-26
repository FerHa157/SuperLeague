const db = require('../db');
const cfg = require('../config');
const ui = require('../ui');
const { EPH } = ui;
const { bar, trunc, ts, readSet } = require('../util');

const sortTable = (rows) =>
  [...rows].sort((a, b) => b.pts - a.pts || b.v - a.v || b.sd - a.sd || b.sp - a.sp || a.name.localeCompare(b.name));

async function ownClub(i) {
  const m = await db.memberByUser(i.user.id);
  return m ? db.club(m.club_id) : null;
}

async function roster(i) {
  await i.deferReply();
  const arg = i.options.getString('time');
  const club = arg ? await db.resolveClub(arg) : await ownClub(i);
  if (!club) return i.editReply(ui.fail(arg ? 'Não encontrei esse time.' : 'Você não está em nenhum time. Escolha um time na opção `time`.'));

  const ms = await db.members(club.id);
  const order = { fo: 0, vice: 1, player: 2 };
  ms.sort((a, b) => order[a.role] - order[b.role] || new Date(a.joined_at) - new Date(b.joined_at));
  const lines = ms.map((m) => `${m.role === 'fo' ? '👑' : m.role === 'vice' ? '⭐' : '🏐'} <@${m.discord_id}>${m.role === 'fo' ? ' — **FO**' : m.role === 'vice' ? ' — **Vice**' : ''}`);
  const siteRoster = (club.roster || []).filter(Boolean);

  const st = (await db.standings()).find((s) => s.club_id === club.id);
  const pos = st ? sortTable(await db.standings()).findIndex((s) => s.club_id === club.id) + 1 : null;
  const next = await db.nextMatchOf(club.id);
  let nextTxt = '—';
  if (next) {
    const oppId = next.home === club.id ? next.away : next.home;
    const opp = (await db.clubsLite()).find((c) => c.id === oppId);
    const gt = await db.gametime(next.id);
    nextTxt = `Rodada ${next.round} • vs **${opp ? opp.name : oppId}**${gt ? `\n${ts(Date.parse(gt.at))} (${ts(Date.parse(gt.at), 'R')})` : '\nHorário ainda não marcado'}`;
  }

  const lg = ui.logo(club, 'logo');
  const e = ui.embed(ui.teamColor(club)).setTitle(`${club.sym || '🏐'} ${club.name}`);
  if (lg.url) e.setThumbnail(lg.url);
  e.addFields(
    { name: `👥 Elenco ${bar(ms.length, cfg.maxRoster)} ${ms.length}/${cfg.maxRoster}`, value: lines.length ? lines.join('\n') : (siteRoster.length ? siteRoster.join('\n') : 'Nenhum integrante registrado ainda.') },
  );
  if (st) e.addFields({ name: '📊 Campanha', value: `**${pos}º** • ${st.pts} pts\n${st.j} J • ${st.v} V • ${st.d} D • SD ${st.sd > 0 ? '+' : ''}${st.sd}`, inline: true });
  e.addFields({ name: '📅 Próximo jogo', value: nextTxt, inline: true });
  if (ms.length < cfg.minPlayers) e.addFields({ name: '⚠️ Elenco incompleto', value: `Faltam **${cfg.minPlayers - ms.length}** jogador(es) para o mínimo de ${cfg.minPlayers}.` });
  return i.editReply({ embeds: [e], files: ui.files(lg) });
}

async function teamlist(i) {
  await i.deferReply();
  const clubs = await db.clubsLite(true);
  const counts = new Map();
  const all = await Promise.all(clubs.map((c) => db.members(c.id)));
  clubs.forEach((c, idx) => counts.set(c.id, all[idx]));
  const lines = clubs.map((c, n) => {
    const ms = counts.get(c.id) || [];
    const fo = ms.find((m) => m.role === 'fo');
    return `\`${String(n + 1).padStart(2, '0')}\` ${c.sym || '🏐'} **${c.name}** — ${fo ? `<@${fo.discord_id}>` : (c.fo ? c.fo : '*sem FO*')} • ${ms.length}/${cfg.maxRoster}`;
  });
  const e = ui.embed().setTitle('🏐 Times da SLL').setDescription(lines.join('\n') || 'Nenhum time cadastrado.');
  return i.editReply({ embeds: [e] });
}

async function teamstats(i) {
  await i.deferReply();
  const arg = i.options.getString('time');
  const club = arg ? await db.resolveClub(arg) : await ownClub(i);
  if (!club) return i.editReply(ui.fail(arg ? 'Não encontrei esse time.' : 'Você não está em nenhum time. Escolha um time na opção `time`.'));

  const ms = await db.finishedMatchesOf(club.id);
  const names = new Map((await db.clubsLite()).map((c) => [c.id, c.name]));
  let V = 0, D = 0, SP = 0, SC = 0, PP = 0, PC = 0, PTS = 0;
  const form = [];
  const recent = [];
  for (const m of ms) {
    const home = m.home === club.id;
    const sf = home ? m.hs : m.aw, sa = home ? m.aw : m.hs;
    SP += sf; SC += sa;
    for (const s of m.pts || []) { const [h, a] = readSet(s); PP += home ? h : a; PC += home ? a : h; }
    const win = sf > sa;
    if (win) { V++; PTS += sa === 0 ? 3 : 2; } else { D++; PTS += sf === 0 ? 0 : 1; }
    form.push(win ? '🟢' : '🔴');
    recent.push(`${win ? '🟢' : '🔴'} R${m.round} • vs ${names.get(home ? m.away : m.home) || '?'} • **${sf}×${sa}**`);
  }
  const J = ms.length;
  const lg = ui.logo(club, 'logo');
  const e = ui.embed(ui.teamColor(club)).setTitle(`📈 Estatísticas • ${club.name}`);
  if (lg.url) e.setThumbnail(lg.url);
  e.setDescription(J ? `**Últimos jogos:** ${form.slice(-5).join(' ')}` : 'Ainda não há jogos finalizados.');
  e.addFields(
    { name: 'Pontos', value: `**${PTS}**`, inline: true },
    { name: 'Jogos', value: `${J}`, inline: true },
    { name: 'Aproveitamento', value: J ? `${Math.round((PTS / (J * 3)) * 100)}%` : '—', inline: true },
    { name: 'Vitórias / Derrotas', value: `${V} / ${D}`, inline: true },
    { name: 'Sets', value: `${SP} pró • ${SC} contra • SD ${SP - SC > 0 ? '+' : ''}${SP - SC}`, inline: true },
    { name: 'Pontos nos sets', value: PP + PC ? `${PP} pró • ${PC} contra` : '—', inline: true },
  );
  if (recent.length) e.addFields({ name: '🧾 Resultados recentes', value: recent.slice(-5).reverse().join('\n') });
  return i.editReply({ embeds: [e], files: ui.files(lg) });
}

async function tabela(i) {
  await i.deferReply();
  const rows = sortTable(await db.standings());
  const head = 'POS CLUBE            PTS  J  V  D  SD';
  const lines = rows.map((r, n) => {
    const zone = n < 8 ? '🟢' : n >= rows.length - 4 ? '🔴' : '⚪';
    const sd = (r.sd > 0 ? '+' : '') + r.sd;
    return `${zone}${String(n + 1).padStart(2)} ${trunc(r.name, 15).padEnd(15)} ${String(r.pts).padStart(3)} ${String(r.j).padStart(2)} ${String(r.v).padStart(2)} ${String(r.d).padStart(2)} ${sd.padStart(3)}`;
  });
  const e = ui.embed()
    .setTitle('🏆 Classificação • SLL')
    .setDescription('```\n' + head + '\n' + lines.join('\n') + '\n```')
    .addFields({ name: 'Legenda', value: '🟢 1º ao 8º • vaga em outra competição\n🔴 Últimos 4 • rebaixamento\nDesempate completo (confronto direto e saldo de pontos) no site.' });
  return i.editReply({ embeds: [e] });
}

async function jogos(i) {
  await i.deferReply();
  const arg = i.options.getString('time');
  const club = arg ? await db.resolveClub(arg) : null;
  if (arg && !club) return i.editReply(ui.fail('Não encontrei esse time.'));
  const names = new Map((await db.clubsLite()).map((c) => [c.id, c.name]));
  let list = await db.upcomingGames();
  if (club) list = list.filter((x) => x.match.home === club.id || x.match.away === club.id);
  list = list.slice(0, 12);
  const e = ui.embed().setTitle(club ? `📅 Próximos jogos • ${club.name}` : '📅 Próximos jogos • SLL');
  e.setDescription(
    list.length
      ? list.map((x) => `${ts(Date.parse(x.gt.at), 'f')} • ${ts(Date.parse(x.gt.at), 'R')}\n**${names.get(x.match.home)}** 🆚 **${names.get(x.match.away)}** • Rodada ${x.match.round}`).join('\n\n')
      : 'Nenhum jogo marcado no momento. Os FOs marcam com `/gametime`.',
  );
  return i.editReply({ embeds: [e] });
}

async function perfil(i) {
  await i.deferReply();
  const user = i.options.getUser('jogador') || i.user;
  const row = await db.memberByUser(user.id);
  const club = row ? await db.club(row.club_id) : null;
  const [mvp, hist, susp, dem] = await Promise.all([db.mvpCounts(user.id), db.transfersOfUser(user.id, 4), db.activeSuspension(user.id), require('./fo').demandStatus(user.id)]);
  const names = new Map((await db.clubsLite()).map((c) => [c.id, c.name]));
  const lg = ui.logo(club, 'logo');
  const e = ui.embed(club ? ui.teamColor(club) : undefined).setTitle(`👤 ${ui.dispName(user)}`).setThumbnail(user.displayAvatarURL({ size: 256 }));
  const funcao = row ? (row.role === 'fo' ? '👑 Franchise Owner' : row.role === 'vice' ? '⭐ Vice' : '🏐 Jogador') : '—';
  e.addFields(
    { name: 'Time', value: club ? `${club.sym || ''} **${club.name}**` : 'Sem time', inline: true },
    { name: 'Função', value: funcao, inline: true },
    { name: 'No time desde', value: row ? ts(Date.parse(row.joined_at), 'D') : '—', inline: true },
    { name: '🏆 MVPs', value: `Geral **${mvp.overall}** • Ofensivo **${mvp.offensive}** • Defensivo **${mvp.defensive}**` },
    { name: '📤 Demands', value: `${dem.used}/${cfg.demandsPerSeason} usados na temporada`, inline: true },
  );
  if (susp) e.addFields({ name: '⛔ Suspensão', value: `Até ${ts(Date.parse(susp.until), 'D')}${susp.reason ? ` • ${susp.reason}` : ''}`, inline: true });
  if (hist.length) {
    const tt = { signed: '✍️ Assinou', released: '🚪 Liberado', demand: '📤 Demand', disband: '💥 Disband' };
    e.addFields({ name: '🧾 Últimas transferências', value: hist.map((h) => `${tt[h.kind] || h.kind} • ${names.get(h.club_id) || h.club_id} • ${ts(Date.parse(h.created_at), 'd')}`).join('\n') });
  }
  if (lg.url) e.setAuthor({ name: club.name, iconURL: lg.url });
  return i.editReply({ embeds: [e], files: ui.files(lg) });
}

async function transferencias(i) {
  await i.deferReply();
  const arg = i.options.getString('time');
  const club = arg ? await db.resolveClub(arg) : null;
  if (arg && !club) return i.editReply(ui.fail('Não encontrei esse time.'));
  const list = await db.recentTransfers(club ? club.id : null, 12);
  const names = new Map((await db.clubsLite()).map((c) => [c.id, c.name]));
  const tt = { signed: '✍️ **Assinou**', released: '🚪 **Liberado**', demand: '📤 **Demand**', disband: '💥 **Disband**' };
  const e = ui.embed().setTitle(club ? `🧾 Transferências • ${club.name}` : '🧾 Últimas transferências • SLL')
    .setDescription(list.length ? list.map((h) => `\`#${h.id}\` ${tt[h.kind] || h.kind} • <@${h.discord_id}> • ${names.get(h.club_id) || h.club_id} • ${ts(Date.parse(h.created_at), 'R')}`).join('\n') : 'Nenhuma transferência registrada ainda.');
  return i.editReply({ embeds: [e] });
}

module.exports = { perfil, transferencias, roster, teamlist, teamstats, tabela, jogos, sortTable };
