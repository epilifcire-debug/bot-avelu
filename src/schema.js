import { config } from './config.js';
import { q } from './db.js';

// Textos iniciais: curtos, diretos e com cara de conversa. Tudo se troca no painel.
export const TEXTOS_PADRAO = {
  boas_vindas: '{saudacao}, {nome}! 👋\nAqui é o atendimento automático. Me conta em poucas palavras o que você precisa ou manda *menu* para ver as opções.',
  resposta_padrao: 'Hmm, essa eu não peguei 🤔\nManda *menu* que eu te mostro o que consigo resolver por aqui.',
  pausa_minutos: '30',
  boas_vindas_horas: '12',
  horario_ativo: 'nao',
  horario_semana_inicio: '09:00',
  horario_semana_fim: '18:00',
  horario_dom_inicio: '',
  horario_dom_fim: '',
  feriados: '01/01, 21/04, 01/05, 07/09, 12/10, 02/11, 15/11, 20/11, 25/12',
  fora_horario: 'Agora estamos fora do horário de atendimento 🌙\n{horario}\n\nPode deixar sua mensagem que a equipe responde assim que voltar.',
};

const REGRAS_PADRAO = [
  { gatilho: 'menu|opcoes|ajuda|inicio', tipo: 'exato', acao: 'responder', ordem: 10,
    resposta: 'Bora lá! Posso te ajudar com:\n\n1️⃣ Horário de atendimento\n2️⃣ Onde estamos\n3️⃣ Falar com uma pessoa\n\nÉ só mandar o número 😉' },
  { gatilho: '1|horario|horarios', tipo: 'exato', acao: 'responder', ordem: 20,
    resposta: 'Nosso horário de atendimento:\n{horario}\n\nMandou mensagem fora desse horário? Relaxa, a gente responde assim que voltar.' },
  { gatilho: '2|endereco|localizacao|onde fica', tipo: 'exato', acao: 'responder', ordem: 30,
    resposta: 'Endereço ainda não cadastrado. Troque este texto no painel do bot.' },
  { gatilho: '3|atendente|humano|pessoa', tipo: 'exato', acao: 'atendente', ordem: 40,
    resposta: 'Fechado! Já chamei a equipe e alguém te responde por aqui em instantes 🙌' },
];

export async function garantirTabelas() {
  const s = config.banco.schema;
  // CREATE SCHEMA pede permissão no banco inteiro, mesmo com IF NOT EXISTS; o usuário do bot pode não ter.
  const { rows: [{ existe }] } = await q('SELECT to_regnamespace($1) IS NOT NULL AS existe', [s]);
  if (!existe) await q(`CREATE SCHEMA ${s}`);
  await q(`CREATE TABLE IF NOT EXISTS ${s}.wa_auth(chave text PRIMARY KEY, valor text NOT NULL, atualizado_em timestamptz NOT NULL DEFAULT now())`);
  await q(`CREATE TABLE IF NOT EXISTS ${s}.wa_estado(id int PRIMARY KEY CHECK (id = 1), estado text NOT NULL DEFAULT 'desconectado', numero text, atualizado_em timestamptz NOT NULL DEFAULT now())`);
  await q(`ALTER TABLE ${s}.wa_estado ADD COLUMN IF NOT EXISTS qr text, ADD COLUMN IF NOT EXISTS pedir_qr boolean NOT NULL DEFAULT false, ADD COLUMN IF NOT EXISTS envio_ligado boolean NOT NULL DEFAULT false`);
  await q(`INSERT INTO ${s}.wa_estado(id) VALUES (1) ON CONFLICT DO NOTHING`);
  await q(`CREATE TABLE IF NOT EXISTS ${s}.config(chave text PRIMARY KEY, valor text NOT NULL, atualizado_em timestamptz NOT NULL DEFAULT now())`);
  await q(`CREATE TABLE IF NOT EXISTS ${s}.regras(
    id serial PRIMARY KEY,
    gatilho text NOT NULL,
    tipo text NOT NULL DEFAULT 'exato' CHECK (tipo IN ('exato','contem','comeca')),
    resposta text NOT NULL DEFAULT '',
    acao text NOT NULL DEFAULT 'responder' CHECK (acao IN ('responder','atendente')),
    ativo boolean NOT NULL DEFAULT true,
    ordem int NOT NULL DEFAULT 100,
    criado_em timestamptz NOT NULL DEFAULT now())`);
  await q(`CREATE TABLE IF NOT EXISTS ${s}.saida(
    id bigserial PRIMARY KEY,
    telefone text NOT NULL,
    texto text NOT NULL CHECK (length(texto) BETWEEN 1 AND 4096),
    chave text UNIQUE,
    origem text NOT NULL DEFAULT 'app',
    status text NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente','enviando','enviado','falhou')),
    tentativas int NOT NULL DEFAULT 0,
    erro text,
    agendado_para timestamptz NOT NULL DEFAULT now(),
    criado_em timestamptz NOT NULL DEFAULT now(),
    enviado_em timestamptz)`);
  await q(`ALTER TABLE ${s}.saida ADD COLUMN IF NOT EXISTS sigiloso boolean NOT NULL DEFAULT false`); // código de senha: o texto some depois do envio
  await q(`CREATE INDEX IF NOT EXISTS saida_pendentes ON ${s}.saida(agendado_para) WHERE status = 'pendente'`);

  // O app dono do bot só põe mensagem na fila e lê a situação. A sessão do WhatsApp (wa_auth) fica fora do alcance dele.
  if (config.papelDoApp) {
    const papel = `"${config.papelDoApp.replaceAll('"', '""')}"`;
    await q(`GRANT USAGE ON SCHEMA ${s} TO ${papel}`);
    await q(`GRANT SELECT, INSERT, UPDATE ON ${s}.saida TO ${papel}`);
    await q(`GRANT USAGE ON SEQUENCE ${s}.saida_id_seq TO ${papel}`);
    await q(`GRANT SELECT, UPDATE (pedir_qr) ON ${s}.wa_estado TO ${papel}`);
  }

  for (const [chave, valor] of Object.entries(TEXTOS_PADRAO)) {
    await q(`INSERT INTO ${s}.config(chave, valor) VALUES ($1,$2) ON CONFLICT DO NOTHING`, [chave, valor]);
  }
  const { rows } = await q(`SELECT count(*)::int AS n FROM ${s}.regras`);
  if (rows[0].n === 0) {
    for (const r of REGRAS_PADRAO) {
      await q(`INSERT INTO ${s}.regras(gatilho, tipo, resposta, acao, ordem) VALUES ($1,$2,$3,$4,$5)`, [r.gatilho, r.tipo, r.resposta, r.acao, r.ordem]);
    }
  }
}
