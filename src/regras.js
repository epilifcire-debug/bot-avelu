import { normalizar } from './texto.js';

const escapar = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Gatilhos separados por "|". exato = a mensagem inteira; comeca = primeiras palavras; contem = palavra/trecho em qualquer lugar.
export function casa(regra, texto) {
  const msg = normalizar(texto);
  if (!msg) return false;
  return String(regra.gatilho).split('|').map(normalizar).filter(Boolean).some((g) => {
    if (regra.tipo === 'exato') return msg === g;
    if (regra.tipo === 'comeca') return msg === g || msg.startsWith(`${g} `);
    return new RegExp(`(^|\\s)${escapar(g)}(\\s|$)`).test(msg);
  });
}

export function escolherRegra(regras, texto) {
  return [...regras]
    .filter((r) => r.ativo !== false)
    .sort((a, b) => (a.ordem ?? 100) - (b.ordem ?? 100) || a.id - b.id)
    .find((r) => casa(r, texto)) ?? null;
}

// Memória curta por contato (limitada): última conversa, pausa do atendente e último "não entendi".
export function criarMemoria(limite = 5000) {
  const m = new Map();
  const pegar = (k) => {
    let v = m.get(k);
    if (!v) {
      if (m.size >= limite) m.delete(m.keys().next().value);
      v = { visto: 0, pausaAte: 0, padraoEm: 0 };
      m.set(k, v);
    }
    return v;
  };
  return {
    pegar,
    tamanho: () => m.size,
    limpar: (agora = Date.now()) => {
      for (const [k, v] of m) if (agora - v.visto > 48 * 3600_000 && v.pausaAte < agora) m.delete(k);
    },
  };
}

/**
 * Decide o que responder para uma mensagem recebida. Puro: não envia nada.
 * Retorna lista de { texto } e, se for o caso, pausa o contato (modo atendente).
 */
export function decidir({ texto, contato, regras, cfg, agora = Date.now(), dentro = true }) {
  const respostas = [];
  if (contato.pausaAte > agora) { contato.visto = agora; return { respostas, motivo: 'pausado' }; }

  const horasBoasVindas = Number(cfg.boas_vindas_horas ?? 12);
  const novaConversa = !contato.visto || agora - contato.visto > horasBoasVindas * 3600_000;
  contato.visto = agora;

  const regra = escolherRegra(regras, texto);
  const atendente = regra?.acao === 'atendente';
  // Fora do horário: avisa uma vez por conversa; pedido de atendente recebe o aviso em vez de "já chamei a equipe".
  const avisoFora = !dentro && cfg.fora_horario ? cfg.fora_horario : null;
  if (novaConversa && cfg.boas_vindas && !atendente) respostas.push(cfg.boas_vindas);
  if (novaConversa && avisoFora && !atendente) respostas.push(avisoFora);

  if (regra) {
    if (atendente && avisoFora) {
      respostas.push(avisoFora);
      return { respostas, motivo: `regra:${regra.id}:fora_horario` };
    }
    if (regra.resposta) respostas.push(regra.resposta);
    if (atendente) contato.pausaAte = agora + Number(cfg.pausa_minutos ?? 30) * 60_000;
    return { respostas, motivo: `regra:${regra.id}`, atendente };
  }
  // "Não entendi" no máximo uma vez a cada 10 min por contato, e nunca junto com as boas-vindas.
  if (!novaConversa && cfg.resposta_padrao && agora - contato.padraoEm > 10 * 60_000) {
    contato.padraoEm = agora;
    respostas.push(cfg.resposta_padrao);
    return { respostas, motivo: 'padrao' };
  }
  return { respostas, motivo: novaConversa ? 'boas_vindas' : 'silencio' };
}
