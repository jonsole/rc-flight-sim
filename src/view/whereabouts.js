// Where you are, to report something by (Menu → Debug → Show position):
// metres east and south of the field's origin, and headings as on a compass.
import { Vector3 } from 'three';

const _d = new Vector3();
const compass = (x, z) => (Math.round((Math.atan2(x, -z) * 180) / Math.PI) + 360) % 360;
const m = (v) => (Math.round(v * 10) / 10 || 0).toFixed(1);
const at = (x, z) => `x ${m(x)}, z ${m(z)}`;

/** Where a line of sight from `p` along `d` meets the ground (or water) within `far` m: [x, z, distance], or null. */
export function lookedAt(p, d, heightAt, far = 3000) {
  let was = 0;
  for (let s = 0.5; s < far; s += Math.max(0.5, s * 0.02)) {
    if (p.y + d.y * s <= heightAt(p.x + d.x * s, p.z + d.z * s)) {
      let hi = s;
      for (let k = 0; k < 12; k++) {
        const mid = (was + hi) / 2;
        if (p.y + d.y * mid <= heightAt(p.x + d.x * mid, p.z + d.z * mid)) hi = mid;
        else was = mid;
      }
      return [p.x + d.x * hi, p.z + d.z * hi, hi];
    }
    was = s;
  }
  return null;
}

/**
 * The lines to show: `field` its id, `plane` the aeroplane being watched
 * ({ position, orientation }), `camera`, `view` the camera's name.
 */
export function whereabouts({ field, plane, camera, view, heightAt }) {
  const p = plane.position;
  _d.set(1, 0, 0).applyQuaternion(plane.orientation);
  const c = camera.position;
  const lines = [
    `Field ${field}`,
    `Plane ${at(p.x, p.z)}, ${m(p.y - heightAt(p.x, p.z))} m up, heading ${compass(_d.x, _d.z)}°`,
  ];
  camera.getWorldDirection(_d);
  const tilt = Math.round((Math.asin(Math.max(-1, Math.min(1, _d.y))) * 180) / Math.PI);
  lines.push(`Camera (${view}) ${at(c.x, c.z)}, ${m(c.y - heightAt(c.x, c.z))} m up, facing ${compass(_d.x, _d.z)}°, ${Math.abs(tilt)}° ${tilt < 0 ? 'down' : 'up'}`);
  const hit = lookedAt(c, _d, heightAt);
  if (hit) lines.push(`Middle of the view ${at(hit[0], hit[1])}, ${Math.round(hit[2])} m away`);
  return lines;
}

/** The box on the screen; tap it to copy it. */
export class PositionBox {
  constructor(onCopied) {
    this.el = document.createElement('button');
    this.el.id = 'where';
    this.el.title = 'Copy';
    this.el.hidden = true;
    this.el.onclick = async () => {
      this.el.blur(); // (or Space would press it again)
      try {
        await navigator.clipboard.writeText(this.text);
        onCopied('Position copied');
      } catch {
        onCopied('Copying isn\'t allowed here');
      }
    };
    document.body.append(this.el);
    this.text = '';
    this.next = 0;
  }

  /** `lines`: a function giving them (called a few times a second). */
  update(on, now, lines) {
    if (this.el.hidden === on) this.el.hidden = !on;
    if (!on || now < this.next) return;
    this.next = now + 200;
    const text = lines().join('\n');
    if (text !== this.text) this.el.textContent = this.text = text;
  }
}
