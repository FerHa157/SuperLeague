const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const db = require('../db');
const cfg = require('../config');
const ui = require('../ui');
const teams = require('../teams');
const roles = require('../roles');
const { EPH } = ui;
const { atBRT, toLocalISO, parseHorario, WHEN, WHEN_LABEL, ts, validateSets, tablePoints, weekStartBRT } = require('../util');

// ------------------------------------------------------------ helpers
/** Acha a partida entre dois times: a primeira ainda não finalizada (ou a rodada pedida). */
async function pickMatch(a, b, rodada, { finished = false } = {}) {
  const all = await db.matchesBetween(a, b);
  if (rodada) return all.find((m) => m.round === rodada) || null;
  const list = all.filter((m) => (finished ? m.status === 'finalizada' : m.status !== 'finalizada'));
  return finished ? list[list.length - 1] || null : list[0] || null;
}

async function cleanupVcs(guild, matchId) {
  const rows = await db.vcsByMatch(matchId);
  for (const r of rows) {
    try { const ch = await guild.channels.fetch(r.channel_id); await ch.delete('Partida encerrada'); } catch { /* já apagado */ }
  }
  if (rows.length) await db.deleteVcsByMatch(matchId);
}

const guildOf = (client) => client.guilds.fetch(cfg.guildId);

// ------------------------------------------------------------ marcar partida
async function scheduleMatch(client, { match, ms, byId }) {
  const guild = await guildOf(client);
  const old = await db.gametime(match.id);
  if (old) await cleanupVcs(guild, match.id);
  await db.upsertGametime(match.id, new Date(ms).toISOString(), byId);
  await db.updateMatch(match.id, { d: toLocalISO(ms) });

  const home = await db.club(match.home);
  const away = await db.club(match.away);
  const foH = (await db.members(home.id)).find((m) => m.role === 'fo');
  const foA = (await db.members(away.id)).find((m) => m.role === 'fo');
  const lh = ui.logo(home, 'home'), la = ui.logo(away, 'away');

  const e = ui.embed()
    .setTitle(old ? '🔄 MATCH RESCHEDULED' : '📅 MATCH SCHEDULED')
    .setDescription(`## ${home.sym || ''} ${home.name}  🆚  ${away.name} ${away.sym || ''}`)
    .addFields(
      { name: '🗓️ Quando', value: `${ts(ms, 'F')}\n${ts(ms, 'R')}`, inline: true },
      { name: '🏟️ Rodada', value: `${match.round}ª de 38`, inline: true },
      { name: '🕘 Fuso', value: 'Horário de Brasília (GMT-3)', inline: true },
      { name: `👑 FO ${home.name}`, value: foH ? `<@${foH.discord_id}>` : '—', inline: true },
      { name: `👑 FO ${away.name}`, value: foA ? `<@${foA.discord_id}>` : '—', inline: true },
      { name: '🖊️ Marcado por', value: `<@${byId}>`, inline: true },
    )
    .setFooter({ text: 'SLL • As calls abrem 5 minutos antes da partida' });
  if (lh.url) e.setAuthor({ name: home.name, iconURL: lh.url });
  if (la.url) e.setThumbnail(la.url);
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`gt:del:${match.id}`).setLabel('Delete gametime').setEmoji('🗑️').setStyle(ButtonStyle.Danger),
  );
  await teams.sendTo(client, cfg.ch.gametimes, { embeds: [e], files: ui.files(lh, la), components: [row] });
  // aviso nos canais privados dos dois times (se existirem)
  for (const [club, opp, fo] of [[home, away, foH], [away, home, foA]]) {
    try {
      const ch = await roles.teamChannel(guild, club, { create: false });
      if (!ch) continue;
      const roleId = await db.clubRoleId(club.id);
      const n = ui.embed(ui.teamColor(club)).setTitle(old ? '🔄 Jogo remarcado' : '📅 Jogo marcado')
        .setDescription(`**${club.name}** 🆚 **${opp.name}** • Rodada ${match.round}\n${ts(ms, 'F')} (${ts(ms, 'R')})`)
        .addFields({ name: 'Lembrete', value: 'A call do time abre 5 minutos antes. Estejam no servidor com antecedência.' });
      await ch.send({ content: roleId ? `<@&${roleId}>` : undefined, embeds: [n] });
    } catch (e2) { console.warn('Aviso no canal do time falhou:', e2.message); }
  }
  return { home, away };
}

async function gametime(i) {
  await i.deferReply({ flags: EPH });
  const me = await db.memberByUser(i.user.id);
  if (!me || me.role !== 'fo') return i.editReply(ui.fail('Só o **FO** do time pode marcar partidas.'));
  const opp = await db.resolveClub(i.options.getString('time'));
  if (!opp) return i.editReply(ui.fail('Não encontrei o time adversário. Escolha um da lista que aparece ao digitar.'));
  if (opp.id === me.club_id) return i.editReply(ui.fail('Você não pode marcar jogo contra o seu próprio time.'));
  const hr = parseHorario(i.options.getString('horario'));
  if (!hr) return i.editReply(ui.fail('Horário inválido. Use o formato `21:30` (horário de Brasília).'));
  const quando = i.options.getString('quando');
  const ms = atBRT(WHEN[quando], hr.h, hr.m);
  if (ms < Date.now() + 60e3) return i.editReply(ui.fail('Esse horário já passou. Escolha um horário futuro ou outro dia.'));

  const match = await pickMatch(me.club_id, opp.id, i.options.getInteger('rodada'));
  if (!match) return i.editReply(ui.fail('Não encontrei partida pendente entre esses dois times.'));
  const { home, away } = await scheduleMatch(i.client, { match, ms, byId: i.user.id });
  const nMine = (await db.members(me.club_id)).length;
  const warn = nMine < cfg.minPlayers ? `\n⚠️ Seu time tem **${nMine}** jogador(es). O mínimo para jogar é **${cfg.minPlayers}**.` : '';
  return i.editReply(ui.good(`Partida marcada: **${home.name}** 🆚 **${away.name}** (rodada ${match.round}) para **${WHEN_LABEL[quando]}**, ${ts(ms, 'f')}.${warn}`));
}

async function gametimeDelete(i, matchId) {
  const match = await db.match(matchId);
  if (!match) return i.reply({ ...ui.fail('Partida não encontrada.'), flags: EPH });
  const me = await db.memberByUser(i.user.id);
  const mine = me && (me.club_id === match.home || me.club_id === match.away) && me.role === 'fo';
  if (!mine && !ui.isStaff(i)) return i.reply({ ...ui.fail('Só o FO de um dos times ou a staff podem apagar este gametime.'), flags: EPH });
  await cleanupVcs(await guildOf(i.client), matchId);
  await db.deleteGametime(matchId);
  const old = i.message.embeds[0];
  const e = ui.embed(0x6b7280).setTitle('❌ GAMETIME CANCELED')
    .setDescription(`${old?.description || ''}\n\nCancelado por <@${i.user.id}>.`);
  return i.update({ embeds: [e], components: [], files: [] });
}

// ------------------------------------------------------------ publicar resultado
/**
 * match: linha de matches. setsHome: [[pontosCasa, pontosFora], ...].
 * mvps: { overall, offensive, defensive } (ids do Discord).
 */
async function publishResult(client, { match, setsHome, mvps = {}, byId, ffl = false }) {
  const guild = await guildOf(client);
  const hs = setsHome.filter((s) => s[0] > s[1]).length;
  const aw = setsHome.length - hs;
  await db.updateMatch(match.id, { hs, aw, pts: ffl ? [] : setsHome, status: 'finalizada' });
  if (mvps.overall || mvps.offensive || mvps.defensive) await db.upsertMvps(match.id, mvps.overall, mvps.offensive, mvps.defensive);
  await cleanupVcs(guild, match.id);

  const home = await db.club(match.home), away = await db.club(match.away);
  const stand = await db.standings();
  const sH = stand.find((s) => s.club_id === home.id), sA = stand.find((s) => s.club_id === away.id);
  const winner = hs > aw ? home : away, loser = hs > aw ? away : home;
  const ptsH = tablePoints(hs, aw), ptsA = tablePoints(aw, hs);
  const lw = ui.logo(winner, 'winner'), ll = ui.logo(loser, 'loser');

  const e = ui.embed(ui.teamColor(winner))
    .setTitle(ffl ? '⚠️ FORFEIT WIN • FFL' : '🏐 MATCH RESULT')
    .setDescription(`## ${home.name}  **${hs}** × **${aw}**  ${away.name}`)
    .setAuthor({ name: `Rodada ${match.round} • SLL`, iconURL: lw.url })
    .addFields({ name: '🏆 Vencedor', value: `${winner.sym || ''} **${winner.name}**`, inline: true });
  if (lw.url) e.setThumbnail(lw.url);
  if (ffl) {
    e.addFields({ name: 'ℹ️ Motivo', value: `**${loser.name}** não compareceu. A vitória vale **2×0** para o **${winner.name}**.` });
  } else {
    e.addFields({ name: '📋 Sets', value: setsHome.map((s, n) => `Set ${n + 1} • **${s[0]}** × **${s[1]}**`).join('\n'), inline: true });
  }
  e.addFields(
    { name: '➕ Pontos na tabela', value: `${home.name}: **+${ptsH}**\n${away.name}: **+${ptsA}**`, inline: true },
    { name: '📊 Campanha', value: `${home.name}: ${sH ? `${sH.pts} pts • ${sH.v}V ${sH.d}D` : '—'}\n${away.name}: ${sA ? `${sA.pts} pts • ${sA.v}V ${sA.d}D` : '—'}` },
  );
  const m = [];
  if (mvps.overall) m.push(`🏆 **MVP:** <@${mvps.overall}>`);
  if (mvps.offensive) m.push(`⚔️ **MVP Ofensivo:** <@${mvps.offensive}>`);
  if (mvps.defensive) m.push(`🛡️ **MVP Defensivo:** <@${mvps.defensive}>`);
  if (m.length) e.addFields({ name: 'Destaques', value: m.join('\n') });
  e.addFields({ name: ffl ? '🖊️ Confirmado por' : '🖊️ Enviado por', value: `<@${byId}>`, inline: true });
  await teams.sendTo(client, cfg.ch.results, { embeds: [e], files: ui.files(lw, ll) });
  return { home, away, hs, aw };
}

/** Confere os MVPs: se estiver registrado em um time de fora da partida, recusa. */
async function checkMvps(i, match, users) {
  const out = {};
  const keys = [['overall', 'mvp'], ['offensive', 'mvpo'], ['defensive', 'mvpd']];
  for (const [k, optName] of keys) {
    const u = i.options.getUser(optName);
    if (!u) continue;
    const tm = await db.memberByUser(u.id);
    if (tm && tm.club_id !== match.home && tm.club_id !== match.away) {
      return { error: `<@${u.id}> está registrado em outro time e não pode ser MVP desta partida.` };
    }
    out[k] = u.id;
  }
  return { mvps: out };
}

async function submitResults(i) {
  await i.deferReply({ flags: EPH });
  const me = await db.memberByUser(i.user.id);
  if (!me || me.role !== 'fo') return i.editReply(ui.fail('Só o **FO** do time pode enviar o resultado.'));
  const opp = await db.resolveClub(i.options.getString('time'));
  if (!opp) return i.editReply(ui.fail('Não encontrei o time adversário.'));
  if (opp.id === me.club_id) return i.editReply(ui.fail('O adversário não pode ser o seu próprio time.'));
  const v = validateSets(i.options.getString('set1'), i.options.getString('set2'), i.options.getString('set3'));
  if (v.error) return i.editReply(ui.fail(v.error));
  const match = await pickMatch(me.club_id, opp.id, i.options.getInteger('rodada'));
  if (!match) return i.editReply(ui.fail('Não encontrei partida pendente entre esses dois times. Se ela já foi lançada, peça a correção à staff.'));
  if (match.status === 'finalizada') return i.editReply(ui.fail('Essa partida já tem resultado. Peça a correção à staff.'));
  const mv = await checkMvps(i, match);
  if (mv.error) return i.editReply(ui.fail(mv.error));

  const mineIsHome = match.home === me.club_id;
  const setsHome = v.sets.map((s) => (mineIsHome ? s : [s[1], s[0]]));
  const r = await publishResult(i.client, { match, setsHome, mvps: mv.mvps, byId: i.user.id });
  return i.editReply(ui.good(`Resultado publicado: **${r.home.name} ${r.hs} × ${r.aw} ${r.away.name}**.`));
}

// ------------------------------------------------------------ FFL
/** Quantas pessoas estão em cada call da partida agora (ajuda a staff a decidir o FFL). */
async function callCounts(i, matchId) {
  const out = [];
  try {
    const guild = await i.client.guilds.fetch(cfg.guildId);
    for (const r of await db.vcsByMatch(matchId)) {
      const ch = await guild.channels.fetch(r.channel_id).catch(() => null);
      out.push({ club_id: r.club_id, n: ch ? ch.members.size : null });
    }
  } catch { /* sem dados */ }
  return out;
}

async function ffl(i) {
  await i.deferReply({ flags: EPH });
  const me = await db.memberByUser(i.user.id);
  if (!me || me.role !== 'fo') return i.editReply(ui.fail('Só o **FO** do time pode pedir FFL.'));
  const opp = await db.resolveClub(i.options.getString('time'));
  if (!opp) return i.editReply(ui.fail('Não encontrei o time adversário.'));
  const match = await pickMatch(me.club_id, opp.id, i.options.getInteger('rodada'));
  if (!match || match.status === 'finalizada') return i.editReply(ui.fail('Não encontrei partida pendente entre esses dois times.'));
  const gt = await db.gametime(match.id);
  if (!gt) return i.editReply(ui.fail('A partida não tem horário marcado. Marque com `/gametime` antes.'));
  const liberado = Date.parse(gt.at) + cfg.fflToleranceMs;
  if (liberado > Date.now()) return i.editReply(ui.fail(`O FFL só pode ser pedido depois da tolerância de **10 minutos** para entrarem nas calls. Liberado ${ts(liberado, 'R')}.`));
  const tk = await db.openTicketByUser(i.user.id);
  if (!tk) return i.editReply(ui.fail('Para pedir FFL, abra antes um `/ticket` (assunto **Solicitar FFL**) e envie as **provas** (prints ou vídeo) de que o adversário não tem 6 pessoas na call. Depois use `/ffl` de novo.'));
  if (await db.pendingForfeit(match.id)) return i.editReply(ui.fail('Já existe um pedido de FFL pendente para essa partida.'));

  const id = await db.createForfeit({ match_id: match.id, claimant_club: me.club_id, faulting_club: opp.id, requested_by: i.user.id });
  const mine = await db.club(me.club_id);
  const e = ui.embed(0xf97316).setTitle('⚠️ PEDIDO DE FFL')
    .setDescription(`**${mine.name}** pede vitória por falta contra **${opp.name}**.`)
    .addFields(
      { name: 'Rodada', value: `${match.round}`, inline: true },
      { name: 'Horário marcado', value: ts(Date.parse(gt.at), 'f'), inline: true },
      { name: 'Pedido por', value: `<@${i.user.id}>`, inline: true },
      { name: '🎫 Ticket com as provas', value: `<#${tk.channel_id}>`, inline: true },
      { name: '🔊 Pessoas nas calls (mínimo 6)', value: (await callCounts(i, match.id)).map((c) => `${c.club_id === me.club_id ? mine.name : opp.name}: **${c.n === null ? '?' : c.n}**`).join('\n') || 'Sem dados (as calls não existem mais).', inline: true },
      { name: 'Se confirmado', value: `${mine.name} vence por **2×0** (3 pts) e ${opp.name} perde por 0×2.` },
    );
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`ffl:${id}:y`).setLabel('Confirmar FFL').setEmoji('✅').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`ffl:${id}:n`).setLabel('Recusar').setEmoji('✖️').setStyle(ButtonStyle.Danger),
  );
  const sent = await teams.sendTo(i.client, cfg.ch.staff, { content: cfg.staffRole ? `<@&${cfg.staffRole}>` : undefined, embeds: [e], components: [row] });
  if (!sent) return i.editReply(ui.fail('Não consegui avisar a staff (canal da staff indisponível). Abra um ticket.'));
  return i.editReply(ui.good('Pedido de FFL enviado à staff. Aguarde a confirmação.'));
}

async function fflButton(i, id, answer) {
  if (!ui.isStaff(i)) return i.reply({ ...ui.fail('Só a staff pode decidir um FFL.'), flags: EPH });
  const f = await db.forfeit(Number(id));
  if (!f || f.status !== 'pending') return i.update({ components: [] });
  const match = await db.match(f.match_id);
  const old = i.message.embeds[0];
  const result = (color, txt) => i.update({ embeds: [ui.embed(color).setTitle(old?.title || '⚠️ PEDIDO DE FFL').setDescription(`${old?.description || ''}\n\n${txt}`)], components: [] });
  if (answer === 'n' || !match || match.status === 'finalizada') {
    await db.setForfeitStatus(f.id, 'rejected');
    return result(0x6b7280, `✖️ Recusado por <@${i.user.id}>.`);
  }
  await db.setForfeitStatus(f.id, 'confirmed');
  const claimantHome = match.home === f.claimant_club;
  await publishResult(i.client, { match, setsHome: claimantHome ? [[1, 0], [1, 0]] : [[0, 1], [0, 1]], byId: i.user.id, ffl: true });
  const n = await db.confirmedForfeitsSince(f.faulting_club, new Date(weekStartBRT()).toISOString());
  const faulting = await db.club(f.faulting_club);
  await result(0x22c55e, `✅ Confirmado por <@${i.user.id}>.`);
  if (n >= 3) {
    await teams.sendTo(i.client, cfg.ch.staff, { content: cfg.staffRole ? `<@&${cfg.staffRole}>` : undefined, embeds: [ui.embed(0xef4444).setTitle('🚨 ALERTA DE FFL').setDescription(`**${faulting.name}** acumulou **${n} FFL** nesta semana. Avaliem o disband forçado.`)] });
  }
}

module.exports = { pickMatch, cleanupVcs, scheduleMatch, gametime, gametimeDelete, publishResult, checkMvps, submitResults, ffl, fflButton };
