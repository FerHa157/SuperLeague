const { Client, GatewayIntentBits, Events, MessageFlags, ActivityType } = require('discord.js');
const cfg = require('./config');
const db = require('./db');
const ui = require('./ui');
const general = require('./commands/general');
const fo = require('./commands/fo');
const match = require('./commands/match');
const staff = require('./commands/staff');
const tickets = require('./commands/tickets');
const painel = require('./commands/painel');
const lb = require('./commands/lb');
const extra = require('./commands/extra');
const scheduler = require('./scheduler');

const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates] });

const slash = {
  painel: painel.painel,
  roster: general.roster,
  teamlist: general.teamlist,
  teamstats: general.teamstats,
  tabela: general.tabela,
  jogos: general.jogos,
  perfil: general.perfil,
  transferencias: general.transferencias,
  demand: fo.demand,
  ticket: tickets.open,
  fechar: async (i) => { await i.deferReply({ flags: MessageFlags.Ephemeral }); return tickets.closeTicket(i, false); },
  offer: fo.offer,
  release: fo.release,
  gametime: match.gametime,
  submit_results: match.submitResults,
  ffl: match.ffl,
  lb: lb.lb,
  lbresults: lb.lbresults,
  lbtop: lb.lbtop,
  staff_lbclear: lb.lbclear,
  staff_lb: lb.staffLb,
  rodada: extra.rodada,
  calendario: extra.calendario,
  h2h: extra.h2h,
  mvps: extra.mvps,
  estatisticas: extra.estatisticas,
  proximo: extra.proximo,
  lbstats: extra.lbstats,
  lbjogos: extra.lbjogos,
  promote: fo.promote,
  demote: fo.demote,
  disband: fo.disband,
  staff_setfo: staff.setFO,
  staff_setvice: staff.setVice,
  staff_setrole: staff.setRole,
  staff_sign: staff.sign,
  staff_unsign: staff.unsign,
  staff_suspend: staff.suspend,
  staff_unsuspend: staff.unsuspend,
  staff_gametime: staff.staffGametime,
  staff_submit: staff.staffSubmit,
  staff_clearresult: staff.clearResult,
  staff_demand: staff.staffDemand,
  staff_setup: staff.setup,
  staff_sync: staff.sync,
  staff_ticketpanel: staff.ticketPanel,
};

async function onCommand(i) {
  if (i.commandName === 'check') return fo.checkDemands(i);
  if (i.commandName === 'mute') return fo.voiceControl(i, false);
  if (i.commandName === 'unmute') return fo.voiceControl(i, true);
  const fn = slash[i.commandName];
  if (fn) return fn(i);
}

async function onButton(i) {
  const [kind, a, b] = i.customId.split(':');
  if (kind === 'offer') return fo.offerButton(i, a, b);
  if (kind === 'gt' && a === 'del') return match.gametimeDelete(i, b);
  if (kind === 'ffl') return match.fflButton(i, a, b);
  if (kind === 'lbgt' && a === 'del') return lb.lbgtDelete(i, b);
  if (kind === 'rd') return extra.rodadaButton(i, a);
  if (kind === 'disband') return fo.disbandButton(i, a, b);
  if (kind === 'tk' && a === 'open') return tickets.openMenu(i);
  if (kind === 'tk' && a === 'close') return tickets.closeTicket(i, true);
}

async function onSelect(i) {
  if (i.customId === 'painel:pg') return painel.painelSelect(i);
  if (i.customId === 'tk:kind') return tickets.createFromSelect(i, i.values[0]);
}

async function onAutocomplete(i) {
  const focused = i.options.getFocused(true);
  if (!['time', 'time1', 'time2'].includes(focused.name)) return i.respond([]);
  const q = String(focused.value || '').toLowerCase();
  const rows = (await db.clubsLite()).filter((c) => c.name.toLowerCase().includes(q)).slice(0, 25);
  return i.respond(rows.map((c) => ({ name: `${c.sym || '🏐'} ${c.name}`.slice(0, 100), value: c.id })));
}

client.on(Events.InteractionCreate, async (i) => {
  try {
    if (i.isAutocomplete()) return await onAutocomplete(i);
    if (i.isChatInputCommand()) return await onCommand(i);
    if (i.isButton()) return await onButton(i);
    if (i.isStringSelectMenu()) return await onSelect(i);
  } catch (e) {
    console.error(`Erro em ${i.commandName || i.customId || 'interação'}:`, e);
    if (i.isAutocomplete()) return;
    const msg = ui.fail('Algo deu errado ao executar isso. Tente de novo e, se continuar, avise a staff.');
    try {
      if (i.deferred || i.replied) await i.editReply({ ...msg, components: [] });
      else await i.reply({ ...msg, flags: MessageFlags.Ephemeral });
    } catch { /* ignora */ }
  }
});

client.once(Events.ClientReady, (c) => {
  console.log(`Bot online como ${c.user.tag}`);
  c.user.setPresence({ activities: [{ name: 'a SLL • /painel', type: ActivityType.Watching }], status: 'online' });
  scheduler.start(client);
});

process.on('unhandledRejection', (e) => console.error('Erro não tratado:', e));
client.login(cfg.token);
