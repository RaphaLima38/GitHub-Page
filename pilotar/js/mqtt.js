// Cliente MQTT 3.1.1 mínimo sobre WebSocket (só o que o online usa: conectar, assinar, publicar QoS 0,
// mensagem retida e "testamento" para quando a conexão cai). Funciona com servidores MQTT públicos.
const te = new TextEncoder(), td = new TextDecoder();
const str = s => { const b = te.encode(s); return [b.length >> 8, b.length & 255, ...b]; };
function packet(type, flags, body) {
  const out = [(type << 4) | flags]; let n = body.length;
  do { let d = n % 128; n = Math.floor(n / 128); if (n) d |= 128; out.push(d); } while (n);
  const u = new Uint8Array(out.length + body.length); u.set(out); u.set(body, out.length); return u;
}

export class Mqtt {
  constructor(url, { id, will, user, pass, keepalive = 25 } = {}) {
    Object.assign(this, { url, id: id || 'p' + Math.random().toString(36).slice(2, 12), will, user, pass, keepalive, buf: new Uint8Array(0), pid: 1, open: false });
    this.onmessage = () => {}; this.onclose = () => {};
  }
  connect(timeout = 8000) {
    return new Promise((ok, no) => {
      let ws; try { ws = this.ws = new WebSocket(this.url, ['mqtt']); } catch (e) { no(e); return; }
      ws.binaryType = 'arraybuffer';
      const tm = setTimeout(() => { no(new Error('timeout')); try { ws.close(); } catch (e) {} }, timeout);
      this.ack = rc => { clearTimeout(tm); if (rc) { no(new Error('connack ' + rc)); ws.close(); } else { this.open = true; this.ping = setInterval(() => this.send(packet(12, 0, [])), this.keepalive * 1000 * 0.8); ok(this); } };
      ws.onopen = () => {
        let flags = 0x02; const pay = [...str(this.id)];
        if (this.will) { flags |= 0x04 | (this.will.retain ? 0x20 : 0); pay.push(...str(this.will.topic), ...str(this.will.msg || '')); }
        if (this.user) { flags |= 0x80; pay.push(...str(this.user)); }
        if (this.pass) { flags |= 0x40; pay.push(...str(this.pass)); }
        this.send(packet(1, 0, [...str('MQTT'), 4, flags, this.keepalive >> 8, this.keepalive & 255, ...pay]));
      };
      ws.onmessage = e => this.feed(new Uint8Array(e.data));
      ws.onerror = () => { clearTimeout(tm); if (!this.open) no(new Error('ws')); };
      ws.onclose = () => { clearTimeout(tm); clearInterval(this.ping); const was = this.open; this.open = false; if (was) this.onclose(); else no(new Error('closed')); };
    });
  }
  send(u) { if (this.ws && this.ws.readyState === 1) this.ws.send(u); }
  sub(topic) { const id = this.pid++ & 0xffff || 1; this.send(packet(8, 2, [id >> 8, id & 255, ...str(topic), 0])); }
  pub(topic, msg, retain = false) { this.send(packet(3, retain ? 1 : 0, [...str(topic), ...te.encode(msg)])); }
  close() { this.open = false; clearInterval(this.ping); try { this.send(packet(14, 0, [])); this.ws.close(); } catch (e) {} }
  // os pacotes podem chegar juntos ou partidos: junta e lê um por um
  feed(chunk) {
    const b = new Uint8Array(this.buf.length + chunk.length); b.set(this.buf); b.set(chunk, this.buf.length);
    let p = 0;
    while (p < b.length) {
      let len = 0, mul = 1, q = p + 1, d;
      do { if (q >= b.length) { this.buf = b.slice(p); return; } d = b[q++]; len += (d & 127) * mul; mul *= 128; } while (d & 128);
      if (q + len > b.length) break;
      const type = b[p] >> 4, body = b.subarray(q, q + len);
      if (type === 2) this.ack(body[1]);
      else if (type === 3) {
        const tl = (body[0] << 8) | body[1], qos = (b[p] >> 1) & 3, off = 2 + tl + (qos ? 2 : 0);
        this.onmessage(td.decode(body.subarray(2, 2 + tl)), td.decode(body.subarray(off)), !!(b[p] & 1));
      }
      p = q + len;
    }
    this.buf = b.slice(p);
  }
}
