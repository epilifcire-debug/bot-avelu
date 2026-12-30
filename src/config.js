import { readFileSync } from 'node:fs';

const env = process.env;
const num = (v, padrao) => (Number.isFinite(Number(v)) && v !== '' && v != null ? Number(v) : padrao);
const sim = (v, padrao = false) => (v == null || v === '' ? padrao : ['1', 'true', 'sim', 'on', 'yes'].includes(String(v).toLowerCase()));

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

export const config = {
  versao: pkg.version,
  nome: env.BOT_NOME || 'Avelu',
  // Usuário do banco do app da Avelu: recebe acesso só à fila e à situação.
  papelDoApp: env.APP_DB_ROLE || '',
  banco: {
    url: env.DATABASE_URL,
    ssl: sim(env.DATABASE_SSL),
    schema: (env.DB_SCHEMA || 'avelubot').replace(/[^a-z0-9_]/gi, '').toLowerCase() || 'avelubot',
  },
  envioLigado: sim(env.SEND_ENABLED),
  responderLigado: sim(env.AUTO_REPLY_ENABLED, false),
  // Para testar sem responder todo mundo: só estes números recebem resposta (vazio = todos).
  responderSoPara: (env.REPLY_ONLY_TO || '').split(',').map((n) => n.replace(/\D/g, '')).filter(Boolean).map((n) => (n.length <= 11 ? `55${n}` : n)),
  marcarLido: sim(env.READ_RECEIPTS, false), // a Ellen usa o mesmo número: lida pelo bot, ela não veria,
  fusoHorario: env.TZ_BOT || 'America/Sao_Paulo',
  fila: {
    intervaloMs: num(env.QUEUE_INTERVAL_MS, 5000),
    pausaMinMs: num(env.SEND_DELAY_MIN_MS, 2500),
    pausaMaxMs: num(env.SEND_DELAY_MAX_MS, 6000),
    lote: num(env.QUEUE_BATCH, 5),
  },
  qrMaxTentativas: num(env.QR_MAX_TENTATIVAS, 6),
  logNivel: (env.LOG_LEVEL || 'info').toLowerCase(),
  baileysLogNivel: (env.BAILEYS_LOG_LEVEL || 'silent').toLowerCase(),
};

export function faltando() {
  const f = [];
  if (!config.banco.url) f.push('DATABASE_URL');
  if (!config.papelDoApp) f.push('APP_DB_ROLE');
  return f;
}
