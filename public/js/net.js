// Room connection, with automatic reconnect to the same seat.

const FINAL = { 4001: 'elsewhere', 4003: 'full', 4004: 'gone' };

export async function createRoom() {
  const res = await fetch('/api/rooms', { method: 'POST' });
  if (!res.ok) throw new Error('Could not create a room');
  return (await res.json()).code;
}

export class Connection {
  constructor(code, name, { onState, onReact, onError, onStatus, onEnd }) {
    Object.assign(this, { code, name, onState, onReact, onError, onStatus, onEnd });
    this.key = `pile-on:${code}`;
    this.tries = 0;
    this.open();
  }

  open() {
    const url = new URL(`/api/rooms/${this.code}/ws`, location.href);
    url.protocol = url.protocol.replace('http', 'ws');
    const ws = (this.ws = new WebSocket(url));
    ws.onopen = () => {
      const tab = sessionStorage.getItem(this.key);
      const token = tab ?? localStorage.getItem(this.key) ?? undefined;
      ws.send(JSON.stringify({ t: 'join', name: this.name, token, sameTab: !!tab }));
    };
    ws.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      if (msg.t === 'welcome') {
        this.tries = 0;
        sessionStorage.setItem(this.key, msg.token);
        localStorage.setItem(this.key, msg.token);
        this.onStatus(true);
      } else if (msg.t === 'state') this.onState(msg);
      else if (msg.t === 'react') this.onReact(msg);
      else if (msg.t === 'error') this.onError(msg.message);
    };
    ws.onclose = (e) => {
      if (this.done) return;
      if (FINAL[e.code]) {
        this.done = true;
        this.onEnd(FINAL[e.code]);
        return;
      }
      this.onStatus(false);
      this.timer = setTimeout(() => this.open(), Math.min(8000, 500 * 2 ** this.tries++));
    };
  }

  send(msg) {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  leave() {
    this.done = true;
    clearTimeout(this.timer);
    this.send({ t: 'leave' });
    this.ws.close();
    sessionStorage.removeItem(this.key);
    localStorage.removeItem(this.key);
  }
}
