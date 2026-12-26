const { SlashCommandBuilder, InteractionContextType } = require('discord.js');

const WHEN_CHOICES = [
  { name: 'Hoje', value: 'hoje' },
  { name: 'Amanhã', value: 'amanha' },
  { name: 'Em 2 dias', value: 'depois' },
];

const base = (name, desc) => new SlashCommandBuilder().setName(name).setDescription(desc).setContexts(InteractionContextType.Guild);
const team = (o, name = 'time', desc = 'Time', req = true) =>
  o.addStringOption((x) => x.setName(name).setDescription(desc).setRequired(req).setAutocomplete(true));
const rodada = (o) => o.addIntegerOption((x) => x.setName('rodada').setDescription('Rodada (só se houver dúvida entre ida e volta)').setMinValue(1).setMaxValue(38));
const user = (o, name, desc, req = true) => o.addUserOption((x) => x.setName(name).setDescription(desc).setRequired(req));
const str = (o, name, desc, req = true) => o.addStringOption((x) => x.setName(name).setDescription(desc).setRequired(req));
const quando = (o) => o.addStringOption((x) => x.setName('quando').setDescription('Que dia?').setRequired(true).addChoices(...WHEN_CHOICES));

const defs = [];

// ---------------- Geral ----------------
defs.push(base('painel', 'Guia com todos os comandos da SLL')
  .addBooleanOption((x) => x.setName('publico').setDescription('Postar para todos verem (só staff)')));
defs.push(team(base('roster', 'Ver o elenco de um time'), 'time', 'Time (vazio = o seu)', false));
defs.push(base('teamlist', 'Listar os times da SLL'));
defs.push(team(base('teamstats', 'Estatísticas de um time'), 'time', 'Time (vazio = o seu)', false));
defs.push(base('tabela', 'Classificação atual da SLL'));
defs.push(team(base('jogos', 'Próximos jogos marcados'), 'time', 'Filtrar por time', false));
defs.push(user(base('perfil', 'Ver o perfil de um jogador'), 'jogador', 'Jogador (vazio = você)', false));
defs.push(team(base('transferencias', 'Histórico de transferências'), 'time', 'Filtrar por time', false));
defs.push(base('check', 'Consultas').addSubcommand((s) => s.setName('demands').setDescription('Ver seu demand disponível e o próximo horário de uso')));
defs.push(base('demand', 'Sair voluntariamente do seu time (2 usos por temporada)'));
defs.push(base('ticket', 'Abrir um ticket privado com a staff'));
defs.push(base('fechar', 'Fechar o ticket atual'));

// ---------------- FO ----------------
defs.push(user(base('offer', 'FO: convidar um jogador para o seu time'), 'jogador', 'Jogador a convidar'));
defs.push(str(user(base('release', 'FO: tirar um jogador do time (só sábado e domingo)'), 'jogador', 'Jogador a liberar'), 'motivo', 'Motivo (opcional)', false));
defs.push(rodada(quando(str(team(base('gametime', 'FO: marcar a partida contra outro time'), 'time', 'Time adversário'), 'horario', 'Horário de Brasília, ex: 21:30'))));
{
  let c = team(base('submit_results', 'FO: enviar o resultado (seu placar primeiro)'), 'time', 'Time adversário');
  c = str(c, 'set1', 'Set 1, seu time primeiro. Ex: 25-22');
  c = str(c, 'set2', 'Set 2, seu time primeiro. Ex: 25-20');
  c = str(c, 'set3', 'Set 3 (só se estiver 1x1). Ex: 15-12', false);
  c = user(c, 'mvp', 'MVP (geral)', false);
  c = user(c, 'mvpo', 'MVP ofensivo', false);
  c = user(c, 'mvpd', 'MVP defensivo', false);
  defs.push(rodada(c));
}
defs.push(rodada(team(base('ffl', 'FO: pedir FFL (precisa de ticket com provas e 10 min de tolerância)'), 'time', 'Time que faltou')));
defs.push(user(base('promote', 'FO: definir um Vice do seu time (até 2)'), 'jogador', 'Jogador do seu time'));
defs.push(user(base('demote', 'FO: tirar o cargo de Vice'), 'jogador', 'Vice atual'));
defs.push(base('mute', 'Controlar a voz na call da sua partida')
  .addSubcommand((s) => s.setName('vc').setDescription('Tirar a permissão de falar de alguém na sua call')
    .addUserOption((x) => x.setName('usuario').setDescription('Pessoa').setRequired(true))));
defs.push(base('unmute', 'Controlar a voz na call da sua partida')
  .addSubcommand((s) => s.setName('vc').setDescription('Dar permissão de falar a alguém na sua call')
    .addUserOption((x) => x.setName('usuario').setDescription('Pessoa').setRequired(true))));
defs.push(base('disband', 'FO: desfazer o seu time (com confirmação)'));

// ---------------- Staff ----------------
defs.push(user(team(base('staff_setfo', 'Staff: definir o Franchise Owner de um time')), 'usuario', 'Novo FO'));
defs.push(user(team(base('staff_setvice', 'Staff: definir o Vice de um time')), 'usuario', 'Novo Vice'));
defs.push(team(base('staff_setrole', 'Staff: vincular o cargo do Discord a um time')).addRoleOption((x) => x.setName('cargo').setDescription('Cargo do time').setRequired(true)));
defs.push(user(team(base('staff_sign', 'Staff: colocar um jogador no time sem convite')), 'usuario', 'Jogador'));
defs.push(user(base('staff_unsign', 'Staff: tirar um jogador do time sem mensagem'), 'usuario', 'Jogador'));
defs.push(str(base('staff_suspend', 'Staff: suspender um jogador (não entra em times nem vira FO)')
  .addUserOption((x) => x.setName('usuario').setDescription('Jogador').setRequired(true))
  .addIntegerOption((x) => x.setName('dias').setDescription('Dias de suspensão').setRequired(true).setMinValue(1).setMaxValue(365)), 'motivo', 'Motivo', false));
defs.push(user(base('staff_unsuspend', 'Staff: encerrar a suspensão de um jogador'), 'usuario', 'Jogador'));
defs.push(rodada(quando(str(team(team(base('staff_gametime', 'Staff: marcar a partida entre dois times'), 'time1', 'Time 1'), 'time2', 'Time 2'), 'horario', 'Horário de Brasília, ex: 21:30'))));
{
  let c = team(team(base('staff_submit', 'Staff: publicar o resultado entre dois times (placar do time 1 primeiro)'), 'time1', 'Time 1'), 'time2', 'Time 2');
  c = str(c, 'set1', 'Set 1, time 1 primeiro. Ex: 25-22');
  c = str(c, 'set2', 'Set 2, time 1 primeiro. Ex: 25-20');
  c = str(c, 'set3', 'Set 3 (só se estiver 1x1)', false);
  c = user(c, 'mvp', 'MVP (geral)', false);
  c = user(c, 'mvpo', 'MVP ofensivo', false);
  c = user(c, 'mvpd', 'MVP defensivo', false);
  defs.push(rodada(c));
}
defs.push(rodada(team(team(base('staff_clearresult', 'Staff: apagar um resultado lançado errado'), 'time1', 'Time 1'), 'time2', 'Time 2')));
defs.push(user(base('staff_demand', 'Staff: ver ou resetar o demand de um jogador')
  .addStringOption((x) => x.setName('acao').setDescription('O que fazer').setRequired(true).addChoices({ name: 'Ver', value: 'ver' }, { name: 'Resetar', value: 'resetar' })), 'usuario', 'Jogador'));
defs.push(base('staff_setup', 'Staff: cria sozinho os cargos e canais de todos os times')
  .addBooleanOption((x) => x.setName('canais').setDescription('Criar também os canais privados dos times (padrão: sim)')));
defs.push(base('staff_sync', 'Staff: confere os cargos de todo mundo e atualiza os elencos do site'));
defs.push(base('staff_ticketpanel', 'Staff: postar o painel para abrir tickets neste canal'));

// ---------------- LB (leaderboard) ----------------
defs.push(quando(str(team(base('lb', 'FO: marcar uma partida LB (ranking, não vale para a liga)'), 'time', 'Time adversário'), 'horario', 'Horário de Brasília, ex: 21:30')));
{
  let c = team(base('lbresults', 'FO: postar o resultado de uma partida LB (precisa de print)'), 'time', 'Time adversário');
  c = str(c, 'set1', 'Set 1, seu time primeiro. Ex: 25-22');
  c = str(c, 'set2', 'Set 2, seu time primeiro. Ex: 25-20');
  c = c.addAttachmentOption((x) => x.setName('print1').setDescription('Print de um dos sets (obrigatório)').setRequired(true));
  c = str(c, 'set3', 'Set 3 (só se estiver 1x1). Ex: 15-12', false);
  c = user(c, 'mvp', 'MVP (geral)', false);
  c = user(c, 'mvpo', 'MVP ofensivo', false);
  c = user(c, 'mvpd', 'MVP defensivo', false);
  c = c.addAttachmentOption((x) => x.setName('print2').setDescription('Print de outro set (opcional)').setRequired(false));
  c = c.addAttachmentOption((x) => x.setName('print3').setDescription('Print de outro set (opcional)').setRequired(false));
  defs.push(c);
}
defs.push(base('lbtop', 'Ranking LB dos times'));
defs.push(team(team(base('staff_lbclear', 'Staff: apagar o último resultado LB entre dois times'), 'time1', 'Time 1'), 'time2', 'Time 2'));

// ---------------- Consultas extras ----------------
defs.push(base('rodada', 'Todos os jogos de uma rodada, com placares e horários')
  .addIntegerOption((x) => x.setName('numero').setDescription('Número da rodada (vazio = rodada atual)').setMinValue(1).setMaxValue(38)));
defs.push(team(base('calendario', 'Calendário completo de um time: próximos jogos e resultados'), 'time', 'Time (vazio = o seu)', false));
defs.push(team(team(base('h2h', 'Confrontos diretos entre dois times (liga e LB)'), 'time1', 'Time 1'), 'time2', 'Time 2'));
defs.push(base('mvps', 'Ranking de MVPs: geral, ofensivo e defensivo (liga + LB)'));
defs.push(base('estatisticas', 'Estatísticas gerais da liga: líderes, sequências e recordes'));
defs.push(team(base('proximo', 'Seu próximo jogo, com tudo sobre o adversário'), 'time', 'Time (vazio = o seu)', false));
defs.push(team(base('lbstats', 'Estatísticas LB de um time'), 'time', 'Time (vazio = o seu)', false));
defs.push(team(base('lbjogos', 'Próximas partidas LB e últimos resultados LB'), 'time', 'Filtrar por time', false));
defs.push(quando(str(team(team(base('staff_lb', 'Staff: marcar uma partida LB entre dois times'), 'time1', 'Time 1'), 'time2', 'Time 2'), 'horario', 'Horário de Brasília, ex: 21:30')));

module.exports = defs.map((d) => d.toJSON());
