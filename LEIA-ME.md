# Bot do Discord da SLL (versão 2)

## Como atualizar (você já tem o bot rodando)
1. Feche o bot atual (na janela preta, `Ctrl+C`).
2. Descompacte este zip e **copie todos os arquivos por cima da pasta antiga**, mantendo o seu `.env` (o zip não traz `.env` de propósito).
3. No terminal, dentro da pasta: `npm install`
4. `npm run deploy` (registra os comandos novos e **remove o /logo**)
5. `npm start`

O `.env` continua igual. Duas linhas novas são opcionais:
- `TICKET_CATEGORY_ID`: ID da categoria onde os tickets serão criados (sem ela, o canal fica fora de categoria).

O banco do Supabase já foi atualizado (tabelas `transfers`, `suspensions` e `tickets`).

## Comandos
**Todos:** /painel, /tabela, /jogos, /roster, /teamlist, /teamstats, /check demands, /demand, /ticket, /fechar
**FO:** /offer, /release, /gametime, /submit_results, /ffl, /promote, /demote, /mute vc, /unmute vc, /disband
**Staff:** /staff_setfo, /staff_setvice, /staff_setrole, /staff_sign, /staff_unsign, /staff_suspend, /staff_unsuspend, /staff_gametime, /staff_submit, /staff_clearresult, /staff_demand, /staff_ticketpanel

## /gametime
`/gametime time:<adversário> horario:21:30 quando:<Hoje | Amanhã | Em 2 dias>`
Horário de Brasília (GMT-3). Se os dois times já jogaram a ida, o bot marca a volta sozinho; use `rodada` só se houver dúvida.

## Observações
- A troca de logo agora é só pela staff, no painel do site (aba Times). Não existe mais /logo.
- Não use "Restaurar dados originais" no site depois que a liga começar: isso recria os times e apaga a ligação com o bot.
- Para a hospedagem 24h (Railway etc.), suba esta pasta no GitHub **sem o .env** e cadastre as variáveis do `.env` no painel do serviço.
