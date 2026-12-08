"""
Build backend/data/bridges_seed.json: every drivable bridge in Southeast Michigan
from OpenStreetMap, so the app can show bridges instantly even when Overpass is down.

Run by .github/workflows/bridge-seed.yml (monthly, or by hand). Locally:
    python scripts/build_bridge_seed.py
"""
import json
import math
import os
import sys
import time

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'backend'))
from bridge_finder import BridgeFinder  # noqa: E402

# Metro Detroit plus Ann Arbor, Flint, Port Huron and Monroe
BBOX = (41.70, -84.40, 43.20, -82.40)   # south, west, north, east
CHUNK = 0.25
POINTS_PER_BRIDGE = 10
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'backend', 'data', 'bridges_seed.json')


def main():
    finder = BridgeFinder(cache_path=None, seed_path=None)
    south, west, north, east = BBOX
    raw = []
    lat = south
    while lat < north - 1e-9:
        lon = west
        while lon < east - 1e-9:
            box = (lat, lon, min(lat + CHUNK, north), min(lon + CHUNK, east))
            data = None
            for attempt in range(4):
                data = finder._query_overpass_bbox(box, timeout=150)
                if data is not None:
                    break
                time.sleep(45 * (attempt + 1))
            if data is None:
                sys.exit(f'Overpass failed for {box}; keeping the old file')
            ways = [e for e in data.get('elements', []) if e.get('type') == 'way']
            raw.extend(ways)
            print(f'{box}: {len(ways)} bridge ways', flush=True)
            time.sleep(3)   # be polite to the free servers
            lon += CHUNK
        lat += CHUNK

    # A way crossing a chunk edge comes back twice
    unique = {w['id']: w for w in raw}
    bridges = finder._parse({'elements': list(unique.values())})
    for b in bridges:
        g = b['geometry']
        if len(g) > POINTS_PER_BRIDGE:
            step = math.ceil(len(g) / POINTS_PER_BRIDGE)
            g = g[::step] + [g[-1]]
        b['geometry'] = [[round(p[0], 5), round(p[1], 5)] for p in g]
    bridges.sort(key=lambda b: b['osm_id'])
    if len(bridges) < 500:
        sys.exit(f'Only {len(bridges)} bridges found; something is wrong, keeping the old file')

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'w') as f:
        json.dump({'source': 'OpenStreetMap contributors (ODbL)', 'bbox': list(BBOX),
                   'bridges': bridges}, f, separators=(',', ':'))
    print(f'Saved {len(bridges)} bridges to {OUT}')


if __name__ == '__main__':
    main()
