// Where the time goes in drawing a frame (Menu → Debug): the processor's, by
// job, and the graphics card's, by part of the scenery, in a box over the
// picture. And a colour for each level of detail (tint), to see which trees
// are leafy, and which are flat pictures.
//
// Off, it costs nothing: every mark() returns at once, and the renderer's own
// draw function is put back.
import { ShaderChunk } from 'three';

/** The parts that are drawn by level of detail, and their colours. */
export const LOD_COLOURS = {
  'Detailed wood': { css: '#38b6ff', what: 'trunks and branches closest to you' },
  'Leafy trees': { css: '#3ddc4a', what: 'real leaves, near you' },
  'Plain branches': { css: '#ffd21f', what: 'inside the leafy trees' },
  'Tree pictures': { css: '#ff4030', what: 'flat pictures (impostors), further away' },
  'Plain trunks': { css: '#ff9a1f', what: 'under the flat pictures' },
  'Grass and plants': { css: '#c65cff', what: '3D blades, flowers and undergrowth' },
  'Building detail': { css: '#ff6fcf', what: 'window frames, thick roof snow and icicles' },
};

// Tinted materials get LOD_TINT, keeping their light and shade. (The rest
// compile to just what they did before.)
ShaderChunk.dithering_fragment += `
#ifdef LOD_TINT
  gl_FragColor.rgb = LOD_TINT * (0.22 + 1.1 * dot(gl_FragColor.rgb, vec3(0.3, 0.59, 0.11)));
#endif
`;

const glsl = (css) => `vec3(${[1, 3, 5].map((i) => (parseInt(css.slice(i, i + 2), 16) / 255).toFixed(3)).join(', ')})`;

const WINDOW = 500; // ms between updates of the box
const ROWS = 11; // rows of parts shown in the box (the report has them all)
const KEEP = 20; // updates (while flying) averaged for the report
const LONG = 20; // ms: a frame this long is worth explaining
const DRAWING = 'Drawing the view';

const KINDS = { tree: 'Solid trees', bush: 'Solid trees', building: 'Buildings', buildingTrim: 'Building detail', fence: 'Fences, cars, tents', tent: 'Fences, cars, tents', car: 'Fences, cars, tents', terrain: 'Ground' };
const ROLES = { twigs: 'Plain branches', closeWood: 'Detailed wood', closeTrunk: 'Detailed wood' };

/** Which part of the scenery each object belongs to, from the world's own lists. */
export function sceneryParts(world) {
  const parts = new Map();
  const put = (name, ...objects) => {
    for (const o of objects.flat()) if (o) parts.set(o, name);
  };
  for (const lod of world.lods ?? []) {
    put('Leafy trees', lod.leafy);
    put('Tree pictures', lod.solid);
  }
  put('Tree pictures', world.changing?.mesh);
  if (world.fluffy) put('Plain trunks', world.trees?.trunks, world.trees?.conTrunks);
  put('Grass and plants', world.woodland?.meshes, world.meadow?.meshes, world.alpine?.group);
  put('Building detail', world.buildingDetails?.mesh, world.roofSnow?.group, world.hutSnow?.group);
  put('Ground', world.terrainMesh, world.lake?.bed, world.river?.bed);
  put('Water', world.ice, world.lake?.water, world.lake?.middle, world.ponds, Object.values(world.river ?? {}).filter((o) => o !== world.river.bed));
  put('Ski lifts and pistes', world.ski);
  put('Clouds', world.clouds?.mesh, world.volClouds?.mesh, world.volClouds?.raysMesh);
  put('Falling snow', world.snowfall?.mesh);
  put('Club and pits', world.club, world.windsockGroup);
  return parts;
}

/** The part an object belongs to: its own, or its parents'. */
export function partOf(object, parts) {
  for (let o = object; o; o = o.parent) {
    const name = ROLES[o.userData.role] ?? parts.get(o) ?? o.userData.perfPart ?? KINDS[o.userData.kind];
    if (name) return name;
  }
  return 'Everything else';
}

/**
 * What's holding the frame rate back (times in ms; `gpu` null where it can't be
 * measured; `limit`: the frame rate limit, 0 for none).
 */
export function heldBackBy({ frame, cpu, gpu, limit = 0, vsync = true }) {
  if (limit && frame > 960 / limit && frame < 1060 / limit) return `your frame rate limit (${limit})`;
  if (gpu != null && gpu > cpu && gpu > frame * 0.75) return 'the graphics card';
  if (cpu > frame * 0.75) return 'the processor';
  if (!vsync) return gpu == null ? 'the graphics card, or the browser' : 'neither alone (the browser, or both together)';
  if (gpu == null && frame < 1000 / 55) return 'nothing, if the screen shows 60 frames a second';
  if (gpu == null) return 'the graphics card, or the screen\'s own rate';
  return frame > 1000 / 55 ? 'neither alone (the browser, or both together)' : 'nothing: as fast as the screen';
}

const ms = (v) => (v < 9.95 ? v.toFixed(1) : v.toFixed(0));
const count = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}k` : `${Math.round(n)}`);

export class Perf {
  /** @param {import('three').WebGLRenderer} renderer @param {import('../world/world.js').World} world */
  constructor(renderer, world) {
    this.renderer = renderer;
    this.limit = 0;
    this.vsync = true;
    this.world = world;
    this.gl = renderer.getContext();
    this.mode = 'off'; // 'off' | 'times' | 'parts'
    this.tinted = new Set();
    this.free = [];
    this.pending = [];
    this.history = [];
    this.graph = new Float32Array(120);
  }

  setMode(mode) {
    if (!['times', 'parts'].includes(mode)) mode = 'off';
    if (mode === this.mode) return;
    this.#endQuery();
    this.mode = mode;
    // (A frame is drawn in several passes: shadows, reflections, the goggles'
    // picture. Counted over all of them, not afresh for each.)
    this.renderer.info.autoReset = mode === 'off';
    this.section = null;
    this.frames = 0;
    this.history = [];
    this.last = null;
    for (const p of this.pending) this.gl.deleteQuery(p.query);
    this.pending = [];
    this.#clear();
    // (Asked for only when needed. Safari and Firefox don't have it.)
    if (mode !== 'off') this.timer ??= this.gl.getExtension('EXT_disjoint_timer_query_webgl2') ?? false;
    this.#hook(mode === 'parts');
    if (mode === 'off') {
      this.box?.remove();
      this.box = null;
    }
  }

  #clear() {
    this.cpu = {};
    this.gpu = {};
    this.drawn = {};
    this.gpuFrames = 0;
    this.n = 0; // gaps between frames
    this.done = 0; // frames finished
    this.total = 0;
    this.busy = 0;
    this.worst = 0;
    this.long = []; // the longest frames, with what was done in them
    this.draws = 0;
    this.triangles = 0;
  }

  /** Time (and count) each thing drawn, by the part it belongs to. */
  #hook(on) {
    const r = this.renderer;
    if (!on) {
      if (this.plainDraw) r.renderBufferDirect = this.plainDraw;
      this.plainDraw = null;
      return;
    }
    const draw = this.plainDraw = r.renderBufferDirect;
    this.#sort();
    r.renderBufferDirect = (camera, scene, geometry, material, object, group) => {
      if (!this.section) return draw(camera, scene, geometry, material, object, group);
      let part = this.section;
      if (part === DRAWING) {
        // (three.js draws its shadow maps with no scene.)
        if (!scene) part = 'Scenery shadows';
        else {
          part = this.of.get(object);
          if (!part) this.of.set(object, part = partOf(object, this.parts));
        }
        if (part !== this.querying) this.#query(part);
      }
      const { calls, triangles } = r.info.render;
      draw(camera, scene, geometry, material, object, group);
      const d = this.drawn[part] ??= { draws: 0, triangles: 0 };
      d.draws += r.info.render.calls - calls;
      d.triangles += r.info.render.triangles - triangles;
    };
  }

  #sort() {
    this.parts = sceneryParts(this.world);
    this.of = new WeakMap();
    this.sortedFor = this.world.siteObjects;
  }

  #query(label) {
    this.#endQuery();
    if (!this.timer || this.pending.length > 1500) return;
    const query = this.free.pop() ?? this.gl.createQuery();
    this.gl.beginQuery(this.timer.TIME_ELAPSED_EXT, query);
    this.pending.push({ query, label, frame: this.frames });
    this.querying = label;
  }

  #endQuery() {
    if (this.querying) this.gl.endQuery(this.timer.TIME_ELAPSED_EXT);
    this.querying = null;
  }

  /** The graphics card's answers: they come a few frames later. */
  #collect() {
    if (!this.pending.length) return;
    const gl = this.gl;
    // (The card changed speed or was busy elsewhere: these can't be trusted.)
    const spoilt = gl.getParameter(this.timer.GPU_DISJOINT_EXT);
    let k = 0;
    for (; k < this.pending.length; k++) {
      const { query, label, frame } = this.pending[k];
      if (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) break;
      if (!spoilt) {
        this.gpu[label] = (this.gpu[label] ?? 0) + gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6;
        if (frame !== this.gpuFrame) this.gpuFrames++;
        this.gpuFrame = frame;
      }
      this.free.push(query);
    }
    this.pending.splice(0, k);
  }

  /** A frame starts: `name` is the first job. */
  begin(name) {
    if (this.mode === 'off') return;
    const t = performance.now();
    if (this.start != null && this.frames) {
      const took = t - this.start;
      this.n++;
      this.total += took;
      this.worst = Math.max(this.worst, took);
      this.graph[this.frames % this.graph.length] = took;
      if (took > LONG && this.frameJobs) {
        this.long.push({ took, busy: this.frameBusy, jobs: this.frameJobs, notes: this.notes });
        this.long.sort((a, b) => b.took - a.took).splice(3);
      }
    }
    this.frames++;
    this.frameJobs = {};
    this.notes = [];
    this.had = this.#loaded();
    this.hadWood = this.#wood();
    this.start = this.at = t;
    this.renderer.info.reset();
    this.section = name;
    if (this.timer) this.#collect();
  }

  /** On to the next job (`draws`: it's work for the graphics card too). */
  mark(name, draws = false) {
    if (this.mode === 'off' || !this.section) return;
    const t = performance.now();
    this.cpu[this.section] = (this.cpu[this.section] ?? 0) + t - this.at;
    this.frameJobs[this.section] = (this.frameJobs[this.section] ?? 0) + t - this.at;
    this.at = t;
    this.#endQuery();
    this.section = name;
    if (draws) this.#query(name);
  }

  /** Something out of the ordinary done this frame (to explain it, if it's a long one). */
  note(text) {
    if (this.mode !== 'off') this.notes?.push(text);
  }

  #wood() {
    return (this.world.lods ?? []).reduce((n, l) => n + (l.woodMeshes?.length ?? 0), 0);
  }

  /** What the graphics card has been given so far. */
  #loaded() {
    const { programs, memory } = this.renderer.info;
    return { shaders: programs?.length ?? 0, textures: memory?.textures ?? 0, shapes: memory?.geometries ?? 0 };
  }

  /** The frame's done. `flying`: not paused, so it counts for the report. */
  end(flying) {
    if (this.world.siteObjects !== this.sortedFor && (this.mode === 'parts' || this.tinted.size)) {
      // (The scenery was rebuilt, e.g. by the editor.)
      if (this.tinted.size) this.tint(true);
      this.#sort();
    }
    if (this.mode === 'off') return;
    this.mark(null);
    this.draws += this.renderer.info.render.calls;
    this.triangles += this.renderer.info.render.triangles;
    const t = performance.now();
    this.frameBusy = t - this.start;
    this.busy += this.frameBusy;
    this.done++;
    const wood = this.#wood();
    if (wood > this.hadWood) this.note(`${wood - this.hadWood} new kinds of tree made`);
    const has = this.#loaded();
    for (const k in has) if (has[k] > this.had[k]) this.note(`${has[k] - this.had[k]} new ${k}`);
    if (t - (this.shownAt ?? 0) < WINDOW || !this.n) return;
    this.shownAt = t;
    const each = (o, n) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v / Math.max(1, n)]));
    const gpu = this.gpuFrames ? each(this.gpu, this.gpuFrames) : null;
    this.last = {
      frame: this.total / this.n,
      worst: this.worst,
      long: this.long,
      busy: this.busy / this.done,
      cpu: each(this.cpu, this.done),
      gpu,
      draws: this.draws / this.done,
      triangles: this.triangles / this.done,
      drawn: Object.fromEntries(Object.entries(this.drawn).map(([k, d]) => [k, each(d, this.done)])),
    };
    if (flying) {
      this.history.push(this.last);
      if (this.history.length > KEEP) this.history.shift();
    }
    this.#clear();
    this.#show(this.last);
  }

  /** How many trees and bushes are at each level of detail now. */
  #trees() {
    let leafy = 0;
    let all = 0;
    for (const lod of this.world.lods ?? []) {
      all += lod.items.length;
      for (const l of lod.isLeafy) if (l) leafy++;
    }
    return { leafy, pictures: all - leafy };
  }

  /** The graphics card's name, as far as the browser says. */
  get card() {
    if (this.cardName == null) {
      const info = this.gl.getExtension('WEBGL_debug_renderer_info');
      this.cardName = String(this.gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : this.gl.RENDERER));
    }
    return this.cardName;
  }

  /** Rows for one set of times: [name, ms or null, draws, triangles], most costly first. */
  #rows(s) {
    const names = new Set([...Object.keys(s.gpu ?? {}), ...Object.keys(s.drawn)]);
    return [...names].map((k) => [k, s.gpu ? s.gpu[k] ?? 0 : null, s.drawn[k]?.draws ?? 0, s.drawn[k]?.triangles ?? 0])
      .sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0) || b[3] - a[3]);
  }

  #summary(s) {
    const gpu = s.gpu ? Object.values(s.gpu).reduce((a, b) => a + b, 0) : null;
    const t = this.#trees();
    const { width, height } = this.renderer.domElement;
    return [
      `${Math.round(1000 / s.frame)} fps · ${ms(s.frame)} ms a frame (worst ${ms(s.worst)})`,
      `Processor ${ms(s.busy)} ms · Graphics card ${gpu == null ? 'not measurable in this browser' : `${ms(gpu)} ms`}`,
      `Held back by ${heldBackBy({ frame: s.frame, cpu: s.busy, gpu, limit: this.limit, vsync: this.vsync })}`,
      `${width}×${height} pixels · ${count(s.draws)} draws · ${count(s.triangles)} triangles`,
      `Trees and bushes: ${t.leafy} leafy, ${t.pictures} pictures`,
      this.card,
    ];
  }

  #show(s) {
    if (!this.box) {
      this.box = document.createElement('div');
      this.box.id = 'perf';
      this.bars = document.createElement('canvas');
      this.bars.width = 240;
      this.bars.height = 40;
      this.text = document.createElement('div');
      this.box.append(this.bars, this.text);
      document.body.append(this.box);
    }
    const line = (text, cls) => {
      const d = document.createElement('div');
      if (cls) d.className = cls;
      d.textContent = text;
      return d;
    };
    const table = (head, rows) => {
      const t = document.createElement('table');
      for (const [i, row] of [head, ...rows].entries()) {
        const tr = t.insertRow();
        row.forEach((v, c) => {
          const cell = tr.insertCell();
          const colour = i && !c && this.tinted.size ? LOD_COLOURS[v]?.css : null;
          cell.textContent = v;
          if (colour) cell.style.color = colour;
        });
        if (!i) tr.className = 'head';
      }
      return t;
    };
    const [fps, ...rest] = this.#summary(s);
    const out = [line(fps, 'fps'), ...rest.map((l) => line(l))];
    if (this.mode === 'parts') {
      out.push(table(['Graphics card', 'ms', 'draws', 'triangles'],
        this.#rows(s).slice(0, ROWS).map(([k, t, d, n]) => [k, t == null ? '–' : t.toFixed(2), count(d), count(n)])));
      out.push(table(['Processor', 'ms'], Object.entries(s.cpu).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, t]) => [k, t.toFixed(2)])));
    }
    this.text.replaceChildren(...out);
    // The last 120 frames: green up to a 60th of a second, amber to a 30th, red over.
    const c = this.bars.getContext('2d');
    const { width: w, height: h } = this.bars;
    c.clearRect(0, 0, w, h);
    const N = this.graph.length;
    for (let i = 0; i < N; i++) {
      const v = this.graph[(this.frames + 1 + i) % N];
      c.fillStyle = v < 17.5 ? '#3ddc4a' : v < 34 ? '#ffd21f' : '#ff4030';
      const y = Math.min(h, (v / 50) * h);
      c.fillRect((i * w) / N, h - y, w / N - 0.5, y);
    }
  }

  /** The last ten seconds' flying, as text to copy; '' if there's nothing yet. `about`: lines on the settings. */
  report(about = []) {
    const list = this.history;
    if (!list.length) return '';
    const mean = (f) => list.reduce((a, s) => a + (f(s) ?? 0), 0) / list.length;
    const merge = (f) => Object.fromEntries([...new Set(list.flatMap((s) => Object.keys(f(s) ?? {})))].map((k) => [k, mean((s) => f(s)?.[k])]));
    const s = {
      frame: mean((x) => x.frame), worst: Math.max(...list.map((x) => x.worst)), busy: mean((x) => x.busy),
      cpu: merge((x) => x.cpu), gpu: list.some((x) => x.gpu) ? merge((x) => x.gpu) : null,
      draws: mean((x) => x.draws), triangles: mean((x) => x.triangles),
      drawn: Object.fromEntries([...new Set(list.flatMap((x) => Object.keys(x.drawn)))].map((k) => [k, {
        draws: mean((x) => x.drawn[k]?.draws), triangles: mean((x) => x.drawn[k]?.triangles),
      }])),
    };
    const out = [...about, ...this.#summary(s)];
    const rows = this.#rows(s);
    if (rows.length) {
      out.push('', 'Graphics card (ms, draws, triangles)');
      for (const [k, t, d, n] of rows) out.push(`  ${k}: ${t == null ? '–' : t.toFixed(2)}, ${count(d)}, ${count(n)}`);
    }
    out.push('', 'Processor (ms)');
    for (const [k, t] of Object.entries(s.cpu).sort((a, b) => b[1] - a[1])) out.push(`  ${k}: ${t.toFixed(2)}`);
    const long = list.flatMap((x) => x.long).sort((a, b) => b.took - a.took).slice(0, 6);
    if (long.length) {
      out.push('', 'Longest frames (ms)');
      for (const { took, busy, jobs, notes } of long) {
        const top = Object.entries(jobs).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, t]) => `${k} ${ms(t)}`).join(', ');
        out.push(`  ${ms(took)}: ${ms(busy)} in the game (${top}), ${ms(Math.max(0, took - busy))} waiting or in the browser${notes.length ? ` · ${notes.join(', ')}` : ''}`);
      }
    }
    return out.join('\n');
  }

  /** Colour everything drawn by level of detail (LOD_COLOURS), or put it back. */
  tint(on) {
    for (const m of this.tinted) {
      delete m.defines.LOD_TINT;
      m.needsUpdate = true;
    }
    this.tinted.clear();
    if (!on) return;
    this.sortedFor = this.world.siteObjects;
    const parts = sceneryParts(this.world);
    const paint = (material, name) => {
      if (!material || !LOD_COLOURS[name] || this.tinted.has(material)) return;
      (material.defines ??= {}).LOD_TINT = glsl(LOD_COLOURS[name].css);
      material.needsUpdate = true;
      this.tinted.add(material);
    };
    this.world.scene.traverse((o) => {
      if (!o.isMesh || o.userData.shadowOnly) return;
      const name = partOf(o, parts);
      for (const m of [o.material].flat()) paint(m, name);
    });
    // (Close-up wood is only made when a tree first needs it.)
    for (const { o } of this.world.lods ?? []) {
      if (!o.wood) continue;
      paint(o.wood.plainMat, 'Plain branches');
      paint(o.wood.closeMat, 'Detailed wood');
      paint(o.wood.trunkMat, 'Detailed wood');
    }
  }
}
