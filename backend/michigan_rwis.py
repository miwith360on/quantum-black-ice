"""Michigan DOT pavement observations published by the Iowa Environmental Mesonet."""
import csv
import io
import logging
import math
from collections import OrderedDict
from datetime import datetime, timedelta, timezone
from time import monotonic

import requests

logger = logging.getLogger(__name__)
IEM = 'https://mesonet.agron.iastate.edu'
SURFACE_FIELDS = ('tfs0', 'tfs1', 'tfs2', 'tfs3')


def distance_miles(lat, lon, station_lat, station_lon):
    dlat, dlon = map(math.radians, (station_lat - lat, station_lon - lon))
    h = (math.sin(dlat / 2) ** 2 + math.cos(math.radians(lat))
         * math.cos(math.radians(station_lat)) * math.sin(dlon / 2) ** 2)
    return 3958.76 * 2 * math.asin(math.sqrt(min(1.0, max(0.0, h))))


def temperature(value):
    try:
        reading = float(value)
        return reading if -160 <= reading <= 210 else None
    except (TypeError, ValueError):
        return None


class MichiganRWIS:
    def __init__(self):
        self._sites = None
        self._catalog_expires = 0
        self._observations = OrderedDict()

    def _catalog(self):
        if monotonic() >= self._catalog_expires:
            response = requests.get(f'{IEM}/geojson/network/MI_RWIS.geojson', timeout=4)
            response.raise_for_status()
            sites = {}
            for feature in response.json().get('features', []):
                try:
                    station_id = feature['id']
                    properties = feature['properties']
                    if not isinstance(station_id, str) or not properties.get('online'):
                        continue
                    lon, lat = map(float, feature['geometry']['coordinates'][:2])
                    if not 40 <= lat <= 49 or not -91 <= lon <= -81:
                        continue
                    sites[station_id] = (lat, lon, properties.get('sname', '').strip() or station_id)
                except (AttributeError, KeyError, TypeError, ValueError):
                    continue
            if not sites:
                raise ValueError('Michigan station directory unavailable')
            self._sites = sites
            self._catalog_expires = monotonic() + 3600
        return self._sites

    def _reports(self, station_ids, now):
        # Cache the raw reports only; freshness is checked on every lookup.
        cached = self._observations.get(station_ids)
        if cached and monotonic() < cached[0]:
            return cached[1]
        start, end = now - timedelta(hours=2), now + timedelta(hours=1)
        params = [('network', 'MI_RWIS'), ('what', 'txt'), ('tz', 'Etc/UTC'),
                  ('delim', 'comma'), ('gis', 'no')]
        for suffix, moment in (('1', start), ('2', end)):
            params.extend((f'{field}{suffix}', getattr(moment, field))
                          for field in ('year', 'month', 'day', 'hour'))
        params.extend(('stations', station_id) for station_id in station_ids)
        params.extend(('vars', field) for field in (*SURFACE_FIELDS, 'tmpf', 'subf'))
        response = requests.get(f'{IEM}/cgi-bin/request/rwis.py', params=params, timeout=4)
        response.raise_for_status()
        records = list(csv.DictReader(io.StringIO(response.text.lstrip('\ufeff'))))
        self._observations[station_ids] = (monotonic() + 180, records)
        self._observations.move_to_end(station_ids)
        if len(self._observations) > 64:
            self._observations.popitem(last=False)
        return records

    def nearby(self, lat, lon, radius_miles):
        # Broad Michigan envelope, including a buffer for searches near the border.
        if not 41 <= lat <= 49 or not -91 <= lon <= -81:
            return []
        try:
            sites = self._catalog()
            distances = {sid: distance_miles(lat, lon, *site[:2]) for sid, site in sites.items()}
            nearest = sorted((sid for sid in distances if distances[sid] <= radius_miles),
                             key=distances.get)
            if not nearest:
                return []
            # A single bounded request for the closest stations, without sending user coordinates.
            ids = tuple(sorted(nearest[:24]))
            now = datetime.now(timezone.utc)
            latest = {}
            for row in self._reports(ids, now):
                sid = row.get('station')
                if sid not in ids:
                    continue
                try:
                    observed_at = datetime.strptime(row['obtime'], '%Y-%m-%d %H:%M:%S').replace(
                        tzinfo=timezone.utc)
                except (KeyError, TypeError, ValueError):
                    continue
                if not 0 <= (now - observed_at).total_seconds() <= 3600:
                    continue
                pavement = [t for field in SURFACE_FIELDS
                            if (t := temperature(row.get(field))) is not None]
                if not pavement or (sid in latest and observed_at <= latest[sid][0]):
                    continue
                station_lat, station_lon, name = sites[sid]
                road = min(pavement)  # Coldest reporting sensor at that station, not an area average.
                latest[sid] = (observed_at, {
                    'station_id': sid, 'name': name, 'lat': station_lat, 'lon': station_lon,
                    'distance_miles': distances[sid], 'road_surface_temp_f': round(road, 1),
                    'road_subsurface_temp_f': temperature(row.get('subf')),
                    'air_temp_f': temperature(row.get('tmpf')),
                    'observation_time': observed_at.isoformat(), 'is_freezing': road <= 32.0,
                    'provider': 'iem_michigan_rwis',
                })
            return sorted((result for _, result in latest.values()),
                          key=lambda station: station['distance_miles'])
        except (requests.RequestException, AttributeError, TypeError, ValueError, csv.Error) as exc:
            logger.warning('Michigan pavement feed unavailable (%s)', type(exc).__name__)
            return []
