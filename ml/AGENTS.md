# Training the AI flyers' neural networks

You are training the networks that fly the game's AI flyers (src/ml/aiFlyers.js):
small MLPs trained by Evolution Strategies in a headless copy of the game's
flight model. Each aircraft has one network per skill: `fly` (point to point,
the task is called `hold`), `takeoff`, `land`, `taxi`, `aero`. The **goal** is
networks that fly like a club pilot: smooth curves round the sky, gentle
banks, coordinated turns, wings level on take-off and landing.

Right now the networks fly only on the ground (taxiing) and the EasyStar's
hand launch and belly landing. Everything in the air is flown by a classic
autopilot (src/ml/autopilot.js, the classic take-off and landing in
src/ml/aiPilot.js), because the networks flew far too roughly: 60-120° of
bank in circuit turns, the ShockCub and Highlander rolling right round just
after lift-off, landings slipped in on crossed aileron and rudder. A network
goes back into the air only when it meets **the bar** (below). The autopilot
is the yardstick: as good as it, or better.

Read [ml/README.md](README.md) for the system: observations, actions, tasks
and their rewards, training options, how policies are used. Read
[ml/TRAINING-NOTES.md](TRAINING-NOTES.md) before you change a reward or start
a long run: what has been tried, what the networks learnt to exploit, and
the traps in the tools.

## Steps

1. **Baseline.** For the skill and aircraft you're working on, record both
   numbers you'll have to beat:
   - the current network: `node ml/eval.js --policy src/ml/policies/<id>.<skill>.json --hand on --episodes 100`
     (the `fly` network is `<id>.json`);
   - in whole days at the fields: `ml/bench-days.sh base` (autopilot) and
     `ml/bench-days.sh net-base --networks <skill>` (the networks).
   Done when you have success, crashes and the smoothness table for both.
2. **Reward.** If the network's fault is one the reward doesn't see (it
   wasn't asked for wings level, so it rolled), change the task in
   ml/tasks.js (`step` returns the reward). Smoothness is the usual gap:
   cost bank beyond what the phase needs, roll rate, sideslip (`ac.beta`),
   stick travel. Keep crashing the worst outcome of all (see the notes).
   Done when the task's reward would rank a smooth success above a rough one.
3. **Train.** `node ml/train.js --task <skill> --aircraft <id> --hand --init src/ml/policies/<file> --gens 80 --name <run>`
   (warm start from the current network; `--hand` always: the game moves
   the sticks smoothly, and a network trained without it fails with it).
   Runs land in ml/runs/<run>/ (git-ignored). Done when the run has finished
   its generations and log.csv's validation has stopped improving.
4. **Pick.** Validation is only 16 flights: evaluate both `best.json` and
   `latest.json` over 100 (`ml/eval.js ... --hand on --episodes 100`) and
   take the better. Done when it beats the step 1 network on success and
   crashes.
5. **Export and fly days.** `node ml/export-policy.js ml/runs/<run>/<file>.json`,
   then `ml/bench-days.sh <label> --networks <skill>` (and
   `node ml/fly-day.js --aircraft <id> --networks <skill> --stats` to watch
   one). Done when it meets the bar.
6. **Switch on.** Add the skill to `NETWORK_SKILLS` in src/ml/aiFlyers.js
   (it applies to every model: every model's network for that skill must
   meet the bar first), run `npx vitest run`, commit. Done when the tests
   pass with it on.

## The bar

A network flies in the game only when, in `ml/bench-days.sh` with
`--networks <skill>`, over the phases that skill flies:

- **bank** (p90) no more than the autopilot's: circuit legs ≤ 35°,
  take-off ≤ 10°, landing ≤ 15° (`--stats` / the bench's smoothness table);
- **stick travel** ≤ 0.6 full throws per second (the autopilot: 0.25-0.55;
  the networks were 0.5-5);
- **crashes** no more than the autopilot's (1 in 12 days of 5 flyers) and
  **landings** no fewer (64 in 108 flights);
- and every test passes (`npx vitest run`).

Autopilot numbers for comparison (bench-days, all five models):

| phase | bank p90 | stick travel |
|---|---|---|
| takeoff | 9° | 0.40/s |
| crosswind | 42° | 0.37/s |
| downwind | 32° | 0.25/s |
| base | 24° | 0.36/s |
| final | 28° | 0.44/s |
| landing | 14° | 0.55/s |

Aerobatics and the recovery after them are meant to bank steeply; they are
flown by a rate controller (src/ml/rates.js), not judged by the bar.

## Where things are

- ml/env.js: the training environment (FlightEnv); the stick-travel cost
  every task pays is in `step`.
- ml/tasks.js: the take-off, landing, taxi and aerobatics tasks (reset,
  target, reward). The `hold` (fly) task is in ml/env.js.
- ml/train.js, ml/es.js, ml/worker.js: the trainer (no `--help`: its options are
  in ml/README.md "Training options").
- ml/eval.js: evaluate a policy; ml/export-policy.js: into the game.
- ml/fly-day.js, ml/bench-days.sh: AI flyers' days at the real fields;
  ml/fly-challenge.js: at the challenges.
- src/ml/observe.js: the inputs, shared by training and the game; changing
  them means retraining every network.
- src/ml/aiPilot.js: the mission planner that picks the skill and target;
  src/ml/policy.js: the network, and `HAND` (the smoothing).
