// On-screen transmitter for phones and tablets: two virtual sticks plus a few
// buttons. Multi-touch via Pointer Events, so both thumbs work at once.
//
// Mode 2 (default): left = throttle (stays put) + rudder, right = elevator + aileron.
// Mode 1:           left = elevator + rudder,              right = throttle + aileron.

import { canFullscreen, isFullscreen, toggleFullscreen, onFullscreenChange } from '../ui/fullscreen.js';
const clamp = (v) => Math.max(-1, Math.min(1, v));

class Stick {
  /**
   * @param {HTMLElement} parent
   * @param {'left'|'right'} side
   */
  constructor(parent, side) {
    this.x = 0;
    this.y = 0;
    this.holdY = false; // throttle axis: no spring in y
    this.pointer = null;
    this.zone = document.createElement('div');
    this.zone.className = `stick-zone ${side}`;
    this.base = document.createElement('div');
    this.base.className = 'stick-base';
    this.knob = document.createElement('div');
    this.knob.className = 'stick-knob';
    this.base.append(this.knob);
    this.zone.append(this.base);
    parent.append(this.zone);

    this.zone.addEventListener('pointerdown', (e) => {
      if (this.pointer !== null) return;
      // Only grab touches on or just around the stick, not anywhere in the
      // big zone (a tap mid-screen mustn't slam the throttle open).
      const r = this.base.getBoundingClientRect();
      const radius = r.width / 2;
      if (Math.hypot(e.clientX - (r.left + radius), e.clientY - (r.top + radius)) > radius * 1.3) return;
      this.pointer = e.pointerId;
      this.zone.setPointerCapture(e.pointerId);
      this.zone.classList.add('active');
      this.#move(e);
      e.preventDefault();
    });
    this.zone.addEventListener('pointermove', (e) => {
      if (e.pointerId === this.pointer) this.#move(e);
    });
    const end = (e) => {
      if (e.pointerId !== this.pointer) return;
      this.pointer = null;
      this.zone.classList.remove('active');
      this.x = 0; // springs back to centre
      if (!this.holdY) this.y = 0;
      this.#render();
    };
    this.zone.addEventListener('pointerup', end);
    this.zone.addEventListener('pointercancel', end);
  }

  #move(e) {
    const r = this.base.getBoundingClientRect();
    const radius = r.width / 2;
    this.x = clamp((e.clientX - (r.left + radius)) / radius);
    this.y = clamp((e.clientY - (r.top + radius)) / radius);
    this.#render();
  }

  /** Throttle axis: -1 (top, full power) .. +1 (bottom, idle). */
  setHoldY(hold) {
    this.holdY = hold;
    if (hold && this.pointer === null) this.y = 1; // start at idle
    if (!hold && this.pointer === null) this.y = 0;
    this.#render();
  }

  setY(y) {
    if (this.pointer !== null) return;
    this.y = clamp(y);
    this.#render();
  }

  #render() {
    // Knob travel is the base radius.
    const k = this.base.clientWidth / 2 || 60;
    this.knob.style.transform = `translate(${this.x * k}px, ${this.y * k}px)`;
  }
}

export class TouchControls {
  /**
   * @param {object} opts { onAction(code), onMenu() }
   */
  constructor(opts) {
    this.opts = opts;
    this.mode = 0; // (none yet: setMode below)
    this.visible = false;
    this.root = document.createElement('div');
    this.root.id = 'touch';
    this.left = new Stick(this.root, 'left');
    this.right = new Stick(this.root, 'right');

    const bar = document.createElement('div');
    bar.className = 'touch-bar';
    const button = (label, title, fn, onTap = false) => {
      const b = document.createElement('button');
      b.textContent = label;
      b.title = title;
      // At once, on touching; or (onTap) once the finger lifts, for one that
      // opens something under the finger (else the lift taps that too).
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!onTap) fn();
      });
      if (onTap) {
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          fn();
        });
      }
      bar.append(b);
      return b;
    };
    button('CAM', 'Change camera', () => opts.onAction('KeyC'));
    button('VIEW', 'Watch the AI flyers in turn', () => opts.onAction('KeyV'));
    button('RESET', 'Reset aircraft', () => opts.onAction('KeyR'));
    button('ASSIST', 'Flight assist: manual / AS3X / SAFE', () => opts.onAction('KeyG'));
    // Only on a model that has them (setFlaps).
    this.flapsButton = button('FLAPS', 'Flaps: up / half / full', () => opts.onAction('KeyQ'));
    this.engineButton = button('ENGINE', 'Start or stop the engine', () => opts.onAction('KeyE'));
    this.setFlaps(false);
    // Full screen on and off (src/ui/fullscreen.js), where the browser can.
    if (canFullscreen()) {
      button(isFullscreen() ? 'WINDOW' : 'FULL', 'Full screen on and off', () => toggleFullscreen(), true);
      const fs = bar.lastChild;
      onFullscreenChange(() => (fs.textContent = isFullscreen() ? 'WINDOW' : 'FULL'));
    }
    button('☰', 'Menu', () => opts.onMenu(), true);
    this.root.append(bar);
    this.bar = bar;
    document.body.append(this.root);
    // The buttons fade out after a few seconds without a touch and come back
    // on the next one (while hidden, that touch only brings them back).
    this._idleTimer = 0;
    window.addEventListener('pointerdown', () => this.wake(), { capture: true });
    this.wake();
    this.setMode(2);
    this.setVisible(false);
  }

  setMode(mode) {
    mode = mode === 1 ? 1 : 2;
    // (Asked for on every change of setting: leave the sticks where they are.)
    if (this.mode === mode) return;
    const throttle = this.mode ? this.read().throttle : 0;
    this.mode = mode;
    this.left.setHoldY(this.mode === 2);
    this.right.setHoldY(this.mode === 1);
    this.root.dataset.mode = String(this.mode);
    this.setThrottle(throttle);
  }

  /** Put the throttle stick somewhere (0..1), unless a thumb is on it. */
  setThrottle(v) {
    (this.mode === 2 ? this.left : this.right).setY(1 - 2 * v);
  }

  /** Show the buttons and restart the hide timer. */
  wake() {
    this.bar.classList.remove('idle');
    clearTimeout(this._idleTimer);
    this._idleTimer = setTimeout(() => !this.keepAwake && this.bar.classList.add('idle'), 4000);
  }

  /** Keep the buttons showing (crashed or stuck in a tree: RESET is wanted). */
  setKeepAwake(v) {
    if (this.keepAwake === v) return;
    this.keepAwake = v;
    this.wake();
  }

  /** Show the engine's start button (a petrol model). */
  setEngine(v) {
    this.engineButton.style.display = v ? '' : 'none';
  }

  /** Show the flaps button (a model with flaps). */
  setFlaps(v) {
    this.flapsButton.style.display = v ? '' : 'none';
  }

  /** Hide the thumb sticks (a USB transmitter is plugged in); buttons stay. */
  setSticks(v) {
    if (this.root.classList.contains('no-sticks') !== !v) this.root.classList.toggle('no-sticks', !v);
  }

  setVisible(v) {
    this.visible = v;
    this.root.style.display = v ? '' : 'none';
    document.body.classList.toggle('touch', v);
  }

  /** Stick positions as transmitter channels. */
  read() {
    const L = this.left;
    const R = this.right;
    const thrStick = this.mode === 2 ? L : R;
    const pitchStick = this.mode === 2 ? R : L;
    return {
      roll: R.x,
      yaw: L.x,
      pitch: pitchStick.y, // pull back (down the screen) = up elevator
      throttle: (1 - thrStick.y) / 2,
    };
  }
}

/**
 * True on phones and tablets. Uses several signals because no single one is
 * reliable: the primary pointer being a finger, the browser's own "mobile"
 * hint, the user agent, and iPadOS (which reports itself as a Mac).
 * Touch-screen laptops with a mouse are not treated as mobile; if one is
 * actually flown by touch, main.js switches the sticks on at the first touch.
 */
export function isTouchDevice() {
  const mm = (q) => window.matchMedia && window.matchMedia(q).matches;
  const ua = navigator.userAgent || '';
  return (
    mm('(pointer: coarse)') ||
    mm('(hover: none) and (any-pointer: coarse)') ||
    navigator.userAgentData?.mobile === true ||
    /Android|iPhone|iPad|iPod|Mobile|Silk|Kindle/i.test(ua) ||
    (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) // iPadOS
  );
}
