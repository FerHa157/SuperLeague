const { EmbedBuilder, AttachmentBuilder, MessageFlags, PermissionFlagsBits } = require('discord.js');
const { hueColor } = require('./util');
const cfg = require('./config');

const GOLD = 0xfacc15;
const FOOT = 'SLL • SuperLeagueLegends';
const EPH = MessageFlags.Ephemeral;

const embed = (color = GOLD) => new EmbedBuilder().setColor(color).setFooter({ text: FOOT }).setTimestamp();
const teamColor = (club) => (club ? hueColor(club.hue) : GOLD);

/** Converte a logo (data URL guardada no banco) em anexo. Retorna { file, url } ou {}. */
function logo(club, name) {
  if (!club || !club.logo) return {};
  const m = /^data:image\/(png|jpe?g|webp|gif);base64,(.+)$/is.exec(club.logo);
  if (!m) return {};
  const ext = m[1].toLowerCase().replace('jpeg', 'jpg');
  const fname = `${name}.${ext}`;
  return { file: new AttachmentBuilder(Buffer.from(m[2], 'base64'), { name: fname }), url: `attachment://${fname}` };
}
const files = (...ls) => ls.map((l) => l.file).filter(Boolean);

const fail = (text) => ({ embeds: [embed(0xef4444).setDescription(`❌ ${text}`)] });
const good = (text) => ({ embeds: [embed(0x22c55e).setDescription(`✅ ${text}`)] });
const info = (text) => ({ embeds: [embed(GOLD).setDescription(text)] });

function isStaff(i) {
  const m = i.member;
  if (!m) return false;
  if (i.memberPermissions?.has(PermissionFlagsBits.Administrator)) return true;
  if (!cfg.staffRole) return false;
  const roles = m.roles;
  if (roles?.cache) return roles.cache.has(cfg.staffRole);
  return Array.isArray(roles) && roles.includes(cfg.staffRole);
}

const mention = (id) => (id ? `<@${id}>` : '—');
const dispName = (u) => u?.displayName || u?.globalName || u?.username || 'Jogador';

module.exports = { GOLD, FOOT, EPH, embed, teamColor, logo, files, fail, good, info, isStaff, mention, dispName };
