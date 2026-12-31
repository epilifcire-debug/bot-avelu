import pg from 'pg';
import { config } from './config.js';
import { conexao } from './db.js';
import { log } from './log.js';

// Uma instância por sessão: dois bots com a mesma sessão se derrubam. A trava vive numa conexão
// própria e o Postgres solta sozinho se o processo morrer.
const chave = () => {
  let h = 7_240_616;
  for (const c of `bot-leve:${config.banco.schema}`) h = (h * 31 + c.charCodeAt(0)) | 0;
  return h;
};

async function tentar() {
  const c = new pg.Client({ ...conexao(), keepAlive: true });
  try {
    await c.connect();
    if ((await c.query('SELECT pg_try_advisory_lock($1) AS ok', [chave()])).rows[0].ok) return c;
    await c.end();
    log.warn('Outra instância do bot já está rodando com esta sessão; nova tentativa em 30 s');
  } catch (e) {
    await c.end().catch(() => {});
    log.warn(`Banco indisponível (${e.message}); nova tentativa em 30 s`);
  }
  return null;
}

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

// Antes, se a conexão da trava caísse (banco reiniciando, rede), o processo saía calado e a Shard
// deixava o app parado. Agora registra e pega a trava de novo, sem derrubar o bot.
export async function pegarTrava({ pingMs = 4 * 60_000 } = {}) {
  let atual = null;
  let encerrado = false;
  const vigiar = (c) => {
    c.on('error', (e) => {
      log.warn(`Conexão da trava caiu (${e.message}); pegando de novo`);
      if (atual !== c) return;
      atual = null;
      c.end().catch(() => {});
      if (!encerrado) pegar().catch((e2) => log.error(`Trava: ${e2.message}`));
    });
  };
  const pegar = async () => {
    for (;;) {
      if (encerrado) return;
      const c = await tentar();
      if (c) { atual = c; vigiar(c); return; }
      await esperar(30_000);
    }
  };
  await pegar();
  // A Shard corta conexão parada a cada ~25 min; um SELECT a cada 4 min mantém a trava viva
  // (mesma correção que zerou as quedas no Bot Técnica).
  const ping = setInterval(() => atual?.query('SELECT 1').catch(() => {}), pingMs);
  ping.unref();
  return {
    end: async () => { encerrado = true; clearInterval(ping); await atual?.end(); },
  };
}
