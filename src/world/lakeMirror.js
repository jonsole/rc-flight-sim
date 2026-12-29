// Reflection-only geometry for Lake Bohinj. The camera stays in place and
// the three batches are inverted about lake level. No recursive scene pass.
// The trees are the distant trees' own pictures (impostor.js), so they have
// their real shapes, and go through the seasons and the snow with them.
import { BufferGeometry, Color, DoubleSide, Float32BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, PlaneGeometry, Scene, ShaderMaterial, WebGLRenderTarget } from 'three';
import { heightAt } from '../sim/terrain.js';
import { LAKE, LAKE_GLSL } from '../sim/lake.js';
import { AZ, FRAME, ROWS } from './impostor.js';
import { withShore } from './shoreMap.js';
import { snowUniforms } from './snow.js';
import { trunkThickness } from './species.js';
import { leafUniforms } from './trees.js';

function valley() {
  // Spend most samples close to the outlet. Distant ridges need only a silhouette.
  const axis = [0];
  for (const [end,step] of [[48,6],[208,20],[1600,80],[8800,300]]) {
    for (let i = axis.at(-1)+step; i<=end; i+=step) axis.push(i);
  }
  const grid = [...axis.slice(1).reverse().map(x => -x), ...axis];
  const g = new PlaneGeometry(1,1,grid.length-1,grid.length-1);
  const p = g.attributes.position;
  const colours = [];
  for (let i=0; i<p.count; i++) {
    const x = grid[i%grid.length], z = grid[Math.floor(i/grid.length)];
    const y = heightAt(x,z);
    p.setXYZ(i,x,y,z);
    colours.push(...(y>1000 ? [.26,.25,.22] : y>13 ? [.045,.085,.036] : [.13,.18,.071]));
  }
  g.setAttribute('color',new Float32BufferAttribute(colours,3));
  g.computeVertexNormals();
  return g;
}

const NEAR = 510; // m: trees further off are part of the hills
// Each tree: its crown's picture, and a strip for its trunk below.
const CARDS = new Float32Array([-1,-1,0, 1,-1,0, 1,1,0, -1,1,0, -1,0,1, 1,0,1, 1,1,1, -1,1,1]);

/**
 * The trees of `lods` (CrownLod) near the lake, as one instanced batch.
 * `season()` takes their leaves and colours from them again.
 */
export function mirrorTrees(lods, atlas) {
  const from = [];
  for (const lod of lods) lod.items.forEach((t, i) => { if (Math.abs(t.x) < NEAR && Math.abs(t.z) < NEAR) from.push([lod, i]); });
  const g = new InstancedBufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(CARDS, 3));
  g.setIndex([0,1,2, 0,2,3, 4,5,6, 4,6,7]);
  g.instanceCount = from.length;
  const make = (name, size) => {
    const a = new InstancedBufferAttribute(new Float32Array(from.length * size), size);
    g.setAttribute(name, a);
    return a;
  };
  const at = make('aAt', 4), size = make('aSize', 4), leaf = make('aLeaf', 4), bark = make('aBark', 4);
  from.forEach(([lod, i], k) => {
    const e = lod.m[i].elements, t = lod.items[i];
    const column = lod.solid[lod.shape[i]].geometry.attributes.aShape.getX(0);
    at.setXYZW(k, e[12], e[13], e[14], Math.atan2(-e[2], e[0]));
    size.setXYZW(k, Math.hypot(e[0], e[1], e[2]) * FRAME, Math.hypot(e[4], e[5], e[6]) * atlas.frame[column], atlas.column[column], t.y);
    const c = lod.bark[i];
    bark.setXYZW(k, c.r, c.g, c.b, 0.011 * t.h * trunkThickness(t));
  });
  const season = () => {
    from.forEach(([lod, i], k) => leaf.setXYZW(k, lod.col[i].r, lod.col[i].g, lod.col[i].b, lod.bare[i]));
    leaf.needsUpdate = true;
  };
  season();
  return { geometry: g, season };
}

const LIT = /* glsl */ `
  uniform vec3 uSunDir, uSkyHorizon;
  uniform float uSnow, uSnowLine, uBare;
  const vec3 SNOW = vec3(.9,.95,1.02);
  // Snow lying at height y (world.js: all over, or above the snow line).
  float snowAt(float y) { return max(uSnow, smoothstep(uSnowLine - 60., uSnowLine + 60., y)); }
  vec4 lit(vec3 tint) {
    float haze = smoothstep(180.,7200.,1./gl_FragCoord.w);
    // (By night, as faint and blue as the hills themselves.)
    vec3 light = clamp(uSkyHorizon.g*1.55,.035,1.15)*mix(vec3(.55,.75,1.2),vec3(1.),smoothstep(.02,.16,uSkyHorizon.g));
    return vec4(mix(tint*light,uSkyHorizon,haze),1.);
  }`;

function treeMaterial(atlas, uniforms) {
  return new ShaderMaterial({
    side: DoubleSide,
    uniforms: { ...uniforms, albedo: { value: atlas.albedo }, normals: { value: atlas.normal }, twigs: { value: atlas.bark } },
    vertexShader: `
      attribute vec4 aAt, aSize, aLeaf, aBark;
      uniform vec3 uSunDir;
      varying float height, trunk;
      varying vec2 at;
      flat out float side;
      flat out vec4 leaf;
      flat out vec3 wood, sun;
      void main() {
        // Seen as from under the water, where the reflection is seen from.
        vec3 eye = cameraPosition;
        eye.y = 2.*(${LAKE.level.toFixed(2)}) - eye.y;
        vec2 to = normalize(eye.xz - aAt.xz);
        vec3 right = vec3(to.y,0.,-to.x);
        vec3 p = aAt.xyz;
        trunk = position.z;
        if (trunk > .5) {
          p += right*position.x*aBark.w;
          p.xz -= to*.6; // (behind its crown: in the same plane they'd flicker)
          p.y = mix(aSize.w,aAt.y,position.y);
        } else {
          p += right*position.x*aSize.x;
          p.y += position.y*aSize.y;
        }
        // The nearest of the pictures from the side.
        side = mod(floor((atan(to.y,to.x) + aAt.w)/6.2831853*${AZ}. + .5) + ${AZ * 2}.,${AZ}.);
        at = vec2((aSize.z + position.x*.5+.5)/${atlas.columns}., (side + clamp(position.y*.5+.5,.01,.99))/${ROWS.length * AZ}.);
        leaf = aLeaf;
        wood = aBark.rgb;
        sun = vec3(dot(uSunDir,right),uSunDir.y,dot(uSunDir.xz,to));
        height = p.y - (${LAKE.level.toFixed(2)});
        p.y -= 2.*height;
        gl_Position = projectionMatrix * viewMatrix * vec4(p,1.);
      }`,
    fragmentShader: `
      ${LIT}
      uniform sampler2D albedo, normals, twigs;
      varying float height, trunk;
      varying vec2 at;
      flat in float side;
      flat in vec4 leaf;
      flat in vec3 wood, sun;
      void main() {
        if (height < 0.) discard;
        vec4 a = texture2D(albedo,at), n = texture2D(normals,at), b = texture2D(twigs,at);
        float snow = snowAt(height + (${LAKE.level.toFixed(2)}));
        vec3 tint;
        float on = a.a*step(leaf.a, n.a/max(a.a,.01) - .005);
        if (trunk > .5) {
          tint = wood*.6;
        } else if (on > .3) {
          vec3 facing = normalize(n.rgb/a.a*2. - 1.);
          // (Darker in between the tufts, as leaves shade each other: fluffy.js.)
          float deep = mix(.3,.85,smoothstep(.18,.79,a.g/a.a));
          tint = leaf.rgb*a.rgb/a.a*deep*(.42 + .7*max(0.,dot(facing,sun)) + .22*facing.y);
          tint = mix(tint,SNOW*(.55+.45*facing.y),.75*snow*smoothstep(-.1,.7,facing.y));
        } else if (b.a > .22) {
          tint = mix(wood,vec3(.1,.085,.075),.5)*b.r/b.a;
          tint = mix(tint,SNOW,.3*snow);
        } else discard;
        gl_FragColor = lit(tint);
      }`,
  });
}

// Drop trim, railings and small window frames from the reflection. The
// index references the original vertex buffers, without copying them.
function skyline(source) {
  const g = new BufferGeometry();
  for (const key of ['position','normal','color']) g.setAttribute(key,source.attributes[key]);
  const p = g.attributes.position.array;
  const indices = [];
  for (let i=0; i<p.length; i+=9) {
    const ax=p[i+3]-p[i], ay=p[i+4]-p[i+1], az=p[i+5]-p[i+2];
    const bx=p[i+6]-p[i], by=p[i+7]-p[i+1], bz=p[i+8]-p[i+2];
    const area2 = (ay*bz-az*by)**2 + (az*bx-ax*bz)**2 + (ax*by-ay*bx)**2;
    // Keep the narrow stones around each arch intact at water level.
    const bridge = Math.abs(p[i]) < 4.25 && Math.abs(p[i+2]) <= 24;
    if (area2>1 || bridge) indices.push(i/3,i/3+1,i/3+2);
  }
  g.setIndex(indices);
  return g;
}

/** The lake's reflections; its `trees(lods, atlas)` puts the woods in, `season()` keeps them up to date. */
export function lakeMirror(water, town, width, light) {
  const scene = new Scene();
  const target = new WebGLRenderTarget(width, Math.round(width*9/16), { samples: 4 });
  const clear = new Color();
  water.userData.reflection = target.texture;
  const uniforms = { ...light, uSnow: snowUniforms.uSnow, uSnowLine: snowUniforms.uSnowLine, uBare: leafUniforms.uBare };
  function add(geometry, hills=false) {
    const mat = new ShaderMaterial({
      vertexColors:true, side: DoubleSide, uniforms: { ...uniforms },
      vertexShader: `
        uniform vec3 uSunDir;
        varying vec3 tint;
        varying float height;
        varying float up;
        varying vec2 at;
        void main() {
          vec3 p = position;
          at = p.xz;
          up = normal.y;
          tint = color * (.62 + .52*max(0.,dot(normal,uSunDir)));
          height = p.y - (${LAKE.level.toFixed(1)});
          ${hills ? `// (From the lake's bed they'd meet the water anywhere but its edge:
          // level with it instead, and cut off there.)
          height = max(height, 0.);
          p.y = (${LAKE.level.toFixed(1)}) + height;` : ''}
          p.y -= 2.*height;
          gl_Position = projectionMatrix * viewMatrix * vec4(p,1.);
        }`,
      fragmentShader: `
        ${LIT}
        varying vec3 tint;
        varying float height, up;
        varying vec2 at;
        ${hills ? LAKE_GLSL : ''}
        void main() {
          ${hills ? 'if (shoreDistance(at) < 0.) discard; // (they stop at the water)' : 'if (height < 0.) discard;'}
          vec3 c = tint;
          ${hills ? `
          // (The wooded slopes: brown once the beeches are bare.)
          float woods = smoothstep(11.,15.,height)*(1.-smoothstep(900.,1000.,height));
          c = mix(c, vec3(.075,.062,.045)*(tint.g/.085), .7*uBare*woods);
          float cover = smoothstep(.35,.7,up)*(1.-.55*woods);` : `
          float cover = smoothstep(.45,.65,up);`}
          c = mix(c, SNOW*(.7+.3*max(0.,uSunDir.y)), cover*snowAt(height + (${LAKE.level.toFixed(2)})));
          gl_FragColor = lit(c);
        }`,
    });
    if (hills) withShore(mat);
    const mesh = new Mesh(geometry,mat);
    // The vertex shader reflects positions outside the source bounding sphere.
    mesh.frustumCulled = false;
    scene.add(mesh);
  }
  add(valley(),true);
  add(skyline(town.geometry));
  /** Draw what the lake reflects, before the picture it's in: stopping halfway through that to do it costs a phone dear. */
  const draw = (renderer, camera) => {
    const previous = renderer.getRenderTarget();
    const alpha = renderer.getClearAlpha();
    renderer.getClearColor(clear);
    const shadow = renderer.shadowMap.autoUpdate;
    try {
      renderer.shadowMap.autoUpdate = false;
      renderer.setRenderTarget(target);
      renderer.state.buffers.depth.setMask(true);
      renderer.setClearColor(0,0);
      if (!renderer.autoClear) renderer.clear();
      renderer.render(scene,camera);
    } finally {
      renderer.setRenderTarget(previous);
      renderer.setClearColor(clear,alpha);
      renderer.shadowMap.autoUpdate = shadow;
    }
  };
  water.geometry.addEventListener('dispose', () => {
    target.dispose();
    for (const child of scene.children) {
      child.material.dispose();
      child.geometry.dispose();
    }
  });
  let woods = null;
  return {
    draw,
    scene, // (the lamps are added to it: nightLights.js)
    trees(lods, atlas) {
      if (woods) {
        scene.remove(woods.mesh);
        woods.mesh.geometry.dispose();
        woods.mesh.material.dispose();
      }
      const { geometry, season } = mirrorTrees(lods, atlas);
      const mesh = new Mesh(geometry, treeMaterial(atlas, uniforms));
      mesh.frustumCulled = false;
      scene.add(mesh);
      woods = { mesh, season };
    },
    season: () => woods?.season(),
  };
}

export const bohinjReflection = `
  vec2 uvMirror = .5 + .5 * mirrorClip.xy/mirrorClip.w;
  vec2 distortion = vec2(dot(sl,vec2(viewMatrix[0].x,viewMatrix[2].x)),dot(sl,v.xz));
  vec4 reflected = texture2D(lakeView, clamp(uvMirror+distortion*vec2(.23,.62),0.,1.));
  vec3 seen = sky*(1.-reflected.a) + reflected.rgb*.84 + uSkyHorizon*.09*reflected.a;
  // (By the bridge, giving way to the trees along the river's banks, as the
  // river's own water has them: river.js. There's no line where they meet.)
  float high = .2 + .06*sin(az*9.) + .04*sin(az*23.);
  sky = mix(seen, mix(uTreeLine, mix(uSkyHorizon, uSkyZenith, smoothstep(0.,.6,abs(r.y))), smoothstep(high-.1, high+.1, abs(r.y))), smoothstep(-50.,-2.,xz.x));
  body = mix(body,vec3(.019,.166,.153)*uSkyHorizon, .21);
  body *= .52+.48*smoothstep(3.,6.,abs(xz.x)+max(0.,abs(xz.y)-23.));
`;
