import { ExtrudeGeometry, Matrix4, Mesh, MeshLambertMaterial, Shape } from 'three';
import { bridge as b, halfSpan } from '../sim/dolomites.js';
import { Solids } from './solids.js';
import { addCloudShadows } from './clouds.js';
import { addSnowCover } from './snow.js';

// A single mesh, including the radial stones framing each opening.
export function viaduct() {
  const stone = new Solids();
  const w = b.pitch / 2;
  const section = new Shape();
  section.moveTo(-w, -13);
  section.lineTo(-b.radius, -13);
  section.lineTo(-b.radius, b.spring);
  section.absarc(0, b.spring, b.radius, Math.PI, 0, true);
  section.lineTo(b.radius, -13);
  section.lineTo(w, -13);
  section.lineTo(w, b.deck);
  section.lineTo(-w, b.deck);
  section.closePath();
  const palette = ['#b7a18a', '#d6c3a7', '#c1ae96', '#cfbba2', '#a99480'];
  for (let j = 0; j < b.count; j++) {
    const x = (j + .5) * b.pitch - halfSpan;
    const masonry = new ExtrudeGeometry(section, { bevelEnabled: false, depth: b.halfWidth * 2, curveSegments: 24 });
    stone.add(masonry, new Matrix4().makeTranslation(x, 0, b.z - b.halfWidth), '#988673');
    const step = Math.PI / 41;
    for (let i = 0; i < 41; i++) {
      const a = step * (i + .5);
      const h = i === 20 ? 1.42 : 1.02;
      const r = b.radius + h / 2;
      stone.box(x + Math.cos(a) * r, b.spring + Math.sin(a) * r, b.z, h, b.radius * step * .985,
        2 * b.halfWidth + .18, palette[(i * 7 + j) % palette.length], [0, 0, a]);
    }
  }
  stone.box(0, b.deck - .23, b.z, halfSpan * 2, .46, 6.25, '#d4c5ab');
  for (const side of [-1, 1]) {
    const z = b.z + 2.8 * side;
    stone.box(0, b.deck + .39, z, halfSpan * 2, .78, .4, '#94836e');
    stone.box(0, b.deck + .89, z, halfSpan * 2, .22, .5, '#d9cbb1');
  }
  const mat = new MeshLambertMaterial({ vertexColors: true });
  mat.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec3 vStone;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvStone = position;');
    shader.fragmentShader = 'varying vec3 vStone;\n' + shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      vec2 course = vec2(vStone.x + vStone.z, vStone.y) / vec2(.92,.43);
      course.x += .5 * mod(floor(course.y), 2.);
      vec2 seam = abs(fract(course) - .5);
      float mortar = smoothstep(.43,.49,max(seam.x,seam.y));
      float grain = fract(sin(dot(floor(course),vec2(65.2,49.8))) * 1842.);
      float detail = 1. - smoothstep(.12, .85, length(fwidth(course)));
      diffuseColor.rgb *= mix(1., .82 + .36 * grain - .32 * mortar, detail);
      diffuseColor.rgb *= .64 + .36 * smoothstep(-1., 2., vStone.y);
    `);
  };
  mat.customProgramCacheKey = () => 'limestone-viaduct';
  const mesh = new Mesh(stone.geometry(), addSnowCover(addCloudShadows(mat)));
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
