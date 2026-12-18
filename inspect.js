// ?inspect: a model review mode. Drag to orbit, right- or shift-drag to pan, wheel to zoom.
// The panel jumps between levels and their sections; window.inspect lets an agent drive the same camera.
import * as THREE from 'three';

const { camera, rig } = window.game;
const view = { target: new THREE.Vector3(0, 1.5, 0), yaw: 0.5, pitch: 0.15, dist: 4, follow: true, wire: false };

const css = document.createElement('style');
css.textContent = `
  body[data-inspect] #title, body[data-inspect] #hud { display: none !important; }
  #inspect { position: fixed; left: 12px; top: 12px; z-index: 30; width: 220px; max-height: calc(100vh - 24px); overflow: auto; background: var(--paper); border: 4px solid var(--ink); box-shadow: 6px 6px 0 var(--ink); font: 700 11px var(--mono); padding: 10px; }
  #inspect h4 { font: 13px var(--head); margin: 8px 0 6px; }
  #inspect h4:first-child { margin-top: 0; }
  #inspect button { display: block; width: 100%; text-align: left; font: 12px var(--head); border: 3px solid var(--ink); background: #fff; margin-top: -3px; padding: 5px 8px 4px; cursor: pointer; }
  #inspect button.on { background: var(--ink); color: var(--paper); }
  #inspect p { margin-top: 8px; opacity: .7; line-height: 1.4; }
`;
document.head.append(css);
document.body.toggleAttribute('data-inspect', true);

const panel = document.createElement('div');
panel.id = 'inspect';
document.body.append(panel);
const button = (label, on, fn) => { const b = document.createElement('button'); b.textContent = label; b.classList.toggle('on', !!on); b.onclick = fn; return b; };

function render() {
  panel.replaceChildren();
  const h = t => { const e = document.createElement('h4'); e.textContent = t; panel.append(e); };
  h('LEVEL');
  document.querySelectorAll('.lvl').forEach(l => panel.append(button(l.textContent, l.classList.contains('on'), () => { l.click(); setTimeout(() => { frameClimber(); render(); }, 1600); })));
  h('LOOK AT');
  panel.append(button('Climber', view.follow, () => { frameClimber(); render(); }));
  for (const s of window.game.level?.sections ?? []) panel.append(button(s.name, false, () => look([0, s.y + 1.5, 0], { dist: 9, yaw: 0.35, pitch: 0.05 })));
  h('VIEW');
  panel.append(button('Wireframe', view.wire, () => { wire(!view.wire); render(); }));
  const p = document.createElement('p');
  p.textContent = 'DRAG ORBIT · RIGHT/SHIFT-DRAG PAN · WHEEL ZOOM';
  panel.append(p);
}

function frameClimber() { view.follow = true; view.dist = 2.6; view.pitch = 0.1; }
function look(t, o = {}) { view.follow = false; view.target.set(...t); Object.assign(view, o); render(); }
function wire(on) {
  view.wire = on;
  window.game.scene.traverse(o => { if (!o.isMesh) return; for (const m of [].concat(o.material)) m.wireframe = on; });
}

const canvas = document.querySelector('canvas');
let drag = null;
canvas.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.shiftKey }; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointerup', () => { drag = null; });
canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('pointermove', e => {
  if (!drag) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  drag.x = e.clientX; drag.y = e.clientY;
  if (drag.pan) {
    view.follow = false;
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0), up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
    view.target.addScaledVector(right, -dx * view.dist * 0.0016).addScaledVector(up, dy * view.dist * 0.0016);
  } else {
    view.yaw -= dx * 0.006;
    view.pitch = THREE.MathUtils.clamp(view.pitch + dy * 0.006, -1.45, 1.45);
  }
});
canvas.addEventListener('wheel', e => { view.dist = THREE.MathUtils.clamp(view.dist * Math.exp(e.deltaY * 0.0012), 0.3, 80); }, { passive: true });

const cam = { p: [0, 0, 0], t: [0, 0, 0] };
const climber = new THREE.Vector3();
(function loop() {
  requestAnimationFrame(loop);
  if (view.follow) view.target.lerp(climber.set(rig.pos.x, rig.pos.y, rig.z), 0.2);
  const c = Math.cos(view.pitch);
  cam.t = view.target.toArray();
  cam.p = [view.target.x + view.dist * Math.sin(view.yaw) * c, view.target.y + view.dist * Math.sin(view.pitch), view.target.z + view.dist * Math.cos(view.yaw) * c];
  window.camOverride = cam;
})();

function sweep(seconds = 50, from = 0.5, to = Math.max(...(window.game.level?.sections ?? [{ y: 20 }]).map(s => s.y)) + 10) {
  const t0 = performance.now();
  view.follow = false;
  render();
  (function step() {
    const u = Math.min(1, (performance.now() - t0) / (seconds * 1000)), e = u * u * (3 - 2 * u);
    view.target.set(0, from + (to - from) * e, 1);
    view.yaw = 0.55 * Math.sin(u * Math.PI * 1.5);
    view.dist = 14 + 4 * Math.sin(u * Math.PI);
    view.pitch = 0.08;
    if (u < 1 && !view.follow) requestAnimationFrame(step);
  })();
}

render();
window.inspect = { view, look, wire, frameClimber, render, sweep };
