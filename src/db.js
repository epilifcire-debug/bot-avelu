import pg from 'pg';
import { config } from './config.js';
import { log } from './log.js';

export const conexao = () => ({
  connectionString: config.banco.url,
  options: `-c search_path=${config.banco.schema}`,
  ssl: config.banco.ssl ? { rejectUnauthorized: false } : undefined,
});

let pool;
export const db = () => {
  if (!pool) {
    pool = new pg.Pool({ ...conexao(), max: 3, idleTimeoutMillis: 30_000 });
    pool.on('error', (e) => log.warn(`Conexão parada do banco caiu: ${e.message}`)); // sem isto o Node encerra o processo
  }
  return pool;
};
export const q = (text, params) => db().query(text, params);
export const fecharBanco = () => pool?.end().catch(() => {});
