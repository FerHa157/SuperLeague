const { REST, Routes } = require('discord.js');
const cfg = require('./config');
(async () => {
  const rest = new REST({ version: '10' }).setToken(cfg.token);
  const me = await rest.get(Routes.user('@me'));
  console.log('Bot dono deste token:', me.username, '| ID:', me.id);
  console.log('CLIENT_ID do .env:', cfg.clientId, me.id === cfg.clientId ? '(igual)' : '(DIFERENTE!)');
  try {
    const g = await rest.get(Routes.guild(cfg.guildId));
    console.log('Servidor do GUILD_ID:', g.name);
  } catch { console.log('O bot NAO esta no servidor deste GUILD_ID.'); }
  const sv = await rest.get(Routes.applicationGuildCommands(cfg.clientId, cfg.guildId));
  console.log('Comandos neste servidor:', sv.length);
  console.log(sv.map((c) => c.name).sort().join(', '));
  const gl = await rest.get(Routes.applicationCommands(cfg.clientId));
  console.log('Comandos globais:', gl.length, gl.map((c) => c.name).join(', '));
})().catch((e) => console.error('Erro:', e.message));
