"""
Real temperature and wind readings on a small grid around a point, for the Map tab.

Uses Open-Meteo (free, no key, worldwide). One request returns every grid point,
in °F and mph; the app converts to the user's units.
"""

import math
import threading
import time

import requests

OPEN_METEO_URL = 'https://api.open-meteo.com/v1/forecast'
GRID_SIZE = 5            # 5 x 5 = 25 points
SPAN_KM = 60             # grid covers about 60 km (37 mi) across
CACHE_SECONDS = 10 * 60

_cache = {}
_lock = threading.Lock()


def grid_points(lat, lon, size=GRID_SIZE, span_km=SPAN_KM):
    """Evenly spaced points centered on lat/lon, rounded so nearby users share a cache entry."""
    lat_step = (span_km / 111.0) / (size - 1)
    lon_step = (span_km / (111.0 * max(math.cos(math.radians(lat)), 0.2))) / (size - 1)
    half = (size - 1) / 2
    points = []
    for i in range(size):
        for j in range(size):
            p_lat = max(-89.9, min(89.9, lat + (i - half) * lat_step))
            p_lon = ((lon + (j - half) * lon_step + 180) % 360) - 180
            points.append((round(p_lat, 3), round(p_lon, 3)))
    return points


def _cache_key(lat, lon):
    return (round(lat, 1), round(lon, 1))


def fetch_grid(lat, lon, session=None, now=None):
    """
    Returns {'points': [{'lat', 'lon', 'temperature_f', 'wind_mph', 'wind_direction'}],
             'observed_at': ISO time or None, 'source': 'Open-Meteo'}.
    Raises requests.RequestException or ValueError when no real data came back.
    """
    now = time.time() if now is None else now
    key = _cache_key(lat, lon)
    with _lock:
        cached = _cache.get(key)
        if cached and now - cached[0] < CACHE_SECONDS:
            return cached[1]

    center_lat, center_lon = key
    points = grid_points(center_lat, center_lon)
    params = {
        'latitude': ','.join(str(p[0]) for p in points),
        'longitude': ','.join(str(p[1]) for p in points),
        'current': 'temperature_2m,wind_speed_10m,wind_direction_10m',
        'temperature_unit': 'fahrenheit',
        'wind_speed_unit': 'mph',
        'timezone': 'GMT',
    }
    http = session or requests
    response = http.get(OPEN_METEO_URL, params=params, timeout=12)
    response.raise_for_status()
    body = response.json()
    rows = body if isinstance(body, list) else [body]

    out = []
    observed_at = None
    for (p_lat, p_lon), row in zip(points, rows):
        current = (row or {}).get('current') or {}
        temp = current.get('temperature_2m')
        wind = current.get('wind_speed_10m')
        if temp is None and wind is None:
            continue
        observed_at = observed_at or current.get('time')
        out.append({
            'lat': p_lat,
            'lon': p_lon,
            'temperature_f': temp,
            'wind_mph': wind,
            'wind_direction': current.get('wind_direction_10m'),
        })
    if not out:
        raise ValueError('No grid readings returned')

    result = {
        'points': out,
        'observed_at': f'{observed_at}Z' if observed_at and not observed_at.endswith('Z') else observed_at,
        'source': 'Open-Meteo',
    }
    with _lock:
        _cache[key] = (now, result)
    return result


def clear_cache():
    with _lock:
        _cache.clear()
