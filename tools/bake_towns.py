"""Outlines of the towns and villages round a site, from OpenStreetMap, added
to its baked file (src/locations/<site>.json) for their lights at night
(src/world/nightLights.js):

  python3 tools/bake_towns.py bohinj --cache /tmp/towns

  towns  [[x, z, x, z, ...], ...]  built-up areas in the country round about
         (homes, shops and works), m, those wholly inside the detailed map left
         out: its own street lamps are drawn there

Run it again after baking a site afresh.
"""
import argparse
import json
import math
import os
import time
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
SERVERS = ['https://overpass.kumi.systems/api/interpreter', 'https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter']
UA = {'User-Agent': 'rc-flight-sim location baker'}
USES = 'residential|commercial|industrial|retail'


def fetch(o, half, cache):
    if os.path.exists(cache):
        return json.load(open(cache))
    la = half / 111200
    lo = half / (111320 * math.cos(math.radians(o['lat'])))
    box = f"{o['lat'] - la:.4f},{o['lon'] - lo:.4f},{o['lat'] + la:.4f},{o['lon'] + lo:.4f}"
    q = f'[out:json][timeout:50];(way["landuse"~"^({USES})$"]({box});relation["landuse"~"^({USES})$"]({box}););out geom;'
    for _ in range(8):
        for url in SERVERS:
            try:
                req = urllib.request.Request(url, urllib.parse.urlencode({'data': q}).encode(), UA)
                text = urllib.request.urlopen(req, timeout=60).read()
                data = json.loads(text)
                if data.get('elements'):
                    open(cache, 'wb').write(text)
                    return data
            except Exception as e:  # (busy: try the next)
                print(url, e)
        time.sleep(20)
    raise SystemExit('no answer')


def simpler(p, by):
    """Douglas-Peucker."""
    if len(p) < 3:
        return p
    (x0, z0), (x1, z1) = p[0], p[-1]
    l = math.hypot(x1 - x0, z1 - z0)
    far, at = 0, 0
    for i in range(1, len(p) - 1):
        x, z = p[i]
        d = abs((x1 - x0) * (z0 - z) - (x0 - x) * (z1 - z0)) / l if l > 1e-6 else math.hypot(x - x0, z - z0)
        if d > far:
            far, at = d, i
    if far < by:
        return [p[0], p[-1]]
    return simpler(p[:at + 1], by)[:-1] + simpler(p[at:], by)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('site')
    ap.add_argument('--cache', default='/tmp/towns')
    a = ap.parse_args()
    os.makedirs(a.cache, exist_ok=True)
    path = os.path.join(HERE, '..', 'src', 'locations', a.site + '.json')
    text = open(path).read()
    site = json.loads(text)
    o = site['origin']
    half = site['farGround']['size'] / 2
    inner = site['size'] / 2
    t = math.radians(o.get('trueNorth', 0))
    k = 111320 * math.cos(math.radians(o['lat']))

    def local(q):
        e, n = (q['lon'] - o['lon']) * k, (q['lat'] - o['lat']) * 111200
        return e * math.cos(t) + n * math.sin(t), -(n * math.cos(t) - e * math.sin(t))

    towns = []
    for el in fetch(o, half * 1.03, os.path.join(a.cache, a.site + '.json'))['elements']:
        rings = [el['geometry']] if el['type'] == 'way' else [m['geometry'] for m in el.get('members', []) if m.get('role') == 'outer' and m.get('geometry')]
        for ring in rings:
            p = [local(q) for q in ring if q]
            if len(p) < 4:
                continue
            xs, zs = [q[0] for q in p], [q[1] for q in p]
            if max(map(abs, xs + zs)) < inner or min(xs) > half or max(xs) < -half or min(zs) > half or max(zs) < -half:
                continue
            area = abs(sum(p[i - 1][0] * p[i][1] - p[i][0] * p[i - 1][1] for i in range(len(p)))) / 2
            mid = len(p) // 2  # (closed: in two halves)
            p = simpler(p[:mid + 1], 14)[:-1] + simpler(p[mid:], 14)
            if len(p) < 4 or area < 1500:
                continue
            towns.append([round(v) for q in p[:-1] for v in q])
    site['towns'] = towns
    with open(path, 'w') as f:
        f.write(json.dumps(site, separators=(',', ':')) + ('\n' if text.endswith('\n') else ''))
    print(a.site, len(towns), 'areas,', len(json.dumps(towns)) // 1024, 'KB')


if __name__ == '__main__':
    main()
