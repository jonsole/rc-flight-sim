import { Matrix4, Vector3 } from 'three';

// Display bands for the solver's continuous separation fraction.
export const STALL_COLOURS = ['#28eb89', '#ffe243', '#ff8b21', '#ff3045'];
export function stallBand(fraction) {
  return fraction < .1 ? 0 : fraction < .35 ? 1 : fraction < .8 ? 2 : 3;
}

// Tint the existing wing skins, including their hinges and flex. Never edit
// the shared materials used by the fuselage, other pilots or the preview.
export function stallView(model, aircraft) {
  const panels = aircraft.surfaces.filter(s => s.wing);
  const stations = panels.map(s => new Vector3(s.pos.y, s.pos.z, 0));
  const inverse = new Matrix4();
  const palette = STALL_COLOURS.map(hex => new Vector3(...hex.slice(1).match(/../g).map(v => parseInt(v, 16) / 255)));
  const copies = new Map();
  const pieces = [];
  const peak = { left: null, right: null };

  function tint(original) {
    if (copies.has(original)) return copies.get(original);
    const material = original.clone();
    copies.set(original, material);
    material.customProgramCacheKey = () => 'stall-view-' + stations.length;
    material.onBeforeCompile = shader => {
      shader.uniforms.stallInverse = { value: inverse };
      shader.uniforms.stallPanels = { value: stations };
      shader.uniforms.stallPalette = { value: palette };
      shader.vertexShader = 'uniform mat4 stallInverse; varying vec2 wingYZ;\n' +
        shader.vertexShader.replace('#include <project_vertex>', `
          #include <project_vertex>
          wingYZ = (stallInverse * modelMatrix * vec4(transformed, 1.)).yz;`);
      // Height distinguishes the two sets of wings on the S.E.5a.
      shader.fragmentShader = `varying vec2 wingYZ;
        uniform vec3 stallPanels[${stations.length}];
        uniform vec3 stallPalette[4];\n` +
        shader.fragmentShader.replace('#include <colorspace_fragment>', `
          #include <colorspace_fragment>
          float nearest = 1e6;
          int band = 0;
          for (int i = 0; i < ${stations.length}; i++) {
            vec2 delta = wingYZ - stallPanels[i].xy;
            float d = dot(delta, delta);
            if (d < nearest) {
              nearest = d;
              band = int(stallPanels[i].z);
            }
          }
          gl_FragColor.rgb = mix(gl_FragColor.rgb, stallPalette[band], .78);`);
    };
    return material;
  }
  for (const part of ['wingL', 'wingR']) {
    for (const group of model.parts?.[part] ?? []) {
      group.traverse(mesh => {
        if (!mesh.isMesh) return;
        const original = mesh.material;
        pieces.push({ part, mesh, original, tinted: Array.isArray(original) ? original.map(tint) : tint(original) });
      });
    }
  }

  return {
    aircraft,
    update() {
      model.root.updateWorldMatrix(true, false);
      inverse.copy(model.root.matrixWorld).invert();
      peak.left = peak.right = null;
      for (let i = 0; i < panels.length; i++) {
        const s = panels[i];
        if (aircraft.broken.has(s.part)) continue;
        const value = s.sep == null ? 0 : s.stalled;
        stations[i].z = stallBand(value);
        const side = s.pos.z < 0 ? 'left' : 'right';
        peak[side] = Math.max(peak[side] ?? 0, value);
      }
      for (const p of pieces) p.mesh.material = aircraft.broken.has(p.part) ? p.original : p.tinted;
      return peak;
    },
    dispose() {
      for (const p of pieces) p.mesh.material = p.original;
      for (const m of copies.values()) m.dispose();
    },
  };
}
