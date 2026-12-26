const { ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionFlagsBits } = require('discord.js');
const db = require('../db');
const cfg = require('../config');
const ui = require('../ui');
const teams = require('../teams');
const { EPH } = ui;
const { bar, ts, brtWeekday } = require('../util');

const DAY = 24 * 3600e3;

async function requireFO(i) {
  const me = await db.memberByUser(i.user.id);
  if (!me || me.role !== 'fo') {
    await i.editReply(ui.fail('Só o **Franchise Owner (FO)** de um time pode usar este comando.'));
    return null;
  }
  return me;
}

// ------------------------------------------------------------ OFFER
async function offer(i) {
  await i.deferReply({ flags: EPH });
  const me = await requireFO(i); if (!me) return;
  const target = i.options.getUser('jogador');
  if (target.bot) return i.editReply(ui.fail('Não dá para convidar um bot.'));
  if (target.id === i.user.id) return i.editReply(ui.fail('Você já está no time.'));

  const club = await db.club(me.club_id);
  const ms = await db.members(club.id);
  if (ms.length >= cfg.maxRoster) return i.editReply(ui.fail(`O elenco está cheio (**${ms.length}/${cfg.maxRoster}**). Use \`/release\` para abrir uma vaga.`));
  const already = await db.memberByUser(target.id);
  if (already) {
    const c = (await db.clubsLite()).find((x) => x.id === already.club_id);
    return i.editReply(ui.fail(`<@${target.id}> já está no time **${c ? c.name : already.club_id}**.`));
  }
  const susp = await db.activeSuspension(target.id);
  if (susp) return i.editReply(ui.fail(`<@${target.id}> está suspenso até ${ts(Date.parse(susp.until), 'D')}.`));
  if (await db.pendingOffer(club.id, target.id)) return i.editReply(ui.fail(`Já existe um convite pendente para <@${target.id}>.`));

  const offerId = await db.createOffer(club.id, i.user.id, target.id);
  const lg = ui.logo(club, 'logo');
  const e = ui.embed(ui.teamColor(club))
    .setTitle('📩 CONVITE PARA UM TIME')
    .setDescription(`**${club.name}** quer você no elenco da SLL!`)
    .addFields(
      { name: '👑 Franchise Owner', value: `<@${i.user.id}>`, inline: true },
      { name: '👥 Elenco', value: `${bar(ms.length, cfg.maxRoster)} ${ms.length}/${cfg.maxRoster}`, inline: true },
      { name: '⏳ Validade', value: '24 horas', inline: true },
    );
  if (lg.url) e.setThumbnail(lg.url);
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`offer:${offerId}:y`).setLabel('Aceitar').setEmoji('✅').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`offer:${offerId}:n`).setLabel('Recusar').setEmoji('✖️').setStyle(ButtonStyle.Danger),
  );
  try {
    await target.send({ embeds: [e], files: ui.files(lg), components: [row] });
    return i.editReply(ui.good(`Convite enviado por mensagem privada para <@${target.id}>.`));
  } catch {
    // DM fechada: posta no canal onde o comando foi usado
    await i.channel.send({ content: `<@${target.id}>, você recebeu um convite:`, embeds: [e], files: ui.files(lg), components: [row] });
    return i.editReply(ui.good(`As mensagens privadas de <@${target.id}> estão fechadas, então o convite foi postado neste canal.`));
  }
}

async function offerButton(i, id, answer) {
  const off = await db.offer(Number(id));
  const done = (text) => i.update({ embeds: [ui.embed(0x6b7280).setDescription(text)], components: [], files: [] });
  if (!off) return done('Este convite não existe mais.');
  if (i.user.id !== off.to_id) return i.reply({ ...ui.fail('Este convite não é para você.'), flags: EPH });
  if (off.status !== 'pending') return done(`Este convite já foi **${off.status === 'accepted' ? 'aceito' : off.status === 'declined' ? 'recusado' : 'encerrado'}**.`);
  if (Date.now() - Date.parse(off.created_at) > DAY) { await db.setOfferStatus(off.id, 'expired'); return done('⌛ Este convite expirou (24 horas).'); }

  const client = i.client;
  const guild = await client.guilds.fetch(cfg.guildId);
  const club = await db.club(off.club_id);

  if (answer === 'n') {
    await db.setOfferStatus(off.id, 'declined');
    try { (await client.users.fetch(off.from_id)).send({ embeds: [ui.embed(0xef4444).setDescription(`❌ <@${off.to_id}> recusou o convite para o **${club.name}**.`)] }); } catch { /* DM fechada */ }
    return done(`Você recusou o convite do **${club.name}**.`);
  }

  // aceitar: revalida
  if (await db.memberByUser(off.to_id)) { await db.setOfferStatus(off.id, 'expired'); return done('Você já está em um time.'); }
  if ((await db.members(club.id)).length >= cfg.maxRoster) { await db.setOfferStatus(off.id, 'expired'); return done('O elenco desse time ficou cheio.'); }
  if (await db.activeSuspension(off.to_id)) return done('Você está suspenso e não pode entrar em um time agora.');

  await db.setOfferStatus(off.id, 'accepted');
  const { tid, roleStatus } = await teams.addMember(guild, club.id, off.to_id, ui.dispName(i.user), 'player', off.from_id, 'signed');
  await teams.postTransfer(client, { kind: 'signed', club, userId: off.to_id, byId: off.from_id, tid });
  try { (await client.users.fetch(off.from_id)).send({ embeds: [ui.embed(0x22c55e).setDescription(`✅ <@${off.to_id}> aceitou o convite e entrou no **${club.name}**!`)] }); } catch { /* DM fechada */ }
  const extra = roleStatus === 'ok' ? ' O cargo do time já foi entregue no servidor.' : ' (Não consegui entregar o cargo agora; a staff foi avisada.)';
  if (roleStatus !== 'ok') await teams.sendTo(client, cfg.ch.staff, { embeds: [ui.embed(0xf97316).setDescription(`⚠️ Não consegui dar o cargo do **${club.name}** a <@${off.to_id}>. Confira se o cargo do bot está acima dos cargos dos times e use \`/staff_sync\`.`)] });
  await teams.welcome(client, club, off.to_id, 'player');
  return done(`✅ Você agora joga pelo **${club.name}**!${extra}`);
}

// ------------------------------------------------------------ RELEASE
async function release(i) {
  await i.deferReply({ flags: EPH });
  const me = await requireFO(i); if (!me) return;
  if (!cfg.releaseDays.includes(brtWeekday())) return i.editReply(ui.fail('O `/release` só funciona aos **sábados e domingos** (horário de Brasília). Durante a semana, quem quiser sair do time precisa usar `/demand`.'));
  const target = i.options.getUser('jogador');
  const motivo = i.options.getString('motivo');
  const tm = await db.memberByUser(target.id);
  if (!tm || tm.club_id !== me.club_id) return i.editReply(ui.fail('Essa pessoa não está no seu time.'));
  if (tm.role === 'fo') return i.editReply(ui.fail('O FO não pode se liberar. Para desfazer o time, use `/disband`.'));

  const club = await db.club(me.club_id);
  const tid = await teams.removeMember(await i.client.guilds.fetch(cfg.guildId), tm, i.user.id, 'released');
  await teams.postTransfer(i.client, { kind: 'released', club, userId: target.id, byId: i.user.id, tid, note: motivo });
  try { await target.send({ embeds: [ui.embed(0xef4444).setDescription(`🚪 Você foi liberado do **${club.name}**.${motivo ? `\nMotivo: ${motivo}` : ''}`)] }); } catch { /* DM fechada */ }
  return i.editReply(ui.good(`<@${target.id}> foi liberado do **${club.name}** e a saída foi postada no canal de release.`));
}

// ------------------------------------------------------------ DEMAND
async function demandStatus(uid) {
  const list = await db.demandsSince(uid, new Date(cfg.seasonStartMs).toISOString());
  const used = list.length;
  const last = list[0] ? Date.parse(list[0].created_at) : null;
  const nextAt = last ? last + cfg.demandIntervalDays * DAY : null;
  const left = Math.max(0, cfg.demandsPerSeason - used);
  const canUse = left > 0 && (!nextAt || Date.now() >= nextAt);
  return { used, left, nextAt, canUse };
}

async function demand(i) {
  await i.deferReply({ flags: EPH });
  const me = await db.memberByUser(i.user.id);
  if (!me) return i.editReply(ui.fail('Você não está em nenhum time.'));
  if (me.role === 'fo') return i.editReply(ui.fail('O FO não usa `/demand`. Para desfazer o time, use `/disband`; para passar a franquia, fale com a staff.'));
  const st = await demandStatus(i.user.id);
  if (st.left === 0) return i.editReply(ui.fail(`Você já usou os **${cfg.demandsPerSeason} demands** desta temporada.`));
  if (!st.canUse) return i.editReply(ui.fail(`Você só pode usar o demand de novo ${ts(st.nextAt, 'R')} (${ts(st.nextAt, 'f')}).`));

  const club = await db.club(me.club_id);
  const tid = await teams.removeMember(await i.client.guilds.fetch(cfg.guildId), me, i.user.id, 'demand');
  await db.insertDemand(i.user.id, club.id);
  await teams.postTransfer(i.client, { kind: 'demand', club, userId: i.user.id, byId: i.user.id, tid });
  return i.editReply(ui.good(`Você saiu do **${club.name}**. Demands restantes na temporada: **${st.left - 1}/${cfg.demandsPerSeason}**.`));
}

async function checkDemands(i) {
  await i.deferReply({ flags: EPH });
  const st = await demandStatus(i.user.id);
  const e = ui.embed().setTitle('📤 Seu demand')
    .addFields(
      { name: 'Usos na temporada', value: `${st.used}/${cfg.demandsPerSeason}`, inline: true },
      { name: 'Disponíveis', value: `${st.left}`, inline: true },
      { name: 'Próximo uso', value: st.left === 0 ? 'Sem usos restantes' : st.canUse ? '✅ Agora' : `${ts(st.nextAt, 'R')} (${ts(st.nextAt, 'f')})`, inline: true },
    )
    .setDescription(`Cada jogador tem **${cfg.demandsPerSeason} demands por temporada**, com intervalo de **${cfg.demandIntervalDays} dias** entre eles.`);
  return i.editReply({ embeds: [e] });
}

// ------------------------------------------------------------ PROMOTE / DEMOTE
async function promote(i) {
  await i.deferReply({ flags: EPH });
  const me = await requireFO(i); if (!me) return;
  const target = i.options.getUser('jogador');
  const tm = await db.memberByUser(target.id);
  if (!tm || tm.club_id !== me.club_id) return i.editReply(ui.fail('Essa pessoa não está no seu time.'));
  if (tm.role === 'fo') return i.editReply(ui.fail('Essa pessoa é o FO.'));
  if (tm.role === 'vice') return i.editReply(ui.fail('Essa pessoa já é o Vice.'));
  const vices = (await db.members(me.club_id)).filter((m) => m.role === 'vice');
  if (vices.length >= cfg.maxVice) return i.editReply(ui.fail(`Seu time já tem **${cfg.maxVice} Vices**. Use \`/demote\` em um deles antes.`));
  await db.setMemberRole(target.id, 'vice');
  await teams.syncClub(me.club_id);
  await teams.refreshRoles(await i.client.guilds.fetch(cfg.guildId), target.id);
  return i.editReply(ui.good(`<@${target.id}> agora é **Vice** do time (${vices.length + 1}/${cfg.maxVice}) e recebeu o cargo de Vice.`));
}

async function demote(i) {
  await i.deferReply({ flags: EPH });
  const me = await requireFO(i); if (!me) return;
  const target = i.options.getUser('jogador');
  const tm = await db.memberByUser(target.id);
  if (!tm || tm.club_id !== me.club_id || tm.role !== 'vice') return i.editReply(ui.fail('Essa pessoa não é o Vice do seu time.'));
  await db.setMemberRole(target.id, 'player');
  await teams.syncClub(me.club_id);
  await teams.refreshRoles(await i.client.guilds.fetch(cfg.guildId), target.id);
  return i.editReply(ui.good(`<@${target.id}> voltou a ser jogador e o cargo de Vice foi retirado.`));
}

// ------------------------------------------------------------ DISBAND
async function disband(i) {
  await i.deferReply({ flags: EPH });
  const me = await requireFO(i); if (!me) return;
  const club = await db.club(me.club_id);
  const e = ui.embed(0xef4444).setTitle('💥 Desfazer o time?')
    .setDescription(`Você vai desfazer o **${club.name}**.`)
    .addFields(
      { name: 'O que acontece', value: 'Todos os integrantes saem do time e perdem o cargo. A staff é avisada.' },
      { name: 'Punição', value: `O FO fica **${cfg.disbandSuspensionDays} dias suspenso** (não pode entrar em times nem ser FO).` },
    );
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`disband:y:${i.user.id}`).setLabel('Confirmar disband').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(`disband:n:${i.user.id}`).setLabel('Cancelar').setStyle(ButtonStyle.Secondary),
  );
  return i.editReply({ embeds: [e], components: [row] });
}

async function disbandButton(i, answer, ownerId) {
  if (i.user.id !== ownerId) return i.reply({ ...ui.fail('Esta confirmação não é sua.'), flags: EPH });
  if (answer === 'n') return i.update({ embeds: [ui.embed(0x6b7280).setDescription('Disband cancelado.')], components: [] });
  const me = await db.memberByUser(ownerId);
  if (!me || me.role !== 'fo') return i.update({ embeds: [ui.embed(0x6b7280).setDescription('Você não é mais FO de um time.')], components: [] });

  const guild = await i.client.guilds.fetch(cfg.guildId);
  const club = await db.club(me.club_id);
  const ms = await db.members(club.id);
  for (const m of ms) await teams.roleToggle(guild, club.id, m.discord_id, false);
  await db.deleteMembersOfClub(club.id);
  await db.updateClub(club.id, { roster: [], fo: null });
  const until = new Date(Date.now() + cfg.disbandSuspensionDays * DAY).toISOString();
  await db.addSuspension(ownerId, until, 'Disband voluntário', ownerId);
  const tid = await db.logTransfer({ kind: 'disband', discord_id: ownerId, name: me.name, club_id: club.id, by_id: ownerId });

  const lg = ui.logo(club, 'logo');
  const e = ui.embed(0x6b7280).setTitle('💥 TEAM DISBANDED')
    .setDescription(`**${club.name}** foi desfeito por <@${ownerId}>.`)
    .addFields(
      { name: '👥 Integrantes liberados', value: ms.map((m) => `<@${m.discord_id}>`).join(', ') || '—' },
      { name: '⛔ FO suspenso até', value: ts(Date.parse(until), 'D'), inline: true },
      { name: '🧾 Registro', value: `#${tid}`, inline: true },
    );
  if (lg.url) e.setThumbnail(lg.url);
  await teams.sendTo(i.client, cfg.ch.release, { embeds: [e], files: ui.files(lg) });
  await teams.sendTo(i.client, cfg.ch.staff, { content: cfg.staffRole ? `<@&${cfg.staffRole}> um time foi desfeito. A vaga da franquia precisa de decisão.` : undefined, embeds: [e], files: ui.files(ui.logo(club, 'logo')) });
  return i.update({ embeds: [ui.embed(0x6b7280).setDescription(`O **${club.name}** foi desfeito.`)], components: [] });
}

// ------------------------------------------------------------ MUTE / UNMUTE na call
async function voiceControl(i, allow) {
  await i.deferReply({ flags: EPH });
  const me = await db.memberByUser(i.user.id);
  if (!me || (me.role !== 'fo' && me.role !== 'vice')) return i.editReply(ui.fail('Só o FO ou o Vice do time podem controlar a voz.'));
  const guild = await i.client.guilds.fetch(cfg.guildId);
  const chId = guild.voiceStates.cache.get(i.user.id)?.channelId;
  if (!chId) return i.editReply(ui.fail('Entre na call da sua partida primeiro.'));
  const vc = await db.vcByChannel(chId);
  if (!vc || vc.club_id !== me.club_id) return i.editReply(ui.fail('Você só pode controlar a call **do seu próprio time**, durante a partida.'));
  const target = i.options.getUser('usuario');
  if (target.id === i.user.id) return i.editReply(ui.fail('Você não pode mudar a própria permissão.'));
  const tm = await db.memberByUser(target.id);
  if (tm && tm.club_id === me.club_id && tm.role === 'fo') return i.editReply(ui.fail('Não dá para silenciar o FO.'));
  const channel = await guild.channels.fetch(chId);
  await channel.permissionOverwrites.edit(target.id, allow
    ? { ViewChannel: true, Connect: true, Speak: true }
    : { Speak: false });
  return i.editReply(ui.good(allow ? `<@${target.id}> agora pode **falar** na call.` : `<@${target.id}> foi **silenciado** na call.`));
}

module.exports = { offer, offerButton, release, demand, checkDemands, demandStatus, promote, demote, disband, disbandButton, voiceControl };
