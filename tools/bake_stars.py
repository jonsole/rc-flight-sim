#!/usr/bin/env python3
"""The night sky (src/world/nightSky.js): every star the eye can see, the Milky
Way's glow behind them, and the Moon's face (src/world/moon.js).

    python3 tools/bake_stars.py <folder>

The folder holds three downloads:
- ybsc5.gz, the Yale Bright Star Catalogue, 5th edition (Hoffleit & Warren
  1991, public domain): http://tdc-www.harvard.edu/catalogs/ybsc5.gz
- milkyway_2020_4k.exr, from NASA's Deep Star Maps 2020 (NASA/Goddard
  Scientific Visualization Studio; Gaia DR2: ESA/Gaia/DPAC):
  https://svs.gsfc.nasa.gov/4851
- lroc_color_poles_1k.jpg, from NASA's CGI Moon Kit (NASA/Goddard Scientific
  Visualization Studio; Lunar Reconnaissance Orbiter): https://svs.gsfc.nasa.gov/4720

Writes src/world/stars.json: stars brightest first, 6 bytes each: right
ascension and declination (J2000, moved on to 2027 by each star's own motion;
16 bits), magnitude ((byte / 30) - 1.6) and colour (B-V = byte / 100 - 0.4).
And src/world/milkyWay.jpg: right ascension 0 in the middle, growing to the
left, as the square root of the brightness. And src/world/moonFace.jpg: the side
that faces us, longitude 90 W to 90 E. Needs numpy, Pillow and OpenEXR.
"""
import base64
import gzip
import json
import math
import struct
import sys
from pathlib import Path

import numpy as np
import OpenEXR
from PIL import Image, ImageFilter

EPOCH = 2027
src = Path(sys.argv[1])
out = Path(__file__).resolve().parent.parent / 'src' / 'world'

stars = []
for line in gzip.open(src / 'ybsc5.gz', 'rt', encoding='latin-1'):
    line = line.rstrip('\n').ljust(200)
    if not line[75:90].strip() or not line[102:107].strip():
        continue  # (a nova or a galaxy, catalogued by mistake)
    ra = 15 * (int(line[75:77]) + int(line[77:79]) / 60 + float(line[79:83]) / 3600)
    dec = int(line[84:86]) + int(line[86:88]) / 60 + int(line[88:90]) / 3600
    dec = -dec if line[83] == '-' else dec
    years = EPOCH - 2000
    move = lambda a, b: float(line[a:b].strip() or 0) * years / 3600
    ra += move(148, 154) / math.cos(math.radians(dec))
    dec += move(154, 160)
    mag = float(line[102:107])
    bv = float(line[109:114].strip() or 0.4)
    if mag <= 6.5:
        stars.append((mag, ra % 360, dec, bv))
stars.sort()
data = b''.join(struct.pack('<HhBB', round(ra / 360 * 65536) % 65536, round(dec / 90 * 32767),
                            max(0, min(255, round((mag + 1.6) * 30))), max(0, min(255, round((bv + 0.4) * 100))))
                for mag, ra, dec, bv in stars)
(out / 'stars.json').write_text(json.dumps({
    'source': 'Yale Bright Star Catalogue, 5th edition (tools/bake_stars.py)',
    'epoch': EPOCH, 'count': len(stars), 'data': base64.b64encode(data).decode()}) + '\n')

glow = OpenEXR.File(str(src / 'milkyway_2020_4k.exr')).channels()['RGB'].pixels.astype(np.float32).mean(axis=2)
h, w = glow.shape
glow = glow.reshape(h // 4, 4, w // 4, 4).mean(axis=(1, 3))  # 1024 x 512
level = np.sqrt(np.clip(glow / np.percentile(glow, 99.7), 0, 1))
im = Image.fromarray((255 * level).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.7))
im.save(out / 'milkyWay.jpg', quality=72, optimize=True)
moon = Image.open(src / 'lroc_color_poles_1k.jpg')
w, h = moon.size
face = moon.crop((w // 4, 0, 3 * w // 4, h)).resize((384, 384), Image.LANCZOS)
face.save(out / 'moonFace.jpg', quality=78, optimize=True)
print(len(stars), 'stars,', (out / 'stars.json').stat().st_size, 'bytes; Milky Way', (out / 'milkyWay.jpg').stat().st_size, 'bytes; Moon', (out / 'moonFace.jpg').stat().st_size, 'bytes')
