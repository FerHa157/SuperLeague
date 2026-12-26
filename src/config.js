require('dotenv').config();

const required = ['DISCORD_TOKEN', 'CLIENT_ID', 'GUILD_ID', 'SUPABASE_URL', 'SUPABASE_SERVICE_KEY'];
const missing = required.filter((k) => !(process.env[k] || '').trim());
if (missing.length) {
  console.error('❌ Faltam estas linhas no arquivo .env: ' + missing.join(', '));
  process.exit(1);
}

const env = (k, d = '') => (process.env[k] || d).trim();
const seasonStartStr = env('SEASON_START', '2026-12-20');
const seasonStartMs = Date.parse(`${seasonStartStr}T00:00:00-03:00`);

module.exports = {
  token: env('DISCORD_TOKEN'),
  clientId: env('CLIENT_ID'),
  guildId: env('GUILD_ID'),
  staffRole: env('STAFF_ROLE_ID'),
  ch: {
    gametimes: env('CH_GAMETIMES'),
    announcements: env('CH_ANNOUNCEMENTS'),
    results: env('CH_RESULTS'),
    transfers: env('CH_TRANSFERS'),
    release: env('CH_RELEASE'),
    staff: env('CH_STAFF'),
  },
  lb: {
    gametimes: env('CH_LB_GAMETIMES') || env('CH_GAMETIMES'),
    results: env('CH_LB_RESULTS') || env('CH_RESULTS'),
    // o aviso "LB starting soon" NUNCA vai para o Game-Announcements da liga
    announcements: env('CH_LB_ANNOUNCEMENTS') || env('CH_LB_GAMETIMES') || env('CH_GAMETIMES'),
  },
  lbCategory: env('LB_CATEGORY_ID'),
  vcCategory: env('VC_CATEGORY_ID'),
  ticketCategory: env('TICKET_CATEGORY_ID'),
  supabaseUrl: env('SUPABASE_URL'),
  supabaseKey: env('SUPABASE_SERVICE_KEY'),
  seasonStartMs: Number.isNaN(seasonStartMs) ? Date.parse('2026-12-20T00:00:00-03:00') : seasonStartMs,
  maxRoster: 15,
  minPlayers: 6,
  maxVice: 2,
  fflToleranceMs: 10 * 60e3,
  releaseDays: [0, 6], // /release só no domingo (0) e sábado (6), horário de Brasília
  demandsPerSeason: 2,
  demandIntervalDays: 15,
  disbandSuspensionDays: 30,
  vcLifetimeMs: 3 * 3600e3,
  startSoonMs: 5 * 60e3,
};
