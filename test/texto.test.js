import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizar, normalizarTelefone, preencher, saudacao, semNonoDigito } from '../src/texto.js';

test('normaliza acento, caixa e pontuação', () => {
  assert.equal(normalizar('  Endereço?! '), 'endereco');
  assert.equal(normalizar('Quanto CUSTA, moço'), 'quanto custa moco');
});

test('saudação pelo horário de Aracaju', () => {
  assert.equal(saudacao(new Date('2026-12-20T12:00:00Z')), 'Bom dia'); // 9h
  assert.equal(saudacao(new Date('2026-12-20T18:00:00Z')), 'Boa tarde'); // 15h
  assert.equal(saudacao(new Date('2026-12-20T23:30:00Z')), 'Boa noite'); // 20h30
});

test('preenche nome e saudação, e some com {nome} quando não tem nome', () => {
  const agora = new Date('2026-12-20T12:00:00Z');
  assert.equal(preencher('{saudacao}, {nome}! 👋', { nome: 'Maria Souza', agora }), 'Bom dia, Maria! 👋');
  assert.equal(preencher('{saudacao}, {nome}! 👋', { nome: '', agora }), 'Bom dia! 👋');
  assert.equal(preencher('{saudacao}, {nome}!', { nome: '🔥🔥', agora }), 'Bom dia!');
});

test('telefone em dígitos com DDI 55', () => {
  assert.equal(normalizarTelefone('(79) 99999-0000'), '5579999990000');
  assert.equal(normalizarTelefone('+55 79 99999-0000'), '5579999990000');
  assert.equal(normalizarTelefone('123'), null);
  assert.equal(semNonoDigito('5579999990000'), '557999990000');
  assert.equal(semNonoDigito('557933330000'), null);
});
