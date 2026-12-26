const { ActionRowBuilder, StringSelectMenuBuilder } = require('discord.js');
const ui = require('../ui');
const cfg = require('../config');
const { EPH } = ui;

const PAGES = {
  inicio: {
    label: 'Início', emoji: '🏠',
    title: '🏐 Guia da SLL • SuperLeagueLegends',
    body: [
      'Bem-vindo à **SLL**, a liga de Volleyball Legends em **6v6**, com partidas **melhor de 3 sets**.',
      '',
      '**Pontuação:** 2×0 = **3 pts** • 2×1 = **2 pts** • 1×2 = **1 pt** • 0×2 = **0 pt**',
      `**Elenco:** de **${cfg.minPlayers}** a **${cfg.maxRoster}** integrantes por time (jogam 6). O **FO** (Franchise Owner) é o dono e líder do time e pode ter até **${cfg.maxVice} Vices**.`,
      '',
      'Use o menu abaixo para ver os comandos de cada área.',
    ].join('\n'),
  },
  geral: {
    label: 'Comandos de todos', emoji: '👥',
    title: '👥 Comandos de todos',
    body: [
      '`/painel` — este guia',
      '`/tabela` — classificação atual\n`/lbtop` — ranking LB (partidas que não valem para a liga)',
      '`/jogos [time]` — próximos jogos marcados',
      '`/roster [time]` — elenco, campanha e próximo jogo',
      '`/teamlist` — todos os times e seus FOs',
      '`/teamstats [time]` — estatísticas e últimos resultados',
      '`/rodada [número]` — todos os jogos da rodada, com placares e horários (botões ◀ ▶)',
      '`/proximo [time]` — seu próximo jogo, com campanha e histórico do adversário',
      '`/calendario [time]` — próximos jogos e resultados de um time',
      '`/h2h time1 time2` — confrontos diretos (liga e LB)',
      '`/mvps` — ranking de MVPs geral, ofensivo e defensivo',
      '`/estatisticas` — líderes, sequências e recordes da liga',
      '`/perfil [jogador]` — time, função, MVPs, demands e histórico\n`/transferencias [time]` — últimas assinaturas e saídas',
      '`/check demands` — quantos demands você ainda tem',
      `\`/demand\` — sair do seu time por conta própria (${cfg.demandsPerSeason} por temporada, intervalo de ${cfg.demandIntervalDays} dias)`,
      '`/ticket` — abrir um ticket com a staff',
    ].join('\n'),
  },
  fo: {
    label: 'Comandos do FO', emoji: '👑',
    title: '👑 Comandos do Franchise Owner',
    body: [
      '`/offer jogador` — convida alguém por mensagem privada. Quem aceita **já entra no time e ganha o cargo** automaticamente',
      '`/release jogador [motivo]` — tira um jogador do seu time, **só aos sábados e domingos**; a saída é postada no canal de release. Durante a semana, quem quer sair usa `/demand`',
      '`/promote jogador` — define um **Vice** (até 2, ganha o cargo de Vice) • `/demote jogador` — volta a jogador',
      '`/mute vc usuario` / `/unmute vc usuario` — controla quem fala na call da sua partida (FO e Vice)',
      '`/disband` — desfaz o time (com confirmação; o FO fica suspenso por tempo determinado)',
      '',
      '*Só o FO usa esses comandos, exceto mute/unmute, que o Vice também usa.*',
    ].join('\n'),
  },
  partidas: {
    label: 'Partidas', emoji: '📅',
    title: '📅 Marcar, jogar e enviar resultado',
    body: [
      '**1. Marcar:** o FO usa `/gametime time:<adversário> horario:21:30 quando:<hoje/amanhã/em 2 dias>`. O horário é de **Brasília (GMT-3)** e a partida é anunciada no canal de gametimes.',
      '**2. Jogar:** **5 minutos antes**, o bot abre uma **call para cada time**, só quem tem o cargo do time fala. Cada time precisa de **no mínimo 6 pessoas na call** (reservas não precisam estar). O FO libera ou silencia alguém com `/unmute vc` e `/mute vc`, e pode usar `/offer` até durante a partida.',
      '**3. Resultado:** o FO usa `/submit_results time:<adversário> set1:25-22 set2:25-20`. Escreva **o placar do seu time primeiro**. O `set3` só entra se o jogo estiver 1×1. Opcional: `mvp`, `mvpo` (ofensivo) e `mvpd` (defensivo).',
      '**4. Falta do adversário:** são **10 minutos** de tolerância para entrar nas calls e **10 minutos** para entrar no servidor. Se o adversário não tiver 6 na call, o FO abre um `/ticket` (assunto **Solicitar FFL**) com as provas e usa `/ffl time:<adversário>`. A staff decide e a vitória vale **2×0**.',
      '',
      'Se o resultado foi lançado errado, abra um `/ticket` para a staff corrigir.',
    ].join('\n'),
  },
  lb: {
    label: 'LB (ranking)', emoji: '🏆',
    title: '🏆 Partidas LB (Leaderboard)',
    body: [
      'Partidas **oficiais que não valem para a liga**: contam só para o **ranking LB** dos times.',
      '',
      '**1. Marcar:** o FO usa `/lb time:<adversário> horario:21:30 quando:<hoje/amanhã/em 2 dias>`. Funciona como o `/gametime`: 5 minutos antes o bot abre as calls, na categoria **LB Rankings**.',
      '**2. Resultado:** o FO usa `/lbresults time:<adversário> set1:25-22 set2:25-20 print1:<imagem>`. O **print de pelo menos um set é obrigatório** (até 3 prints). `set3` só se estiver 1×1. Opcional: `mvp`, `mvpo` e `mvpd`.',
      '**3. Ranking:** `/lbtop` mostra o top dos times. Pontos: 2×0 = 3 • 2×1 = 2 • 1×2 = 1 • 0×2 = 0.',
      '**Consultas:** `/lbstats [time]` (campanha LB de um time) • `/lbjogos [time]` (próximas partidas LB e últimos resultados)',
      '',
      'Resultado lançado errado? Abra um `/ticket` para a staff apagar com `/staff_lbclear`.',
    ].join('\n'),
  },
  tickets: {
    label: 'Tickets', emoji: '🎫',
    title: '🎫 Tickets',
    body: [
      '`/ticket` abre um canal privado com a staff. Assuntos:',
      '• 📝 **Inscrição de time** — nome, logo, FO e jogadores',
      '• 🎨 **Logo / dados do time** — a troca de logo é feita pela staff',
      '• ⚠️ **Solicitar FFL** — envie as provas de que o adversário não tem 6 na call',
      '• 🛠️ **Suporte / denúncia**',
      '• ❓ **Outros assuntos**',
      '',
      '`/fechar` (ou o botão 🔒) fecha o ticket. Você pode ter **um ticket aberto por vez**.',
    ].join('\n'),
  },
  staff: {
    label: 'Staff', emoji: '🛡️',
    title: '🛡️ Comandos da League Staff',
    body: [
      '**Automático:** `/staff_setup` cria os cargos e os canais privados de todos os times • `/staff_sync` confere os cargos de todo mundo',
      '**Times:** `/staff_setfo` (dá o cargo do time **e** de FO) • `/staff_setvice` • `/staff_setrole` (vincula o cargo do time) • `/staff_sign` • `/staff_unsign`',
      '**Punições:** `/staff_suspend usuario dias motivo` • `/staff_unsuspend` • `/staff_demand ver|resetar`',
      '**Partidas:** `/staff_gametime` • `/staff_submit` (publica resultado) • `/staff_clearresult` (apaga um resultado errado)',
      '**LB:** `/staff_lb` (marca uma partida LB entre dois times) • `/staff_lbclear` (apaga o último resultado LB entre dois times)',
      '**Tickets:** `/staff_ticketpanel` (posta o botão de abrir ticket)',
      '**FFL:** a staff confirma ou recusa pelos botões no canal da staff.',
    ].join('\n'),
  },
};

const menu = (current) => new ActionRowBuilder().addComponents(
  new StringSelectMenuBuilder().setCustomId('painel:pg').setPlaceholder('Escolha uma área')
    .addOptions(Object.entries(PAGES).map(([value, p]) => ({ label: p.label, value, emoji: p.emoji, default: value === current }))),
);

const page = (key) => ({ embeds: [ui.embed().setTitle(PAGES[key].title).setDescription(PAGES[key].body)], components: [menu(key)] });

async function painel(i) {
  const publico = i.options.getBoolean('publico') && ui.isStaff(i);
  return i.reply({ ...page('inicio'), ...(publico ? {} : { flags: EPH }) });
}
async function painelSelect(i) {
  const key = PAGES[i.values[0]] ? i.values[0] : 'inicio';
  return i.update(page(key));
}

module.exports = { painel, painelSelect };
