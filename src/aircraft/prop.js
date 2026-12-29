// Propeller for the procedural models: twisted blades for low rpm and a
// blurred disc once it spins up. Spins about the group's x axis.
import { Group, Mesh, MeshStandardMaterial, Vector3, ConeGeometry, CircleGeometry, CanvasTexture, DoubleSide, SRGBColorSpace } from 'three';
import { loft } from './geom.js';

function propDiscTexture(coverage) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(30,30,30,0)');
  for (const [radius, opacity] of coverage) {
    g.addColorStop(radius, `rgba(30,30,30,${opacity})`);
  }
  g.addColorStop(1, 'rgba(30,30,30,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

/**
 * @param {{ radius:number, blades?:number, pitchIn?:number, tip?:'square'|'tapered' }} P
 * @param {object} [opts]  spinner: radius of the spinner cone (0 for none)
 * @returns {{ group: Group, update(rpm:number, dt:number, broken:boolean): void }}
 */
/** A prop as tuned ({ diameterIn, pitchIn, blades, tip }) in the models' terms ({ radius m, pitchIn, blades, tip }). */
export function propGeometry(p) {
  const g = { radius: (p.diameterIn * 0.0254) / 2, pitchIn: p.pitchIn, blades: p.blades };
  if (p.color) g.color = p.color; // (wood, say)
  if (p.tip) g.tip = p.tip; // 'square' | 'tapered' (else the model's own)
  return g;
}

// Keep windmilling blades readable. Fade to the swept disc as motor
// speed rises, before individual blades start to strobe.
export function propBlur(motorRpm) {
  const t = Math.min(1, Math.max(0, (motorRpm - 400) / 800));
  return t * t * (3 - 2 * t);
}

/**
 * A propeller as a model part ({ parts: { prop }, update }), for a model file
 * to show at its prop marker (src/aircraft/fileModel.js).
 * @param {{ diameterIn:number, pitchIn:number, blades:number, tip?:string }} prop
 */
export function propModel(prop) {
  const g = propGeometry(prop);
  const propeller = createProp(g, { spinner: Math.max(0.006, g.radius * 0.11) });
  return {
    parts: { prop: [propeller.group] },
    update(aircraft, dt) {
      propeller.update(aircraft.rpm, dt, aircraft.propBroken, aircraft.motorRpm);
    },
  };
}
const WINDMILL_SHOWN_RPM = 240;

export function createProp(P, { spinner = 0.011 } = {}) {
  const group = new Group();
  if (spinner) {
    const cone = new Mesh(new ConeGeometry(spinner, spinner * 2, 16), new MeshStandardMaterial({ color: '#d0d0d0', metalness: 0.5, roughness: 0.3 }));
    cone.rotation.z = -Math.PI / 2;
    cone.position.x = spinner;
    group.add(cone);
  }
  const blades = new Group();
  const bladeMat = new MeshStandardMaterial({ color: P.color ?? '#1e1e1e', roughness: 0.5, transparent: true });
  // One blade along +y with the twist of the prop's pitch, copied round the hub.
  const nBlades = P.blades || 2;
  const pitchM = (P.pitchIn || 4) * 0.0254;
  const scale = P.radius / 0.1016; // chord shape drawn for an 8" prop
  const coverage = [];
  const rings = [];
  for (let i = 0; i <= 6; i++) {
    const r = 0.01 * scale + ((P.radius - 0.01 * scale) * i) / 6;
    const rr = r / scale;
    // Tapered blades narrow to a point; square-tipped (bullnose) ones keep
    // their width out to a blunt, squared-off end.
    const shape = (x) => 0.02 * (1 - 0.5 * ((x - 0.045) / 0.06) ** 2) + 0.003;
    const c = (P.tip === 'square' ? shape(Math.min(rr, 0.045)) * (rr > 0.045 ? 1.05 : 1) : shape(rr)) * scale;
    const twist = Math.atan(pitchM / (2 * Math.PI * Math.max(r, 0.02)));
    // Fraction of this circumference covered by projected blade chords.
    const opacity = nBlades * c * Math.cos(twist) / (2 * Math.PI * r);
    coverage.push([Math.min(0.99, r / P.radius), Math.min(1, opacity)]);
    const ring = [];
    for (let j = 0; j < 8; j++) {
      const th = (j / 8) * Math.PI * 2;
      const a = Math.cos(th) * c * 0.5;
      const b = Math.sin(th) * 0.0018;
      ring.push(new Vector3(b * Math.cos(twist) + a * Math.sin(twist), r, a * Math.cos(twist) - b * Math.sin(twist)));
    }
    rings.push(ring);
  }
  const bladeGeo = loft(rings);
  for (let k = 0; k < nBlades; k++) {
    const blade = new Mesh(bladeGeo, bladeMat);
    blade.rotation.x = (k * 2 * Math.PI) / nBlades;
    blades.add(blade);
  }
  const disc = new Mesh(new CircleGeometry(P.radius, 40), new MeshStandardMaterial({ map: propDiscTexture(coverage), transparent: true, depthWrite: false, side: DoubleSide }));
  disc.rotation.y = Math.PI / 2;
  disc.visible = false;
  disc.userData.propDisc = true; // (fainter seen from the cockpit: fileModel.js setPilotVisible)
  group.add(blades, disc);

  let angle = 0;
  return {
    group,
    update(rpm, dt, broken, motorRpm = rpm) {
      const blur = broken ? 0 : propBlur(motorRpm);
      blades.visible = blur < 1;
      bladeMat.opacity = 1 - blur;
      disc.visible = blur > 0;
      disc.material.opacity = blur * (disc.userData.viewOpacity ?? 1);
      const visibleRpm = Math.min(rpm, Math.max(WINDMILL_SHOWN_RPM, motorRpm));
      angle += (visibleRpm / 60) * Math.PI * 2 * dt;
      group.rotation.x = broken ? 0.4 : angle;
    },
  };
}
