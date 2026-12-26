const { createClient } = require('@supabase/supabase-js');
const cfg = require('./config');

const sb = createClient(cfg.supabaseUrl, cfg.supabaseKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const un = (r) => {
  if (r.error) throw new Error(`[banco] ${r.error.message}`);
  return r.data;
};

// ---------- times ----------
let lite = { at: 0, rows: [] };
async function clubsLite(force = false) {
  if (!force && Date.now() - lite.at < 20000) return lite.rows;
  const rows = un(await sb.from('clubs').select('id,name,sym,hue,fo,pos').order('pos'));
  lite = { at: Date.now(), rows };
  return rows;
}
const club = async (id) => un(await sb.from('clubs').select('*').eq('id', id).maybeSingle());
async function resolveClub(input) {
  const v = String(input || '').trim();
  if (!v) return null;
  const rows = await clubsLite();
  const byId = rows.find((c) => c.id === v);
  if (byId) return club(byId.id);
  const low = v.toLowerCase();
  const exact = rows.find((c) => c.name.toLowerCase() === low);
  if (exact) return club(exact.id);
  const part = rows.filter((c) => c.name.toLowerCase().includes(low));
  return part.length === 1 ? club(part[0].id) : null;
}
const updateClub = async (id, patch) => { un(await sb.from('clubs').update(patch).eq('id', id)); lite.at = 0; };

// ---------- integrantes ----------
const members = async (clubId) => un(await sb.from('team_members').select('*').eq('club_id', clubId));
const memberByUser = async (uid) => un(await sb.from('team_members').select('*').eq('discord_id', uid).maybeSingle());
const insertMember = async (row) => un(await sb.from('team_members').upsert(row, { onConflict: 'discord_id' }));
const deleteMember = async (uid) => un(await sb.from('team_members').delete().eq('discord_id', uid));
const setMemberRole = async (uid, role) => un(await sb.from('team_members').update({ role }).eq('discord_id', uid));
const deleteMembersOfClub = async (clubId) => un(await sb.from('team_members').delete().eq('club_id', clubId));

async function clubRoleId(clubId) {
  const r = un(await sb.from('club_roles').select('role_id').eq('club_id', clubId).maybeSingle());
  return r ? r.role_id : null;
}
const setClubRole = async (clubId, roleId) =>
  un(await sb.from('club_roles').upsert({ club_id: clubId, role_id: roleId }, { onConflict: 'club_id' }));

// ---------- classificação e partidas ----------
const standings = async () => un(await sb.from('standings').select('*'));
const match = async (id) => un(await sb.from('matches').select('*').eq('id', id).maybeSingle());
const updateMatch = async (id, patch) => un(await sb.from('matches').update(patch).eq('id', id));
async function matchesBetween(a, b) {
  return un(
    await sb.from('matches').select('*')
      .or(`and(home.eq.${a},away.eq.${b}),and(home.eq.${b},away.eq.${a})`)
      .order('round'),
  );
}
const finishedMatchesOf = async (clubId) =>
  un(await sb.from('matches').select('*').eq('status', 'finalizada').or(`home.eq.${clubId},away.eq.${clubId}`).order('round'));
const nextMatchOf = async (clubId) => {
  const r = un(
    await sb.from('matches').select('*').neq('status', 'finalizada')
      .or(`home.eq.${clubId},away.eq.${clubId}`).order('round').limit(1),
  );
  return r[0] || null;
};

// ---------- gametimes ----------
const upsertGametime = async (matchId, atIso, setBy) =>
  un(await sb.from('gametimes').upsert({ match_id: matchId, at: atIso, set_by: setBy, announced: false }, { onConflict: 'match_id' }));
const gametime = async (matchId) => un(await sb.from('gametimes').select('*').eq('match_id', matchId).maybeSingle());
const deleteGametime = async (matchId) => un(await sb.from('gametimes').delete().eq('match_id', matchId));
async function gametimesDue(isoSoon) {
  return un(
    await sb.from('gametimes').select('*').eq('announced', false)
      .lte('at', isoSoon).gte('at', new Date(Date.now() - cfg.vcLifetimeMs).toISOString()),
  );
}
async function claimGametime(matchId) {
  const r = un(await sb.from('gametimes').update({ announced: true }).eq('match_id', matchId).eq('announced', false).select());
  return r.length > 0;
}
async function upcomingGames(limit = 50) {
  const gts = un(
    await sb.from('gametimes').select('*')
      .gte('at', new Date(Date.now() - 2 * 3600e3).toISOString()).order('at').limit(limit),
  );
  if (!gts.length) return [];
  const ms = un(await sb.from('matches').select('*').in('id', gts.map((g) => g.match_id)));
  const byId = new Map(ms.map((m) => [m.id, m]));
  return gts.map((g) => ({ gt: g, match: byId.get(g.match_id) })).filter((x) => x.match && x.match.status !== 'finalizada');
}

// ---------- calls ----------
const insertVcs = async (rows) => un(await sb.from('match_vcs').insert(rows));
const vcsByMatch = async (matchId) => un(await sb.from('match_vcs').select('*').eq('match_id', matchId));
const vcByChannel = async (channelId) => un(await sb.from('match_vcs').select('*').eq('channel_id', channelId).maybeSingle());
const deleteVcsByMatch = async (matchId) => un(await sb.from('match_vcs').delete().eq('match_id', matchId));
const oldVcs = async (isoBefore) => un(await sb.from('match_vcs').select('*').lt('created_at', isoBefore));
const deleteVcRow = async (id) => un(await sb.from('match_vcs').delete().eq('id', id));

// ---------- convites ----------
async function createOffer(clubId, fromId, toId) {
  const r = un(await sb.from('offers').insert({ club_id: clubId, from_id: fromId, to_id: toId }).select('id').single());
  return r.id;
}
const offer = async (id) => un(await sb.from('offers').select('*').eq('id', id).maybeSingle());
const setOfferStatus = async (id, status) => un(await sb.from('offers').update({ status }).eq('id', id));
async function pendingOffer(clubId, toId) {
  const since = new Date(Date.now() - 24 * 3600e3).toISOString();
  const r = un(await sb.from('offers').select('id').eq('club_id', clubId).eq('to_id', toId).eq('status', 'pending').gte('created_at', since).limit(1));
  return r[0] || null;
}

// ---------- demand ----------
const demandsSince = async (uid, sinceIso) =>
  un(await sb.from('demands').select('*').eq('discord_id', uid).gte('created_at', sinceIso).order('created_at', { ascending: false }));
const insertDemand = async (uid, clubId) => un(await sb.from('demands').insert({ discord_id: uid, club_id: clubId }));
const deleteDemands = async (uid) => un(await sb.from('demands').delete().eq('discord_id', uid));

// ---------- FFL ----------
async function createForfeit(row) {
  return un(await sb.from('forfeits').insert(row).select('id').single()).id;
}
const forfeit = async (id) => un(await sb.from('forfeits').select('*').eq('id', id).maybeSingle());
const pendingForfeit = async (matchId) =>
  un(await sb.from('forfeits').select('id').eq('match_id', matchId).eq('status', 'pending').limit(1)).at?.(0) || null;
const setForfeitStatus = async (id, status) => un(await sb.from('forfeits').update({ status }).eq('id', id));
async function confirmedForfeitsSince(clubId, sinceIso) {
  const r = un(await sb.from('forfeits').select('id').eq('faulting_club', clubId).eq('status', 'confirmed').gte('created_at', sinceIso));
  return r.length;
}

// ---------- MVPs ----------
const upsertMvps = async (matchId, o, off, def) =>
  un(await sb.from('match_mvps').upsert({ match_id: matchId, overall: o || null, offensive: off || null, defensive: def || null }, { onConflict: 'match_id' }));
const deleteMvps = async (matchId) => un(await sb.from('match_mvps').delete().eq('match_id', matchId));

// ---------- transferências ----------
async function logTransfer(row) {
  return un(await sb.from('transfers').insert(row).select('id').single()).id;
}

// ---------- configurações do bot ----------
async function getSetting(key) {
  const r = un(await sb.from('bot_settings').select('value').eq('key', key).maybeSingle());
  return r ? r.value : null;
}
const setSetting = async (key, value) =>
  un(await sb.from('bot_settings').upsert({ key, value: String(value), updated_at: new Date().toISOString() }, { onConflict: 'key' }));

// ---------- histórico de transferências / perfil ----------
async function recentTransfers(clubId, limit = 10) {
  let q = sb.from('transfers').select('*').order('created_at', { ascending: false }).limit(limit);
  if (clubId) q = q.eq('club_id', clubId);
  return un(await q);
}
const transfersOfUser = async (uid, limit = 5) =>
  un(await sb.from('transfers').select('*').eq('discord_id', uid).order('created_at', { ascending: false }).limit(limit));
async function mvpCounts(uid) {
  const rows = un(await sb.from('match_mvps').select('overall,offensive,defensive').or(`overall.eq.${uid},offensive.eq.${uid},defensive.eq.${uid}`));
  return {
    overall: rows.filter((r) => r.overall === uid).length,
    offensive: rows.filter((r) => r.offensive === uid).length,
    defensive: rows.filter((r) => r.defensive === uid).length,
  };
}
const allMembers = async () => un(await sb.from('team_members').select('*'));
const allClubsFull = async () => un(await sb.from('clubs').select('id,name,sym,hue,pos').order('pos'));

// ---------- LB (leaderboard) ----------
const lbMatch = async (id) => un(await sb.from('lb_matches').select('*').eq('id', id).maybeSingle());
const createLbMatch = async (home, away, by) =>
  un(await sb.from('lb_matches').insert({ home, away, scheduled_by: by }).select('*').single());
async function pendingLbBetween(a, b) {
  const r = un(await sb.from('lb_matches').select('*').eq('status', 'agendada')
    .or(`and(home.eq.${a},away.eq.${b}),and(home.eq.${b},away.eq.${a})`).order('id', { ascending: false }).limit(1));
  return r[0] || null;
}
async function lastFinishedLbBetween(a, b) {
  const r = un(await sb.from('lb_matches').select('*').eq('status', 'finalizada')
    .or(`and(home.eq.${a},away.eq.${b}),and(home.eq.${b},away.eq.${a})`).order('id', { ascending: false }).limit(1));
  return r[0] || null;
}
/** Só grava o resultado se a partida ainda estiver agendada (evita envio duplicado). */
async function finishLbMatch(id, patch) {
  const r = un(await sb.from('lb_matches').update({ ...patch, status: 'finalizada', played_at: new Date().toISOString() })
    .eq('id', id).eq('status', 'agendada').select('id'));
  return r.length > 0;
}
const deleteLbMatch = async (id) => un(await sb.from('lb_matches').delete().eq('id', id));
const finishedLb = async () => un(await sb.from('lb_matches').select('*').eq('status', 'finalizada'));
const allClubRoles = async () => un(await sb.from('club_roles').select('club_id,role_id'));

// ---------- consultas extras ----------
const allMatches = async () => un(await sb.from('matches').select('*').order('round'));
const matchesOfRound = async (n) => un(await sb.from('matches').select('*').eq('round', n).order('id'));
async function currentRound() {
  const r = un(await sb.from('matches').select('round').neq('status', 'finalizada').order('round').limit(1));
  return r[0] ? r[0].round : 38;
}
const gametimesOf = async (ids) => (ids.length ? un(await sb.from('gametimes').select('*').in('match_id', ids)) : []);
const allMvps = async () => un(await sb.from('match_mvps').select('overall,offensive,defensive'));
const pendingLb = async () => un(await sb.from('lb_matches').select('*').eq('status', 'agendada').order('id'));
const recentLb = async (limit = 50) => un(await sb.from('lb_matches').select('*').eq('status', 'finalizada').order('id', { ascending: false }).limit(limit));

// ---------- suspensões ----------
async function activeSuspension(uid) {
  const r = un(
    await sb.from('suspensions').select('*').eq('discord_id', uid).eq('lifted', false)
      .gt('until', new Date().toISOString()).order('until', { ascending: false }).limit(1),
  );
  return r[0] || null;
}
const addSuspension = async (uid, untilIso, reason, setBy) =>
  un(await sb.from('suspensions').insert({ discord_id: uid, until: untilIso, reason, set_by: setBy }));
const liftSuspensions = async (uid) =>
  un(await sb.from('suspensions').update({ lifted: true }).eq('discord_id', uid).eq('lifted', false).select()).length;

// ---------- tickets ----------
const createTicket = async (channelId, userId, kind) => un(await sb.from('tickets').insert({ channel_id: channelId, user_id: userId, kind }));
const openTicketByUser = async (uid) => un(await sb.from('tickets').select('*').eq('user_id', uid).eq('status', 'open').limit(1)).at?.(0) || null;
const ticketByChannel = async (ch) => un(await sb.from('tickets').select('*').eq('channel_id', ch).maybeSingle());
const closeTicket = async (ch, by) =>
  un(await sb.from('tickets').update({ status: 'closed', closed_at: new Date().toISOString(), closed_by: by }).eq('channel_id', ch));

module.exports = {
  clubsLite, club, resolveClub, updateClub,
  members, memberByUser, insertMember, deleteMember, setMemberRole, deleteMembersOfClub, clubRoleId, setClubRole,
  standings, match, updateMatch, matchesBetween, finishedMatchesOf, nextMatchOf,
  upsertGametime, gametime, deleteGametime, gametimesDue, claimGametime, upcomingGames,
  insertVcs, vcsByMatch, vcByChannel, deleteVcsByMatch, oldVcs, deleteVcRow,
  createOffer, offer, setOfferStatus, pendingOffer,
  demandsSince, insertDemand, deleteDemands,
  createForfeit, forfeit, pendingForfeit, setForfeitStatus, confirmedForfeitsSince,
  upsertMvps, deleteMvps, logTransfer,
  getSetting, setSetting, recentTransfers, transfersOfUser, mvpCounts, allMembers, allClubsFull,
  allMatches, matchesOfRound, currentRound, gametimesOf, allMvps, pendingLb, recentLb,
  lbMatch, createLbMatch, pendingLbBetween, lastFinishedLbBetween, finishLbMatch, deleteLbMatch, finishedLb, allClubRoles,
  activeSuspension, addSuspension, liftSuspensions,
  createTicket, openTicketByUser, ticketByChannel, closeTicket,
};
