"""Roads, railway and river for an Austrian site (tools/bev.py), from
OpenStreetMap, added to its baked file (src/locations/<site>.json):

  python3 tools/bake_routes.py glocknerhof --cache /tmp/glocknerhof-data

  roads  [{ kind, w, marks, pts: [x, z, ...] }]  middles, smoothed, widths in m,
         least important first (later ones are drawn over earlier ones)
  rail   [[x, z, ...]]
  river  { path: [[x, z, left, right, level]...] }  downstream: the middle, the
         distances to its banks, and the water's height

The roads, railway and river are drawn from these (src/world/roads.js,
river.js), so they're painted out of the aerial photo (from what's beside
them), and plants found in the water or on the road are dropped. Run it on a
freshly baked file: it won't paint the photo twice.
"""
import argparse
import base64
import io
import json
import math
import os
import sys
import time
import urllib.request
import xml.etree.ElementTree as ET

import numpy as np
from PIL import Image, ImageDraw
from pyproj import Transformer
from scipy import ndimage

HERE = os.path.dirname(os.path.abspath(__file__))
OSM = 'https://api.openstreetmap.org/api/0.6/'
UA = {'User-Agent': 'rc-flight-sim location baker'}
# The river's outline (its bank lines) round each site.
RIVER_WAYS = {'glocknerhof': [305355751]}

# highway → (kind, width in m, markings, importance)
CLASS = {
    'primary': ('asphalt', 7.2, 2, 9), 'secondary': ('asphalt', 6.5, 2, 8), 'tertiary': ('asphalt', 5.6, 1, 7),
    'unclassified': ('asphalt', 4.4, 0, 6), 'residential': ('asphalt', 4.6, 0, 6), 'service': ('worn', 3.6, 0, 5),
    'track': ('gravel', 3.0, 0, 3), 'path': ('path', 1.1, 0, 1), 'footway': ('path', 1.3, 0, 1),
}


def fetch(path, dest):
    if not os.path.exists(dest):
        for attempt in range(4):
            with urllib.request.urlopen(urllib.request.Request(OSM + path, headers=UA), timeout=60) as r:
                data = r.read()
            if b'<osm' in data[:400]:
                break
            time.sleep(45)  # (asked to slow down)
        else:
            raise SystemExit(f'OpenStreetMap: {data[:120]!r}')
        open(dest, 'wb').write(data)
    return dest


def ways(path, to_local):
    root = ET.parse(path).getroot()
    node = {n.get('id'): to_local(float(n.get('lon')), float(n.get('lat'))) for n in root.iter('node')}
    return [({t.get('k'): t.get('v') for t in w.findall('tag')}, [node[r.get('ref')] for r in w.findall('nd') if r.get('ref') in node])
            for w in root.iter('way')]


def classify(t):
    c = CLASS.get(t.get('highway'))
    if not c:
        return None
    kind, w, marks, rank = c
    grade = t.get('tracktype', '')
    surface = t.get('surface', '')
    if t['highway'] == 'track':
        if surface == 'asphalt' or grade == 'grade1':
            kind, rank = 'worn', 4
        elif surface in ('grass', 'ground', 'dirt') or grade in ('grade4', 'grade5'):
            kind, w, rank = 'ruts', 2.6, 2
    elif surface in ('gravel', 'unpaved', 'compacted', 'fine_gravel') and kind != 'path':
        kind, rank = 'gravel', 3
    if t.get('width', '').replace('.', '', 1).isdigit():
        w = max(1.0, float(t['width']))
    return kind, w, marks, rank


def join(lines):
    """Ways of the same sort that meet end to end, made one."""
    lines = [list(p) for p in lines if len(p) > 1]
    ends = lambda p: (tuple(np.round(p[0], 1)), tuple(np.round(p[-1], 1)))
    done = False
    while not done:
        done = True
        at = {}
        for i, p in enumerate(lines):
            for e in ends(p):
                at.setdefault(e, []).append(i)
        for e, who in at.items():
            if len(who) != 2 or who[0] == who[1]:
                continue
            a, b = lines[who[0]], lines[who[1]]
            if ends(a)[1] != e:
                a = a[::-1]
            if ends(b)[0] != e:
                b = b[::-1]
            lines = [p for i, p in enumerate(lines) if i not in who] + [a + b[1:]]
            done = False
            break
    return lines


def smooth(p, step, tight=2):
    """Corners rounded off (Chaikin), then points every `step` m (more or less)."""
    p = np.asarray(p, float)
    for _ in range(tight):
        q = np.empty((2 * len(p) - 2, 2))
        d = p[1:] - p[:-1]
        # (Not further than 7 m from a corner: long straights stay put.)
        f = np.minimum(0.25, 7 / np.maximum(np.hypot(*d.T), 1e-6))[:, None]
        q[0::2] = p[:-1] + d * f
        q[1::2] = p[1:] - d * f
        p = np.vstack([p[:1], q, p[-1:]])
    s = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
    n = max(1, round(s[-1] / step))
    t = np.linspace(0, s[-1], n + 1)
    return np.c_[np.interp(t, s, p[:, 0]), np.interp(t, s, p[:, 1])]


def march(banks, start, heading, limit, step):
    """Down (or up) the river from `start`: the middle between the banks, station by station."""
    a = np.concatenate([np.asarray(b)[:-1] for b in banks])
    d = np.concatenate([np.diff(np.asarray(b), axis=0) for b in banks])
    p, h, out = np.array(start, float), np.array(heading, float), []

    def hit(o, r):
        det = r[0] * d[:, 1] - r[1] * d[:, 0]
        ok = np.abs(det) > 1e-9
        w = a - o
        t = np.where(ok, (w[:, 0] * d[:, 1] - w[:, 1] * d[:, 0]) / np.where(ok, det, 1), -1)
        u = np.where(ok, (w[:, 0] * r[1] - w[:, 1] * r[0]) / np.where(ok, det, 1), -1)
        t = t[(t > 0) & (u >= 0) & (u <= 1)]
        return t.min() if len(t) else 1e3

    while max(abs(p)) < limit:
        for _ in range(3):
            side = np.array([h[1], -h[0]])  # left, going with h (x east, z south)
            left, right = hit(p, side), hit(p, -side)
            if left + right > 160:
                return out  # (off the end of the outline)
            p = p + side * (left - right) / 2
        out.append((p[0], p[1], (left + right) / 2))
        nxt = p + h * step
        if len(out) > 1:
            back = np.array(out[max(0, len(out) - 4)][:2])
            v = p - back
            h = h * 0.5 + 0.5 * v / np.hypot(*v)
            h /= np.hypot(*h)
        p = nxt
    return out


class Heights:
    def __init__(self, d):
        t, f = d['terrain'], d['far']
        self.t, self.f = t, f
        self.near = np.frombuffer(base64.b64decode(t['cm']), '<i2').reshape(t['n'], t['n']) / 100
        self.far = np.frombuffer(base64.b64decode(f['dm']), '<i2').reshape(f['n'], f['n']) / 10

    def __call__(self, x, z):
        half = -self.t['x0'] - 20
        g, a = (self.near, self.t) if max(abs(x), abs(z)) < half else (self.far, self.f)
        return float(ndimage.map_coordinates(g, [[(z - a['z0']) / a['cell']], [(x - a['x0']) / a['cell']]], order=1, mode='nearest')[0])


def river(d, banks, start, heading):
    limit = -d['far']['x0'] - 40
    down = march(banks, start, heading, limit, 8)
    up = march(banks, start, [-v for v in heading], limit, 8)
    st = np.array(up[:0:-1] + down)
    s = np.r_[0, np.cumsum(np.hypot(*np.diff(st[:, :2], axis=0).T))]
    even = np.arange(0, s[-1], 8)
    st = np.c_[tuple(np.interp(even, s, ndimage.gaussian_filter1d(st[:, k], 1.5)) for k in range(3))]
    h = Heights(d)
    level = np.array([h(x, z) for x, z, _ in st])
    # (The coarse heights far off take in bits of the banks: the low side of
    # them.) It only ever goes down.
    level = ndimage.percentile_filter(level, 25, 41)
    fall = np.minimum.accumulate(level)
    rise = np.maximum.accumulate(level[::-1])[::-1]
    level = ndimage.gaussian_filter1d((fall + rise) / 2, 12)
    level = np.minimum.accumulate(level)
    return [[round(float(x), 1), round(float(z), 1), round(float(w), 1), round(float(w), 1), round(float(y), 2)] for (x, z, w), y in zip(st, level)]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('site')
    ap.add_argument('--cache', required=True)
    a = ap.parse_args()
    os.makedirs(a.cache, exist_ok=True)
    path = os.path.join(HERE, '..', 'src', 'locations', f'{a.site}.json')
    d = json.load(open(path))
    if 'roads' in d:
        sys.exit('its roads are already baked: bake the site afresh first')
    o = d['origin']
    tr = Transformer.from_crs(4326, f'+proj=aeqd +lat_0={o["lat"]} +lon_0={o["lon"]} +ellps=GRS80 +units=m +no_defs', always_xy=True)

    def to_local(lon, lat):
        x, y = tr.transform(lon, lat)
        return (x, -y)

    la, lo = 1050 / 111170, 1050 / (111320 * math.cos(math.radians(o['lat'])))
    box = f'{o["lon"] - lo:.4f},{o["lat"] - la:.4f},{o["lon"] + lo:.4f},{o["lat"] + la:.4f}'
    W = ways(fetch(f'map?bbox={box}', os.path.join(a.cache, 'map.osm')), to_local)

    groups = {}
    for t, p in W:
        c = classify(t)
        if c and t.get('tunnel') != 'yes':
            groups.setdefault(c, []).append(p)
    roads = []
    for (kind, w, marks, rank), ls in sorted(groups.items(), key=lambda g: (g[0][3], g[0][1])):
        for p in join(ls):
            q = smooth(p, 4)
            roads.append({'kind': kind, 'w': w, 'marks': marks, 'pts': [round(float(v), 1) for v in q.ravel()]})
    rail = [[round(float(v), 1) for v in smooth(p, 6, 3).ravel()] for p in join([p for t, p in W if t.get('railway') == 'rail'])]

    banks = []
    for i in RIVER_WAYS[a.site]:
        banks += [p for _, p in ways(fetch(f'way/{i}/full', os.path.join(a.cache, f'way-{i}.osm')), to_local)]
    mid = [p for t, p in W if t.get('waterway') == 'river']
    # Somewhere on it near the field, and which way it flows (OpenStreetMap
    # draws rivers downstream).
    k, i = min(((k, i) for k, p in enumerate(mid) for i in range(len(p) - 1)), key=lambda q: math.hypot(*mid[q[0]][q[1]]))
    v = np.subtract(mid[k][i + 1], mid[k][i])
    st = river(d, banks, mid[k][i], v / np.hypot(*v))
    print(f'{len(roads)} roads, {sum(len(r["pts"]) for r in roads) * 2 / 1000:.1f} km; {len(st)} river stations, '
          f'{min(s[2] for s in st) * 2:.0f}-{max(s[2] for s in st) * 2:.0f} m wide, level {st[0][4]}..{st[-1][4]} m')

    # What they cover, at half a metre.
    n = d['size']
    k = 2
    layer = lambda: Image.new('L', (n * k, n * k), 0)
    P = lambda pts: [((x + n / 2) * k, (z + n / 2) * k) for x, z in pts]
    pairs = lambda v: list(zip(v[::2], v[1::2]))
    wet, road, paint = layer(), layer(), layer()
    dw, dr, dp = map(ImageDraw.Draw, (wet, road, paint))
    for r in roads:
        dr.line(P(pairs(r['pts'])), fill=1, width=round((r['w'] + 0.6) * k), joint='curve')
        if r['kind'] not in ('path', 'ruts'):
            dp.line(P(pairs(r['pts'])), fill=1, width=round((r['w'] + 2.6) * k), joint='curve')
    for r in rail:
        dr.line(P(pairs(r)), fill=1, width=5 * k)
        dp.line(P(pairs(r)), fill=1, width=7 * k)
    for (x0, z0, w0, *_), (x1, z1, w1, *_) in zip(st, st[1:]):
        L = math.hypot(x1 - x0, z1 - z0)
        nx, nz = (z1 - z0) / L, -(x1 - x0) / L
        for g, m in ((dw, 0.5), (dp, 3)):
            g.polygon(P([(x0 + nx * (w0 + m), z0 + nz * (w0 + m)), (x1 + nx * (w1 + m), z1 + nz * (w1 + m)),
                         (x1 - nx * (w1 + m), z1 - nz * (w1 + m)), (x0 - nx * (w0 + m), z0 - nz * (w0 + m))]), fill=1)
    wet, road, paint = (np.asarray(im, bool) for im in (wet, road, paint))

    def clear(x, z, masks):
        i, j = int((z + n / 2) * k), int((x + n / 2) * k)
        return not (0 <= i < n * k and 0 <= j < n * k) or not any(m[i, j] for m in masks)

    t = np.array(d['trees']).reshape(-1, 4)
    keep = [clear(x, z, (wet, road)) for x, z, *_ in t]
    d['trees'] = [v for q, ok in zip(t.tolist(), keep) if ok for v in q]
    d['treeKinds'] = ''.join(c for c, ok in zip(d['treeKinds'], keep) if ok)
    b = np.array(d['bushes']).reshape(-1, 3)
    kb = [clear(x, z, (wet, road)) for x, z, _ in b]
    d['bushes'] = [v for q, ok in zip(b.tolist(), kb) if ok for v in q]
    print(f'{len(keep) - sum(keep)} trees and {len(kb) - sum(kb)} bush points dropped')

    # Painted out: filled from the nearest ground beside them, softened, with
    # the photo's own grain put back.
    im = Image.open(io.BytesIO(base64.b64decode(d['ground']['jpg']))).convert('RGB')
    px = im.size[0]
    rgb = np.asarray(im).astype(np.float32)
    m = np.asarray(Image.fromarray(paint.astype(np.uint8) * 255).resize((px, px), Image.BOX)) > 40
    idx = ndimage.distance_transform_edt(m, return_distances=False, return_indices=True)
    fill = rgb[tuple(idx)]
    soft = np.stack([ndimage.gaussian_filter(fill[..., c], 2.5) for c in range(3)], 2)
    grain = np.random.default_rng(1).normal(0, 4, (px, px, 1))
    out = np.where(m[..., None], soft + grain, rgb)
    buf = io.BytesIO()
    res = Image.fromarray(np.clip(out, 0, 255).astype(np.uint8))
    res.save(buf, 'JPEG', quality=86, optimize=True)
    res.save(os.path.join(a.cache, 'ground-painted.png'))
    d['ground']['jpg'] = base64.b64encode(buf.getvalue()).decode()

    d['roads'], d['rail'], d['river'] = roads, rail, {'path': st}
    with open(path, 'w') as f:
        json.dump(d, f, separators=(',', ':'))
    print(f'wrote {path} ({os.path.getsize(path) / 1e6:.1f} MB)')


if __name__ == '__main__':
    main()
