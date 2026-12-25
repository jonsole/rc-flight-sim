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
    // Broad canopy shade with a denser core at the root flare.
    ellipse(t.x, t.z, r * 1.22, r * 1.22, .39);
    const root = Math.min(1.6, .55 + r * .23);
    ellipse(t.x, t.z, root, root, .95);
  }
  for (const b of ob.bushes) {
    ellipse(b.x, b.z, b.w, b.w, .52);
    ellipse(b.x, b.z, b.w * .68, b.w * .68, .86);
  }
  for (const c of ob.cars) ellipse(c.x, c.z, 1.18, 2.35, 1);
  for (const t of ob.tents) ellipse(t.x, t.z, t.r, t.r, .94);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = '#fff';
  ctx.lineJoin = 'round';
  function footprint(points, margin = .46, strength = 1) {
    ctx.globalAlpha = strength;
    ctx.beginPath();
    for (const [x,z] of points) ctx.lineTo(x,z);
    ctx.closePath();
    // Carry occlusion just past the wall, even on the sunlit side.
    if (margin) {
      ctx.lineWidth = 2 * margin;
      ctx.stroke();
    }
    ctx.fill();
  }
  for (const b of ob.buildings) footprint(b.pts);
  for (const b of [ob.hut, ob.container]) {
    if (!b) continue;
    const u = (b.l ?? b.w)/2, v = (b.d ?? b.w)/2;
    footprint([[-u,-v],[u,-v],[u,v],[-u,v]].map(([x,z]) => clubToWorld(b.x+x,b.z+z)));
  }
  // Tables and shelters are in club coordinates and let skylight in below.
  function furniture(x, z, u, v, strength) {
    footprint([[-u,-v],[u,-v],[u,v],[-u,v]].map(([dx,dz]) => clubToWorld(x+dx,z+dz)), 0, strength);
  }
  if (ob.gazebo) {
    const { x, z } = ob.gazebo;
    furniture(x, z, 1.6, 1.6, .34);
    furniture(x, z + .6, 1.1, .6, .8);
  }
  if (ob.table) furniture(ob.table.x, ob.table.z, 1.1, .6, .9);
  if (ob.pits) {
    for (const { x, z } of ob.pits.stations) {
      furniture(x, z, 1.2, .7, .92);
      ellipse(...clubToWorld(x, z + .8), 1.8, 1.8, .28);
    }
    const { x, z, r } = ob.pits.shade;
    ellipse(...clubToWorld(x, z), r, r, .36);
  }
  const result = document.createElement('canvas');
  result.width = result.height = size;
  const out = result.getContext('2d');
  out.filter = 'blur(2.8px)';
  out.globalAlpha = .78;
  out.drawImage(canvas, 0, 0);
  out.filter = 'blur(0.7px)';
  out.globalAlpha = .84;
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
  outgoingLight *= vec3(1.0) - vec3(0.88, 0.83, 0.72) * contact;
`;
