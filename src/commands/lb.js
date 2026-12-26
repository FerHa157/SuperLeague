const { ActionRowBuilder, ButtonBuilder, ButtonStyle, AttachmentBuilder, EmbedBuilder } = require('discord.js');
const db = require('../db');
const cfg = require('../config');
const ui = require('../ui');
const teams = require('../teams');
const roles = require('../roles');
const match = require('./match');
const { EPH } = ui;
const { atBRT, parseHorario, WHEN, WHEN_LABEL, ts, validateSets, tablePoints, trunc } = require('../util');

const GALLERY_URL = 'https://superleague-mrmo.vercel.app'; // mesmo link nos embeds = galeria de prints
const guildOf = (client) => client.guilds.fetch(cfg.guildId);
const lbKey = (id) => `lb:${id}`;

/** Ranking LB: mesma pontuação da liga (2x0 = 3, 2x1 = 2, 1x2 = 1, 0x2 = 0). */
function lbStandings(rows, clubs) {
  const names = new Map(clubs.map((c) => [c.id, c.name]));
  const t = new Map();
  const get = (id) => {
    if (!t.has(id)) t.set(id, { club_id: id, name: names.get(id) || id, pts: 0, j: 0, v: 0, d: 0, sp: 0, sc: 0 });
    return t.get(id);
  };
  for (const m of rows) {
    for (const [id, f, a] of [[m.home, m.hs, m.aw], [m.away, m.aw, m.hs]]) {
      const x = get(id);
      x.j++; x.sp += f; x.sc += a; x.pts += tablePoints(f, a);
      if (f > a) x.v++; else x.d++;
    }
  }
  return [...t.values()].map((x) => ({ ...x, sd: x.sp - x.sc }))
    .sort((a, b) => b.pts - a.pts || b.v - a.v || b.sd - a.sd || b.sp - a.sp || a.name.localeCompare(b.name));
}

// ------------------------------------------------------------ /lb (marcar)
async function scheduleLb(client, { m, ms, byId }) {
  const guild = await guildOf(client);
  const key = lbKey(m.id);
  const old = await db.gametime(key);
  if (old) await match.cleanupVcs(guild, key);
  await db.upsertGametime(key, new Date(ms).toISOString(), byId);

  const home = await db.club(m.home), away = await db.club(m.away);
  const foH = (await db.members(home.id)).find((x) => x.role === 'fo');
  const foA = (await db.members(away.id)).find((x) => x.role === 'fo');
  const lh = ui.logo(home, 'home'), la = ui.logo(away, 'away');
  const e = ui.embed(0x38bdf8)
    .setTitle(old ? '🔄 LB MATCH RESCHEDULED' : '📅 LB MATCH SCHEDULED')
    .setDescription(`## ${home.sym || ''} ${home.name}  🆚  ${away.name} ${away.sym || ''}`)
    .addFields(
      { name: '🗓️ Quando', value: `${ts(ms, 'F')}\n${ts(ms, 'R')}`, inline: true },
      { name: '🏐 Tipo', value: 'LB • não vale para a liga', inline: true },
      { name: '🕘 Fuso', value: 'Horário de Brasília (GMT-3)', inline: true },
      { name: `👑 FO ${home.name}`, value: foH ? `<@${foH.discord_id}>` : '—', inline: true },
      { name: `👑 FO ${away.name}`, value: foA ? `<@${foA.discord_id}>` : '—', inline: true },
      { name: '🖊️ Marcado por', value: `<@${byId}>`, inline: true },
    )
    .setFooter({ text: 'SLL • LB Rankings • As calls abrem 5 minutos antes' });
  if (lh.url) e.setAuthor({ name: home.name, iconURL: lh.url });
  if (la.url) e.setThumbnail(la.url);
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`lbgt:del:${m.id}`).setLabel('Delete gametime').setEmoji('🗑️').setStyle(ButtonStyle.Danger),
  );
  await teams.sendTo(client, cfg.lb.gametimes, { embeds: [e], files: ui.files(lh, la), components: [row] });

  for (const [club, opp] of [[home, away], [away, home]]) {
    try {
      const ch = await roles.teamChannel(guild, club, { create: false });
      if (!ch) continue;
      const roleId = await db.clubRoleId(club.id);
      const n = ui.embed(ui.teamColor(club)).setTitle(old ? '🔄 LB remarcado' : '📅 LB marcado')
        .setDescription(`**${club.name}** 🆚 **${opp.name}** (LB)\n${ts(ms, 'F')} (${ts(ms, 'R')})`);
      await ch.send({ content: roleId ? `<@&${roleId}>` : undefined, embeds: [n] });
    } catch (e2) { console.warn('Aviso LB no canal do time falhou:', e2.message); }
  }
  return { home, away };
}

async function lb(i) {
  await i.deferReply({ flags: EPH });
  const me = await db.memberByUser(i.user.id);
  if (!me || me.role !== 'fo') return i.editReply(ui.fail('Só o **FO** do time pode marcar partidas LB.'));
  const opp = await db.resolveClub(i.options.getString('time'));
  if (!opp) return i.editReply(ui.fail('Não encontrei o time adversário. Escolha um da lista que aparece ao digitar.'));
  if (opp.id === me.club_id) return i.editReply(ui.fail('Você não pode marcar LB contra o seu próprio time.'));
  const hr = parseHorario(i.options.getString('horario'));
  if (!hr) return i.editReply(ui.fail('Horário inválido. Use o formato `21:30` (horário de Brasília).'));
  const quando = i.options.getString('quando');
  const ms = atBRT(WHEN[quando], hr.h, hr.m);
  if (ms < Date.now() + 60e3) return i.editReply(ui.fail('Esse horário já passou. Escolha um horário futuro ou outro dia.'));

  const m = (await db.pendingLbBetween(me.club_id, opp.id)) || (await db.createLbMatch(me.club_id, opp.id, i.user.id));
  const { home, away } = await scheduleLb(i.client, { m, ms, byId: i.user.id });
  return i.editReply(ui.good(`Partida **LB** marcada: **${home.name}** 🆚 **${away.name}** para **${WHEN_LABEL[quando]}**, ${ts(ms, 'f')}. Ela não vale para a classificação da liga.`));
}

async function staffLb(i) {
  await i.deferReply({ flags: EPH });
  if (!ui.isStaff(i)) return i.editReply(ui.fail('Este comando é só para a **League Staff**.'));
  const a = await db.resolveClub(i.options.getString('time1')), b = await db.resolveClub(i.options.getString('time2'));
  if (!a || !b) return i.editReply(ui.fail('Não encontrei um dos times.'));
  if (a.id === b.id) return i.editReply(ui.fail('Escolha dois times diferentes.'));
  const hr = parseHorario(i.options.getString('horario'));
  if (!hr) return i.editReply(ui.fail('Horário inválido. Use o formato `21:30` (horário de Brasília).'));
  const quando = i.options.getString('quando');
  const ms = atBRT(WHEN[quando], hr.h, hr.m);
  if (ms < Date.now() + 60e3) return i.editReply(ui.fail('Esse horário já passou.'));
  const m = (await db.pendingLbBetween(a.id, b.id)) || (await db.createLbMatch(a.id, b.id, i.user.id));
  await scheduleLb(i.client, { m, ms, byId: i.user.id });
  return i.editReply(ui.good(`Partida **LB** **${a.name}** 🆚 **${b.name}** marcada para **${WHEN_LABEL[quando]}**, ${ts(ms, 'f')}.`));
}

async function lbgtDelete(i, id) {
  const m = await db.lbMatch(Number(id));
  if (!m) return i.reply({ ...ui.fail('Partida LB não encontrada.'), flags: EPH });
  const me = await db.memberByUser(i.user.id);
  const mine = me && me.role === 'fo' && [m.home, m.away].includes(me.club_id);
  if (!mine && !ui.isStaff(i)) return i.reply({ ...ui.fail('Só o FO de um dos times ou a staff podem apagar este gametime.'), flags: EPH });
  if (m.status === 'finalizada') return i.reply({ ...ui.fail('Essa partida LB já tem resultado.'), flags: EPH });
  await match.cleanupVcs(await guildOf(i.client), lbKey(id));
  await db.deleteGametime(lbKey(id));
  await db.deleteLbMatch(m.id);
  const old = i.message.embeds[0];
  const e = ui.embed(0x6b7280).setTitle('❌ LB GAMETIME CANCELED').setDescription(`${old?.description || ''}\n\nCancelado por <@${i.user.id}>.`);
  return i.update({ embeds: [e], components: [], files: [] });
}

// ------------------------------------------------------------ /lbresults
async function fetchPrints(i) {
  const out = [];
  for (const n of [1, 2, 3]) {
    const a = i.options.getAttachment(`print${n}`);
    if (!a) continue;
    if (!/^image\/(png|jpe?g|webp|gif)/i.test(a.contentType || '')) return { error: `O print ${n} precisa ser uma imagem (PNG, JPG ou WEBP).` };
    if (a.size > 8e6) return { error: `O print ${n} é grande demais (máximo 8 MB).` };
    const res = await fetch(a.url);
    if (!res.ok) return { error: `Não consegui baixar o print ${n}. Envie de novo.` };
    const ext = (a.contentType.split('/')[1] || 'png').split(';')[0].replace('jpeg', 'jpg');
    out.push({ name: `print${n}.${ext}`, buf: Buffer.from(await res.arrayBuffer()) });
  }
  return { out };
}

async function lbresults(i) {
  await i.deferReply({ flags: EPH });
  const me = await db.memberByUser(i.user.id);
  if (!me || me.role !== 'fo') return i.editReply(ui.fail('Só o **FO** do time pode postar o resultado LB.'));
  const opp = await db.resolveClub(i.options.getString('time'));
  if (!opp) return i.editReply(ui.fail('Não encontrei o time adversário.'));
  if (opp.id === me.club_id) return i.editReply(ui.fail('O adversário não pode ser o seu próprio time.'));
  const v = validateSets(i.options.getString('set1'), i.options.getString('set2'), i.options.getString('set3'));
  if (v.error) return i.editReply(ui.fail(v.error));
  const m = await db.pendingLbBetween(me.club_id, opp.id);
  if (!m) return i.editReply(ui.fail('Não encontrei partida LB agendada entre esses times. Marque antes com `/lb`.'));
  const pr = await fetchPrints(i);
  if (pr.error) return i.editReply(ui.fail(pr.error));
  if (!pr.out.length) return i.editReply(ui.fail('Envie o print de pelo menos um dos sets em `print1`.'));
  const mv = await match.checkMvps(i, m);
  if (mv.error) return i.editReply(ui.fail(mv.error));

  const setsHome = v.sets.map((s) => (m.home === me.club_id ? s : [s[1], s[0]]));
  const hs = setsHome.filter((s) => s[0] > s[1]).length, aw = setsHome.length - hs;
  const saved = await db.finishLbMatch(m.id, {
    hs, aw, pts: setsHome, mvp_overall: mv.mvps.overall || null, mvp_off: mv.mvps.offensive || null, mvp_def: mv.mvps.defensive || null, result_by: i.user.id,
  });
  if (!saved) return i.editReply(ui.fail('Essa partida LB já recebeu um resultado.'));
  await match.cleanupVcs(await guildOf(i.client), lbKey(m.id));
  await db.deleteGametime(lbKey(m.id));

  const home = await db.club(m.home), away = await db.club(m.away);
  const winner = hs > aw ? home : away;
  const lw = ui.logo(winner, 'winner');
  const mvLines = [];
  if (mv.mvps.overall) mvLines.push(`👑 **MVP OVR:** <@${mv.mvps.overall}>`);
  if (mv.mvps.offensive) mvLines.push(`⚔️ **MVP OFF:** <@${mv.mvps.offensive}>`);
  if (mv.mvps.defensive) mvLines.push(`🛡️ **MVP DEF:** <@${mv.mvps.defensive}>`);
  const e = ui.embed(ui.teamColor(winner)).setTitle('🏐 Leaderboard Match Results').setURL(GALLERY_URL)
    .setDescription([
      `**${home.name}** × **${away.name}**`, '',
      ...setsHome.map((s, n) => `**${n + 1} — Set:** ${s[0]}-${s[1]}`), '',
      ...mvLines, `**Final Score:** ${hs}-${aw}`, `🏆 **${winner.name}**`,
    ].join('\n'))
    .setImage(`attachment://${pr.out[0].name}`)
    .setFooter({ text: `SLL • LB Match Results • enviado por ${ui.dispName(i.user)}` });
  if (lw.url) e.setThumbnail(lw.url);
  const extra = pr.out.slice(1).map((p) => new EmbedBuilder().setURL(GALLERY_URL).setImage(`attachment://${p.name}`));
  const sent = await teams.sendTo(i.client, cfg.lb.results, {
    embeds: [e, ...extra],
    files: [...ui.files(lw), ...pr.out.map((p) => new AttachmentBuilder(p.buf, { name: p.name }))],
  });
  if (!sent) {
    await teams.sendTo(i.client, cfg.ch.staff, { embeds: [ui.embed(0xf97316).setDescription(`⚠️ O resultado LB **${home.name} ${hs}×${aw} ${away.name}** foi salvo, mas não consegui postar no canal de resultados LB. Confira a variável do canal e as permissões do bot.`)] });
    return i.editReply(ui.fail('O resultado foi salvo, mas não consegui postá-lo no canal. A staff foi avisada.'));
  }
  return i.editReply(ui.good(`Resultado LB publicado: **${home.name} ${hs} × ${aw} ${away.name}**. Veja o ranking com \`/lbtop\`.`));
}

// ------------------------------------------------------------ /lbtop
async function lbtop(i) {
  await i.deferReply();
  const rows = lbStandings(await db.finishedLb(), await db.clubsLite()).slice(0, 15);
  const e = ui.embed(0x38bdf8).setTitle('🏆 LB Rankings • SLL');
  if (!rows.length) {
    e.setDescription('Nenhuma partida LB registrada ainda. Marque com `/lb` e poste com `/lbresults`.');
  } else {
    const head = 'POS CLUBE            PTS  J  V  D  SD';
    const lines = rows.map((r, n) => {
      const sd = (r.sd > 0 ? '+' : '') + r.sd;
      return `${String(n + 1).padStart(3)} ${trunc(r.name, 15).padEnd(15)} ${String(r.pts).padStart(3)} ${String(r.j).padStart(2)} ${String(r.v).padStart(2)} ${String(r.d).padStart(2)} ${sd.padStart(3)}`;
    });
    e.setDescription('```\n' + head + '\n' + lines.join('\n') + '\n```');
  }
  e.addFields({ name: 'Como funciona', value: 'Partidas LB **não valem** para a classificação da liga. Pontos: 2×0 = 3 • 2×1 = 2 • 1×2 = 1 • 0×2 = 0.' });
  return i.editReply({ embeds: [e] });
}

// ------------------------------------------------------------ staff
async function lbclear(i) {
  await i.deferReply({ flags: EPH });
  if (!ui.isStaff(i)) return i.editReply(ui.fail('Este comando é só para a **League Staff**.'));
  const a = await db.resolveClub(i.options.getString('time1')), b = await db.resolveClub(i.options.getString('time2'));
  if (!a || !b) return i.editReply(ui.fail('Não encontrei um dos times.'));
  const m = await db.lastFinishedLbBetween(a.id, b.id);
  if (!m) return i.editReply(ui.fail('Não encontrei resultado LB entre esses times.'));
  await db.deleteLbMatch(m.id);
  await teams.sendTo(i.client, cfg.ch.staff, { embeds: [ui.embed(0xf97316).setTitle('🧹 RESULTADO LB APAGADO').setDescription(`**${a.name}** × **${b.name}** (${m.hs}×${m.aw}) foi apagado do ranking LB.\nPor <@${i.user.id}>.`)] });
  return i.editReply(ui.good(`Resultado LB **${a.name} × ${b.name}** (${m.hs}×${m.aw}) apagado. O ranking foi recalculado.`));
}

module.exports = { lb, lbresults, lbtop, lbclear, lbgtDelete, lbStandings, staffLb };
