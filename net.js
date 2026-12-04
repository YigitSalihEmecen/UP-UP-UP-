// Peer-to-peer via PeerJS (WebRTC data channels; the public PeerJS server is only used to find each other).
const CDN = 'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js';

function lib() {
  if (window.Peer) return Promise.resolve(window.Peer);
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = CDN;
    s.onload = () => res(window.Peer);
    s.onerror = () => rej(new Error('could not load PeerJS'));
    document.head.append(s);
  });
}

const opened = (peer, ms = 10000) => new Promise((res, rej) => {
  peer.on('open', res);
  peer.on('error', rej);
  setTimeout(() => rej(new Error('signalling timeout')), ms);
});

export async function host({ onJoin, onLeave, onMsg }) {
  const Peer = await lib();
  const peer = new Peer();
  const id = await opened(peer);
  const conns = new Map();
  peer.on('connection', c => {
    c.on('open', () => { conns.set(c.peer, c); onJoin(c.peer); });
    c.on('data', d => onMsg(c.peer, d));
    const gone = () => { if (conns.delete(c.peer)) onLeave(c.peer); };
    c.on('close', gone);
    c.on('error', gone);
  });
  peer.on('disconnected', () => peer.reconnect());
  return {
    id,
    send: (to, m) => { const c = conns.get(to); if (c?.open) c.send(m); },
    broadcast: m => { for (const c of conns.values()) if (c.open) c.send(m); },
    get size() { return conns.size; },
    close: () => peer.destroy(),
  };
}

export async function join(room, { onMsg, onClose }) {
  const Peer = await lib();
  const peer = new Peer();
  const id = await opened(peer);
  const c = peer.connect(room, { reliable: true });
  await new Promise((res, rej) => {
    c.on('open', res);
    peer.on('error', rej);
    setTimeout(() => rej(new Error('room not found')), 12000);
  });
  c.on('data', onMsg);
  c.on('close', onClose);
  c.on('error', onClose);
  return { id, send: m => { if (c.open) c.send(m); }, close: () => peer.destroy() };
}
