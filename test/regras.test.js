import { test } from 'node:test';
import assert from 'node:assert/strict';
import { casa, criarMemoria, decidir, escolherRegra } from '../src/regras.js';

const regras = [
  { id: 1, gatilho: 'menu|ajuda', tipo: 'exato', resposta: 'MENU', acao: 'responder', ativo: true, ordem: 10 },
  { id: 2, gatilho: 'preço|valor', tipo: 'contem', resposta: 'PRECO', acao: 'responder', ativo: true, ordem: 20 },
  { id: 3, gatilho: '3|atendente', tipo: 'exato', resposta: 'CHAMEI', acao: 'atendente', ativo: true, ordem: 30 },
  { id: 4, gatilho: 'oi', tipo: 'comeca', resposta: 'OI', acao: 'responder', ativo: false, ordem: 5 },
];
const cfg = { boas_vindas: 'BV', resposta_padrao: 'NAO_ENTENDI', pausa_minutos: '30', boas_vindas_horas: '12' };

test('comparação de gatilhos', () => {
  assert.ok(casa(regras[0], 'Menu!'));
  assert.ok(!casa(regras[0], 'menu de hoje'));
  assert.ok(casa(regras[1], 'qual o valor da aula?'));
  assert.ok(!casa(regras[1], 'valorizar'));
  assert.ok(casa({ gatilho: 'bom dia', tipo: 'comeca' }, 'Bom dia, tudo bem?'));
  assert.equal(escolherRegra(regras, 'oi tudo bem'), null, 'regra pausada não responde');
});

test('primeira mensagem: boas-vindas + regra; depois só a regra', () => {
  const mem = criarMemoria(); const c = mem.pegar('a'); const t0 = 1_000_000_000_000;
  assert.deepEqual(decidir({ texto: 'menu', contato: c, regras, cfg, agora: t0 }).respostas, ['BV', 'MENU']);
  assert.deepEqual(decidir({ texto: 'preço?', contato: c, regras, cfg, agora: t0 + 1000 }).respostas, ['PRECO']);
});

test('"não entendi" no máximo uma vez a cada 10 min', () => {
  const c = criarMemoria().pegar('b'); const t0 = 1_000_000_000_000;
  decidir({ texto: 'olá', contato: c, regras, cfg, agora: t0 });
  assert.deepEqual(decidir({ texto: 'blá', contato: c, regras, cfg, agora: t0 + 1000 }).respostas, ['NAO_ENTENDI']);
  assert.deepEqual(decidir({ texto: 'blé', contato: c, regras, cfg, agora: t0 + 2000 }).respostas, []);
  assert.deepEqual(decidir({ texto: 'bli', contato: c, regras, cfg, agora: t0 + 11 * 60_000 }).respostas, ['NAO_ENTENDI']);
});

test('chamar atendente pausa o bot naquele contato', () => {
  const c = criarMemoria().pegar('c'); const t0 = 1_000_000_000_000;
  assert.deepEqual(decidir({ texto: '3', contato: c, regras, cfg, agora: t0 }).respostas, ['CHAMEI']);
  assert.equal(decidir({ texto: 'menu', contato: c, regras, cfg, agora: t0 + 60_000 }).motivo, 'pausado');
  assert.deepEqual(decidir({ texto: 'menu', contato: c, regras, cfg, agora: t0 + 31 * 60_000 }).respostas, ['MENU']);
});

test('memória por contato tem limite', () => {
  const mem = criarMemoria(3); ['a', 'b', 'c', 'd'].forEach((k) => mem.pegar(k));
  assert.equal(mem.tamanho(), 3);
});

