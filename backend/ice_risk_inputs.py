"""Validate current measurements before scoring an estimated pavement ice risk."""
from datetime import datetime, timezone
import math

from risk_trend import risk_level, score_parts

MAX_WEATHER_AGE_SECONDS = 90 * 60
MAX_CLOCK_SKEW_SECONDS = 5 * 60
MAX_PAVEMENT_AGE_SECONDS = 60 * 60
MAX_PAVEMENT_DISTANCE_MILES = 10

class RiskInputError(ValueError):
    """A risk estimate cannot be supported by the available inputs."""


def first_present(data, *keys):
    return next((data[key] for key in keys if data.get(key) is not None), None)


def observed_timestamp(value, now=None):
    """Return a recent source observation instant. Never substitute fetch time."""
    if not isinstance(value, str):
        raise RiskInputError('Weather observation time unavailable')
    try:
        instant = datetime.fromisoformat(value.replace('Z', '+00:00'))
    except ValueError:
        raise RiskInputError('Invalid weather observation time') from None
    # Open-Meteo is requested in UTC and returns its current time without an offset.
    if instant.tzinfo is None:
        instant = instant.replace(tzinfo=timezone.utc)
    age = ((now or datetime.now(timezone.utc)) - instant).total_seconds()
    if age > MAX_WEATHER_AGE_SECONDS or age < -MAX_CLOCK_SKEW_SECONDS:
        raise RiskInputError('Weather observation is stale or has an invalid time')
    return instant.astimezone(timezone.utc).isoformat()


def read_number(value, name, low, high):
    if value is None or isinstance(value, bool):
        raise RiskInputError(f'{name} unavailable')
    try:
        number = float(value)
    except (TypeError, ValueError):
        raise RiskInputError(f'Invalid {name}') from None
    if not math.isfinite(number) or not low <= number <= high:
        raise RiskInputError(f'Invalid {name}')
    return number


def nearby_pavement_observation(sample, now=None):
    """A sensor on a different road can inform the score, but isn't site-specific."""
    if not isinstance(sample, dict) or sample.get('source') != 'rwis_sensor':
        return None
    try:
        temperature = read_number(sample.get('road_temp_f'), 'pavement temperature', -160, 210)
        distance = read_number(sample.get('distance_miles'), 'sensor distance', 0, MAX_PAVEMENT_DISTANCE_MILES)
        raw_time = sample.get('observation_time')
        instant = datetime.fromisoformat(raw_time.replace('Z', '+00:00'))
        if instant.tzinfo is None:
            return None
        age = ((now or datetime.now(timezone.utc)) - instant).total_seconds()
        if not -MAX_CLOCK_SKEW_SECONDS <= age < MAX_PAVEMENT_AGE_SECONDS:
            return None
        return temperature, distance, instant.astimezone(timezone.utc).isoformat()
    except (AttributeError, TypeError, ValueError):
        return None


def score_current_risk(data, dew_point_formula, *, require_timestamp=False):
    if not isinstance(data, dict):
        raise RiskInputError('Weather inputs required')
    timestamp = data.get('timestamp')
    observation = observed_timestamp(timestamp) if timestamp is not None or require_timestamp else None
    air = read_number(first_present(data, 'temperature', 'temp'), 'air temperature', -160, 150)
    precip = read_number(data.get('precipitation'), 'precipitation', 0, 1000)
    dew = first_present(data, 'dew_point', 'dew')
    if dew is None:
        humidity = read_number(data.get('humidity'), 'humidity or dew point', 0, 100)
        dew = dew_point_formula(air, humidity)
    else:
        dew = read_number(dew, 'dew point', -180, 150)
    pavement = nearby_pavement_observation(data.get('pavement_observation'))
    # Legacy road_temp is a model input, not evidence of a measured sensor value.
    estimated_road = first_present(data, 'road_temperature', 'road_temp')
    if pavement:
        road, distance, pavement_time = pavement
        # A warmer spot on a different road shouldn't override a locally freezing estimate.
        try:
            estimate = read_number(estimated_road, 'pavement temperature', -160, 210)
            if estimate <= 32 < road:
                pavement = None
        except RiskInputError:
            pass
    if not pavement:
        road = read_number(estimated_road, 'pavement temperature', -160, 210)
        distance, pavement_time = None, None
    parts = score_parts(air, dew, road, precip)
    spread, risk, percent = parts['spread'], parts['risk'], parts['percent']
    level = risk_level(percent)
    detail = 'precipitation reported' if precip > 0 else 'air near saturation' if spread <= 3 else 'drier air'
    return {
        'success': True, 'risk': risk, 'risk_percent': percent, 'risk_level': level,
        'confidence': 70 if first_present(data, 'dew_point', 'dew') is not None else 60,
        'prediction': level, 'observed_at': observation,
        'pavement_source': 'rwis_sensor' if pavement else 'estimate',
        'pavement_observed_at': pavement_time, 'pavement_distance_miles': distance,
        'factors': {'road_temp_f': round(road, 1), 'air_temp_f': round(air, 1),
                    'dew_point_spread_f': round(spread, 1),
                    'precipitation_reported': precip > 0,
                    # The two parts of the score, 0-100, for the Home tab's breakdown
                    'cold_score': int(round(parts['cold'] * 100)),
                    'moisture_score': int(round(parts['moisture'] * 100))},
        'message': (f'{level} estimated black ice risk: pavement {road:.0f}°F '
                    f'from a sensor {distance:.1f} mi away, {detail}.' if pavement else
                    f'{level} estimated black ice risk: modeled pavement about {road:.0f}°F, {detail}.'),
    }
