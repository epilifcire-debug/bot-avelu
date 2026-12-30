import { config } from './config.js';
import { q } from './db.js';
import { normalizarTelefone } from './texto.js';

// Fila de saída: o app da Avelu coloca mensagens aqui; o bot envia com pausa entre uma e outra.
export async function enfileirar({ telefone, texto, chave = null, origem = 'app', agendarPara = null }) {
  const fone = normalizarTelefone(telefone);
  const msg = String(texto ?? '').trim();
  if (!fone) throw Object.assign(new Error('telefone_invalido'), { status: 400 });
  if (!msg || msg.length > 4096) throw Object.assign(new Error('texto_invalido'), { status: 400 });
  const k = chave ? String(chave).slice(0, 200) : null;
  const { rows } = await q(
    `INSERT INTO saida(telefone, texto, chave, origem, agendado_para)
     VALUES ($1,$2,$3,$4,COALESCE($5::timestamptz, now()))
     ON CONFLICT (chave) DO UPDATE SET
       status = CASE WHEN saida.status = 'falhou' THEN 'pendente' ELSE saida.status END, -- pedir de novo reenvia o que falhou
       tentativas = CASE WHEN saida.status = 'falhou' THEN 0 ELSE saida.tentativas END,
       agendado_para = CASE WHEN saida.status = 'falhou' THEN now() ELSE saida.agendado_para END
     RETURNING id, status, (xmax <> 0) AS repetida`,
    [fone, msg, k, String(origem).slice(0, 40), agendarPara],
  );
  return rows[0];
}

export async function reservarLote(n = config.fila.lote) {
  // Código de senha vale 10 minutos: passou disso, não sai mais.
  await q(`UPDATE saida SET status='falhou', texto='(apagado)', erro='codigo_venceu' WHERE sigiloso AND status='pendente' AND criado_em < now() - interval '10 minutes'`);
  // Sobra de um envio interrompido (deploy no meio do envio) volta para a fila.
  await q(`UPDATE saida SET status='pendente' WHERE status='enviando' AND agendado_para < now() - interval '5 minutes'`);
  const { rows } = await q(
    `UPDATE saida SET status='enviando', tentativas = tentativas + 1, agendado_para = now()
     WHERE id IN (SELECT id FROM saida WHERE status='pendente' AND agendado_para <= now() ORDER BY sigiloso DESC, agendado_para, id LIMIT $1 FOR UPDATE SKIP LOCKED)
     RETURNING id, telefone, texto, tentativas`,
    [n],
  );
  return rows;
}

export const marcarEnviado = (id) => q(`UPDATE saida SET status='enviado', enviado_em=now(), erro=NULL, texto = CASE WHEN sigiloso THEN '(apagado)' ELSE texto END WHERE id=$1`, [id]);

export async function marcarFalha(item, erro) {
  const definitivo = erro === 'numero_sem_whatsapp' || item.tentativas >= 3;
  await q(
    `UPDATE saida SET status=$2, erro=$3, texto = CASE WHEN sigiloso AND $2 = 'falhou' THEN '(apagado)' ELSE texto END, agendado_para = now() + ($4 || ' seconds')::interval WHERE id=$1`,
    [item.id, definitivo ? 'falhou' : 'pendente', String(erro).slice(0, 300), String(30 * 2 ** item.tentativas)],
  );
}

export async function ultimas(n = 20) {
  const { rows } = await q(`SELECT id, telefone, left(texto, 120) AS texto, origem, status, tentativas, erro, criado_em, enviado_em FROM saida ORDER BY id DESC LIMIT $1`, [n]);
  return rows;
}

export async function resumo() {
  const { rows } = await q(`SELECT status, count(*)::int AS n FROM saida WHERE criado_em > now() - interval '24 hours' GROUP BY status`);
  return Object.fromEntries(rows.map((r) => [r.status, r.n]));
}

// Limpeza para o banco não crescer à toa: guarda 30 dias de histórico.
export const faxina = () => q(`DELETE FROM saida WHERE status IN ('enviado','falhou') AND criado_em < now() - interval '30 days'`);
