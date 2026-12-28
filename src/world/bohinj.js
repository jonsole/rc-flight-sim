import { SCAN_GLSL, villageUniform } from './scans.js';
import { BufferGeometry, Float32BufferAttribute, ExtrudeGeometry, Matrix4, Mesh, MeshLambertMaterial, Shape, Vector3 } from 'three';
import { church as plan, churchAt, churchTurn, decks, span, wings, yard } from '../sim/bohinj.js';
import { heightAt } from '../sim/terrain.js';
import { Solids } from './solids.js';
import { addCloudShadows } from './clouds.js';
import { addSnowCover } from './snow.js';

const slate = '#454344', plaster = '#fff5dc', trim = '#b56640', dark = '#362b27';
const stone = ['#9d9589','#b9ad98','#cfbfaa','#a69788','#c5bfb3'];

const STONES = 45; // round each arch

function bridge(s) {
  // Work in the vertical section, then rotate the span onto the north-south road.
  s.at.makeRotationY(-Math.PI/2);
  const { radius:r, spring:y } = span;
  for (const centre of span.centres) {
    // How the stone is laid round this arch (metres; see `laid` below): along
    // the curve under it, and each stone of the ring its own.
    const vault = (x, y0, z, nx) => {
      const [a, d] = [Math.atan2(y0 - y, z - centre), Math.hypot(y0 - y, z - centre)];
      return Math.abs(nx) > .9 || d > r + .02 ? null : [x, a * r, 1];
    };
    const sec = new Shape();
    const a = Math.acos(.85);
    sec.moveTo(-9,-14);
    sec.lineTo(-8.5,-14);
    sec.absarc(0,y,r,Math.PI-a,a,true);
    sec.lineTo(8.5,-14);
    sec.lineTo(9,-14);
    sec.lineTo(9,0);
    sec.lineTo(-9,0);
    sec.closePath();
    s.lay = vault;
    s.add(new ExtrudeGeometry(sec,{depth:8,bevelEnabled:false,curveSegments:STONES}), new Matrix4().makeTranslation(centre,0,-4),'#978877');
    // The ring of cut stones round each face, wedges with their joints
    // pointing at the middle of the arch; the keystone stands proud.
    const step = (Math.PI-2*a)/STONES;
    for (let i=0; i<STONES; i++) {
      const key = i === (STONES-1)/2;
      const [a0, a1] = [a + i*step, a + (i+1)*step];
      const [r0, r1] = [r-.015, r + (key ? .98 : i%2 ? .74 : .66)];
      const wedge = new Shape();
      wedge.moveTo(r0*Math.cos(a0), r0*Math.sin(a0));
      wedge.lineTo(r1*Math.cos(a0), r1*Math.sin(a0));
      wedge.lineTo(r1*Math.cos(a1), r1*Math.sin(a1));
      wedge.lineTo(r0*Math.cos(a1), r0*Math.sin(a1));
      wedge.closePath();
      // (Across it, -1 to 1; m up from its middle, and 10 x its height; which stone it is.)
      s.lay = (x, y0, z, nx) => {
        const [b, d] = [Math.atan2(y0 - y, z - centre), Math.hypot(y0 - y, z - centre)];
        if (Math.abs(nx) < .9) return [x, b * r, 1];
        return [Math.sign(b - (a0+a1)/2), (d - (r0+r1)/2) + 10 * Math.round((r1-r0) * 50), 2 + i + (centre > 0 ? 50 : 0)];
      };
      const deep = key ? .5 : .42;
      for (const side of [-1,1]) {
        const g = new ExtrudeGeometry(wedge,{depth:deep,bevelEnabled:false});
        s.add(g, new Matrix4().makeTranslation(centre, y, side > 0 ? 4 + (key ? .11 : .06) - deep : -4 - (key ? .11 : .06)), stone[(i*3+(side>0?1:0))%5]);
      }
    }
    s.lay = null;
  }
  for (const sign of [-1,1]) {
    s.box(21*sign,-6,0,6,12,8,'#958879');
    s.box(0,.43,3.75*sign,48,.86,.5,'#a29484');
    for (let i=0;i<48;i++) s.box(i-23.5,.92,3.75*sign,.985,.17,.61,stone[i%5]);
    for (let i=0;i<26;i++) {
      const u = (i-12.5)*1.71;
      for (let j=0;j<2;j++) s.box(u,.24+.38*j,4*sign,1.68,.36,.032,stone[(i+j*3)%5]);
    }
  }
  // (Deep enough that its underside, which casts its shadow, isn't just under its top.)
  s.box(0,-.255,0,49.4,.6,7.02,'#777372');
  s.at.identity();
  for (const [[ax, az], [bx, bz]] of wings) {
    const [dx, dz] = [bx-ax, bz-az];
    const turn = [0, -Math.atan2(dz, dx), 0];
    const l = Math.hypot(dx, dz);
    s.box((ax+bx)/2, -.32, (az+bz)/2, l+.3, 2.36, .5, '#a29484', turn);
    const n = Math.round(l);
    for (let i=0;i<n;i++) {
      const t = (i+.5)/n;
      s.box(ax+dx*t, .92, az+dz*t, l/n+.08, .17, .61, stone[i%5], turn);
    }
    s.box(bx, .1, bz, .72, 2.1, .72, '#b9ad98', turn);
    s.box(bx, 1.2, bz, .86, .16, .86, '#cfbfaa', turn);
  }
}

const bricks = [trim, '#a95c39', '#bd7350', '#9f5a3b', '#c07d58', '#ad6a4a'];
const _at = new Vector3();
/** 0..1, the same each time. */
const chance = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };

/**
 * A hand-cut corner stone, lying on a wall that faces +z (at z): its edges
 * wander, its corners are knocked off, and its front is worn round.
 */
function quoin(s, x, y, z, w, h, id) {
  const [a, b] = [w / 2, h / 2];
  const ring = [];
  [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([u, v], k) => {
    const c = .02 + .05 * chance(id, k) ** 2; // how much of this corner has gone
    const out = (n) => .012 * (chance(id, 10 * k + n) - .5);
    const [p, q] = [[u * a + out(1), v * (b - c)], [u * (a - c), v * b + out(2)]];
    ring.push(...(u * v > 0 ? [p, q] : [q, p]));
    // ... and half way along the next side.
    const [m, n] = u * v > 0 ? [0, v * b] : [u * a, 0];
    ring.push([m + (m ? out(3) * 2 : out(3) * 4), n + (n ? out(4) * 2 : out(4) * 4)]);
  });
  const worn = .014 + .012 * chance(id, 50);
  const front = .05 + .02 * chance(id, 51);
  const near = ring.map(([u, v], k) => [u * (1 - worn / a), v * (1 - worn / b), front - .008 * chance(id, 60 + k)]);
  const pos = [];
  for (let i = 0; i < ring.length; i++) {
    const j = (i + 1) % ring.length;
    const [c, d] = [[...ring[i], 0], [...ring[j], 0]];
    pos.push(...c, ...d, ...near[j], ...c, ...near[j], ...near[i], 0, 0, front, ...near[i], ...near[j]);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  const m = new Matrix4().makeTranslation(x, y, z);
  const back = s.at.clone().multiply(m).invert();
  s.lay = (...p) => {
    _at.set(p[0], p[1], p[2]).applyMatrix4(back);
    return [_at.x, _at.y, 200 + id];
  };
  s.add(g, m, bricks[Math.floor(chance(id, 70) * bricks.length)]);
  s.lay = null;
}

// (Parts are laid out in the church's own frame: src/sim/bohinj.js.)
function drawChurch(s) {
  const frame = new Matrix4().makeRotationY(churchTurn).setPosition(...((p) => [p[0], 0, p[1]])(churchAt(0, 0)));
  const local = new Matrix4();
  s.at.copy(frame);
  const { porch, nave, choir, sacristy, tower } = plan;
  // Nave and choir: thick white walls under steep, dark shingled roofs.
  for (const [p, wall, over] of [[nave, plaster, .9], [choir, '#f4ead4', .4]]) {
    const h = p.eave;
    s.box(p.x, (h + p.base) / 2 - .6, p.z, p.w, h - p.base + 1.2, p.d, wall);
    roof(s, p, over, wall);
  }
  // The open porch: a roof on stout piers, low walls between them.
  roof(s, porch, .8, plaster);
  for (const x of [porch.x - 3.7, porch.x + 3.7]) {
    for (let k = 0; k < 4; k++) s.box(x, porch.eave / 2 - .5, .5 + k * 2.6, .62, porch.eave + 1, .62, plaster);
    s.box(x, porch.eave - .3, porch.z, .5, .6, porch.d, dark);
    s.box(x, .5, porch.z, .5, 2, porch.d, plaster);
  }
  for (const x of [porch.x - 1.4, porch.x + 1.4]) s.box(x, porch.eave / 2 - .5, .5, .62, porch.eave + 1, .62, plaster);
  s.box(porch.x, .4, porch.z, porch.w - .4, .3, porch.d, '#a59c8a');
  s.box(porch.x, 2.6, nave.z - nave.d / 2 - .04, 1.7, 3.6, .14, '#54341f');
  // The sacristy leans on the south wall.
  s.box(sacristy.x, (sacristy.eave + sacristy.base) / 2 - .5, sacristy.z, sacristy.w, sacristy.eave - sacristy.base + 1, sacristy.d, plaster);
  s.box(sacristy.x - .1, 6.45, sacristy.z, 4.35, .22, sacristy.d + .7, slate, [0, 0, Math.atan2(sacristy.ridge - sacristy.eave, sacristy.w)]);
  // Pointed windows along the south wall, and the faded St Christopher
  // painted between them, tall enough to be seen from across the water.
  for (const z of [10.6, 17.4]) {
    s.box(-.05, 6, z, .16, 3, .95, '#c9b99a');
    s.box(-.09, 5.9, z, .16, 2.6, .6, '#2f3336');
    s.box(8.05, 6, z, .16, 3, .95, '#c9b99a');
    s.box(8.09, 5.9, z, .16, 2.6, .6, '#2f3336');
  }
  s.box(-.05, 5.4, 14, .12, 6.4, 2.9, '#c08a63');
  s.box(-.08, 5.4, 14, .12, 6, 2.5, '#d9c096');
  s.box(-.11, 4.7, 13.9, .12, 4.4, 1.2, '#8d4a3c');
  s.box(-.13, 5.6, 14.35, .12, 1.9, .7, '#7c8a8f');
  s.box(-.13, 7.5, 13.9, .12, .7, .6, '#caa27c');
  // The tower: white, with painted corner stones and string courses.
  s.box(tower.x, (tower.eave + tower.base) / 2 - .6, tower.z, tower.w, tower.eave - tower.base + 1.2, tower.d, plaster);
  const rise = tower.eave - tower.base;
  for (const h of [.33, .6, .82]) s.box(tower.x, tower.base + h * rise, tower.z, tower.w + .24, .22, tower.d + .24, '#b88864');
  s.box(tower.x, tower.eave - .1, tower.z, tower.w + .7, .4, tower.d + .7, '#d9c9ac');
  for (let i = 0; i < 4; i++) {
    local.makeRotationY((i * Math.PI) / 2).setPosition(tower.x, 0, tower.z);
    s.at.copy(frame).multiply(local);
    const e = tower.w / 2;
    for (const k of [-1, 1]) {
      // (Both faces of a corner show the same stones: long on one, short on the other.)
      const corner = (i + (k > 0 ? 1 : 0)) % 4;
      for (let j = 0; j < rise / .55 - 1; j++) {
        const id = corner * 60 + j;
        const w = ((j + (k > 0 ? 1 : 0)) % 2 ? .64 : .4) + .09 * (chance(id, k) - .5);
        quoin(s, k * (e + .03 - w / 2), tower.base + j * .55 + .3 + .02 * (chance(id, 5) - .5), e, w, .47 + .05 * (chance(id, 6) - .5), id);
      }
    }
    for (const x of [-.72, .72]) {
      s.box(x, 21.6, e, 1.08, 2.6, .13, trim);
      s.box(x, 21.6, e + .06, .76, 2.35, .12, dark);
      for (let j = 0; j < 7; j++) s.box(x, 20.6 + j * .32, e + .13, .78, .08, .08, '#735343');
    }
    s.box(0, 13.4, e, .5, 1.3, .1, dark);
    s.box(0, 18.1, e + .02, 1.9, 1.9, .1, '#efe3c6');
    s.box(0, 18.1, e + .06, 1.6, 1.6, .1, '#3c3f45');
  }
  // Its spire: a broad skirt, an onion and a lantern.
  s.at.copy(frame);
  const y = tower.eave;
  const stack = [[0, 4.6], [.7, 3.9], [2.2, 2.6], [2.9, 1.75], [3.5, 1.7], [4.4, 2.05], [5.2, 1.95], [5.9, 1.3], [6.4, .85], [6.6, .95], [7.6, .8], [7.9, 1], [8.5, .5], [9.6, .1]];
  for (let i = 1; i < stack.length; i++) {
    const [[a, r], [b, t]] = [stack[i - 1], stack[i]];
    const sides = i <= 2 ? 4 : 12;
    // (Four-sided skirts sit square on the tower.)
    local.makeRotationY(i <= 2 ? Math.PI / 4 : 0).setPosition(tower.x, 0, tower.z);
    s.at.copy(frame).multiply(local);
    s.bar([0, y + a, 0], [0, y + b, 0], r, i === 10 ? dark : slate, sides, t);
  }
  s.at.copy(frame);
  s.bar([tower.x, y + 9.4, tower.z], [tower.x, y + 11.2, tower.z], .07, '#967539');
  s.box(tower.x, y + 10.6, tower.z, 1, .1, .1, '#967539');
  s.ball(tower.x, y + 9.7, tower.z, .28, '#e7b64c');
  s.at.identity();
  // The churchyard wall, stepping up with the ground under a slate coping.
  for (const line of yard) {
    line.slice(1).forEach(([bx, bz], i) => {
      const [ax, az] = line[i];
      const length = Math.hypot(bx - ax, bz - az);
      const n = Math.ceil(length / 2.4);
      const turn = -Math.atan2(bz - az, bx - ax);
      for (let k = 0; k < n; k++) {
        const t = (k + .5) / n;
        const [x, z] = [ax + (bx - ax) * t, az + (bz - az) * t];
        const g = heightAt(x, z);
        s.box(x, g + .3, z, length / n + .02, 1.8, .44, '#e3ddc3', [0, turn, 0]);
        s.box(x, g + 1.27, z, length / n + .06, .15, .58, slate, [0, turn, 0]);
      }
    });
  }
}

/** Wooden piers on posts, and the smaller bridges: a deck and railings. */
function drawDecks(s) {
  for (const { a, b, w, y, y1 = y, posts, rail } of decks(heightAt)) {
    const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
    const l = Math.hypot(dx, dz);
    const turn = [0, -Math.atan2(dz, dx), 0];
    const at = (t, o) => [a[0] + dx * t - (dz / l) * o, a[1] + dz * t + (dx / l) * o];
    if (posts) {
      const n = Math.max(1, Math.round(l / .5));
      for (let k = 0; k < n; k++) {
        const [x, z] = at((k + .5) / n, 0);
        s.box(x, y - .04, z, l / n - .02, .08, w, ['#8d8474', '#80776a', '#978d7b'][(k * 7) % 3], turn);
      }
      for (let k = 0; k <= Math.ceil(l / 3); k++) {
        for (const o of [-w / 2 + .1, w / 2 - .1]) {
          const [x, z] = at(k / Math.ceil(l / 3), o);
          s.bar([x, Math.min(y - .5, heightAt(x, z) - .3), z], [x, y + .02, z], .09, '#6a5f4f', 6);
        }
      }
    } else {
      const [x, z] = at(.5, 0);
      const mid = (y + y1) / 2;
      const lean = [0, turn[1], Math.atan2(y1 - y, l)];
      s.box(x, mid - .05, z, l + .6, .1, w - .5, '#6f6c67', lean);
      s.box(x, mid - .32, z, l + .6, .5, w, '#a39c8e', lean);
      // Stone abutments in the banks, under both ends.
      s.masonry = true;
      for (const t of [.6 / l, 1 - .6 / l]) {
        const [u, v] = at(t, 0);
        const top = y + (y1 - y) * t - .5;
        const foot = Math.min(...[-.5, 0, .5].map((o) => heightAt(...at(t, o * w)))) - .8;
        if (top - foot > .3) s.box(u, (top + foot) / 2, v, 1.4, top - foot, w + .2, '#958879', turn);
      }
      s.masonry = false;
      if (rail) for (const o of [-w / 2 + .08, w / 2 - .08]) {
        const [u, v] = at(.5, o);
        for (const h of [.55, 1]) s.box(u, mid + h, v, l + .4, .09, .07, '#6b513a', lean);
        for (let k = 0; k <= Math.ceil(l / 2); k++) {
          const [p, q] = at(k / Math.ceil(l / 2), o);
          s.box(p, y + (y1 - y) * k / Math.ceil(l / 2) + .5, q, .11, 1.05, .11, '#5e4632', turn);
        }
      }
    }
  }
}

/** A part's roof, its ridge along z, out over the walls by `over`, and the gables under it. */
function roof(s, { x, z, w, d, eave, ridge }, over, wall) {
  const rise = ridge - eave;
  const lo = [[-1,-1],[1,-1],[1,1],[-1,1]].map(([a,b])=>[x+a*w/2,eave,z+b*d/2]);
  s.prism(lo,lo.map(([u,,v])=>[x+(u-x)*.001,ridge,v]),wall);
  const a = Math.atan2(rise,w/2);
  const run = w/2+over;
  for (const sign of [-1,1]) s.box(x+sign*run/2,ridge-run/2*Math.tan(a)+.12,z,run/Math.cos(a)+.1,.26,d+.7,slate,[0,0,-sign*a]);
  s.box(x,ridge+.26,z,.3,.2,d+.74,slate);
}

// Tag each solid with a scan layer, tile size in metres and relief ratio.
// The bridge, church and houses still draw in one batch.
class VillageSolids extends Solids {
  surface = [];
  laid = [];
  masonry = true;
  lay = null; // (x, y, z, nx): [u, v (m), kind], or null for flat courses
  add(geometry, placement, colour) {
    super.add(geometry, placement, colour);
    const fabric = colour === '#817e78' || colour === '#777372' ? [3,2,.004]
      : this.masonry ? [0,3.3,.012]
      : [slate,'#854431','#6e5142'].includes(colour) ? [1,3.6,.014]
      : [2,2.6,.003];
    for (let i = this.surface.length; i < this.pos.length; i += 3) {
      this.surface.push(...fabric);
      this.laid.push(...(this.lay?.(this.pos[i], this.pos[i+1], this.pos[i+2], this.nor[i]) ?? [0, 0, 0]));
    }
    return this;
  }
  geometry() {
    return super.geometry().setAttribute('surface', new Float32BufferAttribute(this.surface,3)).setAttribute('laid', new Float32BufferAttribute(this.laid,3));
  }
}

function material() {
  const m = new MeshLambertMaterial({vertexColors:true});
  m.onBeforeCompile = shader => {
    shader.uniforms.scans = villageUniform();
    const vars = 'varying vec3 fabric, localPoint, faceNormal, laying;\n';
    shader.vertexShader = vars + 'attribute vec3 surface, laid;\n' + shader.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nfabric=surface; localPoint=position; faceNormal=normal; laying=laid;');
    shader.fragmentShader = vars + shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${SCAN_GLSL}
        // For the snow: the slope without its stones or shingles; and it stays
        // on these steep roofs, which are rough.
        #define SNOW_ABOVE
        #define SNOW_NORMAL normalize(normalize(vNormal) + (fabric.x == 1. && faceNormal.y > .4 ? .7 : 0.)*upV)`)
      .replace('#include <color_fragment>', `
        #include <color_fragment>
        vec3 side = abs(faceNormal.y)>.999 ? vec3(1.,0.,0.) : normalize(vec3(faceNormal.z,0.,-faceNormal.x));
        vec3 rise = cross(faceNormal,side);
        vec2 tile = vec2(dot(localPoint,side),dot(localPoint,rise))/fabric.y;
        float layer = fabric.x, deep = fabric.z;
        // Under an arch the courses run across it, one after another round the curve.
        if (laying.z > .5 && laying.z < 1.5) {
          side = vec3(1.,0.,0.);
          rise = normalize(vec3(0.,-faceNormal.z,faceNormal.y));
          tile = laying.xy/fabric.y;
        }
        // A cut stone of the arch's ring: plain dressed stone, its own shade
        // and grain, with a joint round it.
        float cut = step(1.5, laying.z) * step(laying.z, 199.), joint = 0.;
        if (cut > .5) {
          float tens = floor(laying.y/10. + .5);
          vec2 at = vec2(laying.x*.234, laying.y - 10.*tens);
          vec2 edge = vec2(.234, tens/100.) - abs(at);
          float ragged = .007*sin(at.y*31. + laying.z*5.) + .006*sin(at.x*47. + at.y*23. + laying.z);
          float thin = fwidth(at.y) + fwidth(at.x);
          joint = 1. - smoothstep(.008, .026 + thin, min(edge.x,edge.y) + ragged);
          layer = 2.; deep = .012;
          tile = at/1.1 + fract(laying.z*vec2(.618,.383));
        }
        // The church's corner stones: coarse grained, each cut from elsewhere.
        float quoin = step(199.5, laying.z);
        if (quoin > .5) {
          layer = 2.; deep = .03;
          tile = laying.xy/.8 + fract(laying.z*vec2(.618,.383));
        }
        // (Snow lies smooth over the shingles.)
        if (layer == 1.) deep *= 1. - .85*smoothstep(.2,.8,uSnow);
        vec2 relief;
        vec4 sampleColour = scanAt(tile,layer,dFdx(tile),dFdy(tile),relief);
        diffuseColor.rgb *= mix(vec3(1.),sampleColour.rgb,layer==2. ? .58 : .91);
        if (cut > .5) diffuseColor.rgb *= mix(.8,1.12,fract(laying.z*.754))*(.62+.55*sampleColour.a)*mix(1.,.42,joint);
        if (quoin > .5) {
          // Weathered: pits, stains and a paler bloom, in patches.
          vec2 q = laying.xy + laying.z*vec2(3.7,1.9);
          float blotch = .5 + .25*sin(q.x*9. + 2.*sin(q.y*7.)) + .25*sin(q.y*13. + 2.*sin(q.x*11.));
          diffuseColor.rgb *= (.5 + .75*sampleColour.a)*mix(.82,1.12,blotch);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.47,.4,.32), .22*blotch*sampleColour.a);
        }
        diffuseColor.rgb *= .57+.43*smoothstep(-5.,-1.,localPoint.y);
      `)
      .replace('#include <normal_fragment_maps>', `
        #include <normal_fragment_maps>
        normal = scanTilt(normal,mat3(viewMatrix)*side,mat3(viewMatrix)*rise,relief,deep);
      `);
  };
  m.customProgramCacheKey = () => 'bohinj-masonry';
  return addSnowCover(addCloudShadows(m));
}

export function village() {
  const s = new VillageSolids();
  bridge(s);
  s.masonry = false;
  drawChurch(s);
  drawDecks(s);
  const mesh = new Mesh(s.geometry(),material());
  mesh.receiveShadow = mesh.castShadow = true;
  return mesh;
}
