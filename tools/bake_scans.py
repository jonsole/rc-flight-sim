#!/usr/bin/env python3
"""Bake the close-up detail of walls, roofs, roads and bark (src/world/scans/)
from Poly Haven's scans (https://polyhaven.com, CC0).

Each becomes one small picture, twice as wide as it is high: on the left the
colours, on the right the heights. The colours are relative to the scan's
average (half brightness = the average), with the broad light and dark patches
taken out. So the game's own tints still say what colour a wall is, a wall far
away looks as it did, and nothing stands out where the picture repeats.

    python3 tools/bake_scans.py <folder for the downloads> [names, if not all]

Needs numpy, scipy and Pillow.
"""
import json
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

# name: (Poly Haven's id, how broad a patch is kept, as a part of the picture,
#        how much of its variety of colour, the picture's quality)
SCANS = {
    'brick': ('red_brick', 0.08, 1, 62),
    'tile': ('roof_tiles_14', 0.12, 0.35, 60),
    'metal': ('box_profile_metal_sheet', 0.12, 0.5, 62),
    'plaster': ('painted_plaster_wall', 0.12, 0.6, 45),
    'asphalt': ('clean_asphalt', 0.05, 0.3, 40),
    'gravel': ('gravel_floor_02', 0.06, 0.8, 45),
    'bark': ('bark_brown_02', 0.12, 0.25, 50),
    'planks': ('wood_planks_grey', 0.2, 0.35, 60),
    # Alpine ground: turf underfoot, a mountainside from the air, a stony track.
    'sward': ('leafy_grass', 0.1, 0.8, 11),
    'meadow': ('aerial_grass_rock', 0.2, 0.9, 12),
    'trail': ('rocky_trail', 0.12, 0.7, 13),
    'limestone': ('stone_wall_04', 0.15, 0.6, 65),
    'slates': ('roof_slates_02', 0.15, 0.6, 62),
    'rock': ('marble_rock_01', 0.13, 0.6, 50),  # a boulder's face
    'pebbles': ('dry_river_pebbles', 0.13, 0.45, 48),
}
SIZE = 512
OUT = Path(__file__).resolve().parent.parent / 'src/world/scans'


def get(url, path):
    if not path.exists():
        subprocess.run(['curl', '-sf', '--retry', '3', '-m', '60', '-A', 'texture-baker', '-o', path, url], check=True)
    return path


def fetch(scan, folder):
    files = json.loads(get(f'https://api.polyhaven.com/files/{scan}', folder / f'{scan}.json').read_text())
    pick = lambda *names: next(files[n]['1k'] for n in names if n in files)
    colour = pick('Diffuse', 'diff', 'Color')
    height = pick('Displacement', 'disp')
    return [get(m['jpg']['url'], folder / f'{scan}-{k}.jpg') for k, m in (('colour', colour), ('height', height))]


def bake(name, folder):
    scan, broad, chroma, quality = SCANS[name]
    size = 1024 if name in ('limestone','slates') else SIZE
    colour, height = fetch(scan, folder)
    c = np.asarray(Image.open(colour).convert('RGB').resize((size, size), Image.LANCZOS), float) / 255
    c = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    mean = c.mean((0, 1))
    smooth = lambda a: gaussian_filter(a, broad * size, mode='wrap')
    c /= np.stack([smooth(c[..., k]) for k in range(3)], -1)
    c /= c.mean((0, 1))
    grey = (c * mean).sum(-1, keepdims=True) / mean.sum()
    c = grey + (c - grey) * chroma
    h = np.asarray(Image.open(height).convert('F').resize((size, size), Image.LANCZOS), float)
    h -= smooth(h)
    lo, hi = np.percentile(h, [0.5, 99.5])
    h = np.clip((h - lo) / (hi - lo), 0, 1)
    pair = np.concatenate([np.clip(c / 2, 0, 1), np.repeat(h[..., None], 3, 2)], 1)
    target = OUT.parent / 'bohinjScans' if name in ('pebbles','slates','limestone') else OUT
    target.mkdir(exist_ok=True)
    path = target / f'{name}.webp'
    Image.fromarray((pair * 255 + 0.5).astype(np.uint8)).save(path, quality=quality, method=6)
    return f'{name}: {path.stat().st_size // 1024} KB, average (linear) {mean.round(3)}'


if __name__ == '__main__':
    folder = Path(sys.argv[1])
    folder.mkdir(parents=True, exist_ok=True)
    OUT.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(4) as pool:
        for line in pool.map(lambda n: bake(n, folder), sys.argv[2:] or SCANS):
            print(line)
