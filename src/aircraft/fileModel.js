// 3D models from files (glTF .glb, e.g. made or edited in Blender), named
// so the game can find the parts that move. See "3D models" in README.md.
//
// Nodes, found by name anywhere in the file (Blender's ".001" endings are fine):
//   aileron_R, aileron_L, elevon_R, elevon_L, elevator, rudder
//                  control surfaces: the origin on the hinge line and the
//                  local X axis along it (either way: the game works out
//                  which way is trailing edge down)
//   flap_R, flap_L     flaps, hinged the same way
//   wheel_R, wheel_L   roll about their local X axis on the ground
//   tailwheel          steers with the rudder about its local X axis
//   prop               an empty on the prop shaft: the propeller as set in the
//                      Tuning tab is drawn there, spinning about the empty's X
//   pilot              hidden in the cockpit (FPV) view
//   wing_R, wing_L, tail, gear_R, gear_L, canopy
//                      what breaks off in a crash (everything inside them goes)
// Materials named decal… (markings laid just over a surface) are drawn in
// front of what they sit on, so they don't flicker.
// Axes: x forward (nose), y up, z out along the right wing; in Blender, whose
// Z is up: nose towards +X, right wing towards -Y. Metres.
import { Box3, Group, Matrix4, Quaternion, Vector3 } from 'three';

// Approximate the distant horizon using the scene's changing sky and ground
// light. Both the reflected ray and the hemisphere axis are in view space.
// Materials are shared by cloned models, so install just once per material.
const coated = new WeakSet();
function addReflections(m) {
  if (!m?.isMeshStandardMaterial || coated.has(m) || /^decal/i.test(m.name)) return;
  coated.add(m);
  const prev = m.onBeforeCompile;
  const key = m.customProgramCacheKey();
  m.customProgramCacheKey = () => key + '|airframe';
  m.onBeforeCompile = (shader, renderer) => {
    prev.call(m, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      #if NUM_HEMI_LIGHTS > 0 && !defined(USE_ENVMAP)
        vec3 toEye = normalize(vViewPosition);
        vec3 ray = reflect(-toEye, normal);
        float elevation = dot(ray, hemisphereLights[0].direction);
        float spread = 0.04 + 0.8 * material.roughness * material.roughness;
        vec3 horizon = mix(hemisphereLights[0].groundColor, hemisphereLights[0].skyColor,
                           smoothstep(-spread, spread, elevation));
        float grazing = pow(1.0 - clamp(dot(normal, toEye), 0.0, 1.0), 5.0);
        vec3 sheenF = mix(material.specularColor, vec3(1.0), grazing * (1.0 - material.roughness));
        outgoingLight += horizon * sheenF * (0.48 - 0.39 * material.roughness);
      #endif
      #include <opaque_fragment>`);
  };
  m.needsUpdate = true;
}

const CONTROLS = ['aileron_R', 'aileron_L', 'flap_R', 'flap_L', 'elevon_R', 'elevon_L', 'elevator', 'rudder'];
const PARTS = { wing_R: 'wingR', wing_L: 'wingL', tail: 'tail', gear_R: 'wheelR', gear_L: 'wheelL', canopy: 'canopy', prop: 'prop' };

/** Does a node's name stand for `key`? "aileron_R", "aileron_R.001", "aileron_R001" and "aileron_R_1" all do. */
export function nameIs(name, key) {
  return new RegExp(`^${key}(?:[._]?\\d+)?$`).test(name || '');
}

function findAll(root, key) {
  const out = [];
  root.traverse((o) => nameIs(o.name, key) && out.push(o));
  return out;
}

const _m = new Matrix4();
const _q = new Quaternion();
const _v = new Vector3();
const _box = new Box3();

/** A node's local X axis and origin in `root`'s frame. */
function axisIn(root, node) {
  root.updateMatrixWorld(true);
  _m.copy(root.matrixWorld).invert().multiply(node.matrixWorld);
  const origin = new Vector3().setFromMatrixPosition(_m);
  const axis = new Vector3(1, 0, 0).transformDirection(_m);
  return { origin, axis };
}

/** Middle of a node's meshes in `root`'s frame. */
function centreIn(root, node) {
  root.updateMatrixWorld(true);
  _box.makeEmpty();
  node.traverse((o) => {
    if (!o.isMesh || !o.geometry) return;
    o.geometry.computeBoundingBox();
    _m.copy(root.matrixWorld).invert().multiply(o.matrixWorld);
    _box.union(o.geometry.boundingBox.clone().applyMatrix4(_m));
  });
  return _box.isEmpty() ? null : _box.getCenter(new Vector3());
}

/**
 * Which way a positive turn about a control's local X moves its trailing edge:
 * +1 when it moves it the way the flight model's positive deflection does
 * (down for ailerons, elevons and elevators; towards -z, left, for a rudder).
 */
export function controlSign(root, node, kind) {
  const { origin, axis } = axisIn(root, node);
  const c = centreIn(root, node);
  if (!c) return 1;
  const move = new Vector3().crossVectors(axis, c.sub(origin)); // velocity of the middle for +1 rad/s
  return (kind === 'rudder' ? move.z : move.y) < 0 ? 1 : -1;
}

/** The flight-model surface that drives a control (by its inputs and side). */
function surfaceFor(surfaces, kind) {
  const has = (s, input) => s.controls?.some((c) => c.input === input);
  const z = (s) => (s.pos?.z ?? s.pos?.[2] ?? 0);
  if (kind === 'rudder') return surfaces.find((s) => has(s, 'yaw'));
  if (kind === 'elevator') return surfaces.find((s) => has(s, 'pitch') && !has(s, 'roll') && z(s) >= 0) || surfaces.find((s) => has(s, 'pitch') && !has(s, 'roll'));
  const right = kind.endsWith('_R');
  const input = kind.startsWith('flap') ? 'flap' : 'roll';
  return surfaces.find((s) => has(s, input) && (right ? z(s) > 0 : z(s) < 0));
}

const isBroken = (o) => {
  for (let p = o; p; p = p.parent) if (p.userData.broken) return true;
  return false;
};

/**
 * A playable model from a loaded file's scene.
 * @param {import('three').Object3D} scene  the file's scene (cloned here)
 * @param {object} [o]
 * @param {{ parts?: object, update?: Function }} [o.propFrom]  the propeller
 *   (src/aircraft/prop.js propModel, sized as tuned), drawn at the file's `prop` empty
 * @returns {{ root, parts, setPilotVisible(v, eye), update(aircraft, dt) }}
 */
const _eye = new Vector3();
const GLASS_NEAR = 0.06; // m: glass this close to the cockpit camera isn't drawn

export function createFileModel(scene, { propFrom = null } = {}) {
  const root = new Group();
  const model = scene.clone(true);
  root.add(model);
  root.updateMatrixWorld(true);
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.receiveShadow = false;
    for (const m of [o.material].flat()) {
      addReflections(m);
      if (/^decal/i.test(m?.name || '') && !m.polygonOffset) {
        m.polygonOffset = true;
        m.polygonOffsetFactor = -2;
        m.polygonOffsetUnits = -4;
        m.needsUpdate = true;
      }
    }
  });

  // Control surfaces, each turned about its own X axis from where it's drawn.
  const controls = [];
  for (const kind of CONTROLS) {
    for (const node of findAll(model, kind)) {
      controls.push({ kind, node, base: node.quaternion.clone(), sign: controlSign(root, node, kind) });
    }
  }
  // Wheels: roll forwards on the ground, and ride up as the tyre squashes.
  const wheels = [];
  for (const [key, contact] of [['wheel_R', 'wheel-R'], ['wheel_L', 'wheel-L']]) {
    for (const node of findAll(model, key)) {
      const { axis } = axisIn(root, node);
      // Bottom of the wheel goes backwards (-x) when rolling forwards.
      const sign = new Vector3().crossVectors(axis, new Vector3(0, -1, 0)).x < 0 ? 1 : -1;
      // Root "up" in the wheel's parent frame, to lift it.
      node.parent.updateMatrixWorld(true);
      _m.copy(node.parent.matrixWorld).invert().multiply(root.matrixWorld);
      const up = new Vector3(0, 1, 0).transformDirection(_m);
      const size = centreIn(root, node) ? _box.getSize(new Vector3()) : new Vector3(0.1, 0.1, 0.1);
      const radius = Math.max(0.01, Math.max(size.x, size.y) / 2);
      wheels.push({ node, contact, sign, up, radius, base: node.position.clone(), angle: 0, rest: node.quaternion.clone() });
    }
  }
  const tailwheels = findAll(model, 'tailwheel').map((node) => {
    const { axis } = axisIn(root, node);
    return { node, base: node.quaternion.clone(), sign: axis.y >= 0 ? 1 : -1 };
  });
  const pilots = findAll(model, 'pilot');
  // Canopies, with their boxes in body axes (the model isn't placed yet), so
  // a cockpit camera inside one can see out (setPilotVisible).
  const canopies = findAll(model, 'canopy').map((node) => ({ node, box: new Box3().setFromObject(node) }));
  // See-through glass (windscreens, windows): pressed up against a cockpit
  // camera it shows as a smear across the view (setPilotVisible).
  const glass = [];
  model.traverse((o) => {
    const m = [o.material].flat()[0];
    if (o.isMesh && m?.transparent && m.opacity < 0.5) glass.push({ node: o, box: new Box3().setFromObject(o) });
  });

  // Breakable parts.
  const parts = {};
  for (const [key, id] of Object.entries(PARTS)) {
    const nodes = findAll(model, key);
    if (nodes.length) parts[id] = nodes;
  }

  // The propeller: drawn in code (prop.js), so it is the prop set in the
  // Tuning tab, spinning about the prop empty's X axis.
  const propNode = findAll(model, 'prop')[0];
  const borrowed = propFrom?.parts?.prop?.[0];
  if (propNode && borrowed) {
    borrowed.removeFromParent();
    borrowed.position.set(0, 0, 0);
    borrowed.quaternion.identity();
    borrowed.scale.set(1, 1, 1);
    borrowed.traverse((o) => o.isMesh && (o.castShadow = true));
    propNode.add(borrowed);
  }

  const discs = [];
  root.traverse((o) => o.userData.propDisc && discs.push(o));

  const fwd = new Vector3();
  const inv = new Quaternion();
  return {
    root,
    parts,
    /**
     * Show or hide the pilot (hidden for the cockpit camera). With `eye`
     * (the cockpit camera, body axes [x, y, z]), a canopy it sits inside is
     * hidden too, or the camera would see only its inside (not one that's
     * broken off in a crash: that's flying away as debris), and so is
     * see-through glass within a few centimetres of it; the spinning prop's
     * blur is fainter (a camera right behind a prop barely shows it).
     */
    setPilotVisible(v, eye = null) {
      for (const p of pilots) p.visible = v;
      const cam = eye && !v ? _eye.fromArray(eye) : null;
      for (const g of glass) g.node.visible = !cam || g.box.distanceToPoint(cam) > GLASS_NEAR;
      for (const d of discs) d.userData.viewOpacity = cam ? 0.4 : 1;
      for (const c of canopies) {
        let on = true;
        for (let q = c.node; q; q = q.parent) if (q === root) on = false; // (still attached)
        if (on) continue;
        c.node.visible = v || !eye || !c.box.containsPoint(_eye.fromArray(eye));
      }
    },
    update(aircraft, dt) {
      const surfaces = aircraft.surfaces || [];
      for (const c of controls) {
        const s = surfaceFor(surfaces, c.kind);
        let d = s ? s.deflection : 0;
        if (!s && c.kind.endsWith('_L') && !c.kind.startsWith('flap')) d = -(surfaceFor(surfaces, c.kind.replace('_L', '_R'))?.deflection || 0);
        _q.setFromAxisAngle(_v.set(1, 0, 0), c.sign * d);
        c.node.quaternion.copy(c.base).multiply(_q);
      }
      if (wheels.length) {
        fwd.copy(aircraft.velocity).applyQuaternion(inv.copy(aircraft.orientation).invert());
        for (const w of wheels) {
          if (isBroken(w.node)) continue;
          const k = aircraft.contacts?.find((c) => c.name === w.contact);
          const lift = Math.min(k?.depth ?? 0, 0.05);
          w.node.position.copy(w.base).addScaledVector(w.up, lift);
          const speed = k?.rimSpeed ?? (k?.onGround ? fwd.x : 0);
          w.angle += (w.sign * speed * dt) / w.radius;
          _q.setFromAxisAngle(_v.set(1, 0, 0), w.angle);
          w.node.quaternion.copy(w.rest).multiply(_q);
          if (k?.toe) w.node.quaternion.premultiply(_q.setFromAxisAngle(w.up, k.toe));
        }
      }
      const tailC = aircraft.contacts?.find((c) => c.steer);
      for (const t of tailwheels) {
        const a = tailC ? (aircraft.servo?.yaw || 0) * tailC.steer : 0;
        _q.setFromAxisAngle(_v.set(1, 0, 0), t.sign * a);
        t.node.quaternion.copy(t.base).multiply(_q);
      }
      // Spin the prop.
      propFrom?.update?.(aircraft, dt);
    },
  };
}
