import { Float32BufferAttribute, Matrix3, Vector3 } from 'three';

// A cantilever under distributed load. Bake a relative displacement into
// each mesh in its own axes so hinges and decals follow the wing skin.
// Clone geometry only for the player's model, leaving shared assets intact.
export function wingFlex(model, span, lights) {
  const half = span / 2;
  const sides = [];
  model.root.updateMatrixWorld(true);
  for (const sign of [-1, 1]) {
    const meshes = [];
    for (const part of model.parts?.[sign < 0 ? 'wingL' : 'wingR'] || []) {
      part.traverse(mesh => {
        if (!mesh.isMesh || mesh.morphTargetInfluences?.length || mesh.isSkinnedMesh) return;
        const geometry = mesh.geometry.clone();
        const pos = geometry.attributes.position;
        const delta = new Float32BufferAttribute(new Float32Array(pos.count * 3), 3);
        const up = new Vector3(0, half * 0.06, 0)
          .applyMatrix3(new Matrix3().setFromMatrix4(mesh.matrixWorld).invert());
        const point = new Vector3();
        for (let i = 0; i < pos.count; i++) {
          point.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
          const r = Math.min(1, Math.abs(point.z) / half);
          const bend = r * r * (6 - 4 * r + r * r) / 3;
          delta.setXYZ(i, up.x * bend, up.y * bend, up.z * bend);
        }
        geometry.morphTargetsRelative = true;
        geometry.morphAttributes.position = [delta];
        geometry.computeBoundingSphere();
        mesh.geometry = geometry;
        mesh.updateMorphTargets();
        meshes.push(mesh);
      });
    }
    sides.push({ sign, meshes, bend: 0 });
  }
  return (ac, dt) => {
    for (const side of sides) {
      let moment = 0;
      for (const s of ac.surfaces) {
        if (s.wing && s.pos.z * side.sign > 0) moment += s.load * Math.abs(s.pos.z);
      }
      // Normalise by the approximate bending moment at 1 g. Slender
      // wings flex more. Limit deflection to 6% of the semi-span.
      const load = moment / (0.23 * ac.mass * 9.81 * half);
      const target = Math.tanh(load * Math.min(0.22, ac.def.wingAspectRatio * 0.022));
      if (!ac.time) side.bend = 0;
      else side.bend += (target - side.bend) * -Math.expm1(-dt / 0.065);
      if (side.meshes.length) lights?.bendTip(side.sign, half * 0.06 * side.bend);
      for (const mesh of side.meshes) mesh.morphTargetInfluences[0] = side.bend;
    }
  };
}
