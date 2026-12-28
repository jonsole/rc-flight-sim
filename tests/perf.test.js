import { describe, expect, it } from 'vitest';
import { BoxGeometry, Group, Mesh, MeshLambertMaterial, Scene } from 'three';
import { LOD_COLOURS, Perf, heldBackBy, partOf, sceneryParts } from '../src/view/perf.js';

const mesh = () => new Mesh(new BoxGeometry(), new MeshLambertMaterial());

/** A little world, and a renderer whose card takes 1 ms a draw (2 for leaves). */
function setup({ timer = true } = {}) {
  const leafy = mesh();
  const solid = mesh();
  const ground = mesh();
  const wood = { plainMat: new MeshLambertMaterial(), closeMat: new MeshLambertMaterial(), trunkMat: new MeshLambertMaterial() };
  const scene = new Scene().add(leafy, solid, ground);
  const world = {
    scene, fluffy: true, terrainMesh: ground, siteObjects: [],
    lods: [{ leafy: [leafy], solid: [solid], items: [1, 2, 3], isLeafy: [true, false, false], o: { wood } }],
  };
  let open = null;
  let clock = 0;
  const queries = { made: 0, begun: 0, ended: 0 };
  const gl = {
    QUERY_RESULT: 1, QUERY_RESULT_AVAILABLE: 2, RENDERER: 3,
    getExtension: (n) => (n === 'EXT_disjoint_timer_query_webgl2' && timer ? { TIME_ELAPSED_EXT: 9, GPU_DISJOINT_EXT: 10 } : null),
    getParameter: (p) => (p === 10 ? false : 'Test card'),
    createQuery: () => (queries.made++, { ns: 0 }),
    deleteQuery: () => {},
    beginQuery: (_, q) => {
      expect(open).toBe(null); // (they can't overlap)
      queries.begun++;
      open = q;
      q.from = clock;
    },
    endQuery: () => {
      queries.ended++;
      open.ns = (clock - open.from) * 1e6;
      open = null;
    },
    getQueryParameter: (q, p) => (p === 2 ? true : q.ns),
  };
  const info = { autoReset: true, render: { calls: 0, triangles: 0 }, reset() { this.render.calls = this.render.triangles = 0; } };
  const renderer = {
    info, domElement: { width: 640, height: 360 }, getContext: () => gl,
    renderBufferDirect: (camera, s, geometry, material, object) => {
      info.render.calls++;
      info.render.triangles += 12;
      clock += object === leafy ? 2 : 1;
    },
  };
  const plain = renderer.renderBufferDirect;
  const draw = () => {
    if (info.autoReset) info.reset();
    renderer.renderBufferDirect(null, null, null, null, leafy); // the shadow map
    for (const o of [leafy, solid, ground]) renderer.renderBufferDirect(null, scene, null, o.material, o);
  };
  return { world, renderer, draw, plain, queries, leafy, solid, ground, wood };
}

/** Without the box on the page. */
const quiet = (perf) => {
  globalThis.document ??= {
    createElement: () => ({ append() {}, replaceChildren() {}, remove() {}, style: {}, insertRow: () => ({ insertCell: () => ({ style: {} }) }), getContext: () => ({ clearRect() {}, fillRect() {} }) }),
    body: { append() {} },
  };
  return perf;
};

const frame = (perf, draw) => {
  perf.begin('Flight');
  perf.mark('Drawing the view', true);
  draw();
  perf.mark('Sound');
  perf.shownAt = perf.shownAt ?? -1e9;
  perf.end(true);
};

describe('drawing times', () => {
  it('times each part of the scenery, on the card and off it', () => {
    const { world, renderer, draw, queries } = setup();
    const perf = quiet(new Perf(renderer, world));
    perf.setMode('parts');
    for (let i = 0; i < 3; i++) {
      perf.shownAt = -1e9;
      frame(perf, draw);
    }
    expect(queries.begun).toBe(queries.ended);
    const { gpu, drawn, cpu } = perf.last;
    expect(gpu['Leafy trees']).toBeCloseTo(2);
    expect(gpu['Tree pictures']).toBeCloseTo(1);
    expect(gpu.Ground).toBeCloseTo(1);
    expect(gpu['Scenery shadows']).toBeCloseTo(2);
    expect(drawn['Leafy trees']).toEqual({ draws: 1, triangles: 12 });
    expect(Object.keys(cpu)).toEqual(expect.arrayContaining(['Flight', 'Drawing the view', 'Sound']));
    const text = perf.report(['Test field']);
    expect(text).toContain('Test field');
    expect(text).toContain('Leafy trees: 2.00, 1, 12');
    expect(text).toContain('1 leafy, 2 pictures');
    expect(text).toContain('Test card');
  });

  it('reuses its queries, and still counts where the card can\'t be timed', () => {
    const a = setup();
    const perf = quiet(new Perf(a.renderer, a.world));
    perf.setMode('parts');
    for (let i = 0; i < 50; i++) frame(perf, a.draw);
    expect(a.queries.made).toBeLessThan(20);
    const b = setup({ timer: false });
    const blind = quiet(new Perf(b.renderer, b.world));
    blind.setMode('parts');
    for (let i = 0; i < 3; i++) {
      blind.shownAt = -1e9;
      frame(blind, b.draw);
    }
    expect(b.queries.begun).toBe(0);
    expect(blind.last.gpu).toBe(null);
    expect(blind.last.drawn['Tree pictures'].triangles).toBe(12);
    expect(blind.report()).toContain('not measurable');
  });

  it('counts every pass of the frame, not just the last', () => {
    const { world, renderer, draw } = setup();
    const perf = quiet(new Perf(renderer, world));
    perf.setMode('times');
    for (let i = 0; i < 3; i++) {
      perf.shownAt = -1e9;
      frame(perf, () => { draw(); draw(); }); // (the view, and then the goggles' picture of it)
    }
    expect(perf.last.draws).toBe(8);
    expect(perf.last.triangles).toBe(96);
    perf.setMode('off');
    expect(renderer.info.autoReset).toBe(true);
  });

  it('explains the longest frames', () => {
    const { world, renderer, draw } = setup();
    const perf = quiet(new Perf(renderer, world));
    const real = performance.now;
    let t = 1000;
    performance.now = () => t;
    try {
      perf.setMode('times');
      for (let i = 0; i < 80; i++) {
        perf.begin('Flight');
        t += 2;
        perf.mark('Drawing the view', true);
        draw();
        t += i === 40 ? 30 : 4;
        if (i === 40) perf.note('grass laid out afresh');
        perf.mark('Sound');
        perf.end(true);
        t += 10;
      }
    } finally {
      performance.now = real;
    }
    const text = perf.report();
    expect(text).toContain('Longest frames');
    expect(text).toMatch(/42: 32 in the game \(Drawing the view 30, Flight 2\.0.*10 waiting or in the browser · grass laid out afresh/);
    expect(text.split('Longest frames')[1].trim().split('\n')).toHaveLength(2); // (heading's end, and the one)
  });

  it('leaves the renderer as it was when off', () => {
    const { world, renderer, draw, plain, queries } = setup();
    const perf = quiet(new Perf(renderer, world));
    frame(perf, draw);
    expect(queries.begun).toBe(0);
    expect(perf.report()).toBe('');
    perf.setMode('parts');
    expect(renderer.renderBufferDirect).not.toBe(plain);
    perf.setMode('off');
    expect(renderer.renderBufferDirect).toBe(plain);
  });

  it('says what holds the frame rate back', () => {
    expect(heldBackBy({ frame: 30, cpu: 5, gpu: 28 })).toMatch(/graphics card$/);
    expect(heldBackBy({ frame: 30, cpu: 27, gpu: 9 })).toMatch(/processor/);
    expect(heldBackBy({ frame: 16.7, cpu: 4, gpu: 5 })).toMatch(/^nothing/);
    expect(heldBackBy({ frame: 30, cpu: 5, gpu: null })).toMatch(/screen/);
    expect(heldBackBy({ frame: 33.3, cpu: 5, gpu: 8, limit: 30 })).toMatch(/limit \(30\)/);
    expect(heldBackBy({ frame: 40, cpu: 5, gpu: 38, limit: 30 })).toBe('the graphics card');
    expect(heldBackBy({ frame: 5, cpu: 1, gpu: 1, vsync: false })).not.toMatch(/screen/);
    expect(heldBackBy({ frame: 16.9, cpu: 12, gpu: null })).toMatch(/^nothing/);
  });
});

describe('level of detail colours', () => {
  it('colour the leafy trees and the pictures differently, and come off again', () => {
    const { world, renderer, leafy, solid, ground, wood } = setup();
    const perf = new Perf(renderer, world);
    perf.tint(true);
    expect(leafy.material.defines.LOD_TINT).toMatch(/^vec3\(/);
    expect(solid.material.defines.LOD_TINT).not.toBe(leafy.material.defines.LOD_TINT);
    expect(wood.closeMat.defines.LOD_TINT).toBeTruthy();
    expect(ground.material.defines?.LOD_TINT).toBeUndefined();
    perf.tint(false);
    expect(leafy.material.defines.LOD_TINT).toBeUndefined();
    expect(new Set(Object.values(LOD_COLOURS).map((c) => c.css)).size).toBe(Object.keys(LOD_COLOURS).length);
  });

  it('count a part of something as that thing', () => {
    const { world, leafy } = setup();
    const parts = sceneryParts(world);
    const plane = new Group();
    plane.userData.perfPart = 'Planes';
    const wing = mesh();
    plane.add(new Group().add(wing));
    expect(partOf(wing, parts)).toBe('Planes');
    expect(partOf(leafy, parts)).toBe('Leafy trees');
    expect(partOf(mesh(), parts)).toBe('Everything else');
  });
});
