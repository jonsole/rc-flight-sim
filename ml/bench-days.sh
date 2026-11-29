#!/bin/bash
# Days of AI flyers at the fields, to judge a change to them (ml/AGENTS.md):
# 6 setups (4 fields, winds) x 2 seeds x 5 flyers x 10 minutes, 4 at a time.
#
#   ml/bench-days.sh <label> [extra fly-day options, e.g. --networks fly,land]
#
# Writes ml/runs/bench-<label>/ (one log per day) and prints the totals:
# flights, landings, crashes (and why), ground touches, and the smoothness
# per phase (bank p90, stick travel) averaged over the flyers.
cd "$(dirname "$0")/.."
label=$1
shift
D=ml/runs/bench-$label
rm -rf "$D"
mkdir -p "$D"
i=0
for seed in 1 2; do
  for setup in "--field waterbeach --windDir 270 --wind 5" "--field waterbeach --windDir 180" "--field impington --windDir 225" "--windDir 0" "--field glocknerhof --windDir 270" "--field waterbeach --wind 2 --windDir 90"; do
    i=$((i + 1))
    # shellcheck disable=SC2086
    node ml/fly-day.js $setup --seed $seed --aircraft mix --flyers 5 --minutes 10 --stats "$@" > "$D/$i.txt" 2>&1 &
    if (( i % 4 == 0 )); then wait; fi
  done
done
wait
node --input-type=module -e "
import { readdirSync, readFileSync } from 'node:fs';
const D = '$D';
let flights = 0, landings = 0, crashes = 0, touches = 0;
const why = {};
const phases = {};
for (const f of readdirSync(D)) {
  const t = readFileSync(D + '/' + f, 'utf8');
  for (const l of t.split('\n')) {
    let m = l.match(/^ai\d\s+\S+\s+(\d+)\s+(\d+)\s+(\d+)/);
    if (m) { flights += +m[1]; landings += +m[2]; crashes += +m[3]; }
    m = l.match(/crash: (.*?) at /);
    if (m) why[m[1]] = (why[m[1]] ?? 0) + 1;
    m = l.match(/^ground touches: (\d+)/);
    if (m) touches += +m[1];
    if (/^ai\d  \S+ \d+\/\d+°/.test(l)) for (const [, ph, p90, tr] of l.matchAll(/(\w+) (\d+)\/\d+° ([\d.]+)\/s/g)) {
      const s = (phases[ph] ??= { p90: 0, tr: 0, n: 0 });
      s.p90 += +p90; s.tr += +tr; s.n++;
    }
  }
}
console.log('flights', flights, 'landings', landings, 'crashes', crashes, 'ground touches', touches);
for (const [k, n] of Object.entries(why).sort((a, b) => b[1] - a[1])) console.log('  ', n, k);
console.log('smoothness (mean over flyers: bank p90, stick travel per second)');
for (const [ph, s] of Object.entries(phases)) console.log('  ', ph.padEnd(12), (s.p90 / s.n).toFixed(0).padStart(4) + '°', (s.tr / s.n).toFixed(2) + '/s');
"
