import pg from 'pg';
import { config } from './config.js';

export const conexao = () => ({
  connectionString: config.banco.url,
  options: `-c search_path=${config.banco.schema}`,
  ssl: config.banco.ssl ? { rejectUnauthorized: false } : undefined,
});

let pool;
export const db = () => (pool ??= new pg.Pool({ ...conexao(), max: 3, idleTimeoutMillis: 30_000 }));
export const q = (text, params) => db().query(text, params);
export const fecharBanco = () => pool?.end().catch(() => {});
