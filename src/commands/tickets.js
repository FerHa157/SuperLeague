const { ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ChannelType, PermissionFlagsBits } = require('discord.js');
const db = require('../db');
const cfg = require('../config');
const ui = require('../ui');
const teams = require('../teams');
const { EPH } = ui;
const { slug, sleep } = require('../util');

const KINDS = {
  inscricao: { label: 'Inscrição de time', emoji: '📝', text: 'Envie **aqui**:\n• Nome do time\n• Logo (imagem)\n• Franchise Owner (FO)\n• Jogadores (mínimo 6, máximo 15, marque com @)' },
  logo: { label: 'Logo / dados do time', emoji: '🎨', text: 'Envie a **nova logo** (imagem) e diga o nome do seu time. A staff faz a troca no painel do site.' },
  ffl: { label: 'Solicitar FFL (provas)', emoji: '⚠️', text: 'Envie as **provas** (prints ou vídeo) de que o time adversário **não tem 6 pessoas na call** depois da tolerância de **10 minutos**. Informe o time e a rodada. Com o ticket aberto, o FO usa `/ffl` e a staff decide.' },
  suporte: { label: 'Suporte / denúncia', emoji: '🛠️', text: 'Explique o que aconteceu com o máximo de detalhes. Se for denúncia, envie prints ou vídeo.' },
  outros: { label: 'Outros assuntos', emoji: '❓', text: 'Conte o que você precisa e a staff responde por aqui.' },
};

async function openMenu(i) {
  const exists = await db.openTicketByUser(i.user.id);
  const menu = new StringSelectMenuBuilder().setCustomId('tk:kind').setPlaceholder('Qual é o assunto?')
    .addOptions(Object.entries(KINDS).map(([value, k]) => ({ label: k.label, value, emoji: k.emoji })));
  const payload = { embeds: [ui.embed().setTitle('🎫 Abrir ticket').setDescription(exists ? `Você já tem um ticket aberto: <#${exists.channel_id}>.` : 'Escolha o assunto abaixo.')], components: exists ? [] : [new ActionRowBuilder().addComponents(menu)] };
  return i.reply({ ...payload, flags: EPH });
}

async function createFromSelect(i, kindKey) {
  const k = KINDS[kindKey];
  if (!k) return i.update(ui.fail('Assunto inválido.'));
  const exists = await db.openTicketByUser(i.user.id);
  if (exists) return i.update({ ...ui.info(`Você já tem um ticket aberto: <#${exists.channel_id}>.`), components: [] });
  await i.deferUpdate();
  const guild = await i.client.guilds.fetch(cfg.guildId);
  const allow = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.EmbedLinks];
  const overwrites = [
    { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
    { id: i.user.id, allow },
    { id: i.client.user.id, allow: [...allow, PermissionFlagsBits.ManageChannels] },
  ];
  if (cfg.staffRole) overwrites.push({ id: cfg.staffRole, allow: [...allow, PermissionFlagsBits.ManageMessages] });
  const ch = await guild.channels.create({
    name: `${k.emoji}-${slug(ui.dispName(i.user))}`.slice(0, 90),
    type: ChannelType.GuildText,
    parent: cfg.ticketCategory || null,
    topic: `Ticket de ${i.user.tag || i.user.username} • ${k.label}`,
    permissionOverwrites: overwrites,
  });
  await db.createTicket(ch.id, i.user.id, kindKey);
  const e = ui.embed().setTitle(`${k.emoji} ${k.label}`)
    .setDescription(`Olá, <@${i.user.id}>! A staff já foi avisada e responde em breve.\n\n${k.text}`);
  const row = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('tk:close').setLabel('Fechar ticket').setEmoji('🔒').setStyle(ButtonStyle.Secondary));
  await ch.send({ content: `<@${i.user.id}>${cfg.staffRole ? ` <@&${cfg.staffRole}>` : ''}`, embeds: [e], components: [row] });
  return i.editReply({ ...ui.good(`Ticket criado: <#${ch.id}>`), components: [] });
}

async function closeTicket(i, viaButton) {
  const t = await db.ticketByChannel(i.channelId);
  const reply = (p) => (viaButton ? i.reply({ ...p, flags: EPH }) : i.editReply(p));
  if (!t || t.status !== 'open') return reply(ui.fail('Este canal não é um ticket aberto.'));
  if (!(ui.isStaff(i) || i.user.id === t.user_id)) return reply(ui.fail('Só a staff ou quem abriu o ticket pode fechá-lo.'));
  await reply(ui.info('🔒 Ticket fechado. Este canal será apagado em 5 segundos.'));
  await db.closeTicket(i.channelId, i.user.id);
  await teams.sendTo(i.client, cfg.ch.staff, { embeds: [ui.embed(0x6b7280).setTitle('🔒 Ticket fechado').setDescription(`Ticket de <@${t.user_id}> (${KINDS[t.kind]?.label || t.kind}) fechado por <@${i.user.id}>.`)] });
  await sleep(5000);
  try { await i.channel.delete('Ticket fechado'); } catch { /* já apagado */ }
}

const open = async (i) => { await i.deferReply({ flags: EPH }); const e = await db.openTicketByUser(i.user.id); if (e) return i.editReply(ui.info(`Você já tem um ticket aberto: <#${e.channel_id}>.`)); return openMenuFromDeferred(i); };
async function openMenuFromDeferred(i) {
  const menu = new StringSelectMenuBuilder().setCustomId('tk:kind').setPlaceholder('Qual é o assunto?')
    .addOptions(Object.entries(KINDS).map(([value, k]) => ({ label: k.label, value, emoji: k.emoji })));
  return i.editReply({ embeds: [ui.embed().setTitle('🎫 Abrir ticket').setDescription('Escolha o assunto abaixo.')], components: [new ActionRowBuilder().addComponents(menu)] });
}

module.exports = { open, openMenu, createFromSelect, closeTicket };
