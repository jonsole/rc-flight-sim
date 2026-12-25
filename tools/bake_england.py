"""Real colours, roads, water and landmarks for an English site, added to its
baked file (src/locations/<site>.json, from tools/bake_location.py):

  pip install numpy scipy pyproj tifffile pillow imagecodecs rasterio
  python3 tools/bake_england.py waterbeach --cache /tmp/waterbeach-data

There are no open aerial photos of these fields, so one is made: the colours
from a clear Sentinel-2 satellite picture (10 m a pixel), sharpened to 1 m by
the brightness of the Environment Agency's laser scan (infra-red: grass
bright, asphalt dark) and what OpenStreetMap says is there.

  ground     { x0, z0, size, jpg }  that picture, 1 m a pixel
  farGround  the satellite picture, 14 km across
  far        { cell, n, x0, z0, dm }  heights out there (Terrain Tiles on AWS)
  roads      as tools/bake_routes.py, and also 'paving' (footways), 'guideway'
             (the guided busway), 'drain' (fen drains) and 'line' (pitch lines)
  rail       [[x, z, ...]]
  lakes      [{ level, pts: [x, z, ...] }]  their beds carved into the terrain
  courts     [{ pts, color }]  hard tennis courts
  power      [{ kind, at: [x, z, ...] }]  overhead lines: pylons or wooden poles
  farTrees   [x, z, h, r, ...]  woods and hedgerow trees beyond the laser scan
"""
import argparse
import base64
import collections
import io
import json
import math
import os
import sys
import urllib.request
import xml.etree.ElementTree as ET
import zipfile

import numpy as np
import rasterio
import tifffile
from PIL import Image, ImageDraw
from pyproj import Transformer
from rasterio.transform import from_origin
from rasterio.warp import Resampling, reproject, transform_bounds
from rasterio.windows import from_bounds
from scipy import ndimage

from bake_routes import join, smooth

HERE = os.path.dirname(os.path.abspath(__file__))
UA = {'User-Agent': 'rc-flight-sim location baker'}
FAR_HALF = 7040
FAR_CELL = 64
INTENSITY = 'https://environment.data.gov.uk/tiles/collections/survey/national_lidar_programme_intensity/2023/1/%s'
S2 = 'https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/30/U/{t}/2026/6/S2C_30U{t}_20260624_0_L2A/TCI.tif'
TERRARIUM = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/%d/%d/%d.png'

# highway → (kind, width in m, markings, importance)
CLASS = {
    'trunk': ('asphalt', 9.5, 2, 11), 'trunk_link': ('asphalt', 6.5, 2, 10), 'primary': ('asphalt', 7.3, 1, 10),
    'secondary': ('asphalt', 7.0, 1, 10), 'tertiary': ('asphalt', 6.3, 1, 9), 'unclassified': ('asphalt', 5.6, 0, 8),
    'residential': ('asphalt', 5.4, 0, 8), 'living_street': ('asphalt', 5.0, 0, 8), 'service': ('worn', 3.6, 0, 6),
    'track': ('gravel', 3.0, 0, 4), 'cycleway': ('worn', 2.6, 0, 5), 'footway': ('paving', 1.7, 0, 3),
    'path': ('path', 1.2, 0, 2), 'bridleway': ('path', 2.0, 0, 2), 'pedestrian': ('paving', 3.5, 0, 3),
    'bus_guideway': ('guideway', 3.2, 0, 7),
}


def b64(a):
    return base64.b64encode(np.ascontiguousarray(a).tobytes()).decode()


def r1(v):
    return round(float(v), 1)


def get(url, dest, ok=lambda d: True):
    if not os.path.exists(dest):
        for _ in range(8):
            try:
                with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=280) as r:
                    data = r.read()
                if ok(data):
                    open(dest, 'wb').write(data)
                    return dest
            except OSError as e:
                print('  again:', e, file=sys.stderr)
        raise SystemExit(f'failed: {url}')
    return dest


# --- Sources ----------------------------------------------------------------

def brightness(e0, n0, n, cache):
    """The laser scan's brightness, n m square from (e0, n0) up: 0 (asphalt, water) to 1 (grass)."""
    out = np.full((n, n), np.nan, np.float32)
    for e in range(int(e0 // 5000) * 5, int((e0 + n - 1) // 5000) * 5 + 1, 5):
        for m in range(int(n0 // 5000) * 5, int((n0 + n - 1) // 5000) * 5 + 1, 5):
            tile = f'TL{e % 100:02d}{m % 100:02d}'  # (both fields are in square TL)
            folder = os.path.join(cache, f'intensity-{tile}')
            if not os.path.isdir(folder):
                def whole(d):
                    try:
                        zipfile.ZipFile(io.BytesIO(d)).testzip()
                        return True
                    except zipfile.BadZipFile:
                        return False
                z = get(INTENSITY % tile, folder + '.zip', whole)
                zipfile.ZipFile(z).extractall(folder)
            for f in os.listdir(folder):
                if not f.endswith('.tif'):
                    continue
                with tifffile.TiffFile(os.path.join(folder, f)) as T:
                    p = T.pages[0]
                    tie = p.tags[33922].value
                    a = p.asarray().astype(np.float32)
                a[a < 0] = np.nan
                c, r = int(round(tie[3] - e0)), int(round(n0 + n - tie[4]))
                R0, R1, C0, C1 = max(0, r), min(n, r + a.shape[0]), max(0, c), min(n, c + a.shape[1])
                if R1 > R0 and C1 > C0:
                    o, s = out[R0:R1, C0:C1], a[R0 - r:R1 - r, C0 - c:C1 - c]
                    o[np.isnan(o)] = s[np.isnan(o)]
    empty = np.isnan(out)
    lo, hi = np.nanpercentile(out, [2, 97])
    out = np.clip((np.where(empty, lo, out) - lo) / (hi - lo), 0, 1)
    return out, empty


def satellite(e, m, half, px, cache, site):
    dest = os.path.join(cache, f'satellite-{site}-{half}-{px}.png')
    if not os.path.exists(dest):
        os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', GDAL_HTTP_MAX_RETRY='5')
        if os.environ.get('SSL_CERT_FILE'):
            os.environ.setdefault('CURL_CA_BUNDLE', os.environ['SSL_CERT_FILE'])
        out = np.zeros((3, px, px), np.uint8)
        res = 2 * half / px
        to = from_origin(e - half, m + half, res, res)
        for t in ('YC', 'YD'):
            with rasterio.open(S2.format(t=t)) as s:
                b = transform_bounds('EPSG:27700', s.crs, e - half - 200, m - half - 200, e + half + 200, m + half + 200)
                w = from_bounds(*b, transform=s.transform).round_offsets().round_lengths()
                a = s.read(window=w, boundless=True, fill_value=0)
                d = np.zeros_like(out)
                reproject(a, d, src_transform=s.window_transform(w), src_crs=s.crs, dst_transform=to, dst_crs='EPSG:27700',
                          resampling=Resampling.cubic, src_nodata=0, dst_nodata=0)
            empty = out.sum(0) == 0
            out[:, empty] = d[:, empty]
        Image.fromarray(out.transpose(1, 2, 0)).save(dest)
    return np.asarray(Image.open(dest).convert('RGB')).astype(np.float32)


def far_heights(o, to_local, cache):
    """Heights (m above the pilot) on the far grid, from the open Terrain Tiles."""
    z = 12
    lat, lon = o['lat'], o['lon']
    k = 2 ** z
    X = lambda lo: (lo + 180) / 360 * k
    Y = lambda la: (1 - math.asinh(math.tan(math.radians(la))) / math.pi) / 2 * k
    dla, dlo = 7600 / 111200, 7600 / (111320 * math.cos(math.radians(lat)))
    x0, x1, y0, y1 = int(X(lon - dlo)), int(X(lon + dlo)), int(Y(lat + dla)), int(Y(lat - dla))
    big = np.zeros(((y1 - y0 + 1) * 256, (x1 - x0 + 1) * 256), np.float32)
    for x in range(x0, x1 + 1):
        for y in range(y0, y1 + 1):
            f = get(TERRARIUM % (z, x, y), os.path.join(cache, f'terrarium-{z}-{x}-{y}.png'))
            a = np.asarray(Image.open(f).convert('RGB')).astype(np.float32)
            big[(y - y0) * 256:(y - y0 + 1) * 256, (x - x0) * 256:(x - x0 + 1) * 256] = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
    n = 2 * FAR_HALF // FAR_CELL + 1
    g = np.arange(n) * FAR_CELL - FAR_HALF
    gx, gz = np.meshgrid(g, g)
    tr = Transformer.from_crs(27700, 4326, always_xy=True)
    lo, la = tr.transform(gx + o['easting'], o['northing'] - gz)
    px = (np.asarray(lo) + 180) / 360 * k * 256 - x0 * 256
    py = (1 - np.arcsinh(np.tan(np.radians(la))) / np.pi) / 2 * k * 256 - y0 * 256
    big = ndimage.gaussian_filter(ndimage.median_filter(big, 3), 1.5)
    return ndimage.map_coordinates(big, [py - 0.5, px - 0.5], order=1) - o['height']


class Osm:
    def __init__(self, path, to_local):
        root = ET.parse(path).getroot()
        self.node = {}
        self.points = []
        for n in root.iter('node'):
            p = self.node[n.get('id')] = to_local(float(n.get('lon')), float(n.get('lat')))
            t = {a.get('k'): a.get('v') for a in n.findall('tag')}
            if t:
                self.points.append((t, p, n.get('id')))
        self.lines = {}
        self.ways = []
        for w in root.iter('way'):
            refs = [a.get('ref') for a in w.findall('nd') if a.get('ref') in self.node]
            self.lines[w.get('id')] = [self.node[r] for r in refs]
            self.ways.append(({a.get('k'): a.get('v') for a in w.findall('tag')}, self.lines[w.get('id')], refs))
        self.relations = []
        for r in root.iter('relation'):
            t = {a.get('k'): a.get('v') for a in r.findall('tag')}
            rings = {'outer': [], 'inner': []}
            for m in r.findall('member'):
                if m.get('type') == 'way' and m.get('ref') in self.lines and m.get('role') in rings:
                    rings[m.get('role')].append(self.lines[m.get('ref')])
            self.relations.append((t, {k: rejoin(v) for k, v in rings.items()}))


def rejoin(lines):
    return [p for p in join(lines) if len(p) > 3]


# --- What there is ------------------------------------------------------------

def classify(t):
    c = CLASS.get(t.get('highway'))
    if not c or t.get('tunnel') == 'yes' or t.get('area') == 'yes':
        return None
    kind, w, marks, rank = c
    surface = t.get('surface', '')
    loose = ('gravel', 'fine_gravel', 'compacted', 'unpaved')
    if t['highway'] == 'track':
        if surface in ('asphalt', 'concrete', 'paved') or t.get('tracktype') == 'grade1':
            kind = 'worn'
        elif surface in ('grass', 'ground', 'dirt', 'earth', 'mud') or t.get('tracktype') in ('grade4', 'grade5'):
            kind, w, rank = 'ruts', 2.6, 2.5
    elif surface in loose and t['highway'] in ('footway', 'path', 'cycleway', 'bridleway', 'service'):
        kind = 'path' if w < 3 else 'gravel'
    elif surface in ('grass', 'dirt', 'ground', 'earth', 'mud') and w < 3:
        kind, w = 'path', 1.0
    elif t['highway'] == 'path' and surface in ('asphalt', 'paved', 'concrete', 'paving_stones'):
        kind = 'paving'
    if t.get('service') == 'driveway':
        w = 3.0
    elif t.get('service') == 'parking_aisle':
        w = 5.0
    elif t.get('service') == 'alley':
        w = 2.8
    v = t.get('width', '').replace('m', '').strip()
    if v.replace('.', '', 1).isdigit() and kind != 'guideway':
        w = min(16.0, max(1.0, float(v)))
    if t.get('oneway') == 'yes' and marks == 2 and t['highway'] == 'trunk':
        w = max(w, 7.3)
    return kind, w, marks, rank


def rectangle(p):
    """The rectangle nearest a four-cornered outline: centre, long axis, half sizes."""
    a = np.array(p[:-1] if p[0] == p[-1] else p, float)
    c = a.mean(0)
    d = [a[(i + 1) % len(a)] - a[i] for i in range(len(a))]
    e = max(d, key=lambda v: np.hypot(*v))
    ax = e / np.hypot(*e)
    bx = np.array([-ax[1], ax[0]])
    u, v = (a - c) @ ax, (a - c) @ bx
    c = c + ax * (u.max() + u.min()) / 2 + bx * (v.max() + v.min()) / 2
    h, k = (u.max() - u.min()) / 2, (v.max() - v.min()) / 2
    return (c, ax, bx, h, k) if h >= k else (c, bx, -ax, k, h)


def pitch_lines(sport, p):
    """The white lines of a pitch: [(width, [points])], in the site's frame."""
    c, ax, bx, h, k = rectangle(p)
    P = lambda pts: [tuple(c + ax * u + bx * v) for u, v in pts]
    box = lambda u0, u1, v0, v1: P([(u0, v0), (u1, v0), (u1, v1), (u0, v1), (u0, v0)])
    arc = lambda u, v, r, a, b: P([(u + r * math.cos(t), v + r * math.sin(t)) for t in np.linspace(a, b, 25)])
    if 'soccer' in sport and 'tennis' not in sport:
        h, k = h - 1.5, k - 1.5
        f = min(1, k / 32)
        out = [box(-h, h, -k, k), P([(0, -k), (0, k)]), arc(0, 0, 9.15 * f, 0, 2 * math.pi)]
        for s in (1, -1):
            out += [P([(s * h, -20.15 * f), (s * (h - 16.5 * f), -20.15 * f), (s * (h - 16.5 * f), 20.15 * f), (s * h, 20.15 * f)]),
                    P([(s * h, -9.16 * f), (s * (h - 5.5 * f), -9.16 * f), (s * (h - 5.5 * f), 9.16 * f), (s * h, 9.16 * f)])]
        return [(0.12, q) for q in out], [tuple(c + ax * h), tuple(c - ax * h)], ax
    out = []
    if 'tennis' in sport:
        # As many courts as fit side by side along the long way (or one).
        along = h * 2 >= 30 and k * 2 >= 30
        n = max(1, int(h * 2 // 15.5)) if k * 2 >= 28 else 1
        for i in range(n):
            u0 = (i - (n - 1) / 2) * (h * 2 / n) if n > 1 or along else 0
            # (A court runs across the row, or along a single strip.)
            Q = (lambda a, b, u0=u0: (u0 + b, a)) if k * 2 >= 28 else (lambda a, b, u0=u0: (a, b))
            L, D, S = 11.885, 5.485, 4.115
            for q in ([(-L, -D), (L, -D), (L, D), (-L, D), (-L, -D)], [(-L, S), (L, S)], [(-L, -S), (L, -S)],
                      [(-6.4, -S), (-6.4, S)], [(6.4, -S), (6.4, S)], [(-6.4, 0), (6.4, 0)]):
                out.append((0.06, P([Q(a, b) for a, b in q])))
    return out, [], ax


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('site')
    ap.add_argument('--cache', required=True)
    a = ap.parse_args()
    os.makedirs(a.cache, exist_ok=True)
    path = os.path.join(HERE, '..', 'src', 'locations', f'{a.site}.json')
    d = json.load(open(path))
    if 'farGround' in d:
        sys.exit('already done: bake the site afresh first (tools/bake_location.py)')
    o = d['origin']
    to_bng = Transformer.from_crs(4326, 27700, always_xy=True)

    def to_local(lon, lat):
        e, m = to_bng.transform(lon, lat)
        return (round(e - o['easting'], 2), round(o['northing'] - m, 2))

    n = d['size']
    X0, Z0 = d['ground']['x0'], d['ground']['z0']
    osm = Osm(os.path.join(a.cache, 'osm.xml'), to_local)
    inside = lambda p, m=0: X0 - m < p[0] < X0 + n + m and Z0 - m < p[1] < Z0 + n + m

    # --- Roads, railway, drains, pitches ---
    groups = collections.defaultdict(list)
    for t, p, _ in osm.ways:
        c = classify(t)
        if c and c[0] == 'guideway' and len(p) > 1:
            # Two tracks, one each way, 3.7 m apart.
            q = smooth(p, 10)
            v = np.gradient(q, axis=0)
            v = np.c_[v[:, 1], -v[:, 0]] / np.maximum(np.hypot(*v.T), 1e-6)[:, None]
            for side in (-1.85, 1.85):
                groups[c].append([tuple(np.round(w, 2)) for w in q + v * side])
        elif c and len(p) > 1:
            groups[c].append(p)
        elif t.get('waterway') in ('drain', 'ditch', 'stream') and t.get('tunnel') not in ('yes', 'culvert') and len(p) > 1:
            groups[('drain', {'drain': 3.2, 'ditch': 1.8}.get(t['waterway'], 2.4), 0, 0)].append(p)
    roads = []
    for (kind, w, marks, rank), ls in sorted(groups.items(), key=lambda g: (g[0][3], g[0][1])):
        for p in join(ls):
            if not any(inside(q, 300) for q in p):
                continue
            q = smooth(p, 5)
            # (Lines that run on for miles: only to a little beyond the map.)
            keep = [i for i, v in enumerate(q) if inside(v, 700)]
            q = q[keep[0]:keep[-1] + 1]
            if len(q) > 1:
                roads.append({'kind': kind, 'w': w, 'marks': marks, 'pts': [r1(v) for v in q.ravel()]})
    courts, goals = [], []
    for t, p, _ in osm.ways:
        if t.get('leisure') != 'pitch' or len(p) < 5 or len(p) > 6 or not inside(p[0]):
            continue
        sport = t.get('sport', '')
        lines, ends, ax = pitch_lines(sport, p)
        if 'tennis' in sport and t.get('surface') != 'grass':
            c, ux, vx, h, k = rectangle(p)
            courts.append({'pts': [r1(v) for u, w in ((-h, -k), (h, -k), (h, k), (-h, k)) for v in c + ux * u + vx * w]})
        for w, q in lines:
            roads.append({'kind': 'line', 'w': w, 'marks': 0, 'pts': [round(float(v), 2) for r in q for v in r]})
        goals += [[r1(g[0]), r1(g[1]), round(math.atan2(ax[1], ax[0]), 3)] for g in ends]
    rail = []
    for p in join([p for t, p, _ in osm.ways if t.get('railway') == 'rail']):
        q = smooth(p, 8, 2)
        keep = [i for i, v in enumerate(q) if max(abs(v[0]), abs(v[1])) < 3500]
        if len(keep) > 1:
            rail.append([r1(v) for v in q[keep[0]:keep[-1] + 1].ravel()])
    power = []
    for t, p, refs in osm.ways:
        if t.get('power') not in ('line', 'minor_line'):
            continue
        q = [v for v in p if inside(v, 900)]
        if len(q) > 1:
            power.append({'kind': 'pylon' if t['power'] == 'line' else 'pole', 'at': [v for x in q for v in x]})

    # The satellite's picture and the scan's brightness, which also tell what's
    # really water.
    px = 2816
    k = px / (2 * FAR_HALF)
    sat = satellite(o['easting'], o['northing'], FAR_HALF, px, a.cache, a.site)
    raw = sat
    bright, empty = brightness(o['easting'] + X0, o['northing'] - Z0 - n, n, a.cache)
    zz, xx = np.meshgrid((np.arange(n) + 0.5 + Z0 + FAR_HALF) * k - 0.5, (np.arange(n) + 0.5 + X0 + FAR_HALF) * k - 0.5, indexing='ij')
    near_raw = np.stack([ndimage.map_coordinates(raw[..., c], [zz, xx], order=1) for c in range(3)], 2)

    # --- Landmarks: tanks and towers ---
    landmarks = []
    for t, p, _ in osm.ways:
        if t.get('man_made') in ('storage_tank', 'water_tower') and len(p) > 3 and inside(p[0]):
            q = np.array(p)
            c = (q.min(0) + q.max(0)) / 2
            if t['man_made'] == 'storage_tank' and len(p) < 8:
                continue  # (a square one: could be anything)
            if t['man_made'] == 'water_tower':
                c = (q[0] + q[2]) / 2  # (the tower itself, not the hut at its foot)
            landmarks.append({'kind': t['man_made'], 'x': r1(c[0]), 'z': r1(c[1]), 'r': r1(np.hypot(*(q - c).T).mean())})
    for t, p, _ in osm.points:
        if t.get('man_made') == 'windmill' and inside(p):
            landmarks.append({'kind': 'windmill', 'x': r1(p[0]), 'z': r1(p[1]), 'r': 3.2})
    mid = lambda b: np.mean(b['pts'], axis=0)
    d['buildings'] = [b for b in d['buildings'] if not any(np.hypot(*(mid(b) - (m['x'], m['z']))) < m['r'] for m in landmarks)]

    # Schools and colleges: their buildings are mostly mapped as just 'yes'.
    grounds = [p for t, p, _ in osm.ways if t.get('amenity') in ('school', 'college', 'university') and 'building' not in t and len(p) > 3]
    im = Image.new('L', (n, n), 0)
    for p in grounds:
        ImageDraw.Draw(im).polygon([(x - X0, z - Z0) for x, z in p], fill=1)
    school = np.asarray(im, bool)
    for b in d['buildings']:
        x, z = mid(b)
        if b['kind'] in ('yes', 'service') and inside((x, z)) and school[int(z - Z0), int(x - X0)]:
            b['kind'] = 'school'

    # --- Water: beds carved in the terrain, and each one's level ---
    tg = d['terrain']
    cm = np.frombuffer(base64.b64decode(tg['cm']), '<i2').reshape(tg['n'], tg['n']).astype(np.float32).copy()
    cell = tg['cell']
    water = [([p], [], t) for t, p, _ in osm.ways if t.get('natural') == 'water' and len(p) > 3]
    water += [(r['outer'], r['inner'], t) for t, r in osm.relations if t.get('natural') == 'water']
    lakes = []
    fine = 2  # pixels a metre
    wet = np.zeros((n, n), bool)
    for outers, inners, tags in water:
        for ring in outers:
            if not any(inside(q) for q in ring):
                continue
            im = Image.new('L', (n * fine, n * fine), 0)
            dr = ImageDraw.Draw(im)
            to = lambda r: [((x - X0) * fine, (z - Z0) * fine) for x, z in r]
            dr.polygon(to(ring), fill=1)
            for h in inners:
                dr.polygon(to(h), fill=0)
            m = np.asarray(im, bool)
            if m.sum() < 60 * fine * fine:
                continue
            # One that comes and goes (a basin, a tank): only if it was wet, dark
            # to the laser or from the satellite.
            deep = ndimage.binary_erosion(m[::fine, ::fine], iterations=3)
            deep = deep if deep.sum() > 12 else m[::fine, ::fine]
            seen = deep & ~empty
            ir = float(np.median(bright[seen])) if seen.sum() > 0.5 * deep.sum() else 1.0
            r, gr, b = np.median(near_raw[deep], axis=0)
            # (Deep water sends nothing back: a hole in a scan that's whole round it.)
            around = ndimage.binary_dilation(deep, iterations=20) & ~m[::fine, ::fine]
            hole = seen.sum() < 0.5 * deep.sum() and (~empty)[around].mean() > 0.6
            is_water = tags.get('intermittent') != 'yes' or hole or ir < 0.12 or max(r, gr, b) < 22
            print(f'  water {m.sum() / fine ** 2:.0f} m2 at {ring[0]}: laser {"none" if hole else round(ir, 2)}, satellite {r:.0f} {gr:.0f} {b:.0f} {"" if is_water else "- left out"}')
            if not is_water:
                continue
            wet |= m[::fine, ::fine]
            depth = ndimage.distance_transform_edt(m) / fine
            # At the terrain's points.
            gi = np.clip(((np.arange(tg['n']) * cell + tg['z0'] - Z0) * fine).astype(int), 0, n * fine - 1)
            gj = np.clip(((np.arange(tg['n']) * cell + tg['x0'] - X0) * fine).astype(int), 0, n * fine - 1)
            at = depth[np.ix_(gi, gj)]
            inn = at > 0
            if not inn.any():
                continue
            level = float(np.percentile(cm[inn], 20))
            cm[inn] = np.minimum(cm[inn], level - 15 - np.minimum(180, at[inn] * 45))
            # (The ground right beside it is never under the water.)
            edge = ndimage.binary_dilation(inn, iterations=2) & ~inn
            cm[edge] = np.maximum(cm[edge], level + 12)
            lakes.append({'level': round(level / 100, 2), 'pts': [r1(v) for q in ring for v in q]})
    tg['cm'] = b64(np.round(cm).astype('<i2'))

    # --- The country round about ---
    far = far_heights(o, to_local, a.cache)
    fn = far.shape[0]
    g = np.arange(fn) * FAR_CELL - FAR_HALF
    gx, gz = np.meshgrid(g, g)
    near = (np.abs(gx - X0 - n / 2) < n / 2 - 30) & (np.abs(gz - Z0 - n / 2) < n / 2 - 30)
    mine = ndimage.map_coordinates(cm / 100, [(gz[near] - tg['z0']) / cell, (gx[near] - tg['x0']) / cell], order=1)
    off = float(np.median(mine - far[near]))
    print(f'far heights {far.min():.0f}..{far.max():.0f} m, moved {off:+.2f} m to meet the laser scan (spread {np.std(mine - far[near]):.2f})')
    far += off
    d['far'] = {'cell': FAR_CELL, 'n': fn, 'x0': -FAR_HALF, 'z0': -FAR_HALF, 'dm': b64(np.round(far * 10).astype('<i2'))}

    # --- Colours ---
    # The satellite's picture is dark and strong: opened up, a little softer.
    def tone(c):
        v = 255 * (c / 255) ** 0.72 * np.array([0.98, 1.0, 0.93])
        grey = v @ np.array([0.3, 0.59, 0.11])
        v = grey[..., None] + (v - grey[..., None]) * 0.86
        # Building sites and roofs: not blinding, and the colour of dry earth.
        bare = np.clip((v.min(-1) - 120) / 60, 0, 1)[..., None]
        soil = np.minimum(grey[..., None], 150 + (grey[..., None] - 150) * 0.35) * np.array([1.06, 1.0, 0.86])
        return v * (1 - bare) + soil * bare
    sat = tone(sat)
    jpg = lambda v, q: (lambda b: (Image.fromarray(np.clip(v, 0, 255).astype(np.uint8)).save(b, 'JPEG', quality=q, optimize=True), b.getvalue())[1])(io.BytesIO())
    d['farGround'] = {'x0': -FAR_HALF, 'z0': -FAR_HALF, 'size': 2 * FAR_HALF,
                      'jpg': base64.b64encode(jpg(np.asarray(Image.fromarray(np.clip(sat, 0, 255).astype(np.uint8)).resize((2048, 2048), Image.LANCZOS)), 84)).decode()}

    bright = ndimage.median_filter(bright, 3) * 0.6 + bright * 0.4
    def layer(draw):
        im = Image.new('L', (n, n), 0)
        draw(ImageDraw.Draw(im), lambda r: [(x - X0, z - Z0) for x, z in r])
        return np.asarray(im, bool)
    pairs = lambda v: list(zip(v[::2], v[1::2]))
    roof = layer(lambda q, to: [q.polygon(to(b['pts']), fill=1) for b in d['buildings']])
    crowns = layer(lambda q, to: [q.ellipse([x - X0 - r * 1.1, z - Z0 - r * 1.1, x - X0 + r * 1.1, z - Z0 + r * 1.1], fill=1)
                                  for x, z, h, r in np.array(d['trees']).reshape(-1, 4)])
    drawn = [r for r in roads if r['kind'] not in ('path', 'ruts', 'line')]
    road = layer(lambda q, to: [q.line(to(pairs(r['pts'])), fill=1, width=max(1, round(r['w'] + 1.4)), joint='curve') for r in drawn])
    road |= layer(lambda q, to: [q.line(to(pairs(r)), fill=1, width=7) for r in rail])
    # Each pixel's own sort of colour, by its brightness: asphalt, concrete and
    # bare ground, dry grass, fresh grass.
    stops = np.array([0, 0.16, 0.34, 0.5, 0.68, 1.0])
    ramp = np.array([(58, 59, 60), (88, 88, 87), (134, 127, 112), (122, 122, 80), (106, 130, 62), (124, 154, 74)], float)
    own = np.stack([np.interp(bright, stops, ramp[:, k]) for k in range(3)], 2)
    own[crowns] = (54, 72, 38)
    own[roof] = (118, 108, 100)
    own[wet] = (38, 48, 44)
    # The satellite's colour at each metre, without what stands or is drawn
    # there: trees, roofs, roads and water are left out of the average.
    coarse = np.stack([ndimage.map_coordinates(sat[..., c], [zz, xx], order=1) for c in range(3)], 2)
    blur = lambda v, s: np.stack([ndimage.gaussian_filter(v[..., c], s) for c in range(v.shape[2])], 2)
    # (Only among what was scanned: beyond, the satellite's picture as it is.)
    seen = (~empty).astype(np.float32)[..., None]
    ratio = own / np.maximum(blur(own * seen, 6.5) / np.maximum(blur(seen, 6.5), 0.05), 8)
    ratio = np.where(empty[..., None], 1, np.clip(ratio, 0.4, 2.1))
    # (Grass takes its sort's colour too; bare ground only its brightness.)
    green = np.clip((coarse[..., 1] - coarse[..., 0]) / (coarse[..., 1] + coarse[..., 0] + 1) / 0.08, 0, 1)[..., None]
    flat = ratio.mean(2, keepdims=True) ** 0.7
    out = coarse * (ratio * green + flat * (1 - green))
    clear = (~(crowns | roof | road | wet)).astype(np.float32)
    # Filled in from the ground beside them (wider and wider).
    fill = np.zeros_like(out)
    todo = np.ones((n, n), bool)
    for s in (2.0, 5.0, 12.0, 40.0):
        w = ndimage.gaussian_filter(clear, s)
        ok = todo & (w > 0.12)
        f = blur(out * clear[..., None], s) / np.maximum(w, 1e-4)[..., None]
        fill[ok] = f[ok]
        todo &= ~ok
    fill[todo] = (96, 110, 62)
    floor = fill * np.array([0.78, 0.8, 0.74]) + np.array([4, 3, 0])  # under trees: shaded, leaf litter
    soft = lambda m, s: ndimage.gaussian_filter(m.astype(np.float32), s)[..., None]
    grain = np.random.default_rng(1).normal(0, 3.5, (n, n, 1))
    res = np.where((road | roof)[..., None], fill + grain, out)
    res = res * (1 - soft(crowns, 1.0)) + (floor + grain) * soft(crowns, 1.0)
    paved = roof & ~road
    res[paved] = res[paved] * 0.4 + np.array((112, 108, 100)) * 0.6
    res = np.where(wet[..., None], np.array((58, 62, 46.0)), res)
    d['ground'] = {'x0': X0, 'z0': Z0, 'size': n, 'jpg': base64.b64encode(jpg(np.asarray(
        Image.fromarray(np.clip(res, 0, 255).astype(np.uint8)).resize((2048, 2048), Image.LANCZOS)), 86)).decode()}
    Image.fromarray(np.clip(res, 0, 255).astype(np.uint8)).save(os.path.join(a.cache, 'ground.png'))

    # --- Trees: none in the water or on the roads; more beyond the scan ---
    hard = layer(lambda q, to: [q.line(to(pairs(r['pts'])), fill=1, width=max(1, round(r['w'])), joint='curve')
                                for r in roads if r['kind'] in ('asphalt', 'worn', 'guideway')])
    hard |= layer(lambda q, to: [q.line(to(pairs(r)), fill=1, width=5) for r in rail])
    hard |= layer(lambda q, to: [q.polygon(to(pairs(c['pts'])), fill=1) for c in courts])
    # (The scan took the tower's tank and the mill's sails for trees.)
    hard |= layer(lambda q, to: [q.ellipse([m['x'] - X0 - m['r'] - 3, m['z'] - Z0 - m['r'] - 3, m['x'] - X0 + m['r'] + 3, m['z'] - Z0 + m['r'] + 3], fill=1)
                                 for m in landmarks if m['kind'] != 'storage_tank'])
    wetter = ndimage.binary_erosion(wet, iterations=1)
    def stands(x, z):
        i, j = int(z - Z0), int(x - X0)
        return not (0 <= i < n and 0 <= j < n) or not (hard[i, j] or wetter[i, j])
    for key, step in (('trees', 4), ('bushes', 3)):
        rows = np.array(d[key]).reshape(-1, step)
        ok = [stands(r[0], r[1]) for r in rows]
        print(f'{len(ok) - sum(ok)} of {len(ok)} {key} dropped')
        d[key] = [v for r, s in zip(rows.tolist(), ok) if s for v in r]
    rng = np.random.default_rng(5)
    lum = raw.sum(2) / 3
    wide = ndimage.gaussian_filter(lum, 12)
    # Trees: dark, greener than they are red, and darker than round about.
    dark = (lum < 0.8 * wide) & (lum < 52) & (raw[..., 1] > raw[..., 0] * 1.05) & (raw[..., 1] > raw[..., 2] * 1.12) & (raw[..., 1] > 24)
    ii, jj = np.nonzero(dark)
    x, z = (jj + 0.5) / k - FAR_HALF, (ii + 0.5) / k - FAR_HALF
    r = np.maximum(np.abs(x - X0 - n / 2), np.abs(z - Z0 - n / 2))
    # (Thinning out with distance: they're only a line on the horizon.)
    ok = (r > n / 2 + 4) & (r < 3400) & (rng.random(len(x)) < np.clip((n / 2 + 250) / r, 0.1, 1) ** 2.2)
    ii = np.nonzero(ok)[0]
    if len(ii) > 2600:
        ii = rng.choice(ii, 2600, replace=False)
    d['farTrees'] = [r1(v) for q in ii for v in (x[q] + rng.uniform(-3, 3), z[q] + rng.uniform(-3, 3), rng.uniform(8, 16), rng.uniform(3, 5.5))]

    d['landmarks'] = landmarks
    d['trueColour'] = True  # (its colours as they are: src/world/ground.js)
    d['roads'], d['rail'], d['lakes'], d['courts'], d['goals'], d['power'] = roads, rail, lakes, courts, goals, power
    d['credits'] += (' Contains modified Copernicus Sentinel data 2026. Terrain Tiles: https://github.com/tilezen/joerd/blob/master/docs/attribution.md.')
    print(collections.Counter(r['kind'] for r in roads), f'{len(rail)} tracks, {len(lakes)} waters, {len(courts)} courts, {len(goals)} goals, '
          f'{len(power)} power lines, {len(d["farTrees"]) // 4} far trees; scan missing {empty.mean():.1%}')
    with open(path, 'w') as f:
        json.dump(d, f, separators=(',', ':'))
    print(f'wrote {path} ({os.path.getsize(path) / 1e6:.1f} MB)')


if __name__ == '__main__':
    main()
