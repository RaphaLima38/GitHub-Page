// Online: dois jogadores, cada um no seu aparelho. A sala é combinada por um servidor MQTT público (pela
// porta 443, como um site comum, então passa por redes de faculdade e 4G); as mensagens do jogo vão por ele
// e, quando a rede deixa, os dois aparelhos se ligam direto (WebRTC) para o carro do outro chegar mais rápido.
// Quem cria a sala recebe um código de 5 letras; a primeira letra diz qual servidor foi usado.
import { Mqtt } from './mqtt.js?v=2.9.2';

const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const BROKERS = [
  { url: 'wss://public.cloud.shiftr.io', user: 'public', pass: 'public' },
  { url: 'wss://broker.emqx.io:8084/mqtt' },
  { url: 'wss://broker.hivemq.com:8884/mqtt' },
];
const ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }, { urls: 'stun:stun.cloudflare.com:3478' }];
const rnd = () => Math.random().toString(36).slice(2, 10);
const now = () => performance.now();
const pick = i => { let c; do { c = Array.from({ length: 5 }, () => ABC[Math.floor(Math.random() * ABC.length)]).join(''); } while (ABC.indexOf(c[0]) % BROKERS.length !== i); return c; };

export function makeNet() {
  return {
    mq: null, busy: false, host: false, code: '', me: '', other: '', rtt: 0, off: null, jit: 0, gen: 0, lastRx: 0, k: 0,
    pc: null, dc: null, direct: false, roomSeen: false,
    // eventos (main.js preenche): status(texto, tipo), message(m), open(), close(motivo)
    on: { status() {}, message() {}, open() {}, close() {} },
    get live() { return !!(this.mq && this.mq.open && this.other); },
    get peer() { return this.mq || this.busy; },
    get delay() { return Math.max(100, Math.min(350, 70 + 2 * this.jit)); },   // atraso da interpolação do carro do outro
    status(t, k = '') { this.on.status(t, k); },
    topic(s) { return 'pilotar/v2/' + this.code + '/' + s; },
    async connect(i, will) { const b = BROKERS[i], m = new Mqtt(b.url, { user: b.user, pass: b.pass, id: this.me, will }); await m.connect(7000); return m; },

    async create() {
      this.leave(true); const g = this.gen; this.host = true; this.me = 'h' + rnd(); this.busy = true;
      this.status('Criando a sala…');
      for (let i = 0; i < BROKERS.length; i++) {
        this.code = pick(i);
        let m; try { m = await this.connect(i, { topic: this.topic('room'), msg: '', retain: true }); } catch (e) { if (g !== this.gen) return; continue; }
        if (g !== this.gen) { m.close(); return; }
        this.busy = false; this.attach(m, g); m.sub(this.topic('h'));
        m.pub(this.topic('room'), JSON.stringify({ id: this.me, at: Date.now() }), true);   // fica guardada: diz que a sala existe
        this.status(`Sala ${this.code} criada. Passe o código para o outro jogador e espere ele entrar.`, 'wait');
        return;
      }
      if (g === this.gen) { this.busy = false; this.code = ''; this.status('Não deu para abrir a sala: sem conexão com os servidores do online.', 'err'); }
    },
    async join(code) {
      code = (code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (code.length !== 5 || [...code].some(c => !ABC.includes(c))) { this.status('O código tem 5 letras/números (sem I, O, 0 e 1).', 'err'); return; }
      this.leave(true); const g = this.gen; this.host = false; this.code = code; this.me = 'g' + rnd(); this.busy = true;
      this.status(`Procurando a sala ${code}…`);
      let m; try { m = await this.connect(ABC.indexOf(code[0]) % BROKERS.length, { topic: this.topic('h'), msg: JSON.stringify({ t: 'bye', from: this.me }) }); }
      catch (e) { if (g === this.gen) { this.busy = false; this.code = ''; this.status(`Não achei a sala ${code}: confira o código (ou a internet).`, 'err'); } return; }
      if (g !== this.gen) { m.close(); return; }
      this.busy = false; this.attach(m, g); m.sub(this.topic('g')); m.sub(this.topic('room'));
      this.jt = setTimeout(() => {
        if (g !== this.gen || this.other) return;
        const t = this.roomSeen ? `A sala ${code} não respondeu (quem criou pode ter fechado o jogo).` : `Sala ${code} não encontrada. Confira o código.`;
        this.leave(true); this.status(t, 'err');
      }, 7000);
    },
    attach(m, g) {
      this.mq = m; this.lastRx = now();
      m.onmessage = (t, s) => { if (g === this.gen) this.rx(t, s); };
      m.onclose = () => { if (g === this.gen) this.drop('A conexão com o servidor do online caiu.'); };
      this.tick = setInterval(() => this.beat(), 1000);
    },
    rx(topic, s) {
      if (topic.endsWith('/room')) {   // convidado: a sala existe (ou acabou de fechar)
        if (this.host) return;
        if (!s) { if (this.other) this.drop('Quem criou a sala saiu.'); return; }
        if (!this.roomSeen) { this.roomSeen = true; this.status(`Sala ${this.code} encontrada. Entrando…`); this.pubTo({ t: 'join' }); }
        return;
      }
      let m; try { m = JSON.parse(s); } catch (e) { return; }
      if (!m || typeof m !== 'object' || m.from === this.me || (m.to && m.to !== this.me)) return;
      if (this.host && m.t === 'join') {
        if (this.other && this.other !== m.from && now() - this.lastRx < 9000) { this.mq.pub(this.topic('g'), JSON.stringify({ t: 'full', from: this.me, to: m.from })); return; }
        const fresh = this.other !== m.from; this.other = m.from; this.lastRx = now(); this.pubTo({ t: 'welcome' });
        if (fresh) this.opened();
        return;
      }
      if (!this.host && m.t === 'welcome') { if (this.other) return; clearTimeout(this.jt); this.other = m.from; this.lastRx = now(); this.opened(); return; }
      if (!this.host && m.t === 'full') { this.leave(true); this.status('Essa sala já está cheia.', 'err'); return; }
      if (m.from !== this.other) return;
      this.lastRx = now(); this.handle(m);
    },
    handle(m) {
      if (m.t === 'ping') { this.send({ t: 'pong', ts: m.ts }); return; }
      if (m.t === 'pong') { this.rtt = now() - m.ts; return; }
      if (m.t === 'bye') { this.drop('O outro jogador saiu.'); return; }
      if (m.t === 'rtc') { this.rtcSignal(m); return; }
      this.on.message(m);
    },
    opened() {
      this.off = null; this.jit = 0; this.rtt = 0;
      this.status(this.host ? `Jogador conectado na sala ${this.code}.` : `Conectado na sala ${this.code}.`, 'ok');
      this.on.open();
      if (this.host) this.rtcStart();
    },
    beat() {
      if (!this.other) return;
      if (now() - this.lastRx > 9000) { this.drop('O outro jogador parou de responder.'); return; }
      if (++this.k % 2 === 0) this.send({ t: 'ping', ts: now() });
    },
    drop(why) {
      if (this.host && this.mq && this.mq.open) {   // quem criou continua com a sala aberta
        const was = !!this.other; this.other = ''; this.closeRtc();
        this.status(was ? `${why} A sala ${this.code} continua aberta.` : why, 'err');
        if (was) this.on.close(why);
      } else { this.leave(true); this.status(why, 'err'); }
    },
    pubTo(m) { if (!this.mq) return; m.from = this.me; if (this.other) m.to = this.other; this.mq.pub(this.topic(this.host ? 'g' : 'h'), JSON.stringify(m)); },
    // estado do carro (20x por segundo) vai pelo caminho direto quando ele existe; o resto vai pelo servidor
    send(m) {
      if (!this.live) return;
      if (m.t === 's' && this.dc && this.dc.readyState === 'open') { try { this.dc.send(JSON.stringify(m)); return; } catch (e) {} }
      this.pubTo(m);
    },
    leave(quiet) {
      this.gen++; clearInterval(this.tick); clearTimeout(this.jt); this.closeRtc();
      const was = !!this.other, m = this.mq;
      if (m) { try { if (m.open) { if (this.other) this.pubTo({ t: 'bye' }); if (this.host) m.pub(this.topic('room'), '', true); } m.close(); } catch (e) {} }
      Object.assign(this, { mq: null, busy: false, other: '', code: '', off: null, roomSeen: false });
      if (was) this.on.close('');
      if (!quiet) this.status('');
    },

    // ligação direta (WebRTC): oferta e resposta trocadas pelo servidor; se não abrir, segue tudo pelo servidor
    async rtcStart() {
      if (typeof RTCPeerConnection === 'undefined') return;
      this.closeRtc();
      try {
        const g = this.gen, pc = this.pc = new RTCPeerConnection({ iceServers: ICE });
        this.dcBind(pc.createDataChannel('s', { ordered: false, maxRetransmits: 0 }), g);
        await pc.setLocalDescription(await pc.createOffer()); await this.gathered(pc);
        if (g === this.gen && this.pc === pc) this.pubTo({ t: 'rtc', type: 'offer', sdp: pc.localDescription.sdp });
      } catch (e) { this.closeRtc(); }
    },
    async rtcSignal(m) {
      if (typeof RTCPeerConnection === 'undefined' || typeof m.sdp !== 'string') return;
      try {
        if (m.type === 'offer' && !this.host) {
          this.closeRtc();
          const g = this.gen, pc = this.pc = new RTCPeerConnection({ iceServers: ICE });
          pc.ondatachannel = e => this.dcBind(e.channel, g);
          await pc.setRemoteDescription({ type: 'offer', sdp: m.sdp });
          await pc.setLocalDescription(await pc.createAnswer()); await this.gathered(pc);
          if (g === this.gen && this.pc === pc) this.pubTo({ t: 'rtc', type: 'answer', sdp: pc.localDescription.sdp });
        } else if (m.type === 'answer' && this.host && this.pc && this.pc.signalingState === 'have-local-offer') await this.pc.setRemoteDescription({ type: 'answer', sdp: m.sdp });
      } catch (e) { this.closeRtc(); }
    },
    gathered(pc) {
      return new Promise(r => {
        if (pc.iceGatheringState === 'complete') { r(); return; }
        const t = setTimeout(r, 2500);
        pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); r(); } });
      });
    },
    dcBind(dc, g) {
      dc.onopen = () => { if (g === this.gen) { this.dc = dc; this.direct = true; } };
      dc.onclose = () => { if (this.dc === dc) { this.dc = null; this.direct = false; } };
      dc.onmessage = e => {
        if (g !== this.gen) return; let m; try { m = JSON.parse(e.data); } catch (x) { return; }
        if (m && typeof m === 'object') { this.lastRx = now(); this.handle(m); }
      };
    },
    closeRtc() {
      try { if (this.dc) this.dc.close(); } catch (e) {}
      try { if (this.pc) this.pc.close(); } catch (e) {}
      this.dc = null; this.pc = null; this.direct = false;
    },
  };
}
export const Net = makeNet();
