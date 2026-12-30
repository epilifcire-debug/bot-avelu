import { config } from './config.js';

// Normaliza para comparar gatilhos: minúsculas, sem acento, sem pontuação nas pontas.
export const normalizar = (t = '') => String(t)
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .replace(/[^\p{L}\p{N}\s]/gu, ' ')
  .replace(/\s+/g, ' ')
  .trim();

export function saudacao(agora = new Date(), fuso = config.fusoHorario) {
  const h = Number(new Intl.DateTimeFormat('pt-BR', { hour: 'numeric', hourCycle: 'h23', timeZone: fuso }).format(agora));
  if (h >= 5 && h < 12) return 'Bom dia';
  if (h >= 12 && h < 18) return 'Boa tarde';
  return 'Boa noite';
}

const primeiroNome = (nome) => {
  const p = String(nome || '').trim().split(/\s+/)[0] || '';
  return p && /\p{L}/u.test(p) ? p.slice(0, 30) : '';
};

// {nome} vira o primeiro nome do contato; sem nome, a frase continua natural ("Boa tarde! 👋").
export function preencher(texto, { nome, agora, horario = '' } = {}) {
  const n = primeiroNome(nome);
  let t = String(texto || '');
  t = n ? t.replaceAll('{nome}', n) : t.replace(/,?\s*\{nome\}/g, '');
  return t.replaceAll('{saudacao}', saudacao(agora)).replaceAll('{horario}', horario).replaceAll('{bot}', config.nome);
}

// Telefone em dígitos com DDI. Aceita "(79) 99999-0000", "79999990000", "+55 79 ...".
export function normalizarTelefone(v) {
  let d = String(v ?? '').replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.length === 10 || d.length === 11) d = `55${d}`;
  if (d.length < 10 || d.length > 15) return null;
  return d;
}

// Brasil: alguns números antigos existem no WhatsApp sem o nono dígito.
export function semNonoDigito(d) {
  if (d.startsWith('55') && d.length === 13 && d[4] === '9') return d.slice(0, 4) + d.slice(5);
  return null;
}

// Tempo de "digitando…" proporcional ao tamanho da resposta, para a conversa soar natural.
export const tempoDigitando = (texto) => Math.min(3000, 700 + String(texto).length * 22);
