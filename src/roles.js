const { ChannelType, PermissionFlagsBits: P } = require('discord.js');
const db = require('./db');
const cfg = require('./config');
const { hueColor, slug } = require('./util');

const FO_ROLE = { key: 'role_fo', name: 'Franchise Owner (FO)', color: 0xfacc15 };
const VICE_ROLE = { key: 'role_vice', name: 'Vice FO', color: 0xf59e0b };

async function fetchRole(guild, id) {
  if (!id) return null;
  return guild.roles.cache.get(id) || (await guild.roles.fetch(id).catch(() => null));
}

/** Cargo do time: usa o vinculado; senão acha um com o mesmo nome; senão cria. */
async function ensureClubRole(guild, club) {
  const mapped = await fetchRole(guild, await db.clubRoleId(club.id));
  if (mapped) return mapped;
  await guild.roles.fetch();
  let role = guild.roles.cache.find((r) => r.name === club.name && !r.managed);
  if (!role) {
    role = await guild.roles.create({ name: club.name, color: hueColor(club.hue), mentionable: true, reason: 'SLL: cargo do time' });
  }
  await db.setClubRole(club.id, role.id);
  return role;
}

/** Cargos únicos (Franchise Owner e Vice): guardados no banco, criados se faltarem. */
async function ensureSingleton(guild, def) {
  const saved = await fetchRole(guild, await db.getSetting(def.key));
  if (saved) return saved;
  await guild.roles.fetch();
  let role = guild.roles.cache.find((r) => r.name === def.name && !r.managed);
  if (!role) role = await guild.roles.create({ name: def.name, color: def.color, mentionable: true, hoist: true, reason: 'SLL: cargo de liderança' });
  await db.setSetting(def.key, role.id);
  return role;
}

/** Deixa os cargos do Discord iguais ao que está no banco para essa pessoa. */
async function apply(guild, row) {
  try {
    const club = await db.club(row.club_id);
    const team = await ensureClubRole(guild, club);
    const fo = await ensureSingleton(guild, FO_ROLE);
    const vice = await ensureSingleton(guild, VICE_ROLE);
    const m = await guild.members.fetch(row.discord_id);
    const want = new Set([team.id]);
    if (row.role === 'fo') want.add(fo.id);
    if (row.role === 'vice') want.add(vice.id);
    const add = [...want].filter((id) => !m.roles.cache.has(id));
    const remove = [fo.id, vice.id].filter((id) => !want.has(id) && m.roles.cache.has(id));
    if (add.length) await m.roles.add(add, 'SLL bot');
    if (remove.length) await m.roles.remove(remove, 'SLL bot');
    return 'ok';
  } catch (e) {
    console.warn(`Não consegui ajustar os cargos de ${row.discord_id}:`, e.message);
    return 'erro';
  }
}

/** Tira o cargo do time, de FO e de Vice. Também tira cargos de time "soltos" (mesmo nome do time ou de outro time). */
async function strip(guild, userId, clubId) {
  try {
    const m = await guild.members.fetch(userId);
    const clubs = await db.allClubsFull();
    const ids = new Set([await db.clubRoleId(clubId), await db.getSetting(FO_ROLE.key), await db.getSetting(VICE_ROLE.key)].filter(Boolean));
    for (const r of await db.allClubRoles()) ids.add(r.role_id);
    const names = new Set(clubs.map((c) => c.name.trim().toLowerCase()));
    for (const r of m.roles.cache.values()) {
      if (!r.managed && r.id !== guild.id && names.has(r.name.trim().toLowerCase())) ids.add(r.id);
    }
    const has = [...ids].filter((id) => m.roles.cache.has(id));
    if (has.length) await m.roles.remove(has, 'SLL bot');
    return 'ok';
  } catch (e) {
    console.warn(`Não consegui tirar os cargos de ${userId}:`, e.message);
    return 'erro';
  }
}

/** Canal privado do time (dentro da categoria "TIMES SLL"). create=false só procura. */
async function teamChannel(guild, club, { create = false } = {}) {
  const key = `chan:${club.id}`;
  const id = await db.getSetting(key);
  if (id) {
    const ch = await guild.channels.fetch(id).catch(() => null);
    if (ch) return ch;
  }
  if (!create) return null;
  let catId = await db.getSetting('cat_teams');
  let cat = catId ? await guild.channels.fetch(catId).catch(() => null) : null;
  if (!cat) {
    cat = await guild.channels.create({
      name: '🏐 TIMES SLL', type: ChannelType.GuildCategory,
      permissionOverwrites: [{ id: guild.id, deny: [P.ViewChannel] }, { id: guild.client.user.id, allow: [P.ViewChannel, P.ManageChannels, P.SendMessages] }],
    });
    await db.setSetting('cat_teams', cat.id);
  }
  const role = await ensureClubRole(guild, club);
  const allow = [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.AttachFiles, P.EmbedLinks];
  const overwrites = [
    { id: guild.id, deny: [P.ViewChannel] },
    { id: role.id, allow },
    { id: guild.client.user.id, allow: [...allow, P.ManageChannels] },
  ];
  if (cfg.staffRole) overwrites.push({ id: cfg.staffRole, allow: [...allow, P.ManageMessages] });
  const ch = await guild.channels.create({
    name: `${slug(club.name)}-time`.slice(0, 90), type: ChannelType.GuildText, parent: cat.id,
    topic: `Canal privado do ${club.name} • SLL`, permissionOverwrites: overwrites,
  });
  await db.setSetting(key, ch.id);
  return ch;
}

module.exports = { ensureClubRole, ensureSingleton, apply, strip, teamChannel, FO_ROLE, VICE_ROLE };
