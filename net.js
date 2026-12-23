// Multiplayer through Patch rooms: reliable messages for game events, fast updates (latest wins) for snapshots and aim.
// A phone that switches apps loses its room within seconds, so both sides walk back in by themselves and the room waits for them.
const enc = new TextEncoder(), dec = new TextDecoder();
const FAST = new Set(['s', 'aim']);
const KEEP = 120; // minutes an empty room waits
const sleep = ms => new Promise(r => setTimeout(r, ms));

export const available = () => !!window.patch?.rooms;
export const launchRoom = async () => (await window.patch?.getLaunch?.())?.room ?? null;

// one seat in a room that outlives its connection; `onSeat` runs each time we are (back) in
async function seat(open, { onMsg, onSeat, onPlayers, onClose }) {
  let room, done = false, stolen = 0;
  const enter = r => {
    room = r;
    r.on('message', (m, from) => from && onMsg(from, m));
    r.on('stream', (bytes, from) => from && onMsg(from, JSON.parse(dec.decode(bytes))));
    r.on('error', e => console.warn('room:', e.code ?? e));
    r.on('join', onPlayers);
    r.on('leave', onPlayers);
    r.on('close', e => { if (!done && r === room) back(e.code); });
  };
  async function back(why) {
    if (why === 'removed' || (why === 'joined_again' && ++stolen > 2)) return end(why);
    for (let n = 0; n < 40 && !done; n++) {
      await sleep(why === 'joined_again' ? 2500 : Math.min(500 * 2 ** n, 5000));
      if (done) return;
      try {
        const r = await window.patch.rooms.join(room.code);
        if (done) return r.leave();
        enter(r);
        return onSeat();
      } catch (e) { if (['room_not_found', 'room_full', 'room_needs_update'].includes(e.code)) return end(e.code); }
    }
    end('lost');
  }
  const end = why => { if (!done) { done = true; onClose(why); } };
  enter(await open());
  return {
    get room() { return room; },
    post(m, to) {
      if (done || room.status === 'closed') return;
      if (FAST.has(m.t)) room.stream(enc.encode(JSON.stringify(m)));
      else room.send(m, to ? { to } : undefined);
    },
    leave() { done = true; if (room.status !== 'closed') room.leave(); },
  };
}

// `code` takes a room of ours back, after a reload
export async function host({ name, code, onJoin, onLeave, onMsg, onClose }) {
  const here = new Set();
  let s = null, ready = false;
  const players = () => {
    if (!ready) return;
    const now = s.room.players.map(p => p.id).filter(id => id !== s.room.me.id);
    for (const id of here) if (!now.includes(id)) { here.delete(id); onLeave(id); }
    for (const id of now) if (!here.has(id)) { here.add(id); onJoin(id); }
  };
  const roll = () => { players(); s.post({ t: 'who' }); };
  s = await seat(async () => {
    if (!code) return window.patch.rooms.create({ max: 4, name, keep: KEEP });
    const r = await window.patch.rooms.join(code, { name });
    if (r.data?.host === r.me.id && !r.data.over) return r;
    r.leave();
    throw Object.assign(new Error('not our room'), { code: 'not_host' });
  }, { onMsg, onSeat: roll, onPlayers: players, onClose });
  if (!code) s.room.setData({ host: s.room.me.id });
  return {
    id: s.room.me.id,
    name: s.room.me.name,
    code: s.room.code,
    begin: () => { ready = true; roll(); },
    send: (to, m) => s.post(m, to),
    broadcast: m => s.post(m),
    get size() { return here.size; },
    invite: () => s.room.invite(),
    close() {
      s.post({ t: 'bye' });
      try { s.room.setData({ over: true }); } catch {} // the room may have made someone else its host while we were away
      s.leave();
    },
  };
}

export async function join(code, { name, hello, onMsg, onClose }) {
  let s = null;
  const hostId = () => s.room.data?.host ?? s.room.host;
  let heard = false;
  const greet = () => { heard = false; s.post(hello()); };
  const again = setInterval(() => !heard && s && greet(), 2000); // whatever is sent while either side reconnects is lost
  const stop = () => clearInterval(again);
  s = await seat(() => window.patch.rooms.join(code, { name }), {
    onMsg(from, m) {
      if (from !== hostId()) return;
      if (m.t === 'who') return greet();
      heard = true;
      onMsg(m);
    },
    onSeat: greet, onPlayers() {}, onClose: why => { stop(); onClose(why); },
  }).catch(e => { stop(); throw e; });
  const why = s.room.data?.over ? 'room_not_found' : hostId() === s.room.me.id ? 'same_player' : null;
  if (why) { stop(); s.leave(); throw Object.assign(new Error(why), { code: why }); }
  greet();
  return { id: s.room.me.id, name: s.room.me.name, send: m => s.post(m, hostId()), close: () => { stop(); s.leave(); } };
}
