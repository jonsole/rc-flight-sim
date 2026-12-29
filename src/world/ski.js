// The ski area: lifts (src/world/lifts.js), skiers (skiers.js), the runs'
// marker poles, snow lances and sign. What belongs to the winter comes and
// goes with the snow. The slopes' own surface: src/world/pisteSnow.js.
import { CanvasTexture, Color, CylinderGeometry, DoubleSide, Group, InstancedMesh, Mesh, MeshLambertMaterial, Object3D, PlaneGeometry, SRGBColorSpace } from 'three';
import { worldToClub, clubToWorld, clubAngle } from '../sim/location.js';
import { onStrip, strips } from '../sim/skiLaunch.js';
import { EVENING_RUNS, keepClear } from '../sim/lamps.js';
import { heightAt } from '../sim/terrain.js';
import { drawLifts } from './lifts.js';
import { groomersOn } from './groomers.js';
import { lampsLit } from './nightLights.js';
import { skiersOn } from './skiers.js';
import { SolidCells, Solids } from './solids.js';

const LEVELS = { easy: '#1f5fb4', intermediate: '#cf2027', advanced: '#1b1c1e' };

/** Is (x, z) in the way of flying: on the strip, or under the climb-out? */
const inTheWay = (x, z, margin) => {
  const [along, across] = worldToClub(x, z);
  return onStrip(x, z, 4) || along > -14 && along < 170 && Math.abs(across) < margin;
};

/** Marker poles down both sides of each run: its colour, the right-hand ones with an orange top. */
function markers(pistes) {
  const spots = [];
  for (const { path, level } of pistes) {
    let left = 20;
    for (let i = 1; i < path.length; i++) {
      const [x0, z0, w0] = path[i - 1];
      const [x1, z1] = path[i];
      const l = Math.hypot(x1 - x0, z1 - z0);
      for (; left < l; left += 42) {
        for (const side of [-1, 1]) {
          const x = x0 + ((x1 - x0) * left) / l - (side * (z1 - z0) * (w0 + 0.6)) / l;
          const z = z0 + ((z1 - z0) * left) / l + (side * (x1 - x0) * (w0 + 0.6)) / l;
          if (inTheWay(x, z, 24)) continue;
          // (Not out in the middle of the run next to it.)
          if (pistes.some((o) => o.path !== path && o.path.some(([a, b, w]) => Math.hypot(a - x, b - z) < w - 2))) continue;
          spots.push({ x, z, colour: LEVELS[level] ?? LEVELS.easy, right: side > 0 });
        }
      }
      left -= l;
    }
  }
  const make = (geo, list, colour) => {
    const m = new InstancedMesh(geo, new MeshLambertMaterial(), Math.max(1, list.length));
    const o = new Object3D();
    const c = new Color();
    list.forEach((q, i) => {
      o.position.set(q.x, heightAt(q.x, q.z), q.z);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
      m.setColorAt(i, c.set(colour(q)));
    });
    m.count = list.length;
    m.castShadow = true;
    return m;
  };
  const g = new Group();
  g.add(make(new CylinderGeometry(0.035, 0.035, 2.2, 6).translate(0, 1, 0), spots, (q) => q.colour));
  g.add(make(new CylinderGeometry(0.06, 0.06, 0.4, 6).translate(0, 1.95, 0), spots, (q) => (q.right ? '#ff6a13' : q.colour)));
  g.add(make(new CylinderGeometry(0.19, 0.19, 0.03, 14).rotateX(Math.PI / 2).translate(0, 1.55, 0), spots, (q) => q.colour));
  return g;
}

/** Snow lances along the edge of a run: a tall leaning pole with its nozzles, on a hydrant. */
function lances(pistes) {
  const cells = new SolidCells(300);
  for (const { path, name, ref } of pistes) {
    if (ref !== '1' && !/Reiteralm-Abfahrt|Hasecki?piste|Märchen/.test(name)) continue;
    for (let i = 5; i < path.length - 3; i += 8) {
      const [x0, z0, w] = path[i];
      const [x1, z1] = path[i + 1];
      const l = Math.hypot(x1 - x0, z1 - z0);
      if (w < 8) continue;
      const nx = (z1 - z0) / l;
      const nz = -(x1 - x0) / l;
      const x = x0 + nx * (w + 2);
      const z = z0 + nz * (w + 2);
      if (inTheWay(x, z, 30)) continue;
      const y = heightAt(x, z);
      const s = cells.at(x, z);
      s.bar([x, y - 0.3, z], [x, y + 1.3, z], 0.12, '#e6b422', 8);
      s.bar([x, y + 1, z], [x - nx * 2.2, y + 8.6, z - nz * 2.2], 0.05, '#aeb6ba', 6);
      s.bar([x - nx * 2.2, y + 8.6, z - nz * 2.2], [x - nx * 2.7, y + 8.8, z - nz * 2.7], 0.09, '#3a4145', 8);
      s.box(x + nx * 0.9, y + 0.5, z + nz * 0.9, 0.8, 1.1, 0.8, '#1f5fb4');
    }
  }
  const all = cells.meshes(new MeshLambertMaterial({ vertexColors: true }));
  for (const m of all) m.castShadow = true;
  return all;
}

function board(x, z, yaw) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 384;
  const c = canvas.getContext('2d');
  c.fillStyle = '#f7f8f8';
  c.fillRect(0, 0, 1024, 384);
  c.fillStyle = '#17395f';
  c.fillRect(14, 14, 996, 112);
  c.fillStyle = '#fff';
  c.font = 'bold 68px sans-serif';
  c.fillText('REITERALM  1390 m', 44, 94);
  const row = (y, colour, ref, text) => {
    c.fillStyle = colour;
    c.beginPath();
    c.arc(72, y, 38, 0, 2 * Math.PI);
    c.fill();
    c.fillStyle = '#fff';
    c.font = 'bold 46px sans-serif';
    c.textAlign = 'center';
    c.fillText(ref, 72, y + 16);
    c.textAlign = 'left';
    c.fillStyle = '#1b2530';
    c.font = 'bold 50px sans-serif';
    c.fillText(text, 134, y + 17);
  };
  row(184, LEVELS.easy, '7', 'Märchenpiste');
  row(274, LEVELS.easy, '12', 'Haseckpiste');
  c.fillStyle = '#46525e';
  c.font = '38px sans-serif';
  c.fillText('Silver Jet · Gleiming Tal  1 700 m', 44, 358);
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 8;
  const g = new Group();
  const face = new Mesh(new PlaneGeometry(3.2, 1.2), new MeshLambertMaterial({ map, side: DoubleSide }));
  face.position.set(0, 2, 0.05);
  g.add(face);
  const wood = new Solids();
  for (const side of [-1, 1]) wood.bar([side * 1.35, -0.4, 0], [side * 1.35, 2.75, 0], 0.08, '#6a4a2e', 8);
  wood.box(0, 2.72, 0, 3.5, 0.09, 0.42, '#5a3d25');
  wood.box(0, 2, -0.01, 3.3, 1.3, 0.05, '#6a4a2e');
  const frame = new Mesh(wood.geometry(), new MeshLambertMaterial({ vertexColors: true }));
  frame.castShadow = true;
  g.add(frame);
  g.position.set(x, heightAt(x, z), z);
  g.rotation.y = yaw;
  return g;
}

/** Orange safety netting along the left of the strip, above the drop to the gondola. */
function netting() {
  const s = new Solids();
  let last = null;
  for (let i = 0; i <= 15; i++) {
    const [x, z] = clubToWorld(-12 + i * 3.4, -21 - 2.2 * Math.sin(i * 0.35));
    const y = heightAt(x, z);
    s.bar([x, y - 0.3, z], [x, y + 1.75, z], 0.035, '#e23a12', 6);
    if (last) {
      for (let j = 0; j < 9; j++) s.bar([last[0], last[1] + 0.2 + j * 0.17, last[2]], [x, y + 0.2 + j * 0.17, z], 0.011, '#ff5a1c', 3);
      for (let j = 1; j < 20; j++) {
        const f = j / 20;
        const p = [last[0] + (x - last[0]) * f, last[1] + (y - last[1]) * f, last[2] + (z - last[2]) * f];
        s.bar([p[0], p[1] + 0.2, p[2]], [p[0], p[1] + 1.56, p[2]], 0.009, '#ff5a1c', 3);
      }
    }
    last = [x, y, z];
  }
  return new Mesh(s.geometry(), new MeshLambertMaterial({ vertexColors: true }));
}

export function skiArea(ski, lines) {
  const root = new Group();
  // Paired striped wands mark the threshold, midpoint and far end year round.
  for (const strip of strips) {
    const s = new Solids();
    for (const side of [-1, 1]) for (const f of [0, .5, 1]) {
      const x = strip.x + side * (strip.halfWidth + .5);
      const z = strip.z - strip.length * f;
      const y = heightAt(x, z);
      const paint = f === 1 ? '#ff5317' : '#1364aa';
      for (let i = 0; i < 5; i++) {
        s.bar([x, y + i * .2 - .05, z], [x, y + i * .2 + .15, z], .046, i % 2 ? '#ffffff' : paint, 6);
      }
    }
    root.add(new Mesh(s.geometry(), new MeshLambertMaterial({ vertexColors: true })));
  }
  const lifts = drawLifts(lines);
  const winter = new Group();
  // Only the runs you can see from here, and none through the strip.
  const near = ski.pistes.filter(({ path }) => path.some(([x, z]) => Math.hypot(x, z) < 1100));
  winter.add(markers(near), ...lances(near), netting());
  const skiers = skiersOn(near.filter(({ path }) => !path.some(([x, z]) => inTheWay(x, z, 34))));
  // (The groomers keep off the runs still open, and out of the way of flying.)
  const open = ski.pistes.filter((p) => EVENING_RUNS.includes(p.ref));
  const groomers = groomersOn(ski.pistes, (x, z) => !keepClear(x, z) && !inTheWay(x, z, 45)
    && !open.some(({ path }) => path.some(([a, b, w]) => Math.hypot(a - x, b - z) < w + 22)) && Math.max(Math.abs(x), Math.abs(z)) < 1540
    && !lines.some((l) => l.towers.some((t) => Math.hypot(t.x - x, t.z - z) < 15)));
  winter.add(skiers, groomers);
  const [bx, bz] = clubToWorld(12, 15);
  root.add(lifts, winter, board(bx, bz, -clubAngle() - Math.PI / 2 - 0.45));
  /** Run it all: `time` in seconds, `eye` the camera's position, `view` what it sees (ViewCone; null: everything). */
  root.move = (time, eye, view) => {
    lifts.move(time, eye, view);
    if (winter.visible) skiers.move(time, view, lampsLit() > 0.5);
    groomers.move(time, winter.visible ? eye : null, view);
  };
  /** Lying snow (0-1): the ski season's things are only there with some. */
  root.setSnow = (cover) => {
    winter.visible = lifts.winter = root.open = cover > 0.35;
  };
  skiers.move(0);
  return root;
}
