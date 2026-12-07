"""
Road Weather Information System (RWIS) Integration
Uses public Michigan pavement observations, with Synoptic as a fallback.
"""

import requests
import logging
import math
import re
import os
from datetime import datetime, timedelta, timezone
from typing import Dict, List, Optional

if __package__:
    from .michigan_rwis import MichiganRWIS
else:
    from michigan_rwis import MichiganRWIS

logger = logging.getLogger(__name__)

class RWISService:
    """Get real road surface temperatures from DOT weather stations"""
    
    def __init__(self, api_token: Optional[str] = None):
        # MesoWest API - read from environment variable
        # Sign up for free token at: https://synopticdata.com/mesonet/signup/
        # Try both MESOWEST_TOKEN and MESOWEST_API_TOKEN for compatibility
        self.api_token = api_token or os.getenv('MESOWEST_API_TOKEN') or os.getenv('MESOWEST_TOKEN') or os.getenv('MESOWEST_API_KEY') or 'demotoken'
        self.michigan = MichiganRWIS()
        self.base_url = "https://api.synopticdata.com/v2"
        self.is_demo_token = self.api_token == 'demotoken'
        
        if self.is_demo_token:
            logger.warning("⚠️ Using MesoWest demo token - limited to 5 requests/minute. Set MESOWEST_API_TOKEN environment variable for 5,000/day free.")
        else:
            logger.info("✅ RWIS Service initialized with API token")
        
        logger.info("RWIS Service initialized (MesoWest)")
    
    def get_nearby_road_sensors(self, lat: float, lon: float, radius_miles: int = 25) -> List[Dict]:
        """
        Find nearby RWIS stations (road weather sensors)
        
        Args:
            lat: Latitude
            lon: Longitude
            radius_miles: Search radius in miles (default 25, max 50)
            
        Returns:
            List of sensor stations with road surface temps
        """
        try:
            # Clamp radius to a sensible maximum to avoid huge queries
            if radius_miles is None:
                radius_miles = 25
            try:
                radius_miles = int(round(float(radius_miles)))
            except Exception:
                radius_miles = 25
            if radius_miles > 50:
                logger.info(f"Radius {radius_miles}mi too large, clamping to 50mi")
                radius_miles = 50
            if radius_miles < 1:
                radius_miles = 1
            michigan = self.michigan.nearby(lat, lon, radius_miles)
            if michigan:
                return michigan

            # MesoWest latest observations endpoint
            params = {
                'token': self.api_token,
                'radius': f"{lat},{lon},{radius_miles}",
                'vars': 'road_temp,road_subsurface_tmp,road_freezing_temp,air_temp',
                'within': 60,  # /latest returns observations within this many minutes
                'units': 'temp|c',
                'status': 'active'
            }
            
            response = requests.get(
                f"{self.base_url}/stations/latest",
                params=params,
                timeout=10
            )
            
            # Handle 403 Forbidden (rate limit or invalid token)
            if response.status_code == 403:
                if self.is_demo_token:
                    logger.warning("⚠️ MesoWest demo token rate limit reached. Returning gracefully with no data.")
                else:
                    logger.error("❌ MesoWest API 403 - Invalid/expired token. Check MESOWEST_API_TOKEN environment variable.")
                return []
            
            if response.status_code != 200:
                logger.warning(f"MesoWest API error: {response.status_code}")
                return []
            
            data = response.json()
            
            if data.get('SUMMARY', {}).get('RESPONSE_CODE') != 1:
                logger.warning(f"MesoWest response: {data.get('SUMMARY', {}).get('RESPONSE_MESSAGE')}")
                return []
            
            stations = data.get('STATION', [])
            logger.info(f"✅ Found {len(stations)} RWIS stations within {radius_miles} miles")
            
            return self._parse_stations(stations, data.get('UNITS', {}), lat, lon, radius_miles)
            
        except Exception as e:
            logger.error("RWIS sensor lookup failed (%s)", type(e).__name__)
            return []
    
    @staticmethod
    def _latest_temperature(obs, units, fields, now):
        candidates = []
        for var in fields:
            for key, sample in obs.items():
                if not re.fullmatch(re.escape(var) + r'_value_\d+', key) or not isinstance(sample, dict):
                    continue
                try:
                    if isinstance(sample.get('value'), bool):
                        continue
                    reading = float(sample['value'])
                    observed_at = datetime.fromisoformat(sample['date_time'].replace('Z', '+00:00'))
                    if observed_at.tzinfo is None:
                        continue
                    age = (now - observed_at).total_seconds()
                    if not -300 <= age <= 3600 or not math.isfinite(reading):
                        continue
                    # The request explicitly asks for Celsius; check the returned unit when present.
                    unit = str(units.get(var, 'Celsius')).lower().strip()
                    if unit in ('c', '°c', 'celsius'):
                        reading = reading * 9 / 5 + 32
                    elif unit not in ('f', '°f', 'fahrenheit'):
                        continue
                    if -160 <= reading <= 210:
                        candidates.append((observed_at, reading))
                except (AttributeError, KeyError, TypeError, ValueError):
                    continue
        return max(candidates) if candidates else (None, None)

    def _parse_stations(self, stations: List[Dict], units: Dict, lat: float,
                        lon: float, radius_miles: float) -> List[Dict]:
        """Read documented /stations/latest scalar observations and timings."""
        parsed = []
        now = datetime.now(timezone.utc)
        for station in stations:
            try:
                obs = station.get('OBSERVATIONS') or {}
                station_lat = float(station['LATITUDE'])
                station_lon = float(station['LONGITUDE'])
                if not -90 <= station_lat <= 90 or not -180 <= station_lon <= 180:
                    continue
                # Avoid relying on an optional, sometimes string, provider distance field.
                dlat = math.radians(station_lat - lat)
                dlon = math.radians(station_lon - lon)
                h = (math.sin(dlat / 2) ** 2 + math.cos(math.radians(lat))
                     * math.cos(math.radians(station_lat)) * math.sin(dlon / 2) ** 2)
                distance = 3958.76 * 2 * math.asin(math.sqrt(min(1.0, max(0.0, h))))
                if distance > radius_miles:
                    continue
                observed_at, road = self._latest_temperature(
                    obs, units, ('road_temp', 'road_surface_temp', 'pavement_temperature'), now)
                if observed_at is None:
                    continue
                _, subsurface = self._latest_temperature(obs, units, ('road_subsurface_tmp',), now)
                _, air = self._latest_temperature(obs, units, ('air_temp',), now)
                parsed.append({
                    'station_id': station.get('STID'), 'name': station.get('NAME'),
                    'lat': station_lat, 'lon': station_lon, 'elevation_ft': station.get('ELEVATION'),
                    'distance_miles': distance, 'road_surface_temp_f': round(road, 1),
                    'road_subsurface_temp_f': round(subsurface, 1) if subsurface is not None else None,
                    'air_temp_f': round(air, 1) if air is not None else None,
                    'observation_time': observed_at.isoformat(), 'is_freezing': road <= 32.0,
                })
            except (AttributeError, KeyError, TypeError, ValueError):
                continue
        return sorted(parsed, key=lambda station: station['distance_miles'])

    def get_road_temp_estimate(self, lat: float, lon: float, radius_miles: int = 25) -> Dict:
        """
        Get best road temperature estimate for location
        
        Uses closest RWIS sensor if available, otherwise returns None
        Frontend can fall back to calculated estimate
        
        Returns:
            {
                'source': 'rwis_sensor' or 'none',
                'road_temp_f': float or None,
                'confidence': 'high', 'medium', 'low',
                'distance_miles': float,
                'station_name': str,
                'sensor_count': int
            }
        """
        sensors = self.get_nearby_road_sensors(lat, lon, radius_miles=radius_miles)
        
        if not sensors:
            return {
                'source': 'none',
                'road_temp_f': None,
                'confidence': 'low',
                'distance_miles': None,
                'station_name': None,
                'sensor_count': 0
            }
        
        # Use closest sensor
        closest = sensors[0]
        distance = closest['distance_miles']
        
        # Determine confidence based on distance
        if distance < 5:
            confidence = 'high'
        elif distance < 15:
            confidence = 'medium'
        else:
            confidence = 'low'
        
        return {
            'source': 'rwis_sensor',
            'road_temp_f': closest['road_surface_temp_f'],
            'subsurface_temp_f': closest['road_subsurface_temp_f'],
            'air_temp_f': closest['air_temp_f'],
            'confidence': confidence,
            'distance_miles': round(distance, 1),
            'station_name': closest['name'],
            'station_id': closest['station_id'],
            'sensor_count': len(sensors),
            'is_freezing': closest['is_freezing'],
            'observation_time': closest['observation_time'],
            'provider': closest.get('provider', 'synoptic')
        }
    
    def get_regional_freeze_map(self, lat: float, lon: float, radius_miles: int = 50) -> Dict:
        """
        Get freeze status from multiple nearby sensors for regional view
        
        Returns:
            {
                'total_sensors': int,
                'frozen_sensors': int,
                'freeze_percentage': float,
                'average_road_temp': float,
                'sensors': List[Dict]
            }
        """
        sensors = self.get_nearby_road_sensors(lat, lon, radius_miles=radius_miles)
        
        if not sensors:
            return {
                'total_sensors': 0,
                'frozen_sensors': 0,
                'freeze_percentage': 0.0,
                'average_road_temp': None,
                'sensors': []
            }
        
        frozen_count = sum(1 for s in sensors if s['is_freezing'])
        avg_temp = sum(s['road_surface_temp_f'] for s in sensors) / len(sensors)
        
        return {
            'total_sensors': len(sensors),
            'frozen_sensors': frozen_count,
            'freeze_percentage': round((frozen_count / len(sensors)) * 100, 1),
            'average_road_temp': round(avg_temp, 1),
            'sensors': sensors[:10]  # Return top 10 closest
        }
