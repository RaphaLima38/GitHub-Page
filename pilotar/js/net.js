// Online: dois jogadores, cada um no seu aparelho, ligados direto um no outro (WebRTC via PeerJS).
// Quem cria a sala recebe um código de 5 letras; o outro digita o código e entra. Cada um simula o
// próprio carro e manda a posição 20 vezes por segundo; o carro do outro é interpolado na tela.
const PJ = 'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js';
const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', PFX = 'pilotar-v2-';
let loading = null;
function loadPeer() {
  if (window.Peer) return Promise.resolve();
  if (!loading) loading = new Promise((ok, no) => {
    const s = document.createElement('script'); s.src = PJ; s.async = true;
    s.onload = ok; s.onerror = () => { loading = null; s.remove(); no(new Error('peerjs')); };
    document.head.append(s);
  });
  return loading;
}
const newCode = () => Array.from({ length: 5 }, () => ABC[Math.floor(Math.random() * ABC.length)]).join('');

export const Net = {
  peer: null, conn: null, host: false, code: '', rtt: 0, off: null, gen: 0,
  // eventos (main.js preenche): status(texto, tipo), message(m), open(), close(motivo)
  on: { status() {}, message() {}, open() {}, close() {} },
  get live() { return !!(this.conn && this.conn.open); },
  status(t, k = '') { this.on.status(t, k); },

  async create(tries = 0) {
    this.leave(true); const g = this.gen;
    this.status('Conectando ao servidor…');
    try { await loadPeer(); } catch (e) { this.status('Não deu para carregar o online. Verifique a internet.', 'err'); return; }
    if (g !== this.gen) return;
    const code = newCode(), peer = this.peer = new window.Peer(PFX + code.toLowerCase(), { debug: 0 });
    this.host = true;
    peer.on('open', () => { if (g !== this.gen) return; this.code = code; this.status(`Sala ${code} criada. Passe o código para o outro jogador.`, 'wait'); });
    peer.on('connection', conn => {
      if (this.live) { conn.on('open', () => { conn.send({ t: 'full' }); setTimeout(() => conn.close(), 400); }); return; }
      this.bind(conn, g);
    });
    peer.on('disconnected', () => { if (g === this.gen && !this.live) try { peer.reconnect(); } catch (e) {} });
    peer.on('error', e => {
      if (g !== this.gen) return;
      if (e.type === 'unavailable-id' && tries < 4) { this.create(tries + 1); return; }
      this.status(e.type === 'network' || e.type === 'server-error' || e.type === 'socket-error' ? 'Sem conexão com o servidor do online.' : 'Erro no online: ' + (e.type || 'desconhecido'), 'err');
    });
  },
  async join(code) {
    code = (code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length !== 5) { this.status('O código tem 5 letras/números.', 'err'); return; }
    this.leave(true); const g = this.gen;
    this.status(`Procurando a sala ${code}…`);
    try { await loadPeer(); } catch (e) { this.status('Não deu para carregar o online. Verifique a internet.', 'err'); return; }
    if (g !== this.gen) return;
    const peer = this.peer = new window.Peer({ debug: 0 }); this.host = false; this.code = code;
    const tm = setTimeout(() => { if (g === this.gen && !this.live) this.status('A sala não respondeu. Confira o código e tente de novo.', 'err'); }, 15000);
    peer.on('open', () => { if (g !== this.gen) return; this.bind(peer.connect(PFX + code.toLowerCase(), { reliable: true, serialization: 'json' }), g, tm); });
    peer.on('error', e => {
      if (g !== this.gen) return; clearTimeout(tm);
      this.status(e.type === 'peer-unavailable' ? `Sala ${code} não encontrada.` : e.type === 'network' || e.type === 'server-error' || e.type === 'socket-error' ? 'Sem conexão com o servidor do online.' : 'Erro no online: ' + (e.type || 'desconhecido'), 'err');
    });
  },
  bind(conn, g, tm) {
    conn.on('open', () => {
      if (g !== this.gen) { conn.close(); return; }
      clearTimeout(tm); this.conn = conn; this.off = null;
      this.pingT = setInterval(() => this.send({ t: 'ping', ts: performance.now() }), 2000);
      this.status(this.host ? `Jogador conectado na sala ${this.code}.` : `Conectado na sala ${this.code}.`, 'ok');
      this.on.open();
    });
    conn.on('data', m => {
      if (g !== this.gen || !m || typeof m !== 'object') return;
      if (m.t === 'ping') { this.send({ t: 'pong', ts: m.ts }); return; }
      if (m.t === 'pong') { this.rtt = performance.now() - m.ts; return; }
      if (m.t === 'full') { this.status('Essa sala já está cheia.', 'err'); this.leave(true); return; }
      this.on.message(m);
    });
    conn.on('close', () => { if (g !== this.gen || this.conn !== conn) return; this.drop('O outro jogador saiu.'); });
    conn.on('error', () => { if (g !== this.gen || this.conn !== conn) return; this.drop('A conexão caiu.'); });
  },
  drop(why) {
    clearInterval(this.pingT); this.conn = null;
    this.status(this.host && this.peer && !this.peer.destroyed ? `${why} A sala ${this.code} continua aberta.` : why, 'err');
    this.on.close(why);
  },
  send(m) { if (this.live) try { this.conn.send(m); } catch (e) {} },
  // sair da sala (quiet: sem avisar a tela)
  leave(quiet) {
    this.gen++; clearInterval(this.pingT);
    const was = this.live;
    try { if (this.conn) this.conn.close(); } catch (e) {}
    try { if (this.peer) this.peer.destroy(); } catch (e) {}
    this.conn = null; this.peer = null; this.code = ''; this.off = null;
    if (was) this.on.close('');
    if (!quiet) this.status('');
  },
};
