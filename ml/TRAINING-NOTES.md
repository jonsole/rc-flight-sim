# Training notes: what has been learnt

Lessons from training the AI flyers' networks, for whoever trains them next
(ml/AGENTS.md). Each one cost a run or a day to find.

## Rewards the networks exploited

Every network finds the cheapest way to score; a reward has to make the
behaviour you want the cheapest.

- **Take-off never asked for wings level.** It pays for distance down the
  strip, height gained and climbing out (ml/tasks.js `takeoff`). The
  ShockCub and Highlander networks lift off and roll right round, twice,
  2-8 m up, and still "climb out": 100/100 successes in ml/eval.js. Success
  rate alone hides this: check bank in `ml/fly-day.js --stats`.
- **Landing: overshoot beats crashing.** Overshooting costs -20, landing
  short -30, crashing -50. Retrained with smoothed sticks at full
  strength, the ShockCub's landing network learnt to overshoot every time
  (0 successes, 0 crashes). It came round only trained in steps:
  `--hand-scale 0.4`, then `0.7`, then full, each from the last, at
  `--lr 0.01` (at the default 0.03 it collapsed to overshooting again).
- **Landings slipped in.** The landing networks touch down with crossed
  aileron and rudder (sideslip): nothing in the reward costs sideslip.
- **Crashing must stay the worst outcome**, worse than not landing or
  never taking off, or a network that can't yet do the task learns to
  crash quickly rather than pay the costs of staying up (the ShockCub did,
  early on).
- **The stick-travel cost is weak**: `0.05 × change × controlHz / 10` per
  step (ml/env.js `step`). The networks still bang the sticks about
  (0.5-5 full throws a second, where the autopilot needs 0.25-0.55).
- **Landing networks float**: they touch down a median 5 m short
  (AeroScout) to 31 m long (Highlander) of where they aim, spread ±15-30 m
  (`touchFromAim` in ml/eval.js). Spot landings suffer.

## Smoothed sticks (--hand)

The game moves the sticks as a person's thumbs do (src/ml/policy.js `HAND`:
a 0.15 s lag, full travel in a third of a second; the throttle 0.3 s and 1
s). Networks trained without it crashed with it (Highlander take-off 9/100,
ShockCub landing 1/100): train with `--hand`, always. Warm-started from the
old networks, most came round in 80 generations. The rate limit is what
bites; the throttle lag barely matters.

## Tools

- **Validation is 16 flights**: noisy. A run's `best.json` was the best on
  those 16; over 100 the Highlander landing's `best.json` landed 48 times,
  its `latest.json` 75. Evaluate both over 100 (`--episodes 100`) and keep
  the better.
- **Export a run's `latest.json`** and it used to carry the optimiser's
  state into the game (106 KB, not 19): ml/export-policy.js drops it now.
- **Resume** a run that was stopped: `--resume` (same `--name`), from its
  `latest.json`.
- **Speed**: 4 cores here; a generation takes 6-25 s depending on the task
  and model, so 80 generations is 10-35 minutes; landing and taxi are the
  slow ones. Two runs at once with `--workers 2` each use the machine well.
- **Gusts use `Math.random`**: ml/fly-day.js days differ run to run;
  compare over several (ml/bench-days.sh: 12 days). ml/fly-challenge.js
  seeds them.
- **The take-off throttle ramp** (src/ml/guidance.js `easeTakeoff`) is
  applied in training too (the task's `adjust` hook): the network asks,
  the ramp limits.
- **The inputs** (src/ml/observe.js) are shared by training and the game;
  a network is trained for one list of them. Change it and every network
  needs retraining.

## What's been tried

- **Aerobatics network (`aero`)**: never learnt to track rates (about 3%
  better than hands off); the rate controller (src/ml/rates.js) flies the
  manoeuvres.
- **Cruise (`fly`) networks retrained with `--hand`**: no better in real
  circuits; on the test task (gentle point to point) they were already
  fine. Their steep banks come in the circuit's tight turns (onto final, a
  descending turn), which the `hold` task rarely asks for: train them on
  turns like those, with bank costed.
- **Calibrating the models' trim** so they don't level off by themselves
  was tried and reverted (it broke take-offs); the flight model matches the
  textbook for these layouts.
