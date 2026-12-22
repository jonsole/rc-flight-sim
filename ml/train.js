#!/usr/bin/env node
// Train a neural-network pilot with Evolution Strategies (ml/es.js).
//
//   node ml/train.js --aircraft hobbyzone-aeroscout --task hold --gens 150
//
// Writes to ml/runs/<name>/: config.json, log.csv (one row per generation),
// best.json (the best policy so far on the validation flights: load this one),
// latest.json (policy + optimiser state, for --resume).
// See ml/README.md for every option.
import { mkdirSync, writeFileSync, readFileSync, existsSync, appendFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { fileURLToPath } from 'node:url';
import { ES } from './es.js';
import { Evaluator, Pool } from './evaluate.js';
import { makeRng, TASKS } from './env.js';
import { TASK_SECONDS, TASK_WIND, TASK_THROTTLE_BIAS } from './tasks.js';
import { aircraftIds } from './aircraft.js';
import { Policy, HAND } from '../src/ml/policy.js';
import { resolveInputs } from '../src/ml/observe.js';

export const DEFAULTS = {
  aircraft: 'hobbyzone-aeroscout', // comma-separated ids, or "all"
  task: 'hold',
  inputs: 'sim', // 'sim' (all), 'hardware' (no alpha, beta, wing stall), or a list of names
  gens: 150,
  pairs: 24, // population = 2 × pairs
  episodes: 4, // flights per candidate per generation
  seconds: 0, // flight length; 0: the task's own (20 s for hold, see ml/tasks.js TASK_SECONDS)
  hidden: '32,32',
  sigma: 0.05,
  lr: 0.03,
  l2: 0.005,
  hand: false, // sticks moved smoothly, as the AI flyers' are in the game (src/ml/policy.js HAND)
  handScale: 1, // with --hand: under 1 is quicker sticks (a gentler start for a network trained without)
  glide: '7', // landing glide path angle (degrees), or a range '7-12'
  wind: 0, // strongest mean wind (m/s); 0: the task's own (4 for hold, 6-8 for the others)
  controlHz: 50,
  substep: 1 / 600,
  evalEvery: 5,
  evalEpisodes: 16,
  workers: Math.max(1, cpus().length),
  seed: 1,
  name: '',
  out: fileURLToPath(new URL('./runs/', import.meta.url)),
  init: '', // start from this policy file
  resume: false,
  quiet: false,
};

/** '7' or '7-12' (degrees) to [min, max]. */
/** HAND with its lags × s and its rates ÷ s. */
export function scaleHand(s) {
  return { tau: HAND.tau * s, rate: HAND.rate / s, throttleTau: HAND.throttleTau * s, throttleRate: HAND.throttleRate / s };
}

export function parseGlide(g) {
  const [a, b = a] = String(g).split('-').map(Number);
  return [a, b];
}

export function parseArgs(argv) {
  const o = { ...DEFAULTS };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) throw new Error(`unexpected argument ${a}`);
    const key = a.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    if (!(key in DEFAULTS)) throw new Error(`unknown option ${a}`);
    if (typeof DEFAULTS[key] === 'boolean') o[key] = true;
    else {
      const v = argv[++i];
      o[key] = typeof DEFAULTS[key] === 'number' ? Number(v) : v;
    }
  }
  if (o.aircraft === 'all') o.aircraft = aircraftIds().join(',');
  if (!TASKS.includes(o.task)) throw new Error(`--task must be one of ${TASKS.join(', ')}`);
  return o;
}

/**
 * Start `policy` (inputs `inputs`) from a trained one (`old`, inputs
 * `oldInputs`): the same hidden layers, with first-layer weights matched up
 * by input name. Inputs the old one didn't have start at zero, so the new
 * policy flies exactly like the old one until training finds a use for them.
 */
export function warmStart(policy, inputs, old, oldInputs) {
  if (String(policy.hidden) !== String(old.hidden)) throw new Error(`--init policy has different hidden layers (${old.hidden})`);
  const nIn = inputs.length;
  const oIn = oldInputs.length;
  const h0 = policy.hidden[0];
  const p = policy.params;
  const q = old.params;
  p.fill(0);
  for (let o = 0; o < h0; o++) {
    for (let i = 0; i < nIn; i++) {
      const k = oldInputs.indexOf(inputs[i]);
      if (k >= 0) p[o * nIn + i] = q[o * oIn + k];
    }
  }
  // Biases of the first layer, then every later layer, are laid out the same.
  const rest = q.length - h0 * oIn;
  for (let k = 0; k < rest; k++) p[h0 * nIn + k] = q[h0 * oIn + k];
  return policy;
}

/** Train; returns { best, bestScore, dir }. */
export async function train(opts) {
  const o = { ...DEFAULTS, ...opts };
  const aircraft = String(o.aircraft).split(',').filter(Boolean);
  const hidden = String(o.hidden).split(',').map(Number);
  const inputs = resolveInputs(o.inputs);
  const seconds = o.seconds || TASK_SECONDS[o.task] || 20;
  const windMax = o.wind || TASK_WIND[o.task] || 4;
  const name = o.name || `${o.task}-${aircraft.length > 1 ? 'multi' : aircraft[0]}${o.inputs === 'sim' ? '' : `-${o.inputs.includes(',') ? 'custom' : o.inputs}`}`;
  const dir = `${o.out.replace(/\/$/, '')}/${name}`;
  mkdirSync(dir, { recursive: true });
  const config = {
    aircraft,
    hidden,
    env: { task: o.task, inputs, seconds, windMax, glide: parseGlide(o.glide), hand: o.hand && scaleHand(o.handScale), controlHz: o.controlHz, substep: o.substep },
  };
  const log = (...a) => o.quiet || console.log(...a);

  const policy = new Policy(inputs.length, hidden).init(makeRng(o.seed));
  if (o.init) {
    const j = JSON.parse(readFileSync(o.init, 'utf8'));
    warmStart(policy, inputs, Policy.fromJSON(j), resolveInputs(j.meta?.inputs ?? 'v1'));
  } else if (TASK_THROTTLE_BIAS[o.task] != null) {
    policy.setOutputBias(3, TASK_THROTTLE_BIAS[o.task]);
  }
  const es = new ES(policy.params, { pairs: o.pairs, sigma: o.sigma, lr: o.lr, l2: o.l2, seed: o.seed });
  let gen0 = 0;
  let bestScore = -Infinity;
  if (o.resume && existsSync(`${dir}/latest.json`)) {
    const s = JSON.parse(readFileSync(`${dir}/latest.json`, 'utf8'));
    policy.params.set(s.params);
    es.load(s.es);
    gen0 = s.meta.generation;
    bestScore = s.meta.bestScore ?? -Infinity;
    log(`resuming ${dir} at generation ${gen0}`);
  } else {
    writeFileSync(`${dir}/log.csv`, 'generation,seconds,popMean,popMax,valScore,valCrashRate,stepNorm,valSuccessRate\n');
  }
  writeFileSync(`${dir}/config.json`, JSON.stringify({ ...o, aircraft, hidden, inputs, params: policy.size, obsSize: inputs.length }, null, 2));

  // Validation: fixed flights, never trained on, to pick the best policy.
  const valEpisodes = Array.from({ length: o.evalEpisodes }, (_, i) => ({ seed: 1_000_000 + i, aircraft: i % aircraft.length }));
  const evaluator = new Evaluator(config);
  const pool = o.workers > 1 ? new Pool(config, o.workers) : null;
  const scoreAll = (list, eps) => (pool ? pool.scoreAll(list, eps) : Promise.resolve(list.map((p) => evaluator.score(p, eps).fitness)));
  const meta = (gen, score) => ({ aircraft, task: o.task, inputs, generation: gen, valScore: score, bestScore, hidden, trainedFor: seconds });

  log(`training ${name}: ${aircraft.join(', ')} | task ${o.task} | ${inputs.length} inputs | ${policy.size} weights | population ${2 * o.pairs} × ${o.episodes} flights | ${o.workers} workers`);
  const t0 = Date.now();
  try {
    for (let gen = gen0 + 1; gen <= o.gens; gen++) {
      // Fresh flights every generation (the same ones for every candidate).
      const rng = makeRng(o.seed * 7919 + gen);
      const episodes = Array.from({ length: o.episodes }, (_, i) => ({ seed: Math.floor(rng() * 2 ** 31), aircraft: (gen + i) % aircraft.length }));
      const cands = es.ask();
      const fit = await scoreAll(cands, episodes);
      const { stepNorm } = es.tell(fit);
      const popMean = fit.reduce((a, b) => a + b, 0) / fit.length;
      const popMax = Math.max(...fit);
      let val = '';
      let crash = '';
      let success = '';
      if (gen % o.evalEvery === 0 || gen === o.gens) {
        const r = evaluator.score(policy.params, valEpisodes, true);
        val = r.fitness;
        crash = r.infos.filter((x) => x.crashed).length / r.infos.length;
        // Take-off, landing, taxi, aerobatics: how many really did it (a
        // high score without it means the reward is being gamed).
        if (r.infos.some((x) => 'success' in x)) success = r.infos.filter((x) => x.success).length / r.infos.length;
        if (val > bestScore) {
          bestScore = val;
          writeFileSync(`${dir}/best.json`, JSON.stringify(policy.toJSON(meta(gen, val))));
        }
        writeFileSync(`${dir}/latest.json`, JSON.stringify({ ...policy.toJSON(meta(gen, val)), es: es.state() }));
      }
      const secs = (Date.now() - t0) / 1000;
      appendFileSync(`${dir}/log.csv`, `${gen},${secs.toFixed(1)},${popMean.toFixed(3)},${popMax.toFixed(3)},${val === '' ? '' : val.toFixed(3)},${crash},${stepNorm.toFixed(4)},${success}\n`);
      log(
        `gen ${String(gen).padStart(4)}  pop mean ${popMean.toFixed(2).padStart(7)}  max ${popMax.toFixed(2).padStart(7)}` +
          (val === '' ? '' : `  | validation ${val.toFixed(2).padStart(7)}  crashes ${(100 * crash).toFixed(0).padStart(3)}%${success === '' ? '' : `  succeeded ${(100 * success).toFixed(0).padStart(3)}%`}`) +
          `  (${secs.toFixed(0)} s)`,
      );
    }
  } finally {
    await pool?.close();
  }
  log(`best validation score ${bestScore.toFixed(2)} → ${dir}/best.json`);
  return { bestScore, dir };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  train(parseArgs(process.argv.slice(2))).catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
