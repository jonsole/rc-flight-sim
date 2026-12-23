// Each layer repeats independently, so mip levels never mix neighbouring
// materials. A bay is one room wide and one storey high, top to bottom.
import { DataArrayTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace } from 'three';

const names = ['plain', 'brick', 'house', 'render', 'office', 'loading', 'metal',
  'tile', 'seam', 'glazing', 'rail', 'arch', 'timber', 'hotel'];
export const surface = Object.fromEntries(names.map((name, i) => [name, i]));

function paint(ctx, name) {
  const rect = (x, y, w, h, colour) => {
    ctx.fillStyle = colour;
    ctx.fillRect(x, y, w, h);
  };
  const glass = (x, y, w, h) => {
    rect(x - 4, y - 4, w + 8, h + 11, '#0005');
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
  if (name === 'plain') return;
  if (name === 'tile' || name === 'seam') {
    const tile = name === 'tile';
    for (let y = 0; y < 128; y += tile ? 16 : 128) {
      rect(0, y, 128, tile ? 3 : 1, '#0005');
      for (let x = (y % 32) ? -4 : 0; x < 128; x += tile ? 8 : 16) {
        rect(x, y, 2, tile ? 16 : 128, '#0003');
        rect(x + 2, y, 2, tile ? 16 : 128, '#0001');
      }
    }
    return;
  }
  if (name === 'brick' || name === 'house') {
    rect(0, 0, 128, 128, '#b66344');
    for (let y = 0; y < 128; y += 4) {
      rect(0, y, 128, .7, '#ffffdb70');
      for (let x = y % 8 ? -6 : 0; x < 128; x += 12) {
        rect(x, y, 1, 4, '#fffb');
        if ((x + y) % 5 === 0) rect(x + 1, y + 1, 11, 3, '#0002');
      }
    }
  }
  if (name === 'house' || name === 'render') glass(31, 31, 66, 55);
  if (name === 'office') glass(6, 24, 116, 66);
  if (name === 'glazing') glass(22, 14, 84, 106);
  if (name === 'metal' || name === 'loading') {
    rect(0, 0, 128, 128, '#b4bdba');
    for (let x = 0; x < 128; x += 4) rect(x, 0, 2, 128, '#0002');
    rect(0, 101, 128, 27, '#455560');
    glass(6, 19, 116, 19);
    if (name === 'loading') {
      rect(16, 48, 96, 80, '#23343d');
      rect(21, 54, 86, 74, '#567286');
      for (let y = 56; y < 128; y += 4) rect(21, y, 86, 1, '#223849');
      glass(27, 73, 74, 10);
    }
  }
  if (name === 'rail' || name === 'timber') {
    rect(0, 0, 128, 128, '#a65d28');
    for (let x = 0; x < 128; x += 8) {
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
    paint(ctx, name);
    pixels.set(ctx.getImageData(0, 0, 128, 128).data, i * size);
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

export function addFacades(material) {
  material.customProgramCacheKey = () => 'building-facades';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.facadeTiles = { value: facadeTiles() };
    shader.vertexShader = 'attribute vec3 bay; varying vec3 vBay;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvBay = bay;');
    shader.fragmentShader = 'uniform highp sampler2DArray facadeTiles; varying vec3 vBay;\n' +
      shader.fragmentShader.replace('#include <map_fragment>', 'diffuseColor.rgb *= texture(facadeTiles, vBay).rgb;');
  };
}
