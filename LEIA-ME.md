# Bot do Discord da SLL (versão 2.4)

## Como atualizar (você já tem o bot rodando)
1. Feche o bot atual (na janela preta, `Ctrl+C`).
2. Descompacte este zip e **copie todos os arquivos por cima da pasta antiga**, mantendo o seu `.env` (o zip não traz `.env` de propósito).
3. No terminal, dentro da pasta: `npm install`
4. `npm run deploy` (registra os comandos novos e **remove o /logo**)
5. `npm start`

O `.env` continua igual. Duas linhas novas são opcionais:
- `TICKET_CATEGORY_ID`: ID da categoria onde os tickets serão criados (sem ela, o canal fica fora de categoria).

O banco do Supabase já foi atualizado (tabelas `transfers`, `suspensions`, `tickets` e `bot_settings`).

## Comandos
**Todos:** /painel, /tabela, /jogos, /roster, /teamlist, /teamstats, /perfil, /transferencias, /check demands, /demand, /ticket, /fechar
**FO:** /offer, /release, /gametime, /submit_results, /ffl, /promote, /demote, /mute vc, /unmute vc, /disband
**Staff:** /staff_setfo, /staff_setvice, /staff_setrole, /staff_sign, /staff_unsign, /staff_suspend, /staff_unsuspend, /staff_gametime, /staff_submit, /staff_clearresult, /staff_demand, /staff_setup, /staff_sync, /staff_ticketpanel

## Automação de cargos e canais (novo)
- Quem aceita um `/offer` entra no time e **ganha o cargo do time na hora**. Se o cargo ainda não existir, o bot cria (com a cor do time).
- `/staff_setfo` dá o cargo do time **e** o cargo **Franchise Owner (FO)**; `/promote` dá **Vice FO**. Ao sair, liberar, demand, disband ou unsign, os cargos são retirados sozinhos.
- `/staff_setup` cria de uma vez os cargos de todos os times, os cargos de FO e Vice e **um canal privado por time** (categoria "🏐 TIMES SLL"). Rode uma vez no começo.
- `/staff_sync` confere os cargos de todo mundo e atualiza os elencos do site (use se alguém tiver o cargo errado).
- Os canais dos times recebem boas-vindas, aviso de jogo marcado e aviso "sua partida vai começar".
- Cada comando de staff usado com sucesso é registrado no canal da staff.
- O cargo do bot precisa ficar **acima** dos cargos dos times e dos cargos de FO/Vice. Cargos criados pelo próprio bot já nascem abaixo dele.

## /gametime
`/gametime time:<adversário> horario:21:30 quando:<Hoje | Amanhã | Em 2 dias>`
Horário de Brasília (GMT-3). Se os dois times já jogaram a ida, o bot marca a volta sozinho; use `rodada` só se houver dúvida.

## Observações
- A troca de logo agora é só pela staff, no painel do site (aba Times). Não existe mais /logo.
- Não use "Restaurar dados originais" no site depois que a liga começar: isso recria os times e apaga a ligação com o bot.
- Para a hospedagem 24h (Railway etc.), suba esta pasta no GitHub **sem o .env** e cadastre as variáveis do `.env` no painel do serviço.

## Novidades da 2.2
- **Correção:** `/release`, `/demand`, `/disband` e `/staff_unsign` agora tiram o cargo do time mesmo quando a pessoa tem um cargo duplicado ou "solto" com o nome do time. Se algo falhar, a staff é avisada no canal da staff.
- **LB (leaderboard):** partidas oficiais que NÃO valem para a liga, só para o ranking LB.
  - `/lb time horario quando` (FO): marca a partida LB. Funciona como o /gametime e abre as calls 5 min antes, na categoria "🏆 LB RANKINGS" (criada sozinha, ou use `LB_CATEGORY_ID`).
  - `/lbresults time set1 set2 print1 [set3] [mvp] [mvpo] [mvpd] [print2] [print3]` (FO): posta o resultado. O print de pelo menos um set é obrigatório.
  - `/lbtop` (todos): ranking LB (3/2/1/0 pontos, como na liga).
  - `/staff_lbclear time1 time2` (staff): apaga o último resultado LB entre dois times.
- Variáveis novas (todas opcionais; se vazias, o bot usa os canais da liga): `CH_LB_GAMETIMES`, `CH_LB_RESULTS`, `CH_LB_ANNOUNCEMENTS`, `LB_CATEGORY_ID`.
- Depois de atualizar os arquivos, rode `npm run deploy` para registrar os 4 comandos novos.

## Novidades da 2.3
- **LB sem poluir o Game-Announcements:** o aviso "LB MATCH STARTING SOON" não vai mais para o canal da liga. Ele vai para `CH_LB_ANNOUNCEMENTS`; se essa variável estiver vazia, vai para `CH_LB_GAMETIMES`; e se também estiver vazia, para o canal de gametimes da liga. Para ter um canal só de avisos LB, crie `CH_LB_ANNOUNCEMENTS` com o ID dele.
- **Comandos novos (todos):** `/rodada [numero]` (jogos da rodada com botões ◀ ▶), `/proximo [time]`, `/calendario [time]`, `/h2h time1 time2`, `/mvps`, `/estatisticas`, `/lbstats [time]`, `/lbjogos [time]`.
- **Staff:** `/staff_lb time1 time2 horario quando` marca um LB entre dois times.
- Depois de atualizar os arquivos, rode `npm run deploy` para registrar os 9 comandos novos.

## Novidades da 2.4 (formato 6v6)
- Elenco de **6 a 15** integrantes (config: `maxRoster`, `minPlayers`). O bot **não recusa** `/gametime` com menos de 6; só avisa o FO.
- **Até 2 Vices** por time (`/promote`, `/staff_setvice`). Para trocar, use `/demote` antes.
- `/offer` pode ser usado a qualquer momento, inclusive durante uma partida, sem limite.
- `/release` só funciona aos **sábados e domingos** (horário de Brasília). Na semana, o jogador usa `/demand` (2 por temporada, intervalo de 15 dias). A staff (`/staff_unsign`) e o `/disband` não têm essa trava.
- **FFL:** o `/ffl` só libera **10 minutos depois** do horário marcado e **exige um ticket aberto** (novo assunto "Solicitar FFL (provas)"). O pedido vai para a staff com o link do ticket e a contagem de pessoas em cada call (mínimo 6). Vitória por FFL = 2×0.
- O aviso "starting soon" das partidas da liga lembra o mínimo de 6 pessoas na call.
- `/roster` avisa quando o time está abaixo do mínimo.
- Depois de atualizar os arquivos, rode `npm run deploy` (descrições de comandos mudaram).
