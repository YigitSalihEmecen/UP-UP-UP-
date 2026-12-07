// Multiplayer through Patch rooms: reliable messages for game events, fast updates (latest wins) for snapshots and aim.
const enc = new TextEncoder(), dec = new TextDecoder();
const FAST = new Set(['s', 'aim']);

export const available = () => !!window.patch?.rooms;
export const launchRoom = async () => (await window.patch?.getLaunch?.())?.room ?? null;

function wire(room, onMsg) {
  const post = (m, to) => FAST.has(m.t) && !to ? room.stream(enc.encode(JSON.stringify(m))) : room.send(m, to ? { to } : undefined);
  room.on('message', (m, from) => from && onMsg(from, m));
  room.on('stream', (bytes, from) => from && onMsg(from, JSON.parse(dec.decode(bytes))));
  room.on('error', e => console.warn('room:', e.code ?? e));
  return post;
}

export async function host({ name, onJoin, onLeave, onMsg }) {
  const room = await window.patch.rooms.create({ max: 4, name });
  const post = wire(room, onMsg);
  room.on('join', p => onJoin(p.id));
  room.on('leave', p => onLeave(p.id));
  return {
    id: room.me.id,
    name: room.me.name,
    code: room.code,
    send: (to, m) => post(m, to),
    broadcast: m => post(m),
    get size() { return room.players.length - 1; },
    invite: () => room.invite(),
    close: () => room.leave(),
  };
}

export async function join(code, { name, onMsg, onClose }) {
  const room = await window.patch.rooms.join(code, { name });
  let hostId = room.host;
  const post = wire(room, (from, m) => { if (m.t === 'welcome') hostId = from; onMsg(m); });
  room.on('leave', p => p.id === hostId && onClose());
  room.on('close', e => e.code !== 'left' && onClose());
  return { id: room.me.id, name: room.me.name, send: m => post(m, FAST.has(m.t) ? null : hostId), close: () => room.leave() };
}
