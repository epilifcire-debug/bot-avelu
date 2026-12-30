import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dentroDoHorario, textoHorario } from '../src/horario.js';
import { criarMemoria, decidir } from '../src/regras.js';
import { preencher } from '../src/texto.js';

const cfg = {
  horario_ativo: 'sim', horario_semana_inicio: '09:00', horario_semana_fim: '18:00',
  horario_dom_inicio: '', horario_dom_fim: '', feriados: '25/12, 01/01',
  boas_vindas: 'BV', resposta_padrao: 'NAO', fora_horario: 'FECHADO', pausa_minutos: '30', boas_vindas_horas: '12',
};
// Horários em UTC; Aracaju é UTC-3.
const seg10h = new Date('2026-12-21T13:00:00Z'); // segunda 10h
const seg20h = new Date('2026-12-21T23:00:00Z'); // segunda 20h
const dom10h = new Date('2026-12-20T13:00:00Z'); // domingo 10h
const natal10h = new Date('2026-12-25T13:00:00Z'); // sexta de Natal, 10h

test('aberto e fechado pelo horário de Aracaju, com domingo e feriado', () => {
  assert.equal(dentroDoHorario(cfg, seg10h), true);
  assert.equal(dentroDoHorario(cfg, seg20h), false);
  assert.equal(dentroDoHorario(cfg, dom10h), false, 'domingo sem horário = fechado');
  assert.equal(dentroDoHorario(cfg, natal10h), false, 'feriado segue o domingo');
  assert.equal(dentroDoHorario({ ...cfg, horario_dom_inicio: '08:00', horario_dom_fim: '12:00' }, natal10h), true);
  assert.equal(dentroDoHorario({ ...cfg, horario_ativo: 'nao' }, seg20h), true, 'desligado = sempre aberto');
  assert.equal(dentroDoHorario({ ...cfg, horario_semana_inicio: '22:00', horario_semana_fim: '02:00' }, new Date('2026-12-22T04:00:00Z')), true, 'vira a meia-noite');
});

test('texto do {horario}', () => {
  assert.equal(textoHorario(cfg), 'Segunda a sábado: das 9h às 18h\nDomingos e feriados: fechado');
  assert.equal(textoHorario({ ...cfg, horario_semana_inicio: '08:30' }).split('\n')[0], 'Segunda a sábado: das 8h30 às 18h');
  assert.equal(preencher('Horário:\n{horario}', { horario: 'X' }), 'Horário:\nX');
});

test('fora do horário: avisa uma vez na conversa e não promete atendente', () => {
  const regras = [{ id: 1, gatilho: '3', tipo: 'exato', resposta: 'CHAMEI', acao: 'atendente', ativo: true, ordem: 1 },
    { id: 2, gatilho: 'menu', tipo: 'exato', resposta: 'MENU', acao: 'responder', ativo: true, ordem: 2 }];
  const c = criarMemoria().pegar('x'); const t0 = 1_000_000_000_000;
  assert.deepEqual(decidir({ texto: 'oi', contato: c, regras, cfg, agora: t0, dentro: false }).respostas, ['BV', 'FECHADO']);
  assert.deepEqual(decidir({ texto: 'menu', contato: c, regras, cfg, agora: t0 + 1000, dentro: false }).respostas, ['MENU']);
  assert.deepEqual(decidir({ texto: '3', contato: c, regras, cfg, agora: t0 + 2000, dentro: false }).respostas, ['FECHADO']);
  assert.equal(c.pausaAte, 0, 'fora do horário o bot não sai da conversa');
  assert.deepEqual(decidir({ texto: '3', contato: c, regras, cfg, agora: t0 + 3000, dentro: true }).respostas, ['CHAMEI']);
});
