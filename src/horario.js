import { config } from './config.js';

// Horário de atendimento: segunda a sábado e domingo/feriado. Início vazio = fechado naquele dia.
const minutos = (hhmm) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '').trim());
  if (!m) return null;
  const v = Number(m[1]) * 60 + Number(m[2]);
  return v >= 0 && v <= 24 * 60 ? v : null;
};

function partes(agora, fuso) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: fuso, weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(agora).map((x) => [x.type, x.value]));
  return { semana: p.weekday, dia: `${p.day}/${p.month}`, min: Number(p.hour) * 60 + Number(p.minute) };
}

export const listaFeriados = (cfg) => String(cfg.feriados || '').split(/[\s,;]+/).map((d) => d.trim()).filter((d) => /^\d{2}\/\d{2}$/.test(d));

export function ehDomingoOuFeriado(cfg, agora = new Date(), fuso = config.fusoHorario) {
  const p = partes(agora, fuso);
  return p.semana === 'Sun' || listaFeriados(cfg).includes(p.dia);
}

export function dentroDoHorario(cfg, agora = new Date(), fuso = config.fusoHorario) {
  if (cfg.horario_ativo !== 'sim') return true;
  const p = partes(agora, fuso);
  const dom = p.semana === 'Sun' || listaFeriados(cfg).includes(p.dia);
  const ini = minutos(dom ? cfg.horario_dom_inicio : cfg.horario_semana_inicio);
  const fim = minutos(dom ? cfg.horario_dom_fim : cfg.horario_semana_fim);
  if (ini == null || fim == null || ini === fim) return false;
  return ini < fim ? p.min >= ini && p.min < fim : p.min >= ini || p.min < fim; // fim depois da meia-noite
}

const hora = (hhmm) => { const [h, m] = hhmm.split(':'); return `${Number(h)}h${m === '00' ? '' : m}`; };
const faixa = (ini, fim) => (minutos(ini) == null || minutos(fim) == null ? 'fechado' : `das ${hora(ini)} às ${hora(fim)}`);

// Texto pronto para o {horario} nas mensagens.
export const textoHorario = (cfg) =>
  `Segunda a sábado: ${faixa(cfg.horario_semana_inicio || '', cfg.horario_semana_fim || '')}\nDomingos e feriados: ${faixa(cfg.horario_dom_inicio || '', cfg.horario_dom_fim || '')}`;
