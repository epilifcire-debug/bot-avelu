import { test, after } from 'node:test';
import assert from 'node:assert/strict';

// Roda só com TEST_DATABASE_URL (Postgres de teste). Usa um schema próprio e apaga no fim.
const url = process.env.TEST_DATABASE_URL;
if (url) { process.env.DATABASE_URL = url; process.env.DB_SCHEMA = 'botleve_teste'; }
const { q, fecharBanco } = await import('../src/db.js');
const { garantirTabelas } = await import('../src/schema.js');
const fila = await import('../src/fila.js');

after(async () => { if (url) { await q('DROP SCHEMA IF EXISTS botleve_teste CASCADE'); await fecharBanco(); } });

test('tabelas, textos e regras iniciais (idempotente)', { skip: !url }, async () => {
  await q('DROP SCHEMA IF EXISTS botleve_teste CASCADE');
  await garantirTabelas(); await garantirTabelas();
  const r = await q('SELECT count(*)::int n FROM regras');
  assert.equal(r.rows[0].n, 4);
  const c = await q("SELECT valor FROM config WHERE chave='boas_vindas'");
  assert.match(c.rows[0].valor, /\{saudacao\}/);
});

test('fila: enfileira, não duplica pela chave, reserva sem pegar duas vezes e tenta de novo', { skip: !url }, async () => {
  const a = await fila.enfileirar({ telefone: '(79) 99999-0000', texto: 'Oi', chave: 'reserva-1' });
  const b = await fila.enfileirar({ telefone: '79999990000', texto: 'Oi de novo', chave: 'reserva-1' });
  assert.equal(a.id, b.id); assert.equal(b.repetida, true);
  await fila.enfileirar({ telefone: '79988887777', texto: 'Outra' });
  await assert.rejects(fila.enfileirar({ telefone: '12', texto: 'x' }), /telefone_invalido/);

  const [l1, l2] = await Promise.all([fila.reservarLote(5), fila.reservarLote(5)]);
  assert.equal(l1.length + l2.length, 2, 'cada mensagem é reservada uma vez só');
  const [x, y] = [...l1, ...l2];
  await fila.marcarEnviado(x.id);
  await fila.marcarFalha(y, 'whatsapp_desconectado');
  const s = await q('SELECT status, tentativas FROM saida WHERE id=$1', [y.id]);
  assert.deepEqual(s.rows[0], { status: 'pendente', tentativas: 1 });
  await fila.marcarFalha({ ...y, tentativas: 3 }, 'erro');
  assert.equal((await q('SELECT status FROM saida WHERE id=$1', [y.id])).rows[0].status, 'falhou');
  assert.deepEqual(await fila.resumo(), { enviado: 1, falhou: 1 });

  const re = await fila.enfileirar({ telefone: '79999990000', texto: 'x', chave: 'reserva-1' });
  assert.equal(re.repetida, true);
  // código de senha: sai na frente, some do banco depois de enviado e não sai depois de vencido
  await q("INSERT INTO saida(telefone, texto, sigiloso, criado_em) VALUES ('79999990001', 'codigo 123456', true, now()), ('79999990001', 'codigo 654321', true, now() - interval '11 minutes')");
  const [cod] = await fila.reservarLote(1);
  assert.match(cod.texto, /123456/);
  await fila.marcarEnviado(cod.id);
  assert.equal((await q("SELECT count(*)::int n FROM saida WHERE texto ~ '123456|654321'")).rows[0].n, 0);
});

test('banco derruba as conexões: o bot refaz a trava e segue vivo', { skip: !url }, async () => {
  const { pegarTrava } = await import('../src/trava.js');
  const minha = "SELECT pid FROM pg_locks WHERE locktype='advisory' AND granted AND pid IN (SELECT pid FROM pg_stat_activity WHERE datname=current_database())";
  const trava = await pegarTrava();
  try {
    const antes = (await q(minha)).rows.map((x) => x.pid);
    assert.equal(antes.length, 1);
    await q('SELECT pg_terminate_backend($1)', [antes[0]]);
    let depois = [];
    for (let i = 0; i < 50 && !depois.some((p) => p !== antes[0]); i++) { await new Promise((ok) => setTimeout(ok, 100)); depois = (await q(minha)).rows.map((x) => x.pid); }
    assert.equal(depois.length, 1); assert.notEqual(depois[0], antes[0]);
  } finally { await trava.end(); }
});
