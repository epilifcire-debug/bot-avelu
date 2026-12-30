import { config } from './config.js';

// Logger mínimo (sem pino próprio): uma linha por evento, nada de sessão ou token.
const NIVEIS = { trace: 10, debug: 20, info: 30, warn: 40, error: 50, fatal: 60, silent: 99 };
const corte = (n) => NIVEIS[n] ?? 30;

function criar(nivel, prefixo = '') {
  const ativo = (n) => corte(n) >= corte(nivel);
  const linha = (n, obj, msg) => {
    if (!ativo(n)) return;
    const texto = typeof obj === 'string' ? obj : msg ?? (obj?.msg || obj?.err?.message || '');
    const extra = obj && typeof obj === 'object' && obj.err?.message && msg ? ` (${obj.err.message})` : '';
    const saida = `${new Date().toISOString()} ${n.toUpperCase().padEnd(5)} ${prefixo}${texto}${extra}`;
    (corte(n) >= 40 ? console.error : console.log)(saida);
  };
  return {
    level: nivel,
    child: (o) => criar(nivel, o?.class ? `[${o.class}] ` : prefixo),
    trace: (o, m) => linha('trace', o, m),
    debug: (o, m) => linha('debug', o, m),
    info: (o, m) => linha('info', o, m),
    warn: (o, m) => linha('warn', o, m),
    error: (o, m) => linha('error', o, m),
    fatal: (o, m) => linha('fatal', o, m),
  };
}

export const log = criar(config.logNivel);
export const logBaileys = criar(config.baileysLogNivel, '[wa] ');
