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

export async function pegarTrava() {
  for (;;) {
    const c = new pg.Client(conexao());
    try {
      await c.connect();
      if ((await c.query('SELECT pg_try_advisory_lock($1) AS ok', [chave()])).rows[0].ok) {
        c.on('error', () => process.exit(1));
        return c;
      }
      await c.end();
      log.warn('Outra instância do bot já está rodando com esta sessão; nova tentativa em 30 s');
    } catch (e) {
      await c.end().catch(() => {});
      log.warn(`Banco indisponível (${e.message}); nova tentativa em 30 s`);
    }
    await new Promise((r) => setTimeout(r, 30_000));
  }
}
