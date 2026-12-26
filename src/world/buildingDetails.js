// One box batch for the fittings close enough to see. The large site mesh
// remains the shadow caster: flying past a gutter must not refresh the
// entire cached scenery shadow map.
import { BoxGeometry, Color, InstancedMesh, Matrix4, MeshLambertMaterial, Vector3 } from 'three';
import { addCloudShadows } from './clouds.js';
import { addSnowCover } from './snow.js';
import { insideFootprint } from '../sim/buildings.js';

export class BuildingDetails {
  constructor(quality) {
    this.sites = [];
    this.at = new Vector3(Infinity, 0, 0);
    this.radius = Math.min(140, quality.nearRadius * .4);
    // Metre-wide bins keep the nearest fittings without sorting thousands
    // of windows on every update. Leave room for zoom and movement.
    this.bins = Array.from({ length: Math.ceil(this.radius * 1.6) + 6 }, () => []);
    this.limit = { value: this.radius };
    const capacity = Math.round(quality.nearRadius * 6);
    const material = addSnowCover(addCloudShadows(new MeshLambertMaterial()));
    const prior = material.onBeforeCompile;
    material.customProgramCacheKey = () => 'building-trim';
    material.onBeforeCompile = (shader, renderer) => {
      prior.call(material, shader, renderer);
      shader.uniforms.trimRange = this.limit;
      shader.fragmentShader = 'uniform float trimRange;\n' + shader.fragmentShader.replace(
        '#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        float trimDist = distance(cameraPosition, vCloudWorld);
        float fadeTrim = smoothstep(trimRange * .74, trimRange, trimDist);
        if (fadeTrim > fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(.06711, .00584))))) discard;`);
    };
    const mesh = this.mesh = new InstancedMesh(new BoxGeometry(), material, capacity);
    mesh.receiveShadow = true;
    mesh.userData.kind = 'buildingTrim';
    mesh.count = 0;
    mesh.raycast = () => {}; // Editor selects the original building.
  }

  add(b, build) {
    this.sites.push({ b, build });
  }

  update(camera, zoom = 1) {
    const range = this.radius * Math.min(1.6, Math.max(.75, zoom));
    if (this.at.distanceToSquared(camera) < 16 && Math.abs(range - this.range) < 3) return;
    this.at.copy(camera);
    this.range = range;
    for (const bin of this.bins) bin.length = 0;
    for (const site of this.sites) {
      const b = site.b;
      const dx = Math.max(0, b.x0-camera.x, camera.x-b.x1);
      const dy = Math.max(0, b.y0-camera.y, camera.y-b.ridge);
      const dz = Math.max(0, b.z0-camera.z, camera.z-b.z1);
      if (dx*dx + dy*dy + dz*dz > (range + 12) ** 2) {
        site.parts = null;
        continue;
      }
      // Cache only local buildings. Impington alone has over 2,000.
      if (!site.parts) {
        site.parts = [];
        site.build((x, y, z, ax, az, w, h, d, colour, tilt = 0) => {
          const c = Math.cos(tilt), s = Math.sin(tilt);
          const matrix = new Matrix4().set(
            ax*c*w, -ax*s*h, -az*d, x,
            s*w, c*h, 0, y,
            az*c*w, -az*s*h, ax*d, z,
            0, 0, 0, 1);
          site.parts.push({ x, y, z, matrix, colour: new Color(colour), radius: .5*Math.hypot(w,h,d) });
        });
      }
      for (const part of site.parts) {
        // Use the closest extent so long gutters are present even when
        // their centres are outside the fade band.
        const d = Math.sqrt((part.x-camera.x)**2 + (part.y-camera.y)**2 + (part.z-camera.z)**2);
        const bin = Math.max(0, Math.floor(d - part.radius));
        if (bin < range + 5) this.bins[bin].push(part);
      }
    }
    const mesh = this.mesh;
    mesh.count = 0;
    this.limit.value = range;
    for (let d = 0; d < this.bins.length; d++) {
      const bin = this.bins[d];
      if (mesh.count + bin.length > mesh.instanceMatrix.count) {
        this.limit.value = Math.max(1, Math.min(range, d - 4));
        break;
      }
      for (const part of bin) {
        mesh.setMatrixAt(mesh.count, part.matrix);
        mesh.setColorAt(mesh.count++, part.colour);
      }
    }
    if (!mesh.count) return;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }

  dispose() {
    this.mesh.dispose();
    this.mesh.material.dispose();
  }
}

const fascia = 0xeee2ce, zinc = 0x52595c, dark = 0x343638;
export function buildingTrim(b, house, shed, floors, put) {
  const p = b.pts, g = b.gable;
  const top = g ? b.eave : b.ridge - .28;
  const height = top - b.y0;
  if (height < 1.8) return;
  const storey = height / floors;
  const variant = Math.abs(Math.round(b.x0*7 + b.z0*13));
  const paint = [0x33645b, 0x8c412e, 0x415977, 0x854033][variant % 4];
  for (let i = 0; i < p.length; i++) {
    const [x, z] = p[i], [ex, ez] = p[(i+1) % p.length];
    const len = Math.hypot(ex-x, ez-z);
    if (len < 2) continue;
    const ax = (ex-x)/len, az = (ez-z)/len;
    // Some OSM rings run clockwise, some anticlockwise.
    const side = insideFootprint(b, (x+ex)/2 - az*.05, (z+ez)/2 + ax*.05) ? -1 : 1;
    const box = (u, y, out, w, h, depth, colour, slope) =>
      put(x + ax*u - side*az*out, y, z + az*u + side*ax*out, ax, az, w, h, depth, colour, slope);
    const end = g && Math.abs(ax*g.ax + az*g.az) < .7;
    if (end) {
      const slope = Math.atan2(b.ridge-top, len/2);
      const reach = len/2 + .32;
      for (const sign of [-1, 1]) {
        box(len/2 + sign*reach/2, b.ridge - Math.tan(slope)*reach/2 - .08, .23,
          reach/Math.cos(slope), .18, .09, fascia, -sign*slope);
      }
    } else {
      const lip = g ? top - .32*(b.ridge-top)/Math.max(.5,g.halfW) : b.ridge;
      box(len/2, lip-.095, g ? .30 : .06, len+(g ? .54 : .18), .2, .12, fascia);
      box(len/2, lip-.08, g ? .41 : .16, len+(g ? .54 : .18), .13, .14, zinc);
      box(.19, (lip+b.y0)/2, .105, .12, lip-b.y0, .12, zinc);
      if (g) box(.19, lip-.15, .25, .12, .12, .38, zinc);
    }
    const bays = Math.max(1, Math.round(len / (shed ? 7 : 3.5)));
    const bay = len / bays;
    if (shed) {
      if (len >= 5 && i % 2 === 0) {
        for (let j = 0; j < bays; j++) {
          const u = (j+.5)*bay, lintel = b.y0 + height*.63;
          box(u, lintel, .58, bay*.88, .17, 1.2, zinc);
          box(u, lintel+.09, 1.14, bay*.88, .21, .12, 0xa95328);
          for (const sign of [-1,1]) box(u + sign*bay*.39, (b.y0+lintel)/2, .1, .17, lintel-b.y0, .22, dark);
        }
      }
      continue;
    }
    for (let j = 0; j < bays; j++) {
      const u = (j+.5)*bay;
      for (let k = 0; k < floors; k++) {
        const y = b.y0 + k*storey;
        const width = bay*(house ? .54 : .92);
        const low = y + storey*(house ? .31 : .28), high = y + storey*(house ? .77 : .83);
        if (house && k === 0 && j === (variant % 2 ? 0 : bays-1) && (g ? end : i === 0) && storey >= 2.28) {
          const h = Math.min(2.25, Math.max(1.96, storey - .53));
          const surround = Math.max(h, high - b.y0 - .28);
          box(u, b.y0+.28+surround/2, .05, width+.18, surround+.14, .13, fascia);
          box(u, b.y0+.28+h/2, .13, 1, h, .08, paint);
          box(u, b.y0+.28+h*.76, .18, .73, h*.3, .04, 0x77929e);
          if (surround - h > .24) box(u, b.y0+.28+(h+surround)/2, .13, .98, surround-h-.15, .08, 0x576e77);
          box(u, b.y0+.92, .18, .31, .07, .04, 0xbb9d5e);
          box(u+.36, b.y0+1.24, .23, .13, .06, .09, 0xd9ae53);
          box(u, b.y0+.32, .46, width+.38, .25, 1.02, 0xaaa298);
          box(u, b.y0+.39+surround, .51, width+.52, .16, 1.16, variant % 3 ? zinc : 0x995441);
          for (const s of [-1,1]) box(u+s*(width/2-.05),b.y0+.37+surround/2,.8,.095,surround,.095,fascia);
          continue;
        }
        box(u, low, .095, width+.23, .12, .28, fascia);
        box(u, high, .06, width+.18, .1, .18, house ? fascia : zinc);
        for (const sign of [-1,1]) box(u+sign*width/2, (low+high)/2, .055, .09, high-low, .14, house ? fascia : zinc);
      }
    }
  }
  if (g && house && g.halfL > 2) {
    const along = g.halfL * (variant % 2 ? -.58 : .58);
    const x = g.cx + g.ax*along, z = g.cz + g.az*along;
    const depth = .45 * (b.ridge - b.eave) / Math.max(.5,g.halfW);
    put(x, b.ridge + (.97-depth)/2, z, g.ax, g.az, .85, .97+depth, .68, 0x8f6353);
    put(x, b.ridge+1, z, g.ax, g.az, 1, .15, .83, fascia);
    for (const s of [-.21,.21]) put(x+g.ax*s, b.ridge+1.25, z+g.az*s, g.ax, g.az, .24, .38, .24, 0xb46444);
  } else if (!g && b.pts.length === 4) {
    const x = (b.x0+b.x1)/2, z = (b.z0+b.z1)/2;
    if (insideFootprint(b,x,z)) {
      // Rooflights run parallel to the long wall of the warehouse.
      if (shed) {
        const lengths = p.map(([x,z],i) => Math.hypot(p[(i+1)%4][0]-x, p[(i+1)%4][1]-z));
        const i = lengths.indexOf(Math.max(...lengths));
        const ax = (p[(i+1)%4][0]-p[i][0])/lengths[i], az = (p[(i+1)%4][1]-p[i][1])/lengths[i];
        const span = Math.min(...lengths);
        if (span > 8 && lengths[i] > 12) {
          for (const side of [-1,1]) {
            const u = x - side*az*span*.24, v = z + side*ax*span*.24;
            const len = lengths[i]*.58;
            put(u,b.ridge+.14,v,ax,az,len,.3,1.65,zinc);
            put(u,b.ridge+.32,v,ax,az,len-.15,.13,1.48,0x93afbc);
            for (let j = -2; j <= 2; j++) {
              put(u+ax*j*len/5,b.ridge+.39,v+az*j*len/5,ax,az,.09,.09,1.62,fascia);
            }
          }
        }
      }
      put(x,b.ridge+.41,z,1,0,2.8,.85,1.55,0x98a1a2);
      put(x,b.ridge+.88,z,1,0,3,.12,1.75,zinc);
      for (const s of [-1,1]) put(x,b.ridge+.44,z+s*.78,1,0,2.36,.51,.06,dark);
    }
  }
}
