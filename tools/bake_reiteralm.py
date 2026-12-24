"""Bake the Gasselhöhe ski area. Run from repo root with a cache directory."""
import base64
import io
import json
import math
from pathlib import Path
import random
import sys
import urllib.request
import xml.etree.ElementTree as ET

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import map_coordinates

lat, lon = 47.36073, 13.59134
cache = Path(sys.argv[1])
cache.mkdir(parents=True, exist_ok=True)


def fetch(name, url):
    path = cache / name
    if not path.exists():
        urllib.request.urlretrieve(url, path)
    return path


def dem(zoom):
    # Decode the Mapzen Terrarium tiles, then sample in local metres.
    u = (lon + 180) / 360 * 2**zoom
    v = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * 2**zoom
    step = 40075016.69 * math.cos(math.radians(lat)) / 2**(zoom + 8)

    def tile(i, j):
        path = fetch(f'{zoom}-{i}-{j}.png',
                     f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{zoom}/{i}/{j}.png')
        rgb = np.array(Image.open(path), dtype=float)
        return 256 * rgb[:, :, 0] + rgb[:, :, 1] + rgb[:, :, 2] / 256 - 32768

    data = np.block([[tile(i, j) for i in range(int(u)-1, int(u)+2)]
                     for j in range(int(v)-1, int(v)+2)])
    return lambda x, z: map_coordinates(data, [(v-int(v)+1)*256-.5+z/step,
                                               (u-int(u)+1)*256-.5+x/step], order=1, mode='nearest')


def encode(data):
    return base64.b64encode(data).decode('ascii')


def heights(h, cell, unit, factor):
    half = cell * (len(h) - 1) // 2
    values = np.rint((h - origin) * factor)
    assert np.abs(values).max() < 32768
    return dict(cell=cell, n=len(h), x0=-half, z0=-half, **{unit: encode(values.astype('<i2'))})


fine = dem(13)
origin = round(float(fine(np.zeros(1), np.zeros(1))[0]), 2)
near = fine(*np.meshgrid(*[np.arange(-400, 401, 10)]*2))
x, z = np.meshgrid(*[np.arange(-15360, 15361, 64)]*2)
blend = np.clip((np.hypot(x, z) - 2000) / 1200, 0, 1)
far = fine(x, z) * (1-blend) + dem(11)(x, z) * blend

osm = ET.parse(fetch('map.in', 'https://api.openstreetmap.org/api/0.6/map?bbox=13.565,47.335,13.62,47.38'))
nodes = {n.get('id'): (round((float(n.get('lon'))-lon)*75400, 1),
                       round((lat-float(n.get('lat')))*111200, 1)) for n in osm.findall('node')}
buildings, pistes, lifts = [], [], []
woods = Image.new('L', (2000, 2000))
draw = ImageDraw.Draw(woods)
for way in osm.findall('way'):
    t = {a.get('k'): a.get('v') for a in way.findall('tag')}
    path = [nodes[a.get('ref')] for a in way.findall('nd')]
    if min(math.hypot(*point) for point in path) > 1350:
        continue
    name = t.get('name', '')
    if t.get('landuse') == 'forest' or t.get('natural') == 'wood':
        draw.polygon([(1000+a, 1000+b) for a, b in path], fill=1)
    if t.get('building') and len(path) >= 4 and path[0] == path[-1]:
        h = 7 if t.get('amenity') == 'restaurant' else 5
        buildings.append(dict(pts=path[:-1], h=h+2, eave=h, kind='house'))
    if t.get('piste:type') == 'downhill' and name:
        pistes.append(dict(path=path, width=58 if t.get('ref') == '1' else 16 if 'Skiweg' in name else 38))
        if name == 'Gasselhöhe-Piste, Weltcupstrecke':
            course = path
    if name in ['Gasselhöhe II', "Sepp'n Jet Reiteralm II", 'Preunegg Jet', 'Muldenlift I', 'Muldenlift II']:
        lifts.append(dict(path=path, kind=t['aerialway'], name=name))

# Stands are synthetic. Keep lift corridors, runs and chalet clearings open.
for route in lifts + pistes:
    draw.line([(1000+a, 1000+b) for a, b in route['path']], 0, route.get('width', 14)+10, joint='curve')
for b in buildings:
    for a, c in b['pts']:
        draw.ellipse((990+a, 990+c, 1010+a, 1010+c), fill=0)
rng = random.Random(53)
trees = []
for i in range(0, 1990, 10):
    for j in range(0, 1990, 10):
        a, b = i + rng.randint(1, 9), j + rng.randint(1, 9)
        if woods.getpixel((a, b)) and rng.random() < .64:
            h = rng.randint(7, 20)
            trees.extend([a-1000, b-1000, h, round(.17*h, 1)])


def colours(h, size, forest=0):
    # Elevation, rock faces and woodland provide the summer ground colours.
    slope = np.hypot(*np.gradient(h, size / len(h)))
    meadow = np.array([135, 151, 82])
    rock = np.clip((h-1900)/400 + slope*.43, 0, 1)[:, :, None]
    color = meadow*(1-rock) + np.array([126, 119, 111])*rock
    color *= 1 - .45*np.asarray(forest)[..., None]
    buf = io.BytesIO()
    Image.fromarray(color.astype('uint8')).save(buf, 'JPEG', quality=85)
    return dict(size=size, x0=-size//2, z0=-size//2, jpg=encode(buf.getvalue()))


def valley():
    # Sample aerial colours at terrain scale, including the forests and
    # patches of agriculture below the winter snow line.
    tiles = np.empty((1280, 1280, 3), dtype=np.uint8)
    for i in range(5):
        for j in range(5):
            path = fetch(f'{2200+i}-{1432+j}.jpeg',
                         f'https://mapsneu.wien.gv.at/basemap/bmaporthofoto30cm/normal/google3857/12/{1432+j}/{2200+i}.jpeg')
            tiles[j*256:j*256+256, i*256:i*256+256] = np.asarray(Image.open(path).convert('RGB'))
    u = ((lon + 180)/360*4096-2200)*256
    v = ((1-math.asinh(math.tan(math.radians(lat)))/math.pi)*2048-1432)*256
    half = 15360 / (40075016.69 * math.cos(math.radians(lat)) / 2**20)
    photo = Image.fromarray(tiles).crop((round(u-half), round(v-half), round(u+half), round(v+half)))
    buf = io.BytesIO()
    photo.save(buf, 'JPEG', quality=72)
    return dict(size=30720, x0=-15360, z0=-15360, jpg=encode(buf.getvalue()))


site = dict(id='reiteralm', name='Reiteralm', size=2000,
            credits='Aerial colours © basemap.at (CC BY 4.0). Terrain adapted from Mapzen Terrain Tiles (AWS Open Data, mapzen.com/documentation/terrain-tiles/attribution/). Ski routes, lifts, woods and buildings © OpenStreetMap contributors (ODbL, openstreetmap.org/copyright). Tree placement, colours and structures estimated.',
            origin=dict(lat=lat, lon=lon, height=origin, trueNorth=0, geoid=48),
            terrain=heights(near, 10, 'cm', 100), far=heights(far, 64, 'dm', 10),
            ground=colours(fine(*np.meshgrid(*[np.arange(-1000, 1000, 4)]*2)), 2000, woods.resize((500, 500))),
            farGround=valley(),
            trees=trees, treeKinds='c'*(len(trees)//4), bushes=[], buildings=buildings,
            ski=dict(lifts=lifts, pistes=pistes, course=course))
Path('src/locations/reiteralm.json').write_text(json.dumps(site, separators=(',', ':'))+'\n')
print(origin, len(trees)//4, len(buildings), len(lifts), len(pistes))
