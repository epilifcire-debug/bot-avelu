import { config, faltando } from './config.js';
import { log } from './log.js';
import { fecharBanco } from './db.js';
import { garantirTabelas } from './schema.js';
import { pegarTrava } from './trava.js';

const falta = faltando();
if (falta.length) {
  log.error(`Faltam variáveis no .env: ${falta.join(', ')}`);
  process.exit(1);
}

const { criarBot } = await import('./whatsapp.js');
const bot = criarBot();

const trava = await pegarTrava();
let saindo = false;
async function sair(sinal) {
  if (saindo) return;
  saindo = true;
  log.info(`Encerrando (${sinal})`);
  bot.parar();
  await trava.end().catch(() => {});
  await fecharBanco();
  process.exit(0);
}
process.on('SIGTERM', () => sair('SIGTERM'));
process.on('SIGINT', () => sair('SIGINT'));
process.on('unhandledRejection', (e) => log.error(`Promessa sem tratamento: ${e?.message || e}`));
// Deixa rastro no registro de qualquer queda, para não parar calado.
process.on('uncaughtException', (e) => { log.error(`Erro fatal: ${e?.stack || e}`); process.exit(1); });
process.on('exit', (codigo) => { if (codigo !== 0) log.error(`Processo saiu com código ${codigo}`); });

try {
  await garantirTabelas();
  await bot.iniciar();
  log.info(`Bot ${config.nome} v${config.versao} ligado, só pelo banco`);
  log.info(`Envio pela fila ${config.envioLigado ? 'LIGADO' : 'desligado'} · respostas automáticas ${config.responderLigado ? 'ligadas' : 'desligadas'}`);
} catch (e) {
  log.error(`Falha ao iniciar: ${e.message}`);
  process.exit(1);
}
