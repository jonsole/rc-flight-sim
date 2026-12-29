// Each layer repeats independently, so mip levels never mix neighbouring
// materials. A bay is one room wide and one storey high, top to bottom.
import { SCAN, SCAN_GLSL, scanUniform } from './scans.js';
import { windowUniforms } from './nightLights.js';
import { DataArrayTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace } from 'three';

const names = ['plain', 'brick', 'house', 'render', 'office', 'loading', 'metal',
  'tile', 'seam', 'glazing', 'rail', 'arch', 'timber', 'hotel', 'log', 'pane', 'shutter', 'weather'];
export const surface = Object.fromEntries(names.map((name, i) => [name, i]));

function paint(ctx, name, panes) {
  let seed = 113;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const rect = (x, y, w, h, colour) => {
    ctx.fillStyle = colour;
    ctx.fillRect(x, y, w, h);
  };
  const glass = (x, y, w, h) => {
    panes.push({ x, y, w, h });
    // Water runs off the ends of the sill, leaving a stained fan below.
    for (const edge of [x, x + w]) {
      for (let i = 0; i < 10; i++) {
        rect(edge - 6 + random() * 10, y + h, 1 + random() * 4, 9 + random() * 33, '#53382113');
      }
    }
    rect(x - 5, y - 5, w + 10, h + 14, '#24191480');
    rect(x - 3, y + h + 4, w + 10, 7, '#271f1d55');
    rect(x - 2, y - 2, w + 4, h + 4, '#fff7e4');
    const sky = ctx.createLinearGradient(0, y, 0, y + h);
    sky.addColorStop(0, '#1c2832');
    sky.addColorStop(.65, '#597788');
    sky.addColorStop(.66, '#3f545e');
    sky.addColorStop(1, '#273642');
    rect(x, y, w, h, sky);
    rect(x + 3, y, 6, h, '#ffffff48');
    rect(x + w / 2 - 1, y, 2, h, '#eeeae4');
    rect(x, y + h / 4, w, 2, '#dedcd6');
    rect(x - 5, y + h + 2, w + 10, 3, '#fffff1');
  };
  rect(0, 0, 128, 128, '#fff');
  if (name === 'plain' || name === 'pane') return;
  if (name === 'log') {
    // Horizontal fibres and the darker rings of a knot.
    for (let i = 0; i < 140; i++) {
      const y = random() * 128;
      const x = random() * 128;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + 30, y + 9 * random() - 5, x + 12 + random() * 60, y + 3);
      ctx.strokeStyle = '#47210e42';
      ctx.lineWidth = 1 + random() * 2;
      ctx.stroke();
    }
    for (let i = 0; i < 5; i++) {
      ctx.beginPath();
      ctx.ellipse(38, 55, 3 + i * 2, 5 + i * 4, -.2, 0, Math.PI * 2);
      ctx.strokeStyle = '#55281164';
      ctx.stroke();
    }
    const bevel = ctx.createLinearGradient(0, 0, 0, 128);
    bevel.addColorStop(0, '#47200e70');
    bevel.addColorStop(.18, '#47200e00');
    bevel.addColorStop(.78, '#47200e00');
    bevel.addColorStop(1, '#36150680');
    rect(0, 0, 128, 128, bevel);
    return;
  }
  if (name === 'shutter') {
    for (let y = 0; y < 128; y += 8) rect(0, y, 128, 3, '#0008');
    for (const x of [0, 110]) rect(x, 0, 18, 128, '#ababa3');
    for (const y of [12, 108]) rect(0, y, 128, 8, '#565450');
    return;
  }
  if (name === 'tile' || name === 'seam') {
    if (name === 'tile') {
      rect(0, 0, 128, 128, '#d3cbc6'); // (the tiles themselves are a scan)
      return;
    }
    rect(0, 0, 128, 1, '#0005');
    for (let x = 0; x < 128; x += 16) {
      rect(x, 0, 16, 128, 'rgba(63,40,31,' + random() * .12 + ')');
      rect(x, 0, 2, 128, '#0005');
      rect(x + 2, 0, 1, 128, '#fff7df3b');
      rect(x + 2, 0, 2, 128, '#0001');
    }
    return;
  }
  if (name === 'brick' || name === 'house') {
    rect(0, 0, 128, 128, '#c8967e'); // brick and mortar together: the bricks are a scan
  }
  if (name === 'house' || name === 'render') glass(31, 31, 66, 55);
  if (name === 'office') glass(6, 24, 116, 66);
  if (name === 'glazing') glass(22, 14, 84, 106);
  if (name === 'metal' || name === 'loading') {
    rect(0, 0, 128, 128, '#a9b2af'); // (its ribs are a scan)
    // Fastener lines, rusty lap joints and a painted lower skirt.
    for (const y of [5, 43, 96]) {
      rect(0, y, 128, 1, '#1a292a88');
      for (let x = 2; x < 128; x += 8) {
        rect(x, y, 2, 2, '#384543');
        if (random() < .35) rect(x, y+2, 2, random()*22, '#9a4f206b');
      }
    }
    rect(0, 101, 128, 27, '#455560');
    glass(6, 19, 116, 19);
    if (name === 'loading') {
      rect(16, 48, 96, 80, '#23343d');
      rect(21, 54, 86, 74, '#567286');
      for (let y = 56; y < 128; y += 4) rect(21, y, 86, 1, '#223849');
      for (const x of [10, 111]) {
        rect(x, 96, 7, 32, '#e8b033');
        for (let y = 96; y < 128; y += 9) rect(x, y, 7, 4, '#242628');
      }
      glass(27, 73, 74, 10);
    }
  }
  if (name === 'rail' || name === 'timber') {
    rect(0, 0, 128, 128, '#a65d28');
    if (name === 'timber') rect(0, 0, 128, 128, '#94735a'); // (its boards are a scan)
    else for (let x = 0; x < 128; x += 8) {
      rect(x, 0, 2, 128, '#4b2718');
      rect(x + 2, 0, 1, 128, '#efb76b');
    }
    if (name === 'rail') {
      rect(0, 0, 128, 13, '#532f1d');
      rect(0, 106, 128, 22, '#683d20');
      rect(10, 58, 108, 37, '#512719');
      for (let x = 11; x < 119; x += 5) {
        rect(x, 41 + Math.sin(x) * 7, 6, 31, '#34571d');
        rect(x, 37 + Math.cos(x) * 9, 5, 20, x % 2 ? '#fa2d39' : '#a80925');
      }
    }
  }
  if (name === 'arch') {
    ctx.fillStyle = '#38444a';
    ctx.beginPath();
    ctx.arc(64, 70, 52, Math.PI, 2 * Math.PI);
    ctx.lineTo(116, 128);
    ctx.lineTo(12, 128);
    ctx.fill();
    glass(24, 57, 80, 68);
  }
  if (name === 'hotel') {
    rect(0, 0, 128, 128, '#493323');
    ctx.fillStyle = '#ffe995';
    ctx.font = 'bold 25px sans-serif';
    ctx.fillText('HOTEL', 16, 22, 96);
  }
  const shade = ctx.createLinearGradient(0, 0, 0, 128);
  shade.addColorStop(0, '#0004');
  shade.addColorStop(.17, '#0000');
  shade.addColorStop(.9, '#0000');
  shade.addColorStop(1, '#0002');
  rect(0, 0, 128, 128, shade);
}

let tiles;
function facadeTiles() {
  if (tiles) return tiles;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const size = 128 * 128 * 4;
  const pixels = new Uint8Array(names.length * size);
  names.forEach((name, i) => {
    if (name === 'weather') {
      pixels.set(weatherTile(), i * size);
      return;
    }
    const panes = [];
    paint(ctx, name, panes);
    const data = ctx.getImageData(0, 0, 128, 128).data;
    // Alpha is a glass mask, not opacity. Keep the crossbars opaque.
    for (const { x, y, w, h } of panes) {
      for (let v = y; v < y + h; v++) {
        for (let u = x; u < x + w; u++) {
          if (Math.abs(u + .5 - x - w/2) < 1 || Math.abs(v + .5 - y - h/4 - 1) < 1) continue;
          data[4 * (v * 128 + u) + 3] = 0;
        }
      }
    }
    if (name === 'pane') for (let j = 3; j < size; j += 4) data[j] = 0;
    pixels.set(data, i * size);
  });
  tiles = new DataArrayTexture(pixels, 128, 128, names.length);
  tiles.colorSpace = SRGBColorSpace;
  tiles.wrapS = tiles.wrapT = RepeatWrapping;
  tiles.generateMipmaps = true;
  tiles.minFilter = LinearMipmapLinearFilter;
  tiles.magFilter = LinearFilter;
  tiles.needsUpdate = true;
  return tiles;
}

// Tileable dirt, runoff and grit at different scales. Packed into a spare
// layer of the colour array so they share its mip filtering on approach.
export function weatherTile() {
  let seed = 73;
  const noise = (nx, ny) => {
    const grid = Float32Array.from({ length: nx * ny }, () => (seed = seed * 16807 % 2147483647) / 2147483647);
    const at = (x, y) => grid[x % nx + nx * (y % ny)];
    return (x, y) => {
      const u = x * nx / 128, v = y * ny / 128;
      const i = Math.floor(u), j = Math.floor(v), a = u-i, b = v-j;
      return ((1-a)*at(i,j) + a*at(i+1,j)) * (1-b) + ((1-a)*at(i,j+1) + a*at(i+1,j+1)) * b;
    };
  };
  const stain = noise(5, 5), streak = noise(64, 4), grain = noise(128, 128), patch = noise(19, 19);
  const encode = n => Math.round(255 * n ** (1 / 2.2));
  const data = new Uint8Array(128 * 128 * 4);
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      const i = 4 * (y * 128 + x);
      data[i] = encode(.7 * stain(x,y) + .3 * patch(x,y));
      data[i+1] = encode(streak(x,y));
      data[i+2] = encode(grain(x,y));
      data[i+3] = 255;
    }
  }
  return data;
}

// The scan on each finish: which, how big it is (m a picture) and how deep
// its relief (x its size). Bricks, tiles, ribs and boards are their real size
// whatever the wall's.
const SCANS_ON = {
  brick: ['brick', 1.4, 0.009], house: ['brick', 1.4, 0.009], tile: ['tile', 3.2, 0.014], seam: ['asphalt', 2.1, 0.001],
  metal: ['metal', 2, 0.014], loading: ['metal', 2, 0.014], timber: ['planks', 1.1, 0.006],
  plain: ['plaster', 2, 0.0008], render: ['plaster', 2, 0.0012], office: ['plaster', 2, 0.0008], arch: ['plaster', 2, 0.001],
};
const scanTable = names.map((name) => {
  const [scan, size, deep] = SCANS_ON[name] ?? ['plaster', 0, 0];
  return `vec3(${SCAN[scan]}.0, ${(size ? 1 / size : 0).toFixed(5)}, ${deep.toFixed(5)})`;
});

export function addFacades(material) {
  material.customProgramCacheKey = () => 'building-facades';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.facadeTiles = { value: facadeTiles() };
    shader.uniforms.scans = scanUniform();
    Object.assign(shader.uniforms, windowUniforms);
    shader.vertexShader = 'attribute vec3 bay; attribute float rise; attribute vec4 roofAt; attribute vec2 home; varying vec3 vBay, vFabric; varying vec4 vRoofAt; flat varying vec2 vHome;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        vBay = bay;
        vHome = home;
        vRoofAt = roofAt; // (its snow: roofSnow.js)
        vFabric = vec3(position.x, rise, position.z);`);
    shader.fragmentShader = 'uniform highp sampler2DArray facadeTiles; uniform vec2 uWindows; varying vec3 vBay, vFabric; flat varying vec2 vHome;\n' +
      `const vec3 SCANS_ON[${names.length}] = vec3[](${scanTable.join(', ')});\n` +
      shader.fragmentShader.replace('#include <common>', `#include <common>\n${SCAN_GLSL}`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `#include <normal_fragment_maps>
        vec3 levelNormal = normal;
        #define SNOW_NORMAL levelNormal
        // Mortar joints, tile edges and ribs, for the light to catch.
        if (relief > 0.0) normal = scanTilt(normal, (viewMatrix * vec4(along, 0.0)).xyz, (viewMatrix * vec4(up, 0.0)).xyz, scanSlope, relief);
      `)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        vec4 finish = texture(facadeTiles, vBay);
        float glass = 1.0 - finish.a;
        float layer = floor(vBay.z + 0.5);
        bool roof = layer == ${surface.tile}.0 || layer == ${surface.seam}.0;
        // Break up the repeating room texture across storeys. Keep rain
        // running vertically on walls and patchy on roof planes.
        vec2 at = roof ? mat2(0.79, 0.43, -0.43, 0.79) * vFabric.xz
                       : vec2(vFabric.x + vFabric.z * 0.81, vFabric.y);
        vec3 wear = texture(facadeTiles, vec3(at / 8.0, ${surface.weather}.0)).rgb;
        float dirt = smoothstep(0.46, 0.87, wear.r * 0.68 + wear.g * 0.32);
        vec3 finishCol = diffuseColor.rgb * finish.rgb;
        // The scan, along the wall and up it (or up the roof's slope).
        vec3 scanOn = SCANS_ON[int(layer)];
        vec3 facing = normalize(inverseTransformDirection(normalize(vNormal), viewMatrix));
        vec3 along = abs(facing.y) > 0.999 ? vec3(1.0, 0.0, 0.0) : normalize(vec3(facing.z, 0.0, -facing.x));
        vec3 up = cross(facing, along);
        up *= up.y < 0.0 ? -1.0 : 1.0;
        vec2 scanUv = vec2(dot(vFabric, along), dot(vFabric, up)) * scanOn.y;
        vec2 scanSlope;
        vec3 scan = scanAt(scanUv, scanOn.x, dFdx(scanUv), dFdy(scanUv), scanSlope).rgb;
        float relief = scanOn.z * (1.0 - glass);
        if (scanOn.y == 0.0) { scan = vec3(1.0); relief = 0.0; }
        if (layer == ${surface.house}.0 || layer == ${surface.brick}.0) {
          // Not on the white frames and sills (nor their stains).
          float bricks = 1.0 - smoothstep(0.5, 0.68, finish.b / max(finish.r, 0.01));
          scan = mix(vec3(1.0), scan, bricks);
          relief *= bricks;
          // (Bricks vary less in colour than painted walls do.)
          float bright = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
          finishCol = finish.rgb * mix(diffuseColor.rgb, vec3(bright), 0.55 * bricks);
        }
        finishCol *= scan;
        finishCol *= 0.88 + 0.24 * wear.b;
        if (roof) {
          finishCol *= mix(vec3(1.25, 1.22, 1.20), vec3(0.72, 0.76, 0.71), wear.r);
          finishCol *= 1.0 - 0.18 * dirt;
        } else {
          float damp = 1.0 - smoothstep(0.42, 0.86 + 0.45 * wear.r, vFabric.y);
          finishCol *= (1.04 - 0.30 * dirt) * mix(vec3(1.0), vec3(0.57, 0.58, 0.57), damp);
        }
        // Blinds stay registered to a room, even as the camera moves.
        // Filter the bottom edge and lose the pattern on distant buildings.
        float footprint = fwidth(vBay.y);
        float blind = 0.0;
        if (layer == ${surface.glazing}.0 || layer == ${surface.office}.0 ||
            layer == ${surface.house}.0 || layer == ${surface.render}.0) {
          float room = fract(52.982 * fract(dot(floor(vBay.xy) + 1.0, vec2(0.06711, 0.00584))));
          float edge = 0.06 + 0.57 * room * room;
          blind = (1.0 - smoothstep(edge, edge + 0.01 + footprint, fract(vBay.y)))
                * (1.0 - smoothstep(0.09, 0.3, footprint));
        }
        vec3 pane = layer == ${surface.pane}.0 ? vec3(0.035, 0.06, 0.08) : finish.rgb * 0.48;
        diffuseColor.rgb = mix(finishCol, mix(pane, vec3(0.54, 0.46, 0.34), blind), glass);
      `).replace('#include <opaque_fragment>', /* glsl */ `
        #if NUM_DIR_LIGHTS > 0
          // Approximate reflected sky and trees without a second scene pass.
          // Shade glass independently of the brick, stucco or timber tint.
          if (glass > 0.0) {
            vec3 eye = normalize(vViewPosition);
            vec3 ray = inverseTransformDirection(reflect(-eye, normal), viewMatrix);
            float horizon = smoothstep(-0.13, 0.16, ray.y + 0.12 * (wear.r - 0.5));
            vec3 sky = mix(vec3(0.025, 0.045, 0.04), vec3(0.17, 0.27, 0.36), horizon);
            float grazing = 1.0 - abs(dot(eye, normal));
            float daylight = min(1.0, directionalLights[0].color.r * 0.32);
            outgoingLight += sky * daylight * glass * (0.28 + 0.51 * grazing * grazing)
              * (1.0 - 0.65 * blind)
              * (0.70 + 0.54 * wear.r);
          }
        #endif
        // Lit windows after dark: each room on or off, in its own light.
        // (vHome: how likely this building's are, and which wall it is.)
        if (uWindows.x > 0.0 && glass > 0.0 && vHome.x > 0.0) {
          vec3 room = fract(sin(dot(vec3(floor(vBay.xy), vHome.y * 57.0), vec3(12.99, 78.23, 37.72)) + vec3(0.0, 1.7, 3.1)) * 43758.5453);
          float some = uWindows.y * vHome.x;
          // (Too far off to tell rooms apart: their average.)
          float lit = mix(step(room.x, some), min(some, 1.0), smoothstep(0.35, 0.9, max(fwidth(vBay.x), fwidth(vBay.y))));
          vec3 lamp = mix(vec3(1.0, 0.50, 0.17), vec3(1.0, 0.74, 0.42), room.y);
          if (room.z > 0.92) lamp = vec3(0.42, 0.62, 1.0); // (the television)
          // Brighter towards the ceiling; a drawn blind glows.
          float within = 0.55 + 0.45 * (1.0 - fract(vBay.y));
          outgoingLight += lamp * lit * glass * uWindows.x * within * (0.5 + 0.5 * room.y) * (1.0 - 0.45 * blind) * 0.85;
        }
        #include <opaque_fragment>`);
  };
}
