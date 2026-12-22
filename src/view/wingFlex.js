import { Float32BufferAttribute, Matrix3, Matrix4, Vector3 } from 'three';

// Plastic bend beyond 62% of the semi-span. At the breakage threshold
// the tip has risen 14% of the semi-span. Use the original mesh every
// time so a second strike, a hinge movement or a reset never adds drift.
const FOLD = 0.62;
const RISE = 0.14;

function shapeWing(piece, toBody, half, severity) {
  const { mesh, original, bind } = piece;
  const geometry = mesh.geometry;
  const { position, normal } = geometry.attributes;
  const point = new Vector3();
  const slope = RISE * severity / (1 - FOLD);
  // Move along aircraft up even when the aileron has rotated. The crease
  // stays at the same span station as on the fixed wing.
  const axes = new Matrix3().setFromMatrix4(toBody);
  const up = new Vector3(0, 1, 0).applyMatrix3(axes.clone().invert());
  const spanAxis = new Vector3(0, 0, 1).applyMatrix3(axes.transpose());
  const e = bind.elements;
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(original.position, i);
    const z = e[2] * point.x + e[6] * point.y + e[10] * point.z + e[14];
    const outer = Math.abs(z) - FOLD * half;
    if (outer <= 0) continue;
    point.addScaledVector(up, slope * outer);
    position.setXYZ(i, point.x, point.y, point.z);
    if (normal) {
      // Inverse transpose of the shear keeps the lighting on the fold.
      point.fromBufferAttribute(original.normal, i);
      if (severity) point.addScaledVector(spanAxis, -Math.sign(z) * slope * point.dot(up)).normalize();
      normal.setXYZ(i, point.x, point.y, point.z);
    }
  }
  position.needsUpdate = true;
  if (normal) normal.needsUpdate = true;
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
}

// A cantilever under distributed load. Bake a relative displacement into
// each mesh in its own axes so hinges and decals follow the wing skin.
// Clone geometry only for the player's model, leaving shared assets intact.
export function wingFlex(model, span, lights) {
  const half = span / 2;
  const sides = [];
  model.root.updateMatrixWorld(true);
  const worldToBody = new Matrix4().copy(model.root.matrixWorld).invert();
  const toBody = new Matrix4();
  for (const sign of [-1, 1]) {
    const meshes = [];
    const key = sign < 0 ? 'wingL' : 'wingR';
    for (const part of model.parts?.[key] || []) {
      part.traverse(mesh => {
        if (!mesh.isMesh || mesh.morphTargetInfluences?.length || mesh.isSkinnedMesh) return;
        const original = mesh.geometry.attributes;
        const bind = new Matrix4().multiplyMatrices(worldToBody, mesh.matrixWorld);
        const geometry = mesh.geometry.clone();
        const pos = geometry.attributes.position;
        const delta = new Float32BufferAttribute(new Float32Array(pos.count * 3), 3);
        const up = new Vector3(0, half * 0.06, 0)
          .applyMatrix3(new Matrix3().setFromMatrix4(bind).invert());
        const point = new Vector3();
        for (let i = 0; i < pos.count; i++) {
          point.fromBufferAttribute(pos, i).applyMatrix4(bind);
          const r = Math.min(1, Math.abs(point.z) / half);
          const bend = r * r * (6 - 4 * r + r * r) / 3;
          delta.setXYZ(i, up.x * bend, up.y * bend, up.z * bend);
        }
        geometry.morphTargetsRelative = true;
        geometry.morphAttributes.position = [delta];
        geometry.computeBoundingSphere();
        mesh.geometry = geometry;
        mesh.updateMorphTargets();
        let hinge = mesh;
        while (hinge && hinge !== part && !/^(aileron|elevon)_/i.test(hinge.name)) hinge = hinge.parent;
        if (hinge === part) hinge = null;
        meshes.push({ mesh, original, bind, hinge, last: hinge?.quaternion.clone() });
      });
    }
    sides.push({ sign, key, meshes, bend: 0, damage: 0 });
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
      const damage = ac.damage?.[side.key] ?? 0;
      const changed = damage !== side.damage;
      side.damage = damage;
      if (side.meshes.length) lights?.bendTip(side.sign, half * (0.06 * side.bend + RISE * damage));
      for (const piece of side.meshes) {
        const { mesh, hinge, last, bind } = piece;
        mesh.morphTargetInfluences[0] = side.bend;
        if (!changed && !(damage && hinge && !last.equals(hinge.quaternion))) continue;
        if (hinge && damage) {
          mesh.updateWorldMatrix(true, false);
          worldToBody.copy(model.root.matrixWorld).invert();
          toBody.multiplyMatrices(worldToBody, mesh.matrixWorld);
          last.copy(hinge.quaternion);
        }
        shapeWing(piece, hinge && damage ? toBody : bind, half, damage);
      }
    }
  };
}
