// The sound of a two-stroke petrol engine: a bang from the exhaust once every
// turn. 27 a second ticking over, each heard by itself; 120 a second at full
// throttle, run together into a snarl.
//
// Played from three loops of bangs made here at different rates, sped up or
// slowed down to the engine's own speed and faded one into the next. (One loop
// stretched over the whole range would turn each bang itself squeaky or boomy;
// a real one rings in the same silencer at any speed.)

/** The loops: bangs a second, and how uneven they are (ticking over, it misses now and then). */
export const LOOPS = [
  { rate: 28, uneven: 0.55, bangs: 40 },
  { rate: 62, uneven: 0.22, bangs: 64 },
  { rate: 118, uneven: 0.1, bangs: 96 },
];

/** A repeatable 0..1. */
function dice(seed) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

/** One loop's samples (Float32Array), joining up end to start, at most ±1. */
export function bangLoop({ rate, uneven, bangs }, sampleRate) {
  const n = Math.round((bangs / rate) * sampleRate);
  const out = new Float32Array(n);
  const rnd = dice(7919 + rate);
  // What a bang rings: the silencer's box and pipes, and the bare metal.
  const rings = [[92, 0.017, 0.8], [208, 0.011, 0.8], [470, 0.007, 0.9], [980, 0.0042, 0.75], [1750, 0.0026, 0.55], [2900, 0.0014, 0.3]];
  const long = Math.round(0.075 * sampleRate);
  for (let k = 0; k < bangs; k++) {
    // Ticking over, a rich two-stroke fires well, then poorly, then well.
    const good = k % 3 === 2 ? 1 - uneven * (0.5 + 0.7 * rnd()) : 1 - 0.35 * uneven * rnd();
    const at = Math.round(((k + uneven * 0.1 * (rnd() - 0.5)) / bangs) * n);
    let hiss = 0;
    for (let i = 0; i < long; i++) {
      const t = i / sampleRate;
      let v = 0;
      for (const [f, fade, a] of rings) v += a * Math.exp(-t / fade) * Math.sin(2 * Math.PI * f * (1 + 0.02 * good) * t);
      // The gas rushing out behind it.
      hiss += 0.45 * (2 * rnd() - 1 - hiss);
      v += 0.8 * hiss * Math.exp(-t / 0.006) * Math.min(1, t / 0.0008);
      out[(at + i + n) % n] += good * v;
    }
  }
  let top = 0;
  let sum = 0;
  for (const v of out) sum += v;
  for (let i = 0; i < n; i++) top = Math.max(top, Math.abs((out[i] -= sum / n)));
  for (let i = 0; i < n; i++) out[i] /= top;
  return out;
}

/** How loud each loop is at `rate` bangs a second (their squares add up to 1). */
export function loopMix(rate) {
  const x = Math.log(Math.max(1, rate));
  const at = LOOPS.map((l) => Math.log(l.rate));
  const out = LOOPS.map(() => 0);
  if (x <= at[0]) out[0] = 1;
  else if (x >= at.at(-1)) out[out.length - 1] = 1;
  else {
    const i = at.findIndex((a, k) => x < at[k + 1]);
    const f = (x - at[i]) / (at[i + 1] - at[i]);
    out[i] = Math.cos((f * Math.PI) / 2);
    out[i + 1] = Math.sin((f * Math.PI) / 2);
  }
  return out;
}

/**
 * How the engine sounds now, or null with none: { rate (bangs a second), level, bright (Hz) }.
 * Another player's has only its speed to go by.
 */
export function twoStroke(ac) {
  const e = ac.def.engine;
  if (!e || !(ac.motorRpm > 60)) return null;
  const rate = ac.motorRpm / 60;
  const x = ac.motorRpm / ac.def.motor.maxRpm;
  const s = ac.engine;
  if (s && s.state !== 'running') return { rate, level: s.state === 'cranking' ? 0.12 : 0.1 * Math.min(1, x * 3), bright: 700 };
  const throttle = s ? s.carb : Math.min(1, x * x);
  return { rate, level: 0.5 + 0.5 * Math.sqrt(throttle) * Math.min(1, 0.4 + 0.6 * x), bright: 2600 + 3600 * throttle + 1400 * x };
}

/**
 * It carries further than an electric model: as loud out to 16 m as those are
 * at 6 (the distance the rest of the sound fades from, src/audio/engine.js).
 */
export const carries = (distance) => Math.min(16, Math.max(6, distance)) ** 0.8 / 6 ** 0.8;

/** @returns update(aircraft, doppler, t, distance): plays through `out`. */
export function twoStrokeSound(ctx, out) {
  let voices = null;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = 0.5;
  const gain = ctx.createGain();
  gain.gain.value = 0;
  // Driven hard into a soft limit, as a loud exhaust is by the ear (or a
  // microphone): every bang full and none clipped.
  const limit = ctx.createWaveShaper();
  limit.curve = Float32Array.from({ length: 2049 }, (_, i) => Math.tanh(3.2 * (i / 1024 - 1)));
  limit.oversample = '2x';
  filter.connect(limit).connect(gain).connect(out);
  return (aircraft, dop, t, distance = 0) => {
    const s = twoStroke(aircraft);
    if (!s) {
      if (voices) gain.gain.setTargetAtTime(0, t, 0.03);
      return;
    }
    // (Made the first time there's an engine to hear.)
    voices ??= LOOPS.map((l) => {
      const samples = bangLoop(l, ctx.sampleRate);
      const buffer = ctx.createBuffer(1, samples.length, ctx.sampleRate);
      buffer.copyToChannel(samples, 0);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      const g = ctx.createGain();
      g.gain.value = 0;
      source.connect(g).connect(filter);
      source.start();
      return { source, g, rate: l.rate };
    });
    const mix = loopMix(s.rate);
    voices.forEach((v, i) => {
      v.source.playbackRate.setTargetAtTime((s.rate / v.rate) * dop, t, 0.02);
      v.g.gain.setTargetAtTime(mix[i], t, 0.04);
    });
    filter.frequency.setTargetAtTime(s.bright * dop, t, 0.05);
    gain.gain.setTargetAtTime(1.35 * s.level * carries(distance), t, 0.03);
  };
}
