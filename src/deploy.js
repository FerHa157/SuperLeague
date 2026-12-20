const { REST, Routes } = require('discord.js');
const cfg = require('./config');
const commands = require('./commands/definitions');

(async () => {
  const rest = new REST({ version: '10' }).setToken(cfg.token);
  const data = await rest.put(Routes.applicationGuildCommands(cfg.clientId, cfg.guildId), { body: commands });
  console.log(`✅ ${data.length} comandos registrados no servidor (os antigos que saíram, como /logo, foram removidos).`);
})().catch((e) => {
  console.error('❌ Falha ao registrar os comandos:', e.message);
  process.exit(1);
});
