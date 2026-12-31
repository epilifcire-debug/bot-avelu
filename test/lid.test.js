import test from 'node:test';
import assert from 'node:assert/strict';
process.env.DATABASE_URL ||= 'postgres://x:x@localhost/x';
process.env.APP_DB_ROLE ||= 'x';
const { enviarOuLid } = await import('../src/whatsapp.js');

const falso = (erro, lid) => {
  const idas = [];
  return { idas, sendMessage: async (jid) => { idas.push(jid); if (erro && jid === 'num') throw new Error(erro); return 'ok'; }, signalRepository: { lidMapping: { getLIDForPN: async () => lid } } };
};

test('envio recusado pelo número vai pelo LID; outro erro sobe sem mandar duas vezes', async () => {
  const ok = falso(null, 'lid'); await enviarOuLid(ok, 'num', {}); assert.deepEqual(ok.idas, ['num']);
  const rec = falso('bad-request', 'lid'); assert.equal(await enviarOuLid(rec, 'num', {}), 'ok'); assert.deepEqual(rec.idas, ['num', 'lid']);
  const sem = falso('bad-request', null); await assert.rejects(enviarOuLid(sem, 'num', {}), /bad-request/);
  const rede = falso('Timed Out', 'lid'); await assert.rejects(enviarOuLid(rede, 'num', {}), /Timed Out/); assert.deepEqual(rede.idas, ['num']);
});
