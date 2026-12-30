# Bot da Avelu

Envia pelo WhatsApp os avisos dos pedidos do app da Avelu (repositório `Confeitar.app`): pedido recebido, em produção, pronto e o código para recuperar a senha. **Não tem página nem endereço**: conversa só pelo banco e roda com 256 MB. Nasceu do modelo `bot-whatsapp-leve` v0.5.0.

## Publicar na Shard Cloud
1. Rodar antes o `docs/banco-shard.sql` do `Confeitar.app`: ele cria o usuário e o schema `avelubot`.
2. Criar a **Aplicação** a partir deste repositório, branch `main`. O `.shardcloud` já traz 256 MB e o comando.
3. Colar as variáveis do `.env.example`, com os valores reais.
4. No app da Avelu, abrir **Equipe › WhatsApp do bot** e ler o QR: WhatsApp › Aparelhos conectados › Conectar aparelho.

A sessão fica no banco: reiniciar ou atualizar não pede QR de novo. O Baileys não é oficial; mensagem em massa pode bloquear o número.

## Como o app conversa com ele
O bot libera para `APP_DB_ROLE` só estas duas tabelas. A sessão do WhatsApp (`wa_auth`) fica fechada.
- `saida`: a fila. O app insere `telefone`, `texto` e `chave` (não repete). Falhou, o app volta o `status` para `pendente`. Com `sigiloso = true` a mensagem sai na frente, o texto é apagado depois do envio e não sai depois de 10 minutos.
- `wa_estado`: situação, número e `qr` (SVG). `pedir_qr = true` pede um QR novo.

Mudou essas tabelas aqui? Conferir `server/bot.mjs` no `Confeitar.app`.

## Desenvolver
```bash
npm ci
TEST_DATABASE_URL=postgres://... npm test   # sem a variável, pula os testes do banco
```

by: [efcsys](https://www.efcsys.com)
