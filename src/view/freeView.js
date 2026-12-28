// The view moved by hand, with the plane stopped where it is (Menu → Debug →
// Move the view by hand): to look at something closely, or take a picture.
//
// Drag to look round. The buttons (or W A S D, Q and E, or the arrow keys)
// move: slowly at first, faster the longer they're held. Two fingers slide
// the view sideways and up, and pinching (or the wheel) goes in and out.
import { Euler, MathUtils, Vector3 } from 'three';

const CLEAR = 0.15; // m: as near the ground as it goes
const SLOW = 1.5; // m/s, as you start to move,
const FAST = 60; // and after holding on for a while
const RAMP = 4; // s
const KEYS = {
  KeyW: 'forward', ArrowUp: 'forward', KeyS: 'back', ArrowDown: 'back', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', KeyE: 'up', KeyQ: 'down',
};
const WAY = { forward: [0, 0, 1], back: [0, 0, -1], left: [-1, 0, 0], right: [1, 0, 0], up: [0, 1, 0], down: [0, -1, 0] };

const _d = new Vector3();
const _r = new Vector3();
const _e = new Euler(0, 0, 0, 'YXZ');

export class FreeView {
  constructor(camera, heightAt, onDone = () => {}) {
    this.camera = camera;
    this.heightAt = heightAt;
    this.onDone = onDone;
    this.active = false;
    this.held = new Set(); // buttons
    this.moving = 0; // s
    this.fingers = new Map();
  }

  /** Take over from wherever the camera is now, levelled. */
  open() {
    if (this.active) return;
    this.active = true;
    _e.setFromQuaternion(this.camera.quaternion);
    this.yaw = _e.y;
    this.pitch = _e.x;
    this.held.clear();
    this.moving = 0;
    this.#show(true);
  }

  close() {
    if (!this.active) return;
    this.active = false;
    this.#show(false);
    this.onDone();
  }

  /** Turn by so many radians. */
  look(right, up) {
    this.yaw -= right;
    this.pitch = MathUtils.clamp(this.pitch + up, -1.55, 1.55);
  }

  /** Move so many metres: to the right, up, and the way you're looking. */
  shift(right, up, ahead) {
    this.#aim();
    this.camera.getWorldDirection(_d);
    _r.set(1, 0, 0).applyQuaternion(this.camera.quaternion);
    this.camera.position.addScaledVector(_d, ahead).addScaledVector(_r, right);
    this.camera.position.y += up;
  }

  /** `keys`: the codes of the keys held down. */
  update(dt, keys = new Set()) {
    const go = [0, 0, 0];
    const ways = new Set(this.held);
    for (const [k, way] of Object.entries(KEYS)) if (keys.has(k)) ways.add(way);
    for (const way of ways) WAY[way].forEach((v, i) => (go[i] += v));
    const on = go.some((v) => v);
    this.moving = on ? this.moving + dt : 0;
    const quick = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 3 : 1;
    const v = SLOW * (FAST / SLOW) ** Math.min(1, this.moving / RAMP) * quick * dt;
    if (on) this.shift(go[0] * v, go[1] * v, go[2] * v);
    const p = this.camera.position;
    p.y = Math.max(p.y, this.heightAt(p.x, p.z) + CLEAR);
    this.#aim();
    this.camera.updateProjectionMatrix(); // (the window may have been resized)
  }

  #aim() {
    this.camera.quaternion.setFromEuler(_e.set(this.pitch, this.yaw, 0));
  }

  // --- On the screen ---

  /** Without the buttons, for a clean picture; a tap brings them back. */
  setBare(bare) {
    document.body.classList.toggle('free-bare', bare);
  }

  #show(on) {
    if (typeof document === 'undefined') return;
    this.el ??= this.#make();
    this.el.hidden = !on;
    document.body.classList.toggle('free', on);
    this.setBare(false);
  }

  #make() {
    const root = document.createElement('div');
    root.id = 'free-view';
    const button = (label, title, cls) => {
      const b = document.createElement('button');
      b.textContent = label;
      b.title = title;
      b.className = cls;
      return b;
    };
    const pad = (cls, ways) => {
      const box = document.createElement('div');
      box.className = `free-pad ${cls}`;
      for (const [way, label, title] of ways) {
        const b = button(label, title, way);
        b.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          e.stopPropagation();
          b.setPointerCapture(e.pointerId);
          this.held.add(way);
        });
        for (const end of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(end, () => this.held.delete(way));
        box.append(b);
      }
      root.append(box);
    };
    pad('left', [['forward', '▲', 'Forward (W)'], ['left', '◀', 'Left (A)'], ['right', '▶', 'Right (D)'], ['back', '▼', 'Back (S)']]);
    pad('right', [['up', '⤒', 'Up (E)'], ['down', '⤓', 'Down (Q)']]);
    const bar = document.createElement('div');
    bar.className = 'free-bar';
    const hide = button('Hide buttons', 'For a clean picture; tap to bring them back (H)', '');
    hide.addEventListener('click', () => this.setBare(true));
    const done = button('Back to flying', 'Esc', '');
    done.addEventListener('click', () => this.close());
    for (const b of [hide, done]) b.addEventListener('pointerdown', (e) => e.stopPropagation());
    bar.append(hide, done);
    root.append(bar);

    root.addEventListener('pointerdown', (e) => {
      if (document.body.classList.contains('free-bare')) {
        this.setBare(false);
        return;
      }
      root.setPointerCapture(e.pointerId);
      this.fingers.set(e.pointerId, [e.clientX, e.clientY]);
    });
    root.addEventListener('pointermove', (e) => {
      const was = this.fingers.get(e.pointerId);
      if (!was) return;
      const [dx, dy] = [e.clientX - was[0], e.clientY - was[1]];
      const other = [...this.fingers].find(([id]) => id !== e.pointerId)?.[1];
      // (What's under the finger stays under it, near enough.)
      const turn = MathUtils.degToRad(this.camera.fov) / window.innerHeight;
      if (other) {
        const apart = Math.hypot(e.clientX - other[0], e.clientY - other[1]) - Math.hypot(was[0] - other[0], was[1] - other[1]);
        const p = this.camera.position;
        const step = MathUtils.clamp((p.y - this.heightAt(p.x, p.z)) / 200, 0.01, 0.3); // m a pixel
        this.shift(-dx * step * 0.5, dy * step * 0.5, apart * step * 2);
      } else this.look(-dx * turn, dy * turn);
      this.fingers.set(e.pointerId, [e.clientX, e.clientY]);
    });
    for (const end of ['pointerup', 'pointercancel', 'lostpointercapture']) root.addEventListener(end, (e) => this.fingers.delete(e.pointerId));
    root.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.shift(0, 0, -e.deltaY * 0.05);
    }, { passive: false });
    document.body.append(root);
    return root;
  }
}
