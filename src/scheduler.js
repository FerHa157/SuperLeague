const { ChannelType, PermissionFlagsBits: P } = require('discord.js');
const db = require('./db');
const cfg = require('./config');
const ui = require('./ui');
const teams = require('./teams');
const { ts } = require('./util');
const roles = require('./roles');

async function createCall(guild, club, members, roleId, parent) {
  const speak = [P.ViewChannel, P.Connect, P.Speak];
  const overwrites = [
    { id: guild.id, allow: [P.ViewChannel, P.Connect], deny: [P.Speak] },
    { id: guild.client.user.id, allow: [P.ViewChannel, P.Connect, P.Speak, P.ManageChannels, P.MuteMembers, P.MoveMembers, P.ManageRoles] },
  ];
  if (cfg.staffRole) overwrites.push({ id: cfg.staffRole, allow: speak });
  if (roleId) overwrites.push({ id: roleId, allow: speak });
  for (const m of members) overwrites.push({ id: m.discord_id, allow: speak });
  return guild.channels.create({
    name: `🏐 ${club.name}`.slice(0, 100),
    type: ChannelType.GuildVoice,
    parent: parent || null,
    permissionOverwrites: overwrites,
  });
}

/** Categoria das calls LB: usa LB_CATEGORY_ID ou cria "🏆 LB RANKINGS" uma vez. */
async function lbParent(guild) {
  try {
    if (cfg.lbCategory) return cfg.lbCategory;
    const saved = await db.getSetting('cat_lb');
    if (saved && (await guild.channels.fetch(saved).catch(() => null))) return saved;
    const cat = await guild.channels.create({ name: '🏆 LB RANKINGS', type: ChannelType.GuildCategory });
    await db.setSetting('cat_lb', cat.id);
    return cat.id;
  } catch (e) { console.warn('Categoria LB indisponível:', e.message); return null; }
}

async function announceStart(client, gt, match) {
  if (!(await db.claimGametime(gt.match_id))) return; // outro ciclo já pegou
  const guild = await client.guilds.fetch(cfg.guildId);
  const home = await db.club(match.home), away = await db.club(match.away);
  const parent = match.lb ? await lbParent(guild) : cfg.vcCategory;
  const rows = [];
  const links = [];
  const pings = [];
  for (const club of [home, away]) {
    const ms = await db.members(club.id);
    const roleId = await db.clubRoleId(club.id);
    if (roleId) pings.push(`<@&${roleId}>`);
    try {
      const ch = await createCall(guild, club, ms, roleId, parent);
      rows.push({ match_id: match.id, club_id: club.id, channel_id: ch.id });
      links.push(`🔊 **${club.name}** → <#${ch.id}>`);
      try {
        const tc = await roles.teamChannel(guild, club, { create: false });
        if (tc) await tc.send({ content: roleId ? `<@&${roleId}>` : undefined, embeds: [ui.embed(0x22c55e).setTitle('🔔 Sua partida vai começar!').setDescription(`A call do time já está aberta: <#${ch.id}>\nBoa sorte! 🏐`)] });
      } catch { /* sem canal do time */ }
    } catch (e) {
      console.warn(`Não consegui criar a call de ${club.name}:`, e.message);
      links.push(`⚠️ **${club.name}** → não consegui criar a call (confira as permissões do bot)`);
    }
  }
  if (rows.length) await db.insertVcs(rows);
  const at = Date.parse(gt.at);
  const lh = ui.logo(home, 'home'), la = ui.logo(away, 'away');
  const e = ui.embed(0x22c55e).setTitle(match.lb ? '🔔 LB MATCH STARTING SOON!' : '🔔 MATCH STARTING SOON!')
    .setDescription(`## ${home.name}  🆚  ${away.name}`)
    .addFields(
      { name: '⏰ Começa', value: `${ts(at, 'R')} • ${ts(at, 'f')}`, inline: true },
      { name: match.lb ? '🏐 Tipo' : '🏟️ Rodada', value: match.lb ? 'LB (não vale para a liga)' : `${match.round}`, inline: true },
      { name: '🎧 Match VCs', value: links.join('\n') },
      { name: 'Como funciona', value: 'Todos podem entrar e ouvir. Só quem tem o cargo do time fala. O FO libera ou silencia alguém com `/unmute vc` e `/mute vc`.' + (match.lb ? '' : '\nCada time precisa de **no mínimo 6 pessoas na call**. A tolerância é de **10 minutos** para entrar nas calls.') },
    );
  if (lh.url) e.setAuthor({ name: home.name, iconURL: lh.url });
  if (la.url) e.setThumbnail(la.url);
  await teams.sendTo(client, match.lb ? cfg.lb.announcements : cfg.ch.announcements, { content: pings.join(' ') || undefined, embeds: [e], files: ui.files(lh, la) });
}

async function cleanupOld(client) {
  const rows = await db.oldVcs(new Date(Date.now() - cfg.vcLifetimeMs).toISOString());
  if (!rows.length) return;
  const guild = await client.guilds.fetch(cfg.guildId);
  for (const r of rows) {
    try { const ch = await guild.channels.fetch(r.channel_id); await ch.delete('Call da partida expirou'); } catch { /* já apagado */ }
    await db.deleteVcRow(r.id);
  }
}

let busy = false;
async function tick(client) {
  if (busy) return;
  busy = true;
  try {
    const due = await db.gametimesDue(new Date(Date.now() + cfg.startSoonMs).toISOString());
    for (const gt of due) {
      if (gt.match_id.startsWith('lb:')) {
        const lbm = await db.lbMatch(Number(gt.match_id.slice(3)));
        if (!lbm || lbm.status === 'finalizada') { await db.claimGametime(gt.match_id); continue; }
        await announceStart(client, gt, { ...lbm, id: gt.match_id, lb: true });
        continue;
      }
      const match = await db.match(gt.match_id);
      if (!match || match.status === 'finalizada') { await db.claimGametime(gt.match_id); continue; }
      await announceStart(client, gt, match);
    }
    await cleanupOld(client);
  } catch (e) {
    console.error('Erro no agendador:', e.message);
  } finally {
    busy = false;
  }
}

function start(client) {
  tick(client);
  setInterval(() => tick(client), 30e3);
}

module.exports = { start, tick };
