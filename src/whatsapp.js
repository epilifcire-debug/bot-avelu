import makeWASocket, { Browsers, DisconnectReason, fetchLatestBaileysVersion, isJidBroadcast, isJidGroup, isJidNewsletter, isJidStatusBroadcast, jidNormalizedUser } from 'baileys';
import { config } from './config.js';
import { q } from './db.js';
import { limparSessao, usePgAuthState } from './auth-state.js';
import { log, logBaileys } from './log.js';
import { criarMemoria, decidir } from './regras.js';
import { dentroDoHorario, textoHorario } from './horario.js';
import { faxina, marcarEnviado, marcarFalha, reservarLote } from './fila.js';
import { normalizarTelefone, preencher, semNonoDigito, tempoDigitando } from './texto.js';

const dorme = (ms) => new Promise((r) => setTimeout(r, ms));
const sorteio = (a, b) => Math.round(a + Math.random() * Math.max(0, b - a));
const ignorarJid = (jid) => isJidGroup(jid) || isJidBroadcast(jid) || isJidStatusBroadcast(jid) || isJidNewsletter(jid);

const textoDa = (m) => m?.conversation || m?.extendedTextMessage?.text || m?.ephemeralMessage?.message?.extendedTextMessage?.text
  || m?.ephemeralMessage?.message?.conversation || m?.buttonsResponseMessage?.selectedDisplayText
  || m?.listResponseMessage?.title || m?.imageMessage?.caption || m?.videoMessage?.caption || '';

// Conta que o WhatsApp já trata por LID recusa o envio pelo número com "bad-request": tenta de novo pelo LID.
export async function enviarOuLid(sock, jid, conteudo) {
  try { return await sock.sendMessage(jid, conteudo); } catch (e) {
    if (!/bad-request/i.test(e.message)) throw e;
    const lid = await Promise.resolve(sock.signalRepository?.lidMapping?.getLIDForPN?.(jid)).catch(() => null);
    if (!lid) throw e;
    log.info('Envio pelo número recusado; tentando pelo LID');
    return sock.sendMessage(lid, conteudo);
  }
}

export function criarBot() {
  const estado = { estado: 'iniciando', qr: null, qrSvg: null, numero: null, erro: null, desde: Date.now(), recebidas: 0, enviadas: 0 };
  const memoria = criarMemoria();
  const jids = new Map();
  let sock = null, tentativa = 0, qrs = 0, parando = false, filaRodando = false, timerFila = null, timerFaxina = null, timerPedidos = null, timerSinal = null, cacheCfg = null;

  const gravarEstado = (e) => q('UPDATE wa_estado SET estado=$1, numero=$2, qr=$3, envio_ligado=$4, atualizado_em=now() WHERE id=1', [e, estado.numero, estado.qrSvg, config.envioLigado]).catch(() => {});
  const mudar = (e, extra = {}) => { Object.assign(estado, { estado: e }, extra); gravarEstado(e); };

  async function lerCfg() {
    if (cacheCfg && Date.now() - cacheCfg.em < 15_000) return cacheCfg;
    const [c, r] = await Promise.all([q('SELECT chave, valor FROM config'), q('SELECT * FROM regras WHERE ativo ORDER BY ordem, id')]);
    cacheCfg = { em: Date.now(), cfg: Object.fromEntries(c.rows.map((x) => [x.chave, x.valor])), regras: r.rows };
    return cacheCfg;
  }
  const esquecerCfg = () => { cacheCfg = null; };

  async function conectar() {
    if (parando) return;
    clearTimeout(timerFila);
    mudar('conectando', { qr: null, qrSvg: null });
    try {
      const { state, saveCreds } = await usePgAuthState();
      const { version } = await fetchLatestBaileysVersion().catch(() => ({}));
      sock = makeWASocket({
        ...(version ? { version } : {}),
        auth: state,
        logger: logBaileys,
        browser: Browsers.ubuntu(config.nome),
        printQRInTerminal: false,
        markOnlineOnConnect: false,
        syncFullHistory: false,
        shouldSyncHistoryMessage: () => false,
        generateHighQualityLinkPreview: false,
        emitOwnEvents: false,
        shouldIgnoreJid: ignorarJid,
        enableRecentMessageCache: true,
        recentMessageCache: { maxMessages: 100, ttlMs: 30 * 60_000 },
        getMessage: async () => undefined,
      });
      const atual = sock;
      sock.ev.on('creds.update', saveCreds);
      sock.ev.on('connection.update', (u) => aoMudarConexao(atual, u).catch((e) => log.error(`conexão: ${e.message}`)));
      sock.ev.on('messages.upsert', (u) => aoReceber(atual, u).catch((e) => log.error(`mensagem recebida: ${e.message}`)));
    } catch (e) {
      log.error(`Falha ao iniciar o WhatsApp: ${e.message}`);
      mudar('erro', { erro: e.message });
      setTimeout(conectar, 30_000);
    }
  }

  async function aoMudarConexao(atual, { connection, qr, lastDisconnect }) {
    if (atual !== sock) return;
    if (qr) {
      qrs += 1;
      if (qrs > config.qrMaxTentativas) {
        log.info('QR code expirou sem leitura; o bot fica parado até você pedir um novo QR no app');
        mudar('qr_expirado', { qr: null, qrSvg: null });
        sock = null;
        atual.end(undefined);
        return;
      }
      const { default: QRCode } = await import('qrcode'); // só carrega na hora de parear
      const qrSvg = await QRCode.toString(qr, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
      mudar('aguardando_qr', { qr, qrSvg });
    }
    if (connection === 'open') {
      tentativa = 0; qrs = 0;
      estado.numero = jidNormalizedUser(atual.user?.id || '').split('@')[0] || null;
      mudar('conectado', { qr: null, qrSvg: null, erro: null, desde: Date.now() });
      log.info(`WhatsApp conectado (${mascarar(estado.numero)})`);
      agendarFila(1000);
    }
    if (connection === 'close') {
      clearTimeout(timerFila);
      sock = null;
      const codigo = lastDisconnect?.error?.output?.statusCode;
      if (parando) return;
      if (codigo === DisconnectReason.loggedOut) {
        log.warn('Sessão encerrada pelo celular; apagando a sessão e gerando QR novo');
        await limparSessao();
        estado.numero = null; qrs = 0;
        mudar('desconectado');
        setTimeout(conectar, 1500);
        return;
      }
      if (codigo === DisconnectReason.forbidden) {
        log.error('O WhatsApp recusou este número (403). O bot parou; confira o número no celular.');
        mudar('bloqueado', { erro: 'whatsapp_recusou_numero' });
        return;
      }
      const espera = codigo === DisconnectReason.connectionReplaced ? 60_000 : Math.min(60_000, 2000 * 2 ** tentativa++);
      log.warn(`Conexão caiu (código ${codigo ?? '?'}); reconectando em ${Math.round(espera / 1000)} s`);
      mudar('reconectando', { erro: lastDisconnect?.error?.message ?? null });
      setTimeout(conectar, espera);
    }
  }

  async function aoReceber(atual, { messages, type }) {
    if (type !== 'notify') return;
    for (const msg of messages) {
      const jid = msg.key?.remoteJid;
      if (!jid || ignorarJid(jid) || !msg.message) continue;
      const chaveContato = msg.key.remoteJidAlt || jid;
      if (msg.key.fromMe) {
        // Alguém da equipe respondeu pelo celular: o bot sai da conversa por um tempo.
        const { cfg } = await lerCfg();
        memoria.pegar(chaveContato).pausaAte = Date.now() + Number(cfg.pausa_minutos ?? 30) * 60_000;
        continue;
      }
      const texto = textoDa(msg.message).trim();
      estado.recebidas += 1;
      if (!texto) continue;
      if (config.marcarLido) atual.readMessages([msg.key]).catch(() => {});

      const nome = msg.pushName || '';
      const telefone = (msg.key.remoteJidAlt || '').endsWith('@s.whatsapp.net') ? msg.key.remoteJidAlt.split('@')[0]
        : jid.endsWith('@s.whatsapp.net') ? jid.split('@')[0] : null;
      const contato = memoria.pegar(chaveContato);
      const { cfg, regras } = await lerCfg();

      const liberado = !config.responderSoPara.length || (telefone && config.responderSoPara.some((n) => n === telefone || semNonoDigito(n) === telefone));
      if (!liberado || !config.responderLigado) continue;

      const { respostas } = decidir({ texto, contato, regras, cfg, dentro: dentroDoHorario(cfg) });
      const horario = textoHorario(cfg);
      for (const r of respostas) await responder(atual, jid, preencher(r, { nome, horario }));
    }
  }

  async function enviarTexto(atual, jid, texto) {
    if (atual !== sock || estado.estado !== 'conectado') throw new Error('whatsapp_desconectado');
    await atual.sendPresenceUpdate('composing', jid).catch(() => {});
    await dorme(tempoDigitando(texto));
    await atual.sendPresenceUpdate('paused', jid).catch(() => {});
    await enviarOuLid(atual, jid, { text: texto });
    estado.enviadas += 1;
  }

  const responder = (atual, jid, texto) => enviarTexto(atual, jid, texto).catch((e) => log.warn(`Não consegui responder: ${e.message}`));

  async function resolverJid(fone) {
    if (jids.has(fone)) return jids.get(fone);
    const tentar = async (n) => (await sock.onWhatsApp(n))?.[0]; // queda de rede sobe como erro e a fila tenta de novo
    let achado = await tentar(fone);
    if (!achado?.exists) { const alt = semNonoDigito(fone); if (alt) achado = await tentar(alt); }
    if (!achado?.exists) throw new Error('numero_sem_whatsapp');
    if (jids.size > 2000) jids.delete(jids.keys().next().value);
    jids.set(fone, achado.jid);
    return achado.jid;
  }

  function agendarFila(ms = config.fila.intervaloMs) {
    clearTimeout(timerFila);
    if (!config.envioLigado || parando) return;
    timerFila = setTimeout(cicloFila, ms);
  }

  async function cicloFila() {
    if (filaRodando || !sock || estado.estado !== 'conectado') return agendarFila();
    filaRodando = true;
    try {
      const lote = await reservarLote();
      for (const item of lote) {
        if (!sock || estado.estado !== 'conectado') { await marcarFalha({ ...item, tentativas: 0 }, 'whatsapp_desconectado'); continue; }
        try {
          const jid = await resolverJid(normalizarTelefone(item.telefone));
          await enviarTexto(sock, jid, item.texto);
          await marcarEnviado(item.id);
        } catch (e) {
          await marcarFalha(item, e.message);
          log.warn(`Envio #${item.id} falhou: ${e.message}`);
        }
        await dorme(sorteio(config.fila.pausaMinMs, config.fila.pausaMaxMs));
      }
    } catch (e) {
      log.error(`Fila de envio: ${e.message}`);
    } finally {
      filaRodando = false;
      agendarFila();
    }
  }

  function mascarar(n) { return n ? `${n.slice(0, 4)}…${n.slice(-4)}` : 'sem número'; }

  async function novoQr() {
    if (estado.estado === 'conectado') return false;
    qrs = 0; tentativa = 0;
    const antigo = sock; sock = null; antigo?.end(undefined);
    await conectar();
    return true;
  }

  // O app pede QR novo marcando no banco.
  async function atenderPedidoQr() {
    const { rowCount } = await q('UPDATE wa_estado SET pedir_qr=false WHERE id=1 AND pedir_qr');
    if (rowCount) await novoQr();
  }

  return {
    estado,
    async iniciar() {
      await conectar();
      timerFaxina = setInterval(() => { memoria.limpar(); faxina().catch(() => {}); }, 6 * 3600_000);
      timerFaxina.unref();
      // sinal de vida: o app só confia no QR e no "Conectado" se isto estiver recente
      timerSinal = setInterval(() => gravarEstado(estado.estado), 30_000);
      timerPedidos = setInterval(() => atenderPedidoQr().catch((e) => log.warn(`Pedido de QR: ${e.message}`)), 5000);
    },
    novoQr,
    async desconectar() {
      const antigo = sock; sock = null;
      try { await antigo?.logout(); } catch { /* sessão já encerrada */ }
      await limparSessao();
      estado.numero = null; qrs = 0; tentativa = 0;
      mudar('desconectado');
      setTimeout(conectar, 1500);
    },
    esquecerCfg,
    memoriaContatos: () => memoria.tamanho(),
    parar() {
      parando = true;
      clearTimeout(timerFila); clearInterval(timerFaxina); clearInterval(timerPedidos); clearInterval(timerSinal);
      sock?.end(undefined);
    },
  };
}
