import { BufferJSON, initAuthCreds, proto } from 'baileys';
import { q } from './db.js';

// Sessão do WhatsApp no Postgres: deploy e reinício não pedem QR de novo, e não precisa de disco.
const ler = async (chave) => {
  const { rows } = await q('SELECT valor FROM wa_auth WHERE chave=$1', [chave]);
  return rows[0] ? JSON.parse(rows[0].valor, BufferJSON.reviver) : null;
};
const gravar = (chave, v) => q(
  'INSERT INTO wa_auth(chave, valor) VALUES ($1,$2) ON CONFLICT (chave) DO UPDATE SET valor=excluded.valor, atualizado_em=now()',
  [chave, JSON.stringify(v, BufferJSON.replacer)],
);
const apagar = (chave) => q('DELETE FROM wa_auth WHERE chave=$1', [chave]);
export const limparSessao = () => q('DELETE FROM wa_auth');
export const temSessao = async () => (await q("SELECT 1 FROM wa_auth WHERE chave='creds'")).rowCount > 0;

export async function usePgAuthState() {
  const creds = (await ler('creds')) ?? initAuthCreds();
  return {
    state: {
      creds,
      keys: {
        get: async (tipo, ids) => {
          const saida = {};
          await Promise.all(ids.map(async (id) => {
            let v = await ler(`${tipo}-${id}`);
            if (tipo === 'app-state-sync-key' && v) v = proto.Message.AppStateSyncKeyData.fromObject(v);
            saida[id] = v;
          }));
          return saida;
        },
        set: async (dados) => {
          const tarefas = [];
          for (const tipo of Object.keys(dados)) {
            for (const id of Object.keys(dados[tipo])) {
              const v = dados[tipo][id];
              tarefas.push(v ? gravar(`${tipo}-${id}`, v) : apagar(`${tipo}-${id}`));
            }
          }
          await Promise.all(tarefas);
        },
      },
    },
    saveCreds: () => gravar('creds', creds),
  };
}
