import { expect, it } from 'vitest';
import { Group, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import { stallBand, stallView } from '../src/view/stallView.js';
import { Aircraft } from '../src/sim/aircraft.js';
import { getAircraft } from '../src/aircraft/index.js';
import { ground } from '../src/sim/terrain.js';

it('uses four separation bands', () => {
  expect([0, .099, .1, .35, .8, 1].map(stallBand)).toEqual([0, 0, 1, 2, 3, 3]);
});

for (const id of ['arrows-l39-50', 'eflite-se5a-900', 'multiplex-easystar']) {
  it('tracks the local stall on each side and restores paint on ' + id, () => {
    const ac = new Aircraft(getAircraft(id).def, { ground });
    const root = new Group();
    const paint = new MeshStandardMaterial();
    const left = new Mesh(undefined, paint);
    const right = new Mesh(undefined, [paint, paint]);
    const body = new Mesh(undefined, paint);
    root.add(left, right, body);
    const view = stallView({ root, parts: { wingL: [left], wingR: [right] } }, ac);
    const start = () => ac.resetInAir(new Vector3(0, 120, 0), 0, 13);
    start();
    ac.velocity.y = -4.3;
    ac.omega.x = 6 / ac.wingSpan;
    ac.update(.01);
    const peak = view.update();
    const panels = ac.surfaces.filter(s => s.wing);
    const max = part => Math.max(...panels.filter(s => s.part === part).map(s => s.stalled));
    expect(peak.left).toBe(max('wingL'));
    expect(peak.right).toBe(max('wingR'));
    expect(peak.right).toBeGreaterThan(peak.left);
    expect(body.material).toBe(paint);
    expect(left.material).not.toBe(paint);
    const shader = { uniforms: {}, vertexShader: '', fragmentShader: '' };
    left.material.onBeforeCompile(shader);
    const stations = shader.uniforms.stallPanels.value;
    expect(stations.map(p => p.z)).toEqual(panels.map(s => stallBand(s.stalled)));
    ac.broken.add('wingR');
    expect(view.update().right).toBeNull();
    expect(right.material[0]).toBe(paint);
    start();
    expect(view.update()).toEqual({ left: 0, right: 0 });
    expect(stations.every(p => p.z === 0)).toBe(true);
    view.dispose();
    expect(left.material).toBe(paint);
    expect(right.material[1]).toBe(paint);
  });
}
