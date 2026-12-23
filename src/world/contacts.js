// Skylight blocked at the base of scenery, independent of time of day.
// Rasterise once at site load/edit. Canvas +z runs down the page.
import { CanvasTexture } from 'three';
import { clubToWorld } from '../sim/location.js';
import { crownOf } from '../sim/treeShapes.js';

const span = 640, size = 1024;
export const contactMap = { value: null };

export function bakeContacts(ob) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, size, size);
  ctx.translate(size/2, size/2);
  ctx.scale(size/span, size/span);
  ctx.fillStyle = '#fff';
  const ellipse = (x, z, w, d, strength) => {
    if (Math.abs(x) > span/2+w || Math.abs(z) > span/2+d) return;
    ctx.globalAlpha = strength;
    ctx.beginPath();
    ctx.ellipse(x, z, w, d, 0, 0, Math.PI*2);
    ctx.fill();
  };
  for (const t of ob.trees) {
    const r = Math.max(.5, crownOf(t).radius * .65);
    ellipse(t.x, t.z, r, r, .52);
  }
  for (const b of ob.bushes) ellipse(b.x, b.z, b.w*.8, b.w*.8, .66);
  for (const c of ob.cars) ellipse(c.x, c.z, 1.18, 2.35, 1);
  for (const t of ob.tents) ellipse(t.x, t.z, t.r, t.r, .94);
  ctx.globalAlpha = 1;
  function footprint(points) {
    ctx.beginPath();
    for (const [x,z] of points) ctx.lineTo(x,z);
    ctx.closePath();
    ctx.fill();
  }
  for (const b of ob.buildings) footprint(b.pts);
  for (const b of [ob.hut, ob.container]) {
    if (!b) continue;
    const u = (b.l ?? b.w)/2, v = (b.d ?? b.w)/2;
    footprint([[-u,-v],[u,-v],[u,v],[-u,v]].map(([x,z]) => clubToWorld(b.x+x,b.z+z)));
  }
  const result = document.createElement('canvas');
  result.width = result.height = size;
  const out = result.getContext('2d');
  out.filter = 'blur(2px)';
  out.drawImage(canvas, 0, 0);
  out.filter = 'blur(0.65px)';
  out.globalAlpha = .47;
  out.drawImage(canvas, 0, 0);
  contactMap.value?.dispose();
  contactMap.value = new CanvasTexture(result);
  contactMap.value.flipY = false;
  contactMap.value.needsUpdate = true;
}

export const CONTACT_GLSL = `
  vec2 contactUV = vGroundWorld.xz / ${span}.0;
  float contact = texture2D(contactMap, contactUV + 0.5).r;
  contact *= 1.0 - smoothstep(0.42, 0.495, max(abs(contactUV.x), abs(contactUV.y)));
  outgoingLight *= vec3(1.0) - vec3(0.78, 0.73, 0.63) * contact;
`;
