const { ActionRowBuilder, ButtonBuilder, ButtonStyle, ApplicationCommandOptionType: T } = require('discord.js');
const db = require('../db');
const cfg = require('../config');
const ui = require('../ui');
const teams = require('../teams');
const match = require('./match');
const fo = require('./fo');
const roles = require('../roles');
const { EPH } = ui;
const { atBRT, parseHorario, WHEN, WHEN_LABEL, ts, validateSets } = require('../util');

const DAY = 24 * 3600e3;

const fmtOpt = (o) => {
  const v = o.type === T.User ? `<@${o.value}>` : o.type === T.Role ? `<@&${o.value}>` : String(o.value);
  return `**${o.name}:** ${v}`;
};

/** Registra no canal da staff quem usou um comando de staff (só se deu certo). */
async function audit(i, ok) {
  if (!ok || i.commandName === 'staff_ticketpanel') return;
  const opts = (i.options.data || []).map(fmtOpt).join('\n');
  await teams.sendTo(i.client, cfg.ch.staff, { embeds: [ui.embed(0x64748b).setTitle(`🛡️ /${i.commandName}`).setDescription(`Usado por <@${i.user.id}>${opts ? `\n${opts}` : ''}`)] });
}

/** Envolve um comando de staff: responde "ephemeral", barra quem não é da staff e registra o uso. */
const staffOnly = (fn) => async (i) => {
  await i.deferReply({ flags: EPH });
  if (!ui.isStaff(i)) return i.editReply(ui.fail('Este comando é só para a **League Staff**.'));
  let last = null;
  const orig = i.editReply.bind(i);
  i.editReply = (p) => { last = p; return orig(p); };
  const r = await fn(i);
  await audit(i, last?.embeds?.[0]?.data?.color !== 0xef4444).catch(() => {});
  return r;
};

async function needClub(i, optName) {
  const c = await db.resolveClub(i.options.getString(optName));
  if (!c) await i.editReply(ui.fail('Não encontrei esse time. Escolha um da lista que aparece ao digitar.'));
  return c;
}

const setFO = staffOnly(async (i) => {
  const club = await needClub(i, 'time'); if (!club) return;
  const target = i.options.getUser('usuario');
  const guild = await i.client.guilds.fetch(cfg.guildId);
  const susp = await db.activeSuspension(target.id);
  if (susp) return i.editReply(ui.fail(`<@${target.id}> está suspenso até ${ts(Date.parse(susp.until), 'D')}.`));
  const cur = await db.memberByUser(target.id);
  if (cur && cur.club_id !== club.id) return i.editReply(ui.fail(`<@${target.id}> já está em outro time. Use \`/staff_unsign\` antes.`));
  const ms = await db.members(club.id);
  const oldFO = ms.find((m) => m.role === 'fo' && m.discord_id !== target.id);
  if (!cur && ms.length >= cfg.maxRoster) return i.editReply(ui.fail(`O elenco está cheio (${ms.length}/${cfg.maxRoster}).`));
  if (oldFO) await db.setMemberRole(oldFO.discord_id, 'player');
  let status;
  if (cur) { await db.setMemberRole(target.id, 'fo'); await teams.syncClub(club.id); status = await teams.refreshRoles(guild, target.id); }
  else { status = (await teams.addMember(guild, club.id, target.id, ui.dispName(i.options.getMember('usuario') || target), 'fo', i.user.id, 'signed')).roleStatus; }
  if (oldFO) await teams.refreshRoles(guild, oldFO.discord_id);
  await teams.welcome(i.client, club, target.id, 'fo');
  return i.editReply(ui.good(`<@${target.id}> é o **Franchise Owner** do **${club.name}** e recebeu os cargos do time e de FO.${oldFO ? ` <@${oldFO.discord_id}> voltou a ser jogador.` : ''}${status === 'ok' ? '' : '\n⚠️ Não consegui dar todos os cargos: confira se o cargo do bot está acima dos outros.'}`));
});

const setVice = staffOnly(async (i) => {
  const club = await needClub(i, 'time'); if (!club) return;
  const target = i.options.getUser('usuario');
  const guild = await i.client.guilds.fetch(cfg.guildId);
  const cur = await db.memberByUser(target.id);
  if (cur && cur.club_id !== club.id) return i.editReply(ui.fail(`<@${target.id}> já está em outro time.`));
  if (cur && cur.role === 'fo') return i.editReply(ui.fail('Essa pessoa é o FO do time.'));
  const ms = await db.members(club.id);
  const others = ms.filter((m) => m.role === 'vice' && m.discord_id !== target.id);
  if (others.length >= cfg.maxVice) return i.editReply(ui.fail(`O **${club.name}** já tem ${cfg.maxVice} Vices. Peça ao FO para usar \`/demote\` em um deles.`));
  if (!cur && ms.length >= cfg.maxRoster) return i.editReply(ui.fail(`O elenco está cheio (${ms.length}/${cfg.maxRoster}).`));
  let status;
  if (cur) { await db.setMemberRole(target.id, 'vice'); await teams.syncClub(club.id); status = await teams.refreshRoles(guild, target.id); }
  else { status = (await teams.addMember(guild, club.id, target.id, ui.dispName(i.options.getMember('usuario') || target), 'vice', i.user.id, 'signed')).roleStatus; }
  await teams.welcome(i.client, club, target.id, 'vice');
  return i.editReply(ui.good(`<@${target.id}> é o **Vice** do **${club.name}** e recebeu os cargos do time e de Vice.${status === 'ok' ? '' : '\n⚠️ Não consegui dar todos os cargos: confira se o cargo do bot está acima dos outros.'}`));
});

const setRole = staffOnly(async (i) => {
  const club = await needClub(i, 'time'); if (!club) return;
  const role = i.options.getRole('cargo');
  await db.setClubRole(club.id, role.id);
  const guild = await i.client.guilds.fetch(cfg.guildId);
  const ms = await db.members(club.id);
  let ok = 0, bad = 0;
  for (const m of ms) { (await teams.roleToggle(guild, club.id, m.discord_id, true)) === 'ok' ? ok++ : bad++; }
  const warn = bad ? `\n⚠️ Não consegui dar o cargo a ${bad} pessoa(s). Confira se o cargo do bot está **acima** do cargo do time.` : '';
  return i.editReply(ui.good(`<@&${role.id}> vinculado ao **${club.name}**. Cargo entregue a ${ok} integrante(s).${warn}`));
});

const sign = staffOnly(async (i) => {
  const club = await needClub(i, 'time'); if (!club) return;
  const target = i.options.getUser('usuario');
  if (target.bot) return i.editReply(ui.fail('Não dá para colocar um bot em um time.'));
  if (await db.memberByUser(target.id)) return i.editReply(ui.fail(`<@${target.id}> já está em um time.`));
  const susp = await db.activeSuspension(target.id);
  if (susp) return i.editReply(ui.fail(`<@${target.id}> está suspenso até ${ts(Date.parse(susp.until), 'D')}.`));
  const ms = await db.members(club.id);
  if (ms.length >= cfg.maxRoster) return i.editReply(ui.fail(`O elenco está cheio (${ms.length}/${cfg.maxRoster}).`));
  const guild = await i.client.guilds.fetch(cfg.guildId);
  const { roleStatus } = await teams.addMember(guild, club.id, target.id, ui.dispName(i.options.getMember('usuario') || target), 'player', i.user.id, 'signed');
  await teams.welcome(i.client, club, target.id, 'player');
  return i.editReply(ui.good(`<@${target.id}> foi registrado no **${club.name}** (sem anúncio) e recebeu o cargo do time.${roleStatus === 'ok' ? '' : '\n⚠️ Não consegui dar o cargo: confira se o cargo do bot está acima dos cargos dos times.'}`));
});

const unsign = staffOnly(async (i) => {
  const target = i.options.getUser('usuario');
  const tm = await db.memberByUser(target.id);
  if (!tm) return i.editReply(ui.fail(`<@${target.id}> não está em nenhum time.`));
  const guild = await i.client.guilds.fetch(cfg.guildId);
  await teams.removeMember(guild, tm, i.user.id, 'released');
  return i.editReply(ui.good(`<@${target.id}> foi removido do time (sem anúncio).`));
});

const suspend = staffOnly(async (i) => {
  const target = i.options.getUser('usuario');
  const dias = i.options.getInteger('dias');
  const motivo = i.options.getString('motivo') || 'Sem motivo informado';
  const until = Date.now() + dias * DAY;
  await db.addSuspension(target.id, new Date(until).toISOString(), motivo, i.user.id);
  return i.editReply(ui.good(`<@${target.id}> suspenso por **${dias} dia(s)**, até ${ts(until, 'D')}.\nMotivo: ${motivo}`));
});

const unsuspend = staffOnly(async (i) => {
  const target = i.options.getUser('usuario');
  const n = await db.liftSuspensions(target.id);
  return i.editReply(n ? ui.good(`Suspensão de <@${target.id}> encerrada.`) : ui.fail(`<@${target.id}> não tem suspensão ativa.`));
});

const staffGametime = staffOnly(async (i) => {
  const a = await needClub(i, 'time1'); if (!a) return;
  const b = await needClub(i, 'time2'); if (!b) return;
  if (a.id === b.id) return i.editReply(ui.fail('Escolha dois times diferentes.'));
  const hr = parseHorario(i.options.getString('horario'));
  if (!hr) return i.editReply(ui.fail('Horário inválido. Use o formato `21:30` (horário de Brasília).'));
  const quando = i.options.getString('quando');
  const ms = atBRT(WHEN[quando], hr.h, hr.m);
  if (ms < Date.now() + 60e3) return i.editReply(ui.fail('Esse horário já passou.'));
  const m = await match.pickMatch(a.id, b.id, i.options.getInteger('rodada'));
  if (!m) return i.editReply(ui.fail('Não encontrei partida pendente entre esses dois times.'));
  await match.scheduleMatch(i.client, { match: m, ms, byId: i.user.id });
  return i.editReply(ui.good(`Partida **${a.name}** 🆚 **${b.name}** (rodada ${m.round}) marcada para **${WHEN_LABEL[quando]}**, ${ts(ms, 'f')}.`));
});

const staffSubmit = staffOnly(async (i) => {
  const a = await needClub(i, 'time1'); if (!a) return;
  const b = await needClub(i, 'time2'); if (!b) return;
  if (a.id === b.id) return i.editReply(ui.fail('Escolha dois times diferentes.'));
  const v = validateSets(i.options.getString('set1'), i.options.getString('set2'), i.options.getString('set3'));
  if (v.error) return i.editReply(ui.fail(v.error));
  const m = await match.pickMatch(a.id, b.id, i.options.getInteger('rodada'));
  if (!m) return i.editReply(ui.fail('Não encontrei partida pendente entre esses dois times. Para corrigir uma já lançada, use `/staff_clearresult` antes.'));
  if (m.status === 'finalizada') return i.editReply(ui.fail('Essa partida já tem resultado. Use `/staff_clearresult` antes.'));
  const mv = await match.checkMvps(i, m);
  if (mv.error) return i.editReply(ui.fail(mv.error));
  const setsHome = v.sets.map((s) => (m.home === a.id ? s : [s[1], s[0]]));
  const r = await match.publishResult(i.client, { match: m, setsHome, mvps: mv.mvps, byId: i.user.id });
  return i.editReply(ui.good(`Resultado publicado: **${r.home.name} ${r.hs} × ${r.aw} ${r.away.name}**.`));
});

const clearResult = staffOnly(async (i) => {
  const a = await needClub(i, 'time1'); if (!a) return;
  const b = await needClub(i, 'time2'); if (!b) return;
  const m = await match.pickMatch(a.id, b.id, i.options.getInteger('rodada'), { finished: true });
  if (!m || m.status !== 'finalizada') return i.editReply(ui.fail('Não encontrei resultado lançado entre esses times.'));
  await db.updateMatch(m.id, { hs: 0, aw: 0, pts: [], status: 'agendada' });
  await db.deleteMvps(m.id);
  await teams.sendTo(i.client, cfg.ch.staff, { embeds: [ui.embed(0xf97316).setTitle('🧹 RESULTADO APAGADO').setDescription(`Rodada ${m.round}: **${a.name}** × **${b.name}** voltou para "agendada".\nPor <@${i.user.id}>.`)] });
  return i.editReply(ui.good(`Resultado da rodada ${m.round} apagado. A partida voltou para **agendada** e a classificação foi recalculada.`));
});

const staffDemand = staffOnly(async (i) => {
  const target = i.options.getUser('usuario');
  if (i.options.getString('acao') === 'resetar') {
    await db.deleteDemands(target.id);
    return i.editReply(ui.good(`Demands de <@${target.id}> resetados.`));
  }
  const st = await fo.demandStatus(target.id);
  return i.editReply(ui.info(`📤 <@${target.id}>: **${st.used}/${cfg.demandsPerSeason}** demands usados na temporada. ${st.left === 0 ? 'Sem usos restantes.' : st.canUse ? 'Pode usar agora.' : `Próximo uso ${ts(st.nextAt, 'R')}.`}`));
});

const ticketPanel = staffOnly(async (i) => {
  const e = ui.embed().setTitle('🎫 Central de tickets • SLL')
    .setDescription([
      'Precisa falar com a staff? Abra um ticket privado.',
      '',
      '📝 **Inscrição de time** — nome, logo, FO e jogadores',
      '🎨 **Logo / dados do time** — troca de logo ou nome',
      '🛠️ **Suporte** — dúvidas, problemas e denúncias',
      '❓ **Outros assuntos**',
    ].join('\n'));
  const row = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('tk:open').setLabel('Abrir ticket').setEmoji('🎫').setStyle(ButtonStyle.Success));
  await i.channel.send({ embeds: [e], components: [row] });
  return i.editReply(ui.good('Painel de tickets postado neste canal.'));
});

const setup = staffOnly(async (i) => {
  const withChannels = i.options.getBoolean('canais') !== false;
  const guild = await i.client.guilds.fetch(cfg.guildId);
  await i.editReply(ui.info('⏳ Preparando os cargos e canais dos times... isso pode levar um minuto.'));
  const clubs = await db.allClubsFull();
  let created = 0, channels = 0, failed = [];
  const fo = await roles.ensureSingleton(guild, roles.FO_ROLE);
  const vice = await roles.ensureSingleton(guild, roles.VICE_ROLE);
  for (const c of clubs) {
    try {
      const had = await db.clubRoleId(c.id);
      await roles.ensureClubRole(guild, c);
      if (!had) created++;
      if (withChannels) {
        const hadCh = await db.getSetting(`chan:${c.id}`);
        await roles.teamChannel(guild, c, { create: true });
        if (!hadCh) channels++;
      }
    } catch (e) { failed.push(`${c.name}: ${e.message}`); }
  }
  const e = ui.embed(failed.length ? 0xf97316 : 0x22c55e).setTitle('⚙️ Configuração concluída')
    .addFields(
      { name: 'Times', value: `${clubs.length}`, inline: true },
      { name: 'Cargos de time criados/vinculados', value: `${created}`, inline: true },
      { name: 'Canais de time criados', value: withChannels ? `${channels}` : 'pulado', inline: true },
      { name: 'Cargos de liderança', value: `<@&${fo.id}> • <@&${vice.id}>` },
    );
  if (failed.length) e.addFields({ name: '⚠️ Falhas', value: failed.slice(0, 5).join('\n').slice(0, 1000) + '\nConfira se o bot tem **Gerenciar cargos** e **Gerenciar canais**.' });
  return i.editReply({ embeds: [e] });
});

const sync = staffOnly(async (i) => {
  const guild = await i.client.guilds.fetch(cfg.guildId);
  await i.editReply(ui.info('⏳ Sincronizando cargos e elencos...'));
  const ms = await db.allMembers();
  let ok = 0, bad = 0;
  for (const m of ms) { (await roles.apply(guild, m)) === 'ok' ? ok++ : bad++; }
  for (const c of await db.allClubsFull()) await teams.syncClub(c.id);
  return i.editReply(ui.good(`Sincronizado: **${ok}** pessoa(s) com os cargos certos${bad ? `, **${bad}** com erro (saíram do servidor ou o bot está sem permissão)` : ''}. Os elencos do site foram atualizados.`));
});

module.exports = { setup, sync, setFO, setVice, setRole, sign, unsign, suspend, unsuspend, staffGametime, staffSubmit, clearResult, staffDemand, ticketPanel };
