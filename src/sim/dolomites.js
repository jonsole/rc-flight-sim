// The masonry and collision surface share the same profile in world metres.
export const bridge = { z: -136, halfWidth: 3, radius: 13.5, spring: 1, deck: 16.4, pitch: 32, count: 7 };
export const halfSpan = bridge.count * bridge.pitch / 2;

export function bridgeShapes() {
  const b = bridge;
  const box = (x, y, z, w, h, d) => ({ type: 'box', name: 'the stone bridge',
    min: [x - w, y, z - d], max: [x + w, h, z + d] });
  const parts = [];
  for (let i = 0; i < b.count; i++) {
    const centre = -halfSpan + (i + .5) * b.pitch;
    parts.push({ ...box(centre, -14, b.z, b.pitch / 2, b.deck, b.halfWidth), arch: centre });
  }
  for (const side of [-1, 1]) parts.push(box(0, b.deck, b.z + side * 2.8, halfSpan, b.deck + 1, .25));
  return parts;
}

// Within the bounding box compare the nearest face with the curved vault.
export function vaultContact(centre, x, y, face, profile = bridge) {
  const dx = x - centre, dy = Math.max(0, y - profile.spring);
  const r = Math.hypot(dx, dy);
  const depth = r - profile.radius;
  if (depth < 0) return null;
  return depth < face.depth ? { depth, nx: -dx / r, ny: -dy / r, nz: 0 } : face;
}

const ease = (a, b, v) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// Individual limestone buttresses on a shared scree apron.
const towers = [
  [-1140, -1750, 640, 720, 870], [-560, -2080, 510, 530, 1090],
  [-285, -1830, 300, 340, 1040], [-145, -1760, 142, 220, 810],
  [30, -1870, 395, 330, 1300], [145, -1770, 166, 215, 940],
  [285, -1920, 260, 375, 1100], [425, -1800, 166, 290, 790],
  [40, -2070, 850, 460, 815], [-605, -1670, 420, 315, 630],
  [800, -1950, 510, 720, 860], [1520, -1360, 550, 860, 1010],
  [1880, -310, 510, 740, 880], [1740, 860, 690, 820, 1180],
  [-1740, -530, 640, 810, 990], [-1900, 520, 550, 790, 1130],
  [-760, 1760, 820, 660, 840], [560, 1870, 740, 570, 1030],
];

export function alpineHeight(x, z, fbm) {
  const ax = Math.abs(x), az = Math.abs(z + 235);
  const range = Math.hypot(ax, az);
  const bank = ease(85, 112, ax) * (1 - ease(128, 180, ax)) *
    (1 - ease(6, 49, Math.abs(z - bridge.z)));
  const basin = Math.hypot(Math.max(0, ax - 225), Math.max(0, az - 390));
  const approach = bridge.deck * bank;
  if (!basin) return approach;
  const floor = approach + ease(0, 410, basin) * (18 + 165 * fbm(x / 195, z / 195) + 16 * fbm(x / 48, z / 48));
  if (range < 660) return floor;
  const ridge = ease(740, 2560, range) * (65 + 180 * fbm(x / 470, z / 470));
  const fracture = fbm(x / 99, z / 120) - .5;
  const crags = Math.abs(fbm(x / 44, z / 68) - .52);
  let rock = 0;
  for (const [cx, cz, w, d, h] of towers) {
    const px = x - cx * 1.49, pz = z - cz * 1.49;
    if (Math.abs(px) > w * 1.7 || Math.abs(pz) > d * 1.7) continue;
    const r = Math.hypot((px + .23 * pz) / w, pz / d) + fracture * .56 + crags * .45;
    const apron = .52 * (1 - ease(0, 1.48, r));
    const wall = .32 * (1 - ease(.35, .82, r));
    const crest = .16 * (1 - ease(.03, .5, r));
    rock = Math.max(rock, (apron + wall + crest) * (h + 310 * fracture - 330 * crags));
  }
  return floor + ridge + rock * .44;
}

export function alpineTrees(rand, add) {
  for (let i = 0; i < 12500; i++) {
    const x = (rand() - .5) * 1700;
    const z = (rand() - .5) * 1750 - 220;
    const h = 9 + 17 * rand();
    if (Math.abs(x) < 89 && z > -135 && z < 85) continue;
    if (Math.abs(x) < 168 && Math.abs(z - bridge.z) < 24) continue;
    if (Math.abs(x + 192) < 24 && z > -378 && z < -174) continue;
    if (x > 70 && x < 215 && Math.abs(z + 250) < 28) continue;
    if (Math.sin(x / 36) + Math.cos(z / 61) + Math.sin((z + x) / 44) < -.95) continue;
    add(x, z, h);
  }
}
