// Ski-area furniture follows the same terrain triangles as the aircraft.
import {
  BoxGeometry, CanvasTexture, Color, DoubleSide, Float32BufferAttribute, Group,
  InstancedMesh, Mesh, MeshLambertMaterial, Object3D, PlaneGeometry, SRGBColorSpace, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { cablePoint } from '../sim/ski.js';
import { heightAt } from '../sim/terrain.js';

const steel = '#535e67', red = '#da3025', white = '#fafafa', glass = '#173649';
const up = new Vector3(0, 1, 0);

function vehicle(gondola) {
  const parts = [];
  function part(x, y, z, w, h, d, color) {
    const geo = new BoxGeometry(w, h, d).translate(x, y, z);
    const c = new Color(color);
    geo.setAttribute('color', new Float32BufferAttribute(Array.from({ length: 24 }, () => c.toArray()).flat(), 3));
    parts.push(geo);
  }
  part(0, -.85, 0, .09, 1.7, .09, steel);
  if (gondola) {
    part(0, -2.5, 0, 2.25, 1.7, 1.8, glass);
    part(0, -3.35, 0, 2.3, .5, 1.85, red);
    part(0, -1.65, 0, 2.35, .2, 1.9, white);
    part(0, -2.5, 0, .09, 1.7, 1.86, steel);
  } else {
    part(0, -1.6, 0, 3.6, .12, .12, steel);
    for (const side of [-1, 1]) part(side * 1.75, -2.5, 0, .09, 1.85, .1, steel);
    part(0, -3.4, 0, 3.6, .18, .74, red);
    part(0, -2.9, -.36, 3.6, .94, .16, glass);
    part(0, -2.8, .5, 3.6, .06, .08, steel);
  }
  return mergeGeometries(parts);
}

function pisteSign(x, z) {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = white;
  ctx.roundRect(0, 0, 768, 256, 20);
  ctx.fill();
  ctx.fillStyle = '#134579';
  ctx.roundRect(9, 9, 750, 238, 14);
  ctx.fill();
  ctx.fillStyle = red;
  ctx.beginPath();
  ctx.arc(100, 128, 73, 0, 2 * Math.PI);
  ctx.fill();
  ctx.fillStyle = white;
  ctx.font = 'bold 100px sans-serif';
  ctx.fillText('1', 65, 163);
  ctx.font = 'bold 42px sans-serif';
  ctx.fillText('REITERALM', 203, 79);
  ctx.font = 'bold 62px sans-serif';
  ctx.fillText('Gasselhöhe', 201, 152);
  ctx.font = '38px sans-serif';
  ctx.fillText('Weltcupstrecke', 204, 210);
  ctx.font = 'bold 112px sans-serif';
  ctx.fillText('↑', 639, 163);
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 8;
  const sign = new Mesh(new PlaneGeometry(3, 1), new MeshLambertMaterial({ map, transparent: true, side: DoubleSide }));
  sign.position.set(x, heightAt(x, z) + 2, z);
  sign.rotation.y = -.5;
  return sign;
}

export function skiArea(ski, lines) {
  const root = new Group();
  const pieces = [], moving = [];
  const obj = new Object3D();
  function box(x, y, z, w, h, d, colour, yaw = 0) {
    obj.position.set(x, y, z);
    obj.scale.set(w, h, d);
    obj.rotation.set(0, yaw, 0);
    obj.updateMatrix();
    pieces.push([obj.matrix.clone(), colour]);
  }
  function beam(a, b, width, colour) {
    obj.position.lerpVectors(a, b, .5);
    obj.quaternion.setFromUnitVectors(up, b.clone().sub(a).normalize());
    obj.scale.set(width, a.distanceTo(b), width);
    obj.updateMatrix();
    pieces.push([obj.matrix.clone(), colour]);
  }
  const material = new MeshLambertMaterial({ vertexColors: true });
  for (const line of lines) {
    const { kind, towers, dx, dz, length } = line;
    const drag = kind === 't-bar', cabin = kind === 'gondola';
    const yaw = Math.atan2(dx, dz);
    const offset = drag ? 1.1 : 3;
    const spans = towers.length - 1;
    for (const t of towers) {
      const h = t.top - t.base;
      box(t.x, t.base + h / 2 - .3, t.z, .62, h + .6, .62, steel, yaw);
      box(t.x, t.base + .9, t.z, 1, 2.6, 1, '#ff7121', yaw);
      box(t.x, t.top - .25, t.z, offset*2+.6, .38, .5, steel, yaw);
      for (const side of [-1, 1]) {
        box(t.x + side*offset*dz, t.top - .16, t.z - side*offset*dx, .42, .35, drag ? .8 : 3.2, '#273340', yaw);
      }
    }
    for (const side of [-1, 1]) {
      let prev = cablePoint(new Vector3(), line, 0, side);
      for (let i = 1; i <= spans * 4; i++) {
        const next = cablePoint(new Vector3(), line, i / (spans * 4), side);
        beam(prev, next, .055, steel);
        prev = next;
      }
    }
    if (drag) continue;
    const count = Math.ceil(length / (cabin ? 110 : 48));
    const carriers = new InstancedMesh(vehicle(cabin), material, count * 2);
    carriers.frustumCulled = false;
    root.add(carriers);
    moving.push(time => {
      obj.scale.setScalar(1);
      for (let i = 0; i < count * 2; i++) {
        const side = i < count ? 1 : -1;
        const f = (i % count + time * 4.6 * count / length) % count / count;
        cablePoint(obj.position, line, side === 1 ? f : 1-f, side);
        obj.rotation.set(0, yaw + (side === 1 ? 0 : Math.PI), 0);
        obj.updateMatrix();
        carriers.setMatrixAt(i, obj.matrix);
      }
      carriers.instanceMatrix.needsUpdate = true;
    });
  }
  // Red piste 1, with alternating high-visibility bands at the edges.
  const course = ski.course;
  let distance = 0;
  for (let i = 1; i < course.length; i++) {
    const [x, z] = course[i-1], dx = course[i][0]-x, dz = course[i][1]-z;
    const len = Math.hypot(dx, dz);
    for (; distance < len; distance += 28) {
      for (const side of [-1, 1]) {
        const a = x + (dx*distance + side*dz*26)/len;
        const b = z + (dz*distance - side*dx*26)/len;
        const y = heightAt(a, b);
        box(a, y+1, b, .12, 2.3, .12, red);
        box(a, y+1.78, b, .14, .26, .14, white);
        box(a, y+2.08, b, .42, .28, .12, red);
      }
    }
    distance -= len;
  }
  // Catch fencing on the exposed west edge of the start, between
  // the piste and the Gasselhöhe lift. Follow the ground at each post.
  let last;
  for (let i = 0; i <= 19; i++) {
    const z = 8 - i * 5;
    const x = -31 - .47 * Math.max(z, -51);
    const y = heightAt(x, z);
    box(x, y+.81, z, .085, 1.94, .085, '#e83514');
    if (last) {
      for (let j = 0; j < 9; j++) {
        const h = .15 + j*.166;
        beam(new Vector3(last.x, last.y+h, last.z), new Vector3(x, y+h, z), .038, '#ff4c12');
      }
      for (let j = 1; j < 16; j++) {
        const f = j / 16;
        box(last.x + f*(x-last.x), last.y+.82 + f*(y-last.y), last.z-5*f, .025, 1.33, .025, '#ff5114');
      }
    }
    last = { x, y, z };
  }
  const sign = pisteSign(16, -13);
  root.add(sign);
  for (const side of [-1, 1]) {
    box(16.12 + side*.9, sign.position.y-1.45, -13.22 + side*.49, .12, 2.8, .12, steel);
  }
  const fixtures = new InstancedMesh(new BoxGeometry(), new MeshLambertMaterial(), pieces.length);
  pieces.forEach(([matrix, color], i) => {
    fixtures.setMatrixAt(i, matrix);
    fixtures.setColorAt(i, new Color(color));
  });
  fixtures.castShadow = fixtures.receiveShadow = true;
  root.add(fixtures);
  root.move = time => { for (const update of moving) update(time); };
  root.move(0);
  return root;
}

// A site-space mask keeps the corduroy on the pistes, including bends and
// intersections. No overlaid snow mesh to separate from the slope at range.
export function groomSnow(mat, ski) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 2048;
  const ctx = canvas.getContext('2d');
  ctx.translate(1024, 1024);
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.strokeStyle = '#fff';
  for (const { path, width } of ski.pistes) {
    ctx.beginPath();
    ctx.lineWidth = width;
    for (const [x, z] of path) ctx.lineTo(x, z);
    ctx.stroke();
  }
  const mask = new CanvasTexture(canvas);
  mask.flipY = false;
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    prev.call(mat, shader, renderer);
    shader.uniforms.pistes = { value: mask };
    shader.fragmentShader = shader.fragmentShader.replace('vec3 tilt = mat3(viewMatrix)', 'slope *= .12 + .88*exposed; vec3 tilt = mat3(viewMatrix)');
    shader.fragmentShader = 'uniform sampler2D pistes;\n' + shader.fragmentShader.replace(
      'vec3 snowCol = snowColour(sp, n);', `
        vec3 snowCol = snowColour(sp, n);
        float run = texture2D(pistes, sp/2048.0 + .5).a
          * (1.0 - smoothstep(950.0,1024.0,max(abs(sp.x),abs(sp.y))));
        float u = sp.x + .43*sp.y + 1.7*sin(sp.y*.055);
        float ridge = sin(u*85.0) * (1.0-smoothstep(.015,.055,fwidth(u)));
        float pass = smoothstep(.42,.49,abs(fract(u/5.2)-.5)) * (1.0-smoothstep(.2,1.5,fwidth(u)));
        vec3 packed = vec3(1.02,1.10,1.22) * (1.0 + .11*ridge - .14*pass + .04*n);
        float crag = smoothstep(.28,.68,1.0-facing + .23*snNoise(sp/45.0));
        snowCol = mix(snowCol * vec3(.63,.72,.81) * (1.0-.65*crag), packed, run);
      `);
  };
}
