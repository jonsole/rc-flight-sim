"""Bake Lake Bohinj round Ribcev Laz and the old bridge, Janezov most.

  python3 tools/bake_bohinj.py /tmp/bohinj-data

Needs numpy scipy pillow pyproj rasterio laspy lazrs. Sources:
  - ARSO (Slovenian Environment Agency) laser scan: 1 m ground heights and
    the classified point cloud, for the ground, every tree and every roof
  - Copernicus GLO-30 for the mountains beyond it
  - Copernicus Sentinel-2 for the colours: June for the ground, and April,
    when the beeches are bare, for which trees are evergreen
  - OpenStreetMap for the lake's outline, rivers, roads and buildings
The scan is about a gigabyte. ARSO's server is easily overloaded: tiles are
fetched one at a time.

The site is laid out from the middle of the bridge, turned so that the
bridge runs along z (the sim's north is about 7 degrees west of the real
one's: origin.trueNorth).
"""
import base64
import io
import json
import math
import os
import random
import sys
import time
import urllib.request
import xml.etree.ElementTree as ET
from concurrent.futures import ProcessPoolExecutor

import laspy
import numpy as np
import rasterio
from PIL import Image, ImageDraw
from pyproj import Transformer
from rasterio.transform import from_origin
from rasterio.warp import Resampling, reproject, transform_bounds
from rasterio.windows import from_bounds
from scipy import ndimage

sys.path.insert(0, os.path.dirname(__file__))
import bake_england as eng
import bake_location as bl
import bake_routes as br

STATION = 5  # m between the river's stations
HALF, CELL = 1600, 5  # m: scan heights, photo and trees out to here
FAR, FAR_CELL = 15360, 64
MAX_TREES = 15000
LAKE = -5.0  # m: the lake, below the bridge's road
E0, N0 = 414184.55, 127094.79  # the middle of the bridge (D96/TM)
TURN = math.atan2(5.7, 48.5)  # its road, from grid north
TILES = [(e, n) for n in (126, 127, 125, 128) for e in (414, 413, 415, 412)]
ARSO = 'https://gis.arso.gov.si/lidar'
S2 = 'https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/33/T/%s/%s/%d/%s/'
SUMMER, SPRING, PATCH, WEST = 'S2A_33TVM_20250610_1_L2A', 'S2A_33TVM_20250411_0_L2A', 'S2A_33TVM_20250809_0_L2A', 'S2A_33TUM_20250610_1_L2A'
COP = 'https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N46_00_E%03d_00_DEM/Copernicus_DSM_COG_10_N46_00_E%03d_00_DEM.tif'
OSM = 'https://api.openstreetmap.org/api/0.6/'
LAKE_REL = 11315147
# The launch strips (levels in src/sim/location.js), with room round them: kept clear of trees and shrubs.
STRIPS = [(-350, -530, -220, -494), (106, -226, 134, -110), (255, 222, 285, 306)]

cache = sys.argv[1]
c_, s_ = math.cos(TURN), math.sin(TURN)


def to_grid(x, z):
    """The site's metres to D96/TM."""
    return E0 + c_ * x - s_ * z, N0 - (s_ * x + c_ * z)


def from_grid(e, n):
    dx, dz = e - E0, N0 - n
    return c_ * dx + s_ * dz, -s_ * dx + c_ * dz


ll = Transformer.from_crs(4326, 3794, always_xy=True)
to_ll = Transformer.from_crs(3794, 4326, always_xy=True)


def to_local(lon, lat):
    x, z = from_grid(*ll.transform(lon, lat))
    return round(x, 2), round(z, 2)


def get(url, name, tries=5):
    path = os.path.join(cache, name)
    if not os.path.exists(path):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        for k in range(tries):
            try:
                req = urllib.request.Request(url, headers={'User-Agent': 'rc-flight-sim location baker'})
                with urllib.request.urlopen(req, timeout=120) as r, open(path + '.part', 'wb') as f:
                    while b := r.read(1 << 20):
                        f.write(b)
                os.replace(path + '.part', path)
                break
            except OSError:
                if k == tries - 1:
                    raise
                time.sleep(15)
    return path


# --- The laser scan, a kilometre at a time ------------------------------------------
def tile(t):
    """1 m maps of a tile, north up: ground, top, building top, brightness of the ground."""
    e, n = t
    out = os.path.join(cache, f'tile-{e}-{n}.npz')
    if os.path.exists(out):
        return
    a = np.array(open(get(f'{ARSO}/dmr1/b_37/D96TM/TM1_{e}_{n}.txt', f'dmr/{e}_{n}.txt')).read().replace(';', ' ').split(), np.float64).reshape(-1, 3)
    ground = np.full((1000, 1000), np.nan, np.float32)
    i, j = 999 - (a[:, 1] - n * 1000).astype(int), (a[:, 0] - e * 1000).astype(int)
    ok = (i >= 0) & (i < 1000) & (j >= 0) & (j < 1000)
    ground[i[ok], j[ok]] = a[ok, 2]
    f = laspy.read(get(f'{ARSO}/gkot/laz/b_37/D96TM/TM_{e}_{n}.laz', f'laz/{e}_{n}.laz'))
    cls = np.asarray(f.classification)
    k = np.clip(999 - (np.asarray(f.y) - n * 1000).astype(int), 0, 999) * 1000 + np.clip((np.asarray(f.x) - e * 1000).astype(int), 0, 999)
    z = np.asarray(f.z).astype(np.float32)

    def highest(m):
        v = np.full(10 ** 6, np.nan, np.float32)
        np.fmax.at(v, k[m], z[m])
        return v.reshape(1000, 1000)
    g = cls == 2
    w = np.bincount(k[g], minlength=10 ** 6)
    bright = np.bincount(k[g], np.asarray(f.intensity)[g].astype(float), 10 ** 6)
    with np.errstate(invalid='ignore'):
        bright = np.where(w > 0, bright / w, np.nan)
    np.savez_compressed(out, ground=ground, top=highest(np.isin(cls, (2, 3, 4, 5, 6))), roof=highest(cls == 6), bright=bright.reshape(1000, 1000).astype(np.float32))


def local_map(name, order=1):
    """One of the tiles' maps on the site's own 1 m grid (pixel centres at +0.5, x east, z south)."""
    out = os.path.join(cache, f'local-{name}.npy')
    if not os.path.exists(out):
        es, ns = sorted({t[0] for t in TILES}), sorted({t[1] for t in TILES})
        big = np.full((1000 * len(ns), 1000 * len(es)), np.nan, np.float32)
        for e, n in TILES:
            r, c = (ns[-1] - n) * 1000, (e - es[0]) * 1000
            big[r:r + 1000, c:c + 1000] = np.load(os.path.join(cache, f'tile-{e}-{n}.npz'))[name]
        E, N = to_grid(*np.meshgrid(XS, XS))
        at_ = [(ns[-1] + 1) * 1000 - N - .5, E - es[0] * 1000 - .5]
        if name in ('ground',):
            hole = np.isnan(big)
            if hole.any():
                big = big[tuple(ndimage.distance_transform_edt(hole, return_distances=False, return_indices=True))]
        np.save(out, ndimage.map_coordinates(big, at_, order=order, mode='nearest', cval=np.nan).astype(np.float32))
    return np.load(out)


SIZE = 2 * HALF + 32
XS = np.arange(SIZE) - SIZE / 2 + .5


def at(raster, x, z):
    x, z = np.asarray(x, float), np.asarray(z, float)
    return ndimage.map_coordinates(raster, [z + SIZE / 2 - .5, x + SIZE / 2 - .5], order=1, mode='nearest')


# --- Satellite pictures ------------------------------------------------------------
def satellite(scene, bands, half, px):
    """Bands (reflectance) on a square of the site's own grid, z down."""
    out = os.path.join(cache, f'{scene}-{"".join(bands)}-{half}-{px}.npy')
    if not os.path.exists(out):
        os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', GDAL_HTTP_MAX_RETRY='5')
        if os.environ.get('SSL_CERT_FILE'):
            os.environ.setdefault('CURL_CA_BUNDLE', os.environ['SSL_CERT_FILE'])
        base = S2 % (scene[7:9], scene[10:14], int(scene[14:16]), scene)
        wide = half * 1.12 + 200
        n = int(2 * wide / 10)
        g = (np.arange(px) + .5) * 2 * half / px - half
        E, N = to_grid(*np.meshgrid(g, g))
        res = []
        for b in bands:
            with rasterio.open(base + b + '.tif') as s:
                box = transform_bounds('EPSG:3794', s.crs, E0 - wide, N0 - wide, E0 + wide, N0 + wide)
                w = from_bounds(*box, transform=s.transform).round_offsets().round_lengths()
                a = s.read(1, window=w, boundless=True, fill_value=0).astype(np.float32)
                d = np.zeros((n, n), np.float32)
                reproject(a, d, src_transform=s.window_transform(w), src_crs=s.crs, dst_transform=from_origin(E0 - wide, N0 + wide, 10, 10),
                          dst_crs='EPSG:3794', resampling=Resampling.cubic, src_nodata=0, dst_nodata=0)
            k = max(1, 2 * half / px / 10)
            d = ndimage.gaussian_filter(d, .4 * k) if k > 1.2 else d
            res.append(ndimage.map_coordinates(d, [(N0 + wide - N) / 10 - .5, (E - E0 + wide) / 10 - .5], order=1, mode='nearest'))
        np.save(out, np.stack(res, 2) / 10000)
    return np.load(out)


def tone(r):
    """Reflectance as the ground's colour (sRGB 0-255), highlights eased off."""
    v = np.clip(r, 0.001, None) * np.array([2.35, 2.2, 2.0]) * 1.12
    v = np.where(v > .32, .32 + .5 * (1 - np.exp(-(v - .32) / .5)), v)
    v = np.where(v <= .0031308, v * 12.92, 1.055 * np.maximum(v, 1e-5) ** (1 / 2.4) - .055)
    return np.clip(v, 0, 1) * 255


def wooded(r, img):
    """The picture with its woods as dark as they are in the shade between the trees (how the game tells them from meadow)."""
    red, green, blue = np.moveaxis(r, 2, 0)
    w = np.clip((.052 - red) / .016, 0, 1) * np.clip((.088 - green) / .02, 0, 1) * np.clip((green / np.maximum(blue, 1e-4) - 1.25) / .3, 0, 1)
    # Woods on steep, shaded slopes come out too bright and bluish (the
    # satellite's own correction for the slope overdoes it): not meadow.
    r1 = np.maximum(red, 1e-3)
    steep = np.clip((green / r1 - 1.42) / .14, 0, 1) * np.clip((blue / r1 - .78) / .08, 0, 1) * np.clip((green / np.maximum(blue, 1e-4) - 1.25) / .2, 0, 1) * np.clip((.17 - green) / .04, 0, 1)
    w = ndimage.gaussian_filter(np.maximum(w, steep), .7)[..., None]
    shade = np.clip(green / .048, .55, 1.5)
    shade = (shade + (np.minimum(shade, 1.12) - shade) * steep)[..., None] ** .8
    return img * (1 - w) + np.array([42., 43., 25.]) * shade * w


def jpg(v, q, **kw):
    buf = io.BytesIO()
    (v if isinstance(v, Image.Image) else Image.fromarray(np.uint8(np.clip(v, 0, 255)))).save(buf, 'JPEG', quality=q, optimize=True, **kw)
    return base64.b64encode(buf.getvalue()).decode()


def heights(h, cell, x0, unit, factor):
    v = np.rint(h * factor)
    if np.abs(v).max() > 32767:
        raise SystemExit(f'{unit}: too high for 16 bits')
    return {'cell': cell, 'n': len(h), 'x0': x0, 'z0': x0, unit: bl.b64(v.astype('<i2'))}


def osm_ways(name, url):
    root = ET.parse(get(OSM + url, name)).getroot()
    node = {n.get('id'): to_local(float(n.get('lon')), float(n.get('lat'))) for n in root.iter('node')}
    out = {}
    for w in root.iter('way'):
        t = {a.get('k'): a.get('v') for a in w.findall('tag')}
        out[w.get('id')] = (t, [node[a.get('ref')] for a in w.findall('nd') if a.get('ref') in node])
    return out


def oblong(pts):
    """The smallest rectangle round a footprint, and how much of it the footprint fills."""
    p = np.array(pts)
    best = None
    for (ax, az), (bx, bz) in zip(p, np.roll(p, -1, 0)):
        a = math.atan2(bz - az, bx - ax)
        c, s = math.cos(a), math.sin(a)
        q = p @ np.array([[c, -s], [s, c]])
        lo, hi = q.min(0), q.max(0)
        area = np.prod(hi - lo)
        if best is None or area < best[0]:
            best = (area, np.array([lo, [hi[0], lo[1]], hi, [lo[0], hi[1]]]) @ np.array([[c, s], [-s, c]]))
    return [[round(float(v), 1) for v in q] for q in best[1]], abs(bl.poly_area([tuple(q) for q in pts])) / max(best[0], 1)


def main():
    os.makedirs(cache, exist_ok=True)
    for e, n in TILES:  # (one at a time: their server is easily overloaded)
        if not os.path.exists(os.path.join(cache, f'tile-{e}-{n}.npz')):
            get(f'{ARSO}/dmr1/b_37/D96TM/TM1_{e}_{n}.txt', f'dmr/{e}_{n}.txt')
            get(f'{ARSO}/gkot/laz/b_37/D96TM/TM_{e}_{n}.laz', f'laz/{e}_{n}.laz')
    with ProcessPoolExecutor(3) as ex:
        list(ex.map(tile, TILES))

    dtm = local_map('ground')
    origin = 530.7  # m above the sea: the road at the bridge
    ground = dtm - origin
    top, roof, bright = (local_map(k, 0) for k in ('top', 'roof', 'bright'))
    chm = np.maximum(0, np.nan_to_num(top - dtm))
    built = np.maximum(0, np.nan_to_num(roof - dtm))

    # --- The map ---
    w0 = to_ll.transform(*to_grid(-HALF - 150, HALF + 150))
    w1 = to_ll.transform(*to_grid(HALF + 150, -HALF - 150))
    pad = .003
    W, half_way = {}, (w0[0] + w1[0]) / 2  # (in two halves: there's a limit to what one request brings)
    for k, (a, b) in enumerate(((w0[0] - pad, half_way), (half_way, w1[0] + pad))):
        for i, (t, p) in osm_ways(f'osm-{k}.xml', f'map?bbox={a:.4f},{w0[1] - pad:.4f},{b:.4f},{w1[1] + pad:.4f}').items():
            if i not in W or len(p) > len(W[i][1]):
                W[i] = (t, p)
    lake_ways = osm_ways('lake.osm', f'relation/{LAKE_REL}/full')
    ring = max((r for r in eng.rejoin([p for _, p in lake_ways.values() if len(p) > 1])), key=lambda r: abs(bl.poly_area([tuple(q) for q in r])))
    # (It ends at the bridge on the map: here it runs on through the arches.)
    ring = [tuple(q) for q in ring[:-1]]
    under = [-16 < x < 30 and -36 < z < 24 for x, z in ring]
    k = 1 + next(i for i, u in enumerate(under) if not u and under[(i + 1) % len(under)])
    ring, under = ring[k:] + ring[:k], under[k:] + under[:k]
    ring = [q for q, u in zip(ring, under) if not u]
    a, b = ring[0], ring[-1]  # (its corners either side of the bridge)
    sa, sb = np.sign(a[1]), np.sign(b[1])
    ring = [b, (-5, 19.5 * sb), (15, 18 * sb), (15, 18 * sa), (-5, 19.5 * sa)] + ring
    shore = br.smooth(np.array(ring, float), 8, 1)
    print('lake', len(shore), 'points,', shore.min(0), shore.max(0))
    inside = lambda p, m=0: abs(p[0]) < HALF + m and abs(p[1]) < HALF + m

    def layer(k, draw):
        im = Image.new('L', (SIZE * k, SIZE * k), 0)
        draw(ImageDraw.Draw(im), lambda r: [((x + SIZE / 2) * k, (z + SIZE / 2) * k) for x, z in r])
        return np.asarray(im, bool)

    # --- Rivers: down the middle of the channel the scan shows ---
    water = [p for t, p in W.values() if t.get('natural') == 'water' and t.get('water') == 'river' and len(p) > 3]
    mapped = layer(2, lambda q, to: [q.polygon(to(p), fill=1) for p in water])
    lines = lambda *names: br.join([p for t, p in W.values() if t.get('waterway') in ('river', 'stream') and t.get('name') in names])
    rough = ndimage.gaussian_filter(ground, 1)

    def river(path, start, level0=None):
        q = br.smooth(np.array(path, float), STATION)
        q = q[np.max(np.abs(q), 1) < HALF + 60]
        i = int(np.argmin(np.hypot(*(q - start).T))) if start is not None else 0
        q = q[i:]
        d = np.gradient(q, axis=0)
        d /= np.maximum(np.hypot(*d.T), 1e-6)[:, None]
        t = np.arange(-24, 24.5, .5)
        out = []
        for (x, z), (dx, dz) in zip(q, d):
            y = at(rough, x + dz * t, z - dx * t)
            low = np.percentile(y[np.abs(t) < 12], 12)
            # Out from the lowest part of the channel to where the bank comes up.
            m = int(np.argmin(np.where(np.abs(t) < 9, y + .02 * np.abs(t), 99)))
            l = r = m
            while l > 0 and y[l - 1] < low + .45:
                l -= 1
            while r < len(t) - 1 and y[r + 1] < low + .45:
                r += 1
            # (Boulders in a rapid look like banks: there, as the map has it,
            # or else out to where the ground is well above the water.)
            i, j = np.int32((z - dx * t + SIZE / 2) * 2), np.int32((x + dz * t + SIZE / 2) * 2)
            wet = mapped[np.clip(i, 0, len(mapped) - 1), np.clip(j, 0, len(mapped) - 1)]
            c = len(t) // 2
            if wet[c]:
                a = b = c
                while a > 0 and wet[a - 1]:
                    a -= 1
                while b < len(t) - 1 and wet[b + 1]:
                    b += 1
                if r - l < .8 * (b - a):
                    l, r = a, b
            elif r - l < 28:
                while l > 0 and y[l - 1] < low + 1.1 and t[l] > -11:
                    l -= 1
                while r < len(t) - 1 and y[r + 1] < low + 1.1 and t[r] < 11:
                    r += 1
            bed = at(ground, x + dz * t[l:r + 1], z - dx * t[l:r + 1])[3:-3]
            out.append((x, z, t[r], -t[l], low, bed.std() if len(bed) > 4 else 0))
        o = np.array(out)
        # Down the middle, more or less; each bank then as ragged as it is.
        k = 8 / STATION
        soft = lambda v, n, s: ndimage.gaussian_filter1d(ndimage.median_filter(v, n, mode='nearest'), s, mode='nearest')
        mid = soft((o[:, 2] - o[:, 3]) / 2, 9, 3 * k)
        rnd = np.random.default_rng(len(o))
        half = [np.clip(soft(v, 7, 1.) + .55 * ndimage.gaussian_filter1d(rnd.standard_normal(len(o)), 1.2) * 2, 3, 19) for v in (o[:, 2] - mid, o[:, 3] + mid)]
        o[:, 0] += d[:, 1] * mid
        o[:, 1] -= d[:, 0] * mid
        rapid = np.clip((soft(o[:, 5], 3, 1.5) - .16) / .2, 0, 1)
        lev = ndimage.median_filter(o[:, 4], 2 * int(4.5 * k) + 1, mode='nearest')
        if level0 is not None:
            lev[0] = level0
            lev = np.minimum(lev, level0)
        fall, rise = np.minimum.accumulate(lev), np.maximum.accumulate(lev[::-1])[::-1]
        lev = np.minimum.accumulate(ndimage.gaussian_filter1d((fall + rise) / 2, 3 * k, mode='nearest'))
        if level0 is not None:
            lev += (level0 - lev[0]) * np.exp(-np.arange(len(lev)) / 6 / k)
        return np.c_[o[:, :2], half[0], half[1], lev, rapid]

    main_line = max(lines('Jezernica', 'Sava Bohinjka'), key=len)
    side_line = max(lines('Mostnica'), key=len)
    near_end = lambda p: min(np.hypot(*p[0]), np.hypot(*p[-1]))
    path = river(main_line, np.array([8., 4.]), LAKE)  # (from just below the bridge)
    side = river(side_line, None)
    # The tributary: as far as the main river's own water.
    # The lake runs on through the arches and a little way into the river.
    first = round(56 / STATION)
    o = path[:first]
    way = np.gradient(path[:first + 1, :2], axis=0)[:first]
    way /= np.hypot(*way.T)[:, None]
    left = np.c_[o[:, 0] + way[:, 1] * o[:, 2], o[:, 1] - way[:, 0] * o[:, 2]]
    right = np.c_[o[:, 0] - way[:, 1] * o[:, 3], o[:, 1] + way[:, 0] * o[:, 3]]
    north, south = [(-5, -19.5), (3.5, -18.5), *left], [(-5, 19.5), (3.5, 18.5), *right]
    print('mouth', path[0].round(1), left[0].round(1), right[0].round(1))
    ends = south + north[::-1] if sb > 0 else north + south[::-1]
    shore = br.smooth(np.array([b, *ends, *ring[5:]], float), 4, 1)
    d = np.array([min(np.hypot(*(path[:, :2] - q[:2]).T) - path[:, 2]) for q in side])
    end = int(np.argmax(d < 1.5)) if (d < 1.5).any() else len(side) - 1
    side = side[:end + 1]
    join_level = path[np.argmin(np.hypot(*(path[:, :2] - side[-1, :2]).T)), 4]
    side[:, 4] += (join_level - side[-1, 4]) * np.exp(-np.arange(len(side))[::-1] * STATION / 64)
    side[:, 4] = np.minimum.accumulate(side[:, 4])
    for n, q in (('main', path), ('side', side)):
        print(n, len(q), 'stations', q[0].round(1), '->', q[-1].round(1), 'half widths', q[:, 2:4].min().round(1), q[:, 2:4].max().round(1), 'rapids', [tuple(int(v) for v in p[:2]) for p in q if p[5] > .5][::4])
    stations = lambda q: [[round(float(v), 2 if k == 4 else 1) for k, v in enumerate(r)] for r in q]

    # --- Roads, paths, parking ---
    groups, bridges = {}, []
    for i, (t, p) in W.items():
        c = eng.classify(t)
        # (The old bridge has its own road over it; the others are a deck each.)
        if c and t.get('bridge') and len(p) > 1:
            if i != '63957416' and inside(p[0], -40):
                (x0, z0), (x1, z1) = p[0], p[-1]
                y = float(at(ground, [x0, x1], [z0, z1]).max())
                bridges.append({'w': round(max(2.4, c[1] + .8), 1), 'y': round(y + .1, 2), 'pts': [round(float(v), 1) for v in (x0, z0, x1, z1)]})
            continue
        if c and len(p) > 1 and any(inside(q, 100) for q in p):
            kind, w, marks, rank = c
            if t.get('highway') == 'secondary':
                w = 6.2
            if t.get('highway') == 'tertiary':
                w, marks = 5.4, 0
            groups.setdefault((kind, w, marks, rank), []).append(p)
    roads = []
    for (kind, w, marks, rank), ls in sorted(groups.items(), key=lambda g: (g[0][3], g[0][1])):
        for p in br.join(ls):
            q = br.smooth(p, 5)
            keep = [i for i, v in enumerate(q) if inside(v, 200)]
            q = q[keep[0]:keep[-1] + 1]
            if len(q) > 1:
                roads.append({'kind': kind, 'w': w, 'marks': marks, 'pts': [round(float(v), 1) for v in q.ravel()]})
    parks = [p for t, p in W.values() if t.get('amenity') == 'parking' and len(p) > 3 and inside(p[0])]
    piers = []
    for t, p in W.values():
        if t.get('man_made') == 'pier' and len(p) > 1 and inside(p[0]):
            piers.append({'w': 1.8, 'closed': p[0] == p[-1], 'pts': [round(float(v), 1) for q in p for v in q]})

    # --- Buildings ---
    areas = [{'tags': dict(t), 'pts': p} for i, (t, p) in W.items() if 'building' in t and len(p) > 3 and i != '426519905']
    raw = bl.buildings_from(areas, np.where(built > 0, built, np.nan), chm, XS, XS)
    buildings = []
    for b in raw:
        c = np.mean(b['pts'], 0)
        if not inside(c, -25):
            continue
        box, fill = oblong(b['pts'])
        sides = sorted([math.dist(box[0], box[1]), math.dist(box[1], box[2])])
        area = sides[0] * sides[1] * fill
        kind = b['kind']
        if area < 80 and b['h'] == 8.5:  # (nothing in the scan, so no height of its own: a hut under the trees)
            b['h'] = 3.2
        if kind in ('kozolec', 'hayrack', 'hay_rack') or 'kozol' in kind:
            h = min(8, max(4.5, b['h']))
            buildings.append({'pts': box, 'h': round(h, 1), 'eave': round(h * .62, 1), 'kind': 'hayrack'})
        elif sides[0] > 1.5 and sides[0] < 19 and fill > .48 and area < 480:  # (L-shaped ones too: a house, not a block of flats)
            h = min(14, max(3.2, b['h']))
            low = area < 45 or h < 4
            buildings.append({'pts': box, 'h': round(h, 1), 'eave': round(max(2.1, h - (.26 if low else .34) * sides[0]), 1), 'kind': 'shed' if low else 'chalet'})
        else:
            buildings.append({'pts': [list(q) for q in b['pts']], 'h': round(max(3., b['h']), 1), 'eave': round(max(3., b['h']), 1), 'kind': 'hotel' if area > 420 else b['kind']})
    kinds = {}
    for b in buildings:
        kinds[b['kind']] = kinds.get(b['kind'], 0) + 1
    print(len(buildings), 'buildings', kinds)

    # --- Trees ---
    pairs = lambda v: list(zip(v[::2], v[1::2]))
    on_roof = layer(1, lambda q, to: [q.polygon(to(b['pts']), fill=1) for b in raw])
    def banks(r):
        """Each piece of a river, bank to bank."""
        d = np.gradient(r[:, :2], axis=0)
        d /= np.hypot(*d.T)[:, None]
        way = np.c_[d[:, 1], -d[:, 0]]
        l, m = r[:, :2] + way * (r[:, 2:3] + .4), r[:, :2] - way * (r[:, 3:4] + .4)
        return [np.array([l[i], l[i + 1], m[i + 1], m[i]]) for i in range(len(r) - 1)]
    wet = layer(1, lambda q, to: [q.polygon(to(shore), fill=1), *[q.polygon(to(p), fill=1) for r in (path, side) for p in banks(np.asarray(r, float))]])
    drawn = layer(1, lambda q, to: [q.line(to(pairs(r['pts'])), fill=1, width=max(1, round(r['w'] + .6)), joint='curve') for r in roads])
    # (Where nothing's to grow, whatever the scan shows: the church and what follows.)
    cleared = layer(1, lambda q, to: [q.rectangle([*to([(-9, -90)])[0], *to([(42, -27)])[0]], fill=1)])
    cleared &= built > 1
    cleared |= layer(1, lambda q, to: [q.rectangle([*to([(-9, -31)])[0], *to([(9, 28)])[0]], fill=1)])  # and what grows on the bridge
    for x0, z0, x1, z1 in STRIPS:
        cleared |= layer(1, lambda q, to: [q.rectangle([*to([(x0, z0)])[0], *to([(x1, z1)])[0]], fill=1)])
    tall = np.where(ndimage.binary_dilation(on_roof | cleared, iterations=2) | wet | (built > 1.5), 0, chm)
    # Which are evergreen: green in April, when the beeches aren't.
    k = 2 * HALF // 10
    red, nir = np.moveaxis(satellite(SPRING, ['B04', 'B08'], HALF, k), 2, 0)
    ndvi = (nir - red) / np.maximum(nir + red, .01)
    closed = ndimage.grey_closing(tall, size=(3, 3))
    soft = ndimage.gaussian_filter(closed, 1.0)
    peaks = (soft == ndimage.maximum_filter(soft, 5)) & (soft > 2.6)
    zz, xx = np.nonzero(peaks)
    ever = ndimage.map_coordinates(ndvi, [(XS[zz] + HALF) / 10 - .5, (XS[xx] + HALF) / 10 - .5], order=1, mode='nearest')
    hts = np.minimum(38, ndimage.maximum_filter(tall, 3)[zz, xx])
    # Pointed tops are conifers' too: how far the crown has dropped 2 m out.
    drop = soft[zz, xx] - ndimage.uniform_filter(soft, 5)[zz, xx]
    forest = ndimage.uniform_filter((tall > 6).astype(np.float32), 21)[zz, xx] > .5
    print('April greenness of the woods', np.percentile(ever[forest], [5, 25, 50, 75, 95]).round(2), 'crown drop', np.percentile(drop[forest], [5, 25, 50, 75, 95]).round(2))
    rng = random.Random(53)
    lo, hi = np.percentile(ever[forest], [30, 92])
    found = []
    for x, z, h, e, dr in zip(XS[xx], XS[zz], hts, ever, drop):
        if not inside((x, z), -15):
            continue
        p = (e - lo) / max(hi - lo, .01) + .45 * (dr / max(1.2, .1 * h) - .6)
        found.append((math.hypot(x, z), float(x), float(z), float(h), rng.random() < min(.97, max(.03, p))))
    found.sort()
    pts = np.array([(t[1], t[2]) for t in found])
    from scipy.spatial import cKDTree
    gap = cKDTree(pts).query(pts, 2)[0][:, 1]
    near_r = 380
    inner = sum(t[0] < near_r for t in found)
    left = max(0, MAX_TREES - inner)
    weight = np.array([(near_r / t[0]) ** 1.5 for t in found[inner:]])
    a, b = 0., 50.
    for _ in range(40):
        m = (a + b) / 2
        a, b = (m, b) if np.minimum(1, m * weight).sum() < left else (a, m)
    keep = list(range(inner)) + [inner + i for i, v in enumerate(weight) if rng.random() < a * v]
    trees, tree_kinds = [], ''
    for i in keep:
        _, x, z, h, con = found[i]
        thin = 1 if i < inner else min(1.35, (1 / min(1, a * weight[i - inner])) ** .22)  # (those left out far off: their neighbours fill in)
        r = (.15 * h if con else min(.3 * h, max(.2 * h, gap[i] * .75))) * thin
        trees += [round(x, 1), round(z, 1), round(h, 1), round(max(1.1, r), 1)]
        tree_kinds += 'c' if con else 'd'
    print(f'{len(found)} trees found, {inner} within {near_r} m, {len(keep)} kept, {tree_kinds.count("c") / len(keep):.0%} evergreen')
    # Bushes: close to where you fly.
    r = 450
    s = slice(SIZE // 2 - r, SIZE // 2 + r)
    block = (on_roof | wet | ndimage.binary_dilation(drawn, iterations=1) | cleared)[s, s]
    bushes = bl.find_bushes(np.where(built > 1, 0, chm)[s, s], XS[s], XS[s], block, 6000)
    ex, ez = side[-1][:2]  # (none in the mouth of the side river)
    bushes = [round(float(v), 1) for q in bushes if np.hypot(q[0] - ex, q[1] - ez) > 9 for v in q]

    # --- Heights ---
    g = np.arange(-HALF, HALF + 1, CELL)
    near = at(ndimage.gaussian_filter(ground, 1.6), *np.meshgrid(g, g))
    X, Z = np.meshgrid(*[np.arange(-FAR, FAR + 1, FAR_CELL)] * 2)
    lon, lat = to_ll.transform(*to_grid(X, Z))
    far = np.full(X.shape, np.nan)
    for deg in sorted({int(v) for v in np.floor([lon.min(), lon.max()])}):
        with rasterio.open(get(COP % (deg, deg), f'cop-{deg}.tif')) as d_:
            a_ = ndimage.gaussian_filter(d_.read(1), .8)
            i, j = (d_.bounds.top - lat) / d_.res[1] - .5, (lon - d_.bounds.left) / d_.res[0] - .5
            m = (lon >= deg) & (lon < deg + 1)
            far[m] = ndimage.map_coordinates(a_, [i[m], j[m]], order=1, mode='nearest')
    far -= origin
    w = np.clip((HALF - np.maximum(np.abs(X), np.abs(Z))) / 400, 0, 1)
    far = far * (1 - w) + at(ndimage.gaussian_filter(ground, 10), X, Z) * w

    # --- Colours ---
    n = 2048
    near_r = satellite(SUMMER, ['B04', 'B03', 'B02'], HALF, 2 * HALF)
    near_rgb = tone(near_r)
    # (Lush meadow is nearly as dark as woods in the picture: the scan knows better.)
    lum = (near_rgb / 255) ** 2.2 @ np.array([.2126, .7152, .0722])
    near_rgb *= np.clip(.125 / np.maximum(lum, .01), 1, 2.1)[..., None] ** (1 / 2.2)
    far_r = satellite(SUMMER, ['B04', 'B03', 'B02'], FAR, n)
    patch = satellite(PATCH, ['B04', 'B03', 'B02'], FAR, n)
    # The west edge is on the next satellite tile.
    west = satellite(WEST, ['B04', 'B03', 'B02'], FAR, n)
    hole = ndimage.binary_dilation(far_r.max(2) < .004, iterations=4) & (west.max(2) > .004)
    far_r[hole] = west[hole]
    # The one small cloud and its shadow (north): from August's.
    gx = (np.arange(n) + .5) * 2 * FAR / n - FAR
    cx, cz = np.meshgrid(gx, gx)
    cloud = (np.hypot(cx - 3400, cz + 7750) < 850)
    m = ndimage.gaussian_filter(cloud.astype(np.float32), 6)[..., None]
    ratio = [np.median(far_r[..., i][~cloud & (np.hypot(cx - 3400, cz + 7750) < 1900)]) / np.median(patch[..., i][~cloud & (np.hypot(cx - 3400, cz + 7750) < 1900)]) for i in range(3)]
    far_r = far_r * (1 - m) + patch * np.array(ratio) * m
    far_rgb = wooded(far_r, tone(far_r))
    # The mountains' gullies and ribs, finer than the terrain drawn: from the
    # height model's own 30 m, hollows dark and ridges light.
    px = 2 * FAR / n
    lon, lat = to_ll.transform(*to_grid(cx, cz))
    fine = np.zeros((n, n))
    for deg in sorted({int(v) for v in np.floor([lon.min(), lon.max()])}):
        with rasterio.open(get(COP % (deg, deg), f'cop-{deg}.tif')) as d_:
            a_ = d_.read(1)
            i, j = (d_.bounds.top - lat) / d_.res[1] - .5, (lon - d_.bounds.left) / d_.res[0] - .5
            m = (lon >= deg) & (lon < deg + 1)
            fine[m] = ndimage.map_coordinates(a_, [i[m], j[m]], order=1, mode='nearest')
    # And which way it leans, for the light: the drawn terrain is too coarse
    # there (src/world/farSlopes.js). A normal's x and z, at 30 m.
    lean = ndimage.gaussian_filter(fine, 1.2)
    sz, sx = np.gradient(lean, px)
    long = np.sqrt(1 + sx * sx + sz * sz)
    slopes = np.stack([-sx / long, -sz / long, np.zeros_like(long)], -1) * 127.5 + 127.5
    slopes = slopes.reshape(n // 2, 2, n // 2, 2, 3).mean((1, 3))
    ribs = sum(k * (ndimage.gaussian_filter(fine, 1) - ndimage.gaussian_filter(fine, s / px)) for s, k in ((60, .035), (160, .014)))
    far_rgb *= (1 + .42 * np.tanh(ribs))[..., None]

    # The scan's brightness at every metre sharpens the 10 m picture: tarmac,
    # gravel, worn paths, hay strips. What stands or is drawn on the ground is
    # painted out from what's beside it; under the trees it's their shade.
    mid = slice(16, 16 + 2 * HALF)
    cut = lambda v: v[mid, mid]
    B = cut(bright)
    empty = np.isnan(B)
    lo, hi = np.nanpercentile(B, [2, 97])
    B = np.clip((np.where(empty, lo, B) - lo) / (hi - lo), 0, 1)
    B = ndimage.median_filter(B, 3)
    blur = lambda v, s: ndimage.gaussian_filter(v, s)
    solid = (~empty).astype(np.float32)
    woods = np.clip(blur((cut(tall) > 3).astype(np.float32), 2.2) * 1.3, 0, 1)
    detail = np.where(empty, 1, np.clip((B + .25) / (blur(B * solid, 7) / np.maximum(blur(solid, 7), .05) + .25), .6, 1.5))
    detail = 1 + (detail - 1) * (1 - woods) * .75
    # (The banks too: the picture's pixels there are half water, pale grey.)
    bank = ndimage.binary_dilation(cut(wet), iterations=9)
    clear = ~(ndimage.binary_dilation(cut(on_roof), iterations=1) | ndimage.binary_dilation(cut(drawn), iterations=1) | bank | (cut(tall) > 2.5))
    # The meadow beside a road or under a roof.
    fill, todo = near_rgb.copy(), ~clear & (woods < .5)
    for s in (4., 10., 25.):
        w = blur(clear.astype(np.float32), s)
        ok = todo & (w > .1)
        for i in range(3):
            fill[..., i][ok] = (blur(near_rgb[..., i] * clear, s) / np.maximum(w, 1e-4))[ok]
        todo &= ~ok
    soft_edge = blur((~clear & (woods < .5)).astype(np.float32), 1.0)[..., None]
    img = (near_rgb * (1 - soft_edge) + fill * soft_edge) * detail[..., None]
    img[cut(wet)] = (70, 84, 74)
    # Car parks: gravel and tarmac, with their brightness from the scan.
    lots = layer(1, lambda q, to: [q.polygon(to(p), fill=1) for p in parks])
    lot = blur(cut(lots).astype(np.float32), .8)[..., None]
    img = img * (1 - lot) + (np.array([128, 124, 114]) * (.8 + .4 * B[..., None])) * lot
    dark = np.array([40., 44., 27.]) * (.85 + .3 * np.random.default_rng(1).random(B.shape)[..., None])
    img = img * (1 - woods[..., None] * .82) + (dark * .5 + img * .2) * woods[..., None] * .82 * 1.35
    near_img = Image.fromarray(np.uint8(np.clip(img, 0, 255))).resize((n, n), Image.LANCZOS)
    near_img.save(os.path.join(cache, 'ground-preview.png'))
    Image.fromarray(np.uint8(far_rgb)).save(os.path.join(cache, 'far-preview.png'))

    lon0, lat0 = to_ll.transform(E0, N0)
    lon1, lat1 = to_ll.transform(*to_grid(0, -1000))
    bearing = math.degrees(math.atan2((lon1 - lon0) * math.cos(math.radians(lat0)), lat1 - lat0))
    site = dict(
        id='bohinj', name='Lake Bohinj', size=2 * HALF,
        credits='Heights, trees and roofs: laser scan of Slovenia, © Slovenian Environment Agency (ARSO), Ministry of the Environment. '
                'Mountains beyond: Copernicus DEM GLO-30, © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA. '
                'Ground colours: contains modified Copernicus Sentinel data 2025. '
                'Lake, rivers, roads and buildings © OpenStreetMap contributors (ODbL, openstreetmap.org/copyright).',
        origin=dict(lat=round(lat0, 7), lon=round(lon0, 7), height=origin, trueNorth=round(-bearing, 2), geoid=46.5),
        terrain=heights(near, CELL, -HALF, 'cm', 40), far=heights(far, FAR_CELL, -FAR, 'dm', 10),
        ground=dict(size=2 * HALF, x0=-HALF, z0=-HALF, jpg=jpg(near_img, 82)), farGround=dict(size=2 * FAR, x0=-FAR, z0=-FAR, jpg=jpg(far_rgb, 80)),
        farSlopes=dict(size=2 * FAR, x0=-FAR, z0=-FAR, jpg=jpg(slopes, 82, subsampling=0)),
        trees=trees, treeKinds=tree_kinds, bushes=bushes, buildings=buildings, roads=roads, piers=piers, bridges=bridges,
        shore=[round(float(v), 1) for q in shore[:-1] for v in q],
        # (From under the middle of the bridge, which hides where the lake's banks and
        # water become the river's.)
        river={'path': [[0.0, -1.3, 17.7, 20.2, -5.0, 0.0]] + stations(path), 'side': stations(side)})
    site['terrain']['perMetre'] = 40
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'src', 'locations', 'bohinj.json')
    with open(out, 'w') as f:
        f.write(json.dumps(site, separators=(',', ':'), ensure_ascii=False) + '\n')
    print(f'heights {near.min():.0f}..{near.max():.0f}, far {far.min():.0f}..{far.max():.0f}; {len(roads)} roads, {len(piers)} piers, {len(parks)} car parks, {len(bushes) // 3} bushes; '
          f'north {bearing:.2f}; {os.path.getsize(out) / 1e6:.1f} MB', {k: len(json.dumps(v)) // 1000 for k, v in site.items() if len(json.dumps(v)) > 50000})


if __name__ == '__main__':
    main()
