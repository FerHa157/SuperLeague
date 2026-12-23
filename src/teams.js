const db = require('./db');
const cfg = require('./config');
const { bar } = require('./util');
const ui = require('./ui');
const roles = require('./roles');

const ORDER = { fo: 0, vice: 1, player: 2 };

/** Reescreve o elenco e o FO na tabela de times (é o que o site mostra). */
async function syncClub(clubId) {
  const ms = await db.members(clubId);
  ms.sort((a, b) => (ORDER[a.role] ?? 3) - (ORDER[b.role] ?? 3) || new Date(a.joined_at) - new Date(b.joined_at));
  const roster = ms.map((m) => m.name + (m.role === 'fo' ? ' (FO)' : m.role === 'vice' ? ' (Vice)' : ''));
  const fo = ms.find((m) => m.role === 'fo');
  await db.updateClub(clubId, { roster, fo: fo ? fo.name : null });
  return ms;
}

/** Compatível com o código antigo: add=true aplica todos os cargos, false tira todos. */
async function roleToggle(guild, clubId, userId, add) {
  if (!add) return roles.strip(guild, userId, clubId);
  const row = await db.memberByUser(userId);
  return row ? roles.apply(guild, row) : 'erro';
}

/** Depois de mudar a função (FO/Vice/jogador) no banco, acerta os cargos do Discord. */
async function refreshRoles(guild, userId) {
  const row = await db.memberByUser(userId);
  return row ? roles.apply(guild, row) : 'erro';
}

async function addMember(guild, clubId, userId, name, role, byId, kind = 'signed') {
  await db.insertMember({ discord_id: userId, club_id: clubId, role, name });
  const roleStatus = await refreshRoles(guild, userId);
  await syncClub(clubId);
  const tid = await db.logTransfer({ kind, discord_id: userId, name, club_id: clubId, by_id: byId });
  return { tid, roleStatus };
}

async function removeMember(guild, member, byId, kind = 'released') {
  await db.deleteMember(member.discord_id);
  const st = await roleToggle(guild, member.club_id, member.discord_id, false);
  if (st !== 'ok') {
    await sendTo(guild.client, cfg.ch.staff, { embeds: [ui.embed(0xf97316).setDescription(`⚠️ Saiu do time, mas não consegui tirar os cargos de <@${member.discord_id}>. Tire manualmente e confira se o cargo do bot está **acima** dos cargos dos times.`)] });
  }
  await syncClub(member.club_id);
  return db.logTransfer({ kind, discord_id: member.discord_id, name: member.name, club_id: member.club_id, by_id: byId });
}

async function sendTo(client, channelId, payload) {
  if (!channelId) return null;
  try {
    const ch = await client.channels.fetch(channelId);
    return await ch.send(payload);
  } catch (e) {
    console.warn(`Não consegui postar no canal ${channelId}:`, e.message);
    return null;
  }
}

const KINDS = {
  signed: { title: '✍️ PLAYER SIGNED', color: 0x22c55e, channel: () => cfg.ch.transfers },
  released: { title: '🚪 PLAYER RELEASED', color: 0xef4444, channel: () => cfg.ch.release },
  demand: { title: '📤 PLAYER RELEASED • DEMAND', color: 0xf97316, channel: () => cfg.ch.release },
};

/** Mensagem de transferência (assinatura, release ou demand). */
async function postTransfer(client, { kind, club, userId, byId, tid, note }) {
  const k = KINDS[kind];
  const ms = await db.members(club.id);
  const fo = ms.find((m) => m.role === 'fo');
  const lg = ui.logo(club, 'logo');
  let user = null;
  try { user = await client.users.fetch(userId); } catch { /* ignora */ }

  const desc =
    kind === 'signed'
      ? `**<@${userId}>** agora joga pelo **${club.name}**! 🏐`
      : kind === 'demand'
        ? `**<@${userId}>** pediu demand e saiu do **${club.name}**.`
        : `**<@${userId}>** foi liberado do **${club.name}**.`;

  const e = ui.embed(k.color)
    .setTitle(k.title)
    .setDescription(desc)
    .addFields(
      { name: '🏷️ Time', value: `${club.sym || ''} **${club.name}**`, inline: true },
      { name: '👑 Franchise Owner', value: fo ? `<@${fo.discord_id}>` : '—', inline: true },
      { name: '👥 Elenco', value: `${bar(ms.length, cfg.maxRoster)} **${ms.length}/${cfg.maxRoster}**`, inline: true },
      { name: kind === 'signed' ? '🖊️ Assinado por' : '🛡️ Responsável', value: byId ? `<@${byId}>` : '—', inline: true },
      { name: '🧾 Transferência', value: `#${tid}`, inline: true },
    );
  if (note) e.addFields({ name: '📝 Motivo', value: String(note).slice(0, 500) });
  if (lg.url) e.setAuthor({ name: club.name, iconURL: lg.url });
  else e.setAuthor({ name: club.name });
  if (user) e.setThumbnail(user.displayAvatarURL({ size: 256 }));
  return sendTo(client, k.channel(), { embeds: [e], files: ui.files(lg) });
}

/** Boas-vindas no canal privado do time (se ele existir). */
async function welcome(client, club, userId, role = 'player') {
  try {
    const guild = await client.guilds.fetch(cfg.guildId);
    const ch = await roles.teamChannel(guild, club, { create: false });
    if (!ch) return;
    const ms = await db.members(club.id);
    const order = { fo: 0, vice: 1, player: 2 };
    ms.sort((a, b) => order[a.role] - order[b.role]);
    const lines = ms.map((m) => `${m.role === 'fo' ? '👑' : m.role === 'vice' ? '⭐' : '🏐'} <@${m.discord_id}>`);
    const e = ui.embed(ui.teamColor(club)).setTitle(`👋 Bem-vindo ao ${club.name}!`)
      .setDescription(`<@${userId}> ${role === 'fo' ? 'assumiu como **Franchise Owner**' : role === 'vice' ? 'é o novo **Vice**' : 'entrou no elenco'}.`)
      .addFields({ name: `👥 Elenco ${bar(ms.length, cfg.maxRoster)} ${ms.length}/${cfg.maxRoster}`, value: lines.join('\n') })
      .addFields({ name: 'Dicas', value: 'Use `/painel` para ver os comandos e `/jogos` para ver os próximos jogos. O FO marca as partidas com `/gametime`.' });
    await ch.send({ content: `<@${userId}>`, embeds: [e] });
  } catch (e) {
    console.warn('Não consegui postar as boas-vindas:', e.message);
  }
}

module.exports = { refreshRoles, welcome, syncClub, roleToggle, addMember, removeMember, sendTo, postTransfer };
