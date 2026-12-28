import { describe, it, expect } from 'vitest';
import { snowFor, snowVisibility } from '../src/world/snow.js';
import { surfaceAt, setSnowCover } from '../src/sim/terrain.js';

const days = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

describe('snow', () => {
  it('seasonal: some winter days have snow, summer never does', () => {
    const winter = [...days(1, 59), ...days(345, 365)].map((d) => snowFor({ snow: 'seasonal' }, d, 12));
    const snowy = winter.filter((s) => s.cover > 0).length;
    expect(snowy).toBeGreaterThan(2);
    expect(snowy).toBeLessThan(winter.length / 3);
    for (const d of days(91, 300)) expect(snowFor({ snow: 'seasonal' }, d, 12)).toEqual({ cover: 0, falling: 0 });
  });

  it('as set', () => {
    expect(snowFor({ snow: 'off' }, 20, 12)).toEqual({ cover: 0, falling: 0 });
    expect(snowFor({ snow: 'heavy' }, 172, 12)).toEqual({ cover: 1, falling: 1 });
    expect(snowFor({ snow: 'lying' }, 172, 12).falling).toBe(0);
  });

  it('heavy snow is harder to see through than light', () => {
    expect(snowVisibility(0)).toBe(Infinity);
    expect(snowVisibility(1)).toBeLessThan(snowVisibility(0.35));
    expect(snowVisibility(1)).toBeLessThan(500);
  });

  it('lying snow slows the wheels and lets a belly slide further', () => {
    const bare = surfaceAt(0, 0);
    setSnowCover(1);
    const snowy = surfaceAt(0, 0);
    setSnowCover(0);
    expect(snowy.roll).toBeGreaterThan(bare.roll);
    expect(snowy.drag).toBeLessThan(bare.drag);
    expect(surfaceAt(0, 0)).toBe(bare);
  });
});

describe('marks in the snow', async () => {
  const { modelPoints, SnowTracks } = await import('../src/world/snowTracks.js');
  const { BoxGeometry, Group, Mesh, MeshBasicMaterial, Quaternion, Vector3 } = await import('three');
  const plane = () => ({
    position: new Vector3(0, 0.1, 0),
    orientation: new Quaternion(),
    mass: 1,
    held: null,
    contacts: [
      { type: 'wheel', pos: new Vector3(0, -0.1, 0.1), onGround: true, load: 4 },
      { type: 'prop', pos: new Vector3(0.2, -0.1, 0), onGround: true, load: 1 },
    ],
  });
  const roll = (tracks, a, snow, metres) => {
    for (let i = 0; i < metres * 10; i++) {
      a.position.x += 0.1;
      tracks.update(a, 1 / 60, snow);
    }
  };

  it('a wheel rolling over lying snow leaves a track (a prop strike does not)', () => {
    const t = new SnowTracks();
    roll(t, plane(), { cover: 1, falling: 0 }, 3);
    // Pressed in all along it, a bank of snow each side, clean beyond.
    for (const x of [0.2, 1.1, 2.9]) {
      expect(t.at(x, 0.1).deep).toBeGreaterThan(0.4);
      expect(Math.max(t.at(x, 0.14).pile, t.at(x, 0.15).pile)).toBeGreaterThan(0.2);
      expect(t.at(x, 0.1 + 0.6)).toEqual({ deep: 0, pile: 0 });
    }
    expect(t.at(1.3, 0).deep).toBe(0); // (the prop's own line)
    expect(t.mesh.visible).toBe(true);
  });

  it('none without snow, or in the air, or carried', () => {
    const t = new SnowTracks();
    roll(t, plane(), { cover: 0, falling: 0 }, 3);
    expect(t.used).toBe(0);
    const a = plane();
    a.contacts[0].onGround = false;
    roll(t, a, { cover: 1, falling: 0 }, 3);
    expect(t.used).toBe(0);
    const b = plane();
    b.held = {};
    roll(t, b, { cover: 1, falling: 0 }, 3);
    expect(t.used).toBe(0);
  });

  it('a belly leaves a trough as wide as the fuselage; a hard touchdown a dent', () => {
    const t = new SnowTracks();
    const a = plane();
    a.contacts = [{ type: 'skid', trackWidth: 0.07, pos: new Vector3(0, -0.1, 0), onGround: true, load: 40 }];
    roll(t, a, { cover: 1, falling: 0 }, 2);
    const width = (x) => {
      let n = 0;
      for (let z = -0.3; z < 0.3; z += 0.0025) if (t.at(x, z).deep > 0.4) n++;
      return n * 0.0025;
    };
    expect(width(1.5)).toBeGreaterThan(0.055);
    expect(width(1.5)).toBeLessThan(0.09);
    // (Where it came down, at 4x its weight: wider.)
    expect(width(0.1)).toBeGreaterThan(0.11);
  });

  it('marks that cross make one surface, across the edges of its tiles', () => {
    const t = new SnowTracks();
    t.update(null, 1 / 60, { cover: 1, falling: 0 });
    // Many lines side by side: one trough, no ridges or gaps left in it.
    for (let k = 0; k < 6; k++) {
      const key = {};
      for (let x = -2; x <= 2; x += 0.1) t.press(key, x, k * 0.03, 0.022, 0.8);
    }
    for (let x = -1.9; x < 1.9; x += 0.05) {
      for (const z of [0.02, 0.05, 0.1]) expect(t.at(x, z).deep).toBeGreaterThan(0.5);
    }
    // A tile knows the marks just over its edge (so none shows).
    const [one, two] = [t.tiles.get('0,0'), t.tiles.get('-1,0')];
    const texel = (tile, i, j) => t.data[(tile.layer * 128 * 128 + j * 128 + i) * 2];
    for (let j = 8; j < 24; j++) {
      for (let i = 0; i < 16; i++) expect(Math.abs(texel(one, i, j) - texel(two, i + 112, j))).toBeLessThan(8);
    }
  });

  it('falling snow fills them in; a groomed strip takes less of a mark', () => {
    const t = new SnowTracks();
    const a = plane();
    roll(t, a, { cover: 1, falling: 0 }, 2);
    const fresh = t.at(1, 0.1).deep;
    a.contacts = [];
    for (let i = 0; i < 100; i++) t.update(a, 1, { cover: 1, falling: 1 });
    const later = t.at(1, 0.1).deep;
    expect(later).toBeLessThan(fresh - 0.2);
    expect(later).toBeGreaterThan(0);
    // The same however much was stored in the meantime.
    t.press({}, 1, 0.6, 0.02, 0.5);
    expect(t.at(1, 0.1).deep).toBeCloseTo(later, 1);

    const firm = new SnowTracks();
    const b = plane();
    for (let i = 0; i < 20; i++) {
      b.position.x += 0.1;
      firm.update(b, 1 / 60, { cover: 1, falling: 0 }, [], 0.4);
    }
    expect(firm.at(1, 0.1).deep).toBeLessThan(fresh * 0.5);
  });

  it('AI flyers leave theirs too, but never push out the player\'s', () => {
    const t = new SnowTracks({ tiles: 8 });
    const me = plane();
    const it = plane();
    it.position.z = 5;
    // (Its 3D model: a wing tip held down in the snow.)
    const samples = [{ p: new Vector3(0, -0.08, 0.6), area: 0.01 }];
    const snow = { cover: 1, falling: 0 };
    t.update(me, 1 / 60, snow);
    for (let i = 0; i < 20; i++) {
      it.position.x += 0.1;
      t.update(null, 1 / 60, snow, [], 1, [{ aircraft: it, samples, firm: 1 }]);
    }
    expect(t.at(1, 5.1).deep).toBeGreaterThan(0.4); // its wheel
    expect(t.at(1, 5.6).deep).toBeGreaterThan(0.2); // its wing
    for (let i = 0; i < 300; i++) {
      it.position.x += 0.1;
      t.update(null, 1 / 60, snow, [], 1, [{ aircraft: it, samples, firm: 1 }]);
    }
    expect(t.used).toBe(8);
    expect(t.at(1, 5.1).deep).toBe(0);
    expect(t.at(it.position.x, 5.1).deep).toBeGreaterThan(0.4);
    expect(t.at(0, 0.1).deep).toBeGreaterThan(0.4); // the player's, older than any of them
    // High above it: nothing.
    it.position.set(40, 3, 40);
    it.contacts[0].onGround = false;
    t.update(null, 1 / 60, snow, [], 1, [{ aircraft: it, samples, firm: 1 }]);
    expect(t.at(40, 40.6).deep).toBe(0);
  });

  it('points on a model leave out its wheels and what has broken off', () => {
    const root = new Group();
    const box = (z) => {
      const m = new Mesh(new BoxGeometry(0.1, 0.1, 0.1), new MeshBasicMaterial());
      m.position.z = z;
      root.add(m);
      return m;
    };
    const model = { root, parts: { wheelL: [box(1)], wingL: [box(2)], tail: [box(3)] } };
    const near = (points, z) => points.some((s) => Math.abs(s.p.z - z) < 0.1);
    const whole = modelPoints(model);
    expect([1, 2, 3].map((z) => near(whole, z))).toEqual([false, true, true]);
    expect([1, 2, 3].map((z) => near(modelPoints(model, new Set(['wingL'])), z))).toEqual([false, false, true]);
  });

  it('out of room, the longest untouched give way', () => {
    const t = new SnowTracks({ tiles: 4 });
    const key = {};
    for (let x = 0; x < 20; x += 0.1) {
      t.update(null, 1 / 60, { cover: 1, falling: 0 });
      t.press(key, x, 0.5, 0.02, 0.8);
    }
    expect(t.used).toBe(4);
    expect(t.at(1, 0.5).deep).toBe(0);
    expect(t.at(19, 0.5).deep).toBeGreaterThan(0.5);
  });

  it('wreckage leaves grooves where it slides, and dents where it lands', () => {
    const t = new SnowTracks();
    const piece = { touch: null, thud: { x: 1, z: 1 }, markHalf: 0.05 };
    const snow = { cover: 1, falling: 0 };
    t.update(null, 1 / 60, snow, [piece]);
    expect(t.at(1, 1).deep).toBeGreaterThan(0.8);
    expect(piece.thud).toBe(null);
    for (let i = 0; i < 20; i++) {
      piece.touch = { x: 1 + i * 0.1, z: 1 };
      t.update(null, 1 / 60, snow, [piece]);
    }
    for (const x of [1.5, 2.2, 2.8]) expect(t.at(x, 1).deep).toBeGreaterThan(0.5);
  });

  it('a wing dipping into the snow marks it, though no contact touches', async () => {
    const { Group, Mesh, BoxGeometry, MeshBasicMaterial } = await import('three');
    const t = new SnowTracks();
    const root = new Group();
    const wing = new Mesh(new BoxGeometry(0.2, 0.01, 1.2), new MeshBasicMaterial());
    wing.position.set(0, 0.03, 0); // its underside 2.5 cm up: in 4 cm of snow
    root.add(wing);
    t.setModel({ root, parts: {} });
    expect(t.samples.length).toBeGreaterThan(0);
    const a = plane();
    a.position.set(0, 0, 0);
    a.contacts = [];
    roll(t, a, { cover: 1, falling: 0 }, 1);
    expect(t.used).toBeGreaterThan(0);
    expect(t.at(0.5, 0.3).deep).toBeGreaterThan(0.2);
    // Higher up, clear of the snow: nothing.
    const t2 = new SnowTracks();
    t2.setModel({ root, parts: {} });
    const b = plane();
    b.position.set(0, 0.2, 0);
    b.contacts = [];
    roll(t2, b, { cover: 1, falling: 0 }, 1);
    expect(t2.used).toBe(0);
  });

  it('thin snow is pressed right through; a narrow tail wheel leaves a narrow track', async () => {
    const width = (t, z) => {
      let n = 0;
      for (let d = -0.1; d < 0.1; d += 0.0025) if (t.at(1, z + d).deep > 0.3) n++;
      return n * 0.0025;
    };
    const run = (cover) => {
      const t = new SnowTracks();
      const a = plane();
      a.contacts = [
        { type: 'wheel', trackWidth: 0.046, pos: new Vector3(0, -0.1, 0.3), onGround: true, load: 4 },
        { type: 'wheel', trackWidth: 0.01, pos: new Vector3(-0.6, -0.1, 0), onGround: true, load: 2 },
      ];
      roll(t, a, { cover, falling: 0 }, 3);
      return t;
    };
    const [deep, thin] = [run(1), run(0.15)];
    expect(thin.at(1, 0.3).deep).toBeGreaterThan(0.95);
    expect(deep.at(1, 0.3).deep).toBeLessThan(0.95);
    expect(width(deep, 0)).toBeLessThan(0.6 * width(deep, 0.3));
    const { bedAt } = await import('../src/world/snowTracks.js');
    for (let x = 0; x < 50; x += 5) {
      const [r, g, b, much] = bedAt(x, 2 * x);
      expect(Math.min(r, g, b)).toBeGreaterThan(0);
      expect(much).toBeGreaterThan(0.15);
      expect(much).toBeLessThan(1.5);
    }
  });

  it('the Super Cub\'s tail wheel is far narrower than its main tyres', async () => {
    const { buildEntry } = await import('../src/aircraft/defs.js');
    const cub = (await import('../src/aircraft/models/fms-super-cub-1300.json')).default;
    const by = Object.fromEntries(buildEntry(cub).def.contacts.map((c) => [c.name, c]));
    expect(by['tail-wheel'].trackWidth).toBeLessThan(0.3 * by['wheel-L'].trackWidth);
  });

  it('the snow going clears them', () => {
    const t = new SnowTracks();
    const a = plane();
    roll(t, a, { cover: 1, falling: 0 }, 2);
    expect(t.used).toBeGreaterThan(0);
    t.update(a, 1 / 60, { cover: 0, falling: 0 });
    expect(t.used).toBe(0);
  });
});

describe('snow drag on the airframe', async () => {
  const { Aircraft } = await import('../src/sim/aircraft.js');
  const { AIRCRAFT } = await import('../src/aircraft/index.js');
  const { ground } = await import('../src/sim/terrain.js');
  const { Vector3 } = await import('three');

  // Rolling at 8 m/s on its wheels, a point at the right wing tip down at
  // wheel level (in the snow, when there's snow).
  const run = (depth) => {
    const def = AIRCRAFT[0].def;
    const ac = new Aircraft(def, { ground });
    ac.resetOnGround(0, 0, 0);
    ac.controls = { roll: 0, pitch: 0, yaw: 0, throttle: 0 };
    for (let i = 0; i < 60; i++) ac.update(1 / 60); // settle
    ac.velocity.set(8, 0, 0).applyQuaternion(ac.orientation).setY(0);
    const low = Math.min(...ac.contacts.map((c) => c.pos.y));
    const span = Math.max(...ac.contacts.map((c) => Math.abs(c.pos.z)), 0.4);
    ac.setSnowPoints([{ p: new Vector3(0, low + 0.005, span), area: 0.01 }, { p: new Vector3(-0.05, low + 0.005, span), area: 0.01 }]);
    ac.snowDepth = depth;
    const h0 = ac.attitude().heading;
    for (let i = 0; i < 30; i++) ac.update(1 / 60);
    return { speed: ac.velocity.length(), turn: ac.attitude().heading - h0 };
  };

  it('a wing tip dragging in the snow slows the model and swings it towards that side', () => {
    const clear = run(0);
    const snow = run(0.04);
    expect(snow.speed).toBeLessThan(clear.speed - 0.2);
    // Dragged back on the right (+z): the nose swings right (heading towards +z).
    expect(snow.turn).toBeGreaterThan(clear.turn + 0.01);
  });
});

describe('snow on a field', () => {
  it('buries the grass and has drifts of its own; the ski slopes swap in theirs', async () => {
    const { addSnowCover, FIELD_SNOW } = await import('../src/world/snow.js');
    const compile = (opts) => {
      const chunks = '#include <common>\n#include <emissivemap_fragment>\n#include <opaque_fragment>';
      const shader = { uniforms: {}, vertexShader: '#include <common>\n#include <worldpos_vertex>', fragmentShader: chunks };
      const m = { };
      addSnowCover(m, opts);
      m.onBeforeCompile(shader);
      return shader;
    };
    const ground = compile({ sparkle: true });
    // (Once: src/world/pisteSnow.js replaces exactly this.)
    expect(ground.fragmentShader.split(FIELD_SNOW).length).toBe(2);
    expect(ground.fragmentShader).toContain('vec2 snDrifts(');
    expect(ground.uniforms.snowRelief.value).toBeTruthy();
    // Roofs and trees go without.
    expect(compile({}).fragmentShader).not.toContain('snDrifts');
  });
});
