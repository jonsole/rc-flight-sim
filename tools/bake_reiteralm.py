"""Bake the Reiteralm ski area round the Silver Jet's top station.

  python3 tools/bake_reiteralm.py /tmp/reiteralm-data

Needs numpy scipy pillow pyproj tifffile imagecodecs. Uses the same sources
and helpers as the Glocknerhof (tools/bev.py): BEV 1 m laser-scan heights
(ground and surface: the pistes' real shapes, every tree and building at its
measured height) and basemap.at orthophotos; plus OpenStreetMap (pistes,
lifts and their towers, buildings) and Mapzen terrain tiles for the mountains
beyond the BEV file's 50 km square.
"""
import base64
from concurrent.futures import ThreadPoolExecutor
import io
import json
import math
import os
import random
import sys
import xml.etree.ElementTree as ET

import numpy as np
from PIL import Image, ImageDraw
from pyproj import Transformer
from scipy import ndimage

sys.path.insert(0, os.path.dirname(__file__))
import bake_location as bl
import bev

# The start of the strip: on the meadow below the station, 24 m down from it.
lat, lon = 47.3731495, 13.5924896
HALF = 1600  # m: laser-scan heights, photo and trees out to here
CELL = 8
FAR, FAR_CELL = 15360, 64
MAX_TREES = 15000
cache = sys.argv[1]
os.makedirs(cache, exist_ok=True)

aeqd = f'+proj=aeqd +lat_0={lat} +lon_0={lon} +x_0=0 +y_0=0 +ellps=GRS80 +units=m +no_defs'
to_laea = Transformer.from_crs(aeqd, 3035, always_xy=True)
to_ll = Transformer.from_crs(aeqd, 4326, always_xy=True)
from_ll = Transformer.from_crs(4326, aeqd, always_xy=True)


def b64jpg(img, q, **kw):
    buf = io.BytesIO()
    img.save(buf, 'JPEG', quality=q, optimize=True, **kw)
    return base64.b64encode(buf.getvalue()).decode()


# --- Heights ----------------------------------------------------------------
# Pixel centres at whole metres + 0.5, x east, z south.
def lidar(kind):
    out = os.path.join(cache, f'{kind}.npy')
    if not os.path.exists(out):
        e0, n0 = to_laea.transform(0, 0)
        r = bev.BevRaster(kind, int(e0 // 50000 * 50000), int(n0 // 50000 * 50000), cache)
        c, _, _ = bev.grid(HALF + 16, 1)
        X, Z = np.meshgrid(c, c)
        e, n = to_laea.transform(X.ravel(), (-Z).ravel())
        np.save(out, r.sample(0, np.asarray(e), np.asarray(n)).reshape(X.shape).astype(np.float32))
    return np.load(out)


with ThreadPoolExecutor(2) as ex:
    dtm, dsm = ex.map(lidar, ['DTM', 'DSM'])
SIZE = len(dtm)


def at(raster, x, z):
    """A 1 m raster (bilinear) at local metres."""
    x, z = np.asarray(x, float), np.asarray(z, float)
    return ndimage.map_coordinates(raster, [z + SIZE / 2 - .5, x + SIZE / 2 - .5], order=1, mode='nearest')


origin = round(float(at(dtm, [0], [-12])[0]) + .5, 2)
ground = dtm - origin
chm = np.maximum(0, dsm - dtm)


def terrarium(z):
    s = 2 ** (z + 8)
    step = 40075016.69 * math.cos(math.radians(lat)) / s
    u = (lon + 180) / 360 * s
    v = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * s
    r = (FAR + 200) / step
    i0, i1, j0, j1 = (int(q // 256) for q in (u - r, u + r, v - r, v + r))

    def tile(q):
        i, j = q
        path = bl.fetch(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{i}/{j}.png',
                        os.path.join(cache, f'dem{z}-{i}-{j}.png'))
        rgb = np.array(Image.open(path).convert('RGB'), dtype=float)
        return 256 * rgb[..., 0] + rgb[..., 1] + rgb[..., 2] / 256 - 32768

    with ThreadPoolExecutor(8) as ex:
        tiles = list(ex.map(tile, [(i, j) for j in range(j0, j1 + 1) for i in range(i0, i1 + 1)]))
    w = i1 - i0 + 1
    data = np.block([tiles[k:k + w] for k in range(0, len(tiles), w)])
    return lambda x, zz: ndimage.map_coordinates(data, [v - j0 * 256 - .5 + zz / step, u - i0 * 256 - .5 + x / step], order=1, mode='nearest')


soft = ndimage.gaussian_filter(ground, 2.2)
near = at(soft, *np.meshgrid(*[np.arange(-HALF, HALF + 1, CELL)] * 2))
X, Z = np.meshgrid(*[np.arange(-FAR, FAR + 1, FAR_CELL)] * 2)
far = terrarium(12)(X, Z) - origin
# The laser scan where there is one, easing into the coarser map outside it.
inside = np.maximum(np.abs(X), np.abs(Z))
w = np.clip((HALF - inside) / 400, 0, 1)
far = far * (1 - w) + at(ndimage.gaussian_filter(ground, 14), X, Z) * w

# --- OpenStreetMap ------------------------------------------------------------
lo = to_ll.transform(-HALF - 900, -HALF - 300)
hi = to_ll.transform(HALF + 300, HALF + 900)
osm_file = bl.fetch(f'https://api.openstreetmap.org/api/0.6/map?bbox={lo[0]:.5f},{lo[1]:.5f},{hi[0]:.5f},{hi[1]:.5f}',
                    os.path.join(cache, 'osm.xml'), lambda d: b'<osm' in d[:400])
osm = ET.parse(osm_file)
nodes, tags = {}, {}
for n in osm.findall('node'):
    x, y = from_ll.transform(float(n.get('lon')), float(n.get('lat')))
    nodes[n.get('id')] = (round(x, 1), round(-y, 1))
    tags[n.get('id')] = {a.get('k'): a.get('v') for a in n.findall('tag')}

SKIP_LIFTS = {'Reiteralm I', 'Kinderland-Lift'}
pistes, lifts = [], []
for way in osm.findall('way'):
    t = {a.get('k'): a.get('v') for a in way.findall('tag')}
    ids = [a.get('ref') for a in way.findall('nd')]
    path = [nodes[i] for i in ids]
    name = t.get('name', '')
    if t.get('aerialway') in ('gondola', 'chair_lift', 't-bar', 'platter') and name not in SKIP_LIFTS:
        if min(max(abs(x), abs(z)) for x, z in path) > HALF - 100:
            continue
        # From the bottom station to the top one, with its real towers
        # (what is mapped beyond the stations is the drive's own frame).
        kinds = [tags[i].get('aerialway') for i in ids]
        ends = [k for k, v in enumerate(kinds) if v == 'station']
        a, b = (ends[0], ends[-1]) if len(ends) > 1 else (0, len(path) - 1)
        stops = [path[a]] + [path[k] for k in range(a + 1, b) if kinds[k] == 'pylon'] + [path[b]]
        lifts.append(dict(name=name, kind=t['aerialway'], seats=int(t.get('aerialway:occupancy', 2)),
                          bubble=t.get('aerialway:bubble') == 'yes', path=stops))
    if t.get('piste:type') == 'downhill' and len(path) > 1 and path[0] != path[-1]:
        if min(max(abs(x), abs(z)) for x, z in path) < HALF:
            pistes.append(dict(path=path, name=name, ref=t.get('ref', ''), level=t.get('piste:difficulty', 'easy'),
                               track='Skiweg' in name or not name))


def smooth_path(path, step=10):
    """Resampled every `step` m and rounded off: a run's middle, not a polygon."""
    p = np.array(path, float)
    s = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
    n = max(2, int(round(s[-1] / step)) + 1)
    q = np.stack([np.interp(np.linspace(0, s[-1], n), s, p[:, k]) for k in (0, 1)], 1)
    r = np.stack([ndimage.gaussian_filter1d(q[:, k], 2, mode='nearest') for k in (0, 1)], 1)
    r[0], r[-1] = q[0], q[-1]
    return r


# Each run as wide as the clearing it's in: how far it is to the trees either
# side, from the laser scan. Ski ways are a track of their own width.
tall = ndimage.uniform_filter((chm > 3).astype(np.float32), 3) > .3
for r in pistes:
    q = smooth_path(r['path'])
    start, end = at(ground, q[[0, -1], 0], q[[0, -1], 1])
    if start < end:
        q = q[::-1]
    d = np.gradient(q, axis=0)
    d /= np.maximum(1e-6, np.hypot(*d.T))[:, None]
    lim = 5 if r['track'] else 27
    out = []
    for (x, z), (dx, dz) in zip(q, d):
        reach = []
        for side in (-1, 1):
            t = np.arange(3, lim + 1)
            hit = at(tall.astype(np.float32), x - side * dz * t, z + side * dx * t) > .5
            reach.append(t[hit.argmax()] if hit.any() else lim)
        out.append(min(reach) - (0 if r['track'] else 1))
    half = ndimage.gaussian_filter1d(ndimage.minimum_filter1d(np.array(out, float), 3), 2, mode='nearest')
    r['path'] = [[round(float(x), 1), round(float(z), 1), round(float(max(3, h)), 1)] for (x, z), h in zip(q, half)]
    del r['track']

# --- Buildings: footprints from the map, heights from the laser scan --------------
xs = np.arange(SIZE) - SIZE / 2 + .5


def to_local(lo_, la_):
    x, y = from_ll.transform(lo_, la_)
    return (x, -y)


areas, _ = bl.load_osm(osm_file, to_local)
raw = bl.buildings_from(areas, chm, chm, xs, xs)
stations = []
for way in osm.findall('way'):
    t = {a.get('k'): a.get('v') for a in way.findall('tag')}
    if t.get('building') and (t.get('aerialway') == 'station' or t.get('building') in ('garage', 'garages', 'industrial')):
        p = np.array([nodes[a.get('ref')] for a in way.findall('nd')])
        stations.append(p.mean(0))


def oblong(pts):
    """The smallest rectangle round a footprint: a chalet's one big roof."""
    p = np.array(pts)
    best = None
    for (ax, az), (bx, bz) in zip(p, np.roll(p, -1, 0)):
        a = math.atan2(bz - az, bx - ax)
        c, s = math.cos(a), math.sin(a)
        q = p @ np.array([[c, -s], [s, c]])
        lo_, hi_ = q.min(0), q.max(0)
        area = np.prod(hi_ - lo_)
        if best is None or area < best[0]:
            box = np.array([lo_, [hi_[0], lo_[1]], hi_, [lo_[0], hi_[1]]]) @ np.array([[c, s], [-s, c]])
            best = (area, box)
    return [[round(float(v), 1) for v in q] for q in best[1]]


buildings = []
for b in raw:
    c = np.mean(b['pts'], 0)
    if max(abs(c)) > HALF - 30:
        continue
    station = any(np.hypot(*(c - s)) < 9 for s in stations)
    pts = oblong(b['pts'])
    sides = [math.dist(pts[0], pts[1]), math.dist(pts[1], pts[2])]
    h = min(15, max(3.5, b['h']))
    buildings.append(dict(pts=pts, h=round(h, 1), eave=round(max(2.4, h - .22 * min(sides)), 1),
                          kind='station' if station else 'chalet'))

# --- Trees: every top the laser scan shows ------------------------------------------
on_building = Image.new('L', (SIZE, SIZE))
draw = ImageDraw.Draw(on_building)
for b in raw:
    draw.polygon([(x + SIZE / 2, z + SIZE / 2) for x, z in b['pts']], fill=1)
off = ndimage.binary_dilation(np.asarray(on_building, bool), iterations=3)
wires = Image.new('L', (SIZE, SIZE))
draw = ImageDraw.Draw(wires)
for lift in lifts:
    draw.line([(x + SIZE / 2, z + SIZE / 2) for x, z in lift['path']], 1, 9)
canopy = np.where(off | np.asarray(wires, bool), 0, chm)
top = ndimage.gaussian_filter(canopy, .8)
peaks = (top == ndimage.maximum_filter(top, 5)) & (top > 3)
zz, xx = np.nonzero(peaks)
rng = random.Random(53)
found = []
for i, j in zip(zz, xx):
    x, z = xs[j], xs[i]
    d = math.hypot(x, z)
    if max(abs(x), abs(z)) > HALF - 20:
        continue
    found.append((d, x, z, float(min(38, canopy[max(0, i - 1):i + 2, max(0, j - 1):j + 2].max()))))
found.sort()
# All of them round the field, thinner with distance.
near_r = 420
inner = [t for t in found if t[0] < near_r]
outer = [t for t in found if t[0] >= near_r]
left = max(0, MAX_TREES - len(inner))
weight = np.array([(near_r / t[0]) ** 1.5 for t in outer])
lo_k, hi_k = 0., 50.
for _ in range(40):
    k = (lo_k + hi_k) / 2
    lo_k, hi_k = (k, hi_k) if np.minimum(1, k * weight).sum() < left else (lo_k, k)
keep = inner + [t for t, v in zip(outer, weight) if rng.random() < k * v]
trees = [round(float(v), 1) for _, x, z, h in keep for v in (x, z, h, max(1.2, .15 * h))]
print(f'{len(found)} trees found, {len(inner)} within {near_r} m, {len(keep)} kept')

# --- Colours ------------------------------------------------------------------------
def photo(half, px, z):
    done = os.path.join(cache, f'photo-{half}-{px}-{z}.png')
    if os.path.exists(done):  # (painting out the year stamps takes minutes)
        return Image.open(done).convert('RGB')
    # (Fetch the tiles several at once into the cache bev.ortho_map reads.)
    n = 2 ** z
    pts = [to_ll.transform(sx * half, sy * half) for sx in (-1, 1) for sy in (-1, 1)]
    tx = [(p[0] + 180) / 360 * n for p in pts]
    ty = [(1 - math.asinh(math.tan(math.radians(p[1]))) / math.pi) / 2 * n for p in pts]
    os.makedirs(os.path.join(cache, f'ortho{z}'), exist_ok=True)
    jobs = [(i, j) for i in range(int(min(tx)), int(max(tx)) + 1) for j in range(int(min(ty)), int(max(ty)) + 1)]
    with ThreadPoolExecutor(8) as ex:
        list(ex.map(lambda q: bl.fetch(bev.ORTHO.format(z=z, x=q[0], y=q[1]),
                                       os.path.join(cache, f'ortho{z}', f'{q[0]}_{q[1]}.jpg'), lambda d: d[:2] == b'\xff\xd8'), jobs))
    img = bev.ortho_map(lat, lon, to_ll, half, px, cache, z=z)
    img.save(done)
    return img


near_img = photo(HALF, 2560, 17)
near_img.save(os.path.join(cache, 'ground-preview.jpg'))
far_img = photo(FAR, 2048, 13)

# The ground's fine shape, for the light on it: which way it faces (red east,
# green south) from the 1 m heights, and blue, how closed the forest over it is.
px = 2048
c = (np.arange(px) + .5) * 2 * HALF / px - HALF
gz, gx = np.gradient(ndimage.gaussian_filter(ground, .9))
GX, GZ = np.meshgrid(c, c)
sx, sz = at(gx, GX, GZ), at(gz, GX, GZ)
ny = 1 / np.sqrt(1 + sx * sx + sz * sz)
woods = np.clip(at(ndimage.gaussian_filter((canopy > 3).astype(np.float32), 2.5), GX, GZ) * 1.25, 0, 1)
relief = np.stack([.5 - .5 * sx * ny, .5 - .5 * sz * ny, woods], 2)
relief = Image.fromarray(np.uint8(np.clip(relief * 255 + .5, 0, 255)))


def heights(h, cell, x0, unit, factor):
    v = np.rint(h * factor)
    if np.abs(v).max() > 32767:
        raise SystemExit(f'{unit}: too high for 16 bits')
    return {'cell': cell, 'n': len(h), 'x0': x0, 'z0': x0, unit: bl.b64(v.astype('<i2'))}


site = dict(
    id='reiteralm', name='Reiteralm', size=2 * HALF,
    credits='Heights: ALS DTM and DSM © BEV (Bundesamt für Eich- und Vermessungswesen), CC BY 4.0; mountains beyond adapted from Mapzen Terrain Tiles (AWS Open Data, mapzen.com/documentation/terrain-tiles/attribution/). '
            'Orthophoto: basemap.at, CC BY 4.0. Pistes, lifts and buildings © OpenStreetMap contributors (ODbL, openstreetmap.org/copyright).',
    origin=dict(lat=lat, lon=lon, height=origin, trueNorth=0, geoid=48),
    terrain=heights(near, CELL, -HALF, 'cm', 40),
    far=heights(far, FAR_CELL, -FAR, 'dm', 10),
    ground=dict(size=2 * HALF, x0=-HALF, z0=-HALF, jpg=b64jpg(near_img, 80)),
    farGround=dict(size=2 * FAR, x0=-FAR, z0=-FAR, jpg=b64jpg(far_img, 76)),
    relief=dict(size=2 * HALF, x0=-HALF, z0=-HALF, jpg=b64jpg(relief, 86, subsampling=0)),
    trees=trees, treeKinds='c' * len(keep), bushes=[], buildings=buildings,
    ski=dict(lifts=lifts, pistes=pistes))
# (Heights down to -580 m need more than ±327.67 m of whole centimetres.)
site['terrain']['perMetre'] = 40
out = os.path.join(os.path.dirname(__file__), '..', 'src', 'locations', 'reiteralm.json')
with open(out, 'w') as f:
    f.write(json.dumps(site, separators=(',', ':'), ensure_ascii=False) + '\n')
print(f'origin {origin} m; heights {near.min():.0f}..{near.max():.0f}; {len(buildings)} buildings, {len(lifts)} lifts, {len(pistes)} pistes; {os.path.getsize(out) / 1e6:.1f} MB')
for lift in lifts:
    print(' ', lift['name'], lift['kind'], lift['seats'], len(lift['path']), lift['path'][0], lift['path'][-1])
