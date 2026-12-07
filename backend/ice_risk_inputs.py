"""Validate current measurements before scoring an estimated pavement ice risk."""
from datetime import datetime, timezone
import math

MAX_WEATHER_AGE_SECONDS = 90 * 60
MAX_CLOCK_SKEW_SECONDS = 5 * 60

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
    # The weather endpoint supplies road_temperature. road_temp is the legacy
    # input alias; neither field alone is proof of a DOT sensor observation.
    road = read_number(first_present(data, 'road_temperature', 'road_temp'), 'pavement temperature', -160, 210)
    spread = max(0.0, air - dew)
    cold = max(0.0, min(1.0, (38 - road) / 10))
    moisture = 1.0 if precip > 0 else max(0.15, min(1.0, 1 - (spread - 2) / 10))
    risk = round(cold * moisture, 3)
    percent = int(round(risk * 100))
    level = ('Very Low' if percent < 10 else 'Low' if percent < 30 else
             'Medium' if percent < 55 else 'High' if percent < 80 else 'Very High')
    detail = 'precipitation reported' if precip > 0 else 'air near saturation' if spread <= 3 else 'drier air'
    return {
        'success': True, 'risk': risk, 'risk_percent': percent, 'risk_level': level,
        'confidence': 70 if first_present(data, 'dew_point', 'dew') is not None else 60,
        'prediction': level, 'observed_at': observation, 'pavement_source': 'estimate',
        'factors': {'road_temp_f': round(road, 1), 'dew_point_spread_f': round(spread, 1),
                    'precipitation_reported': precip > 0},
        'message': f'{level} estimated black ice risk: pavement about {road:.0f}°F, {detail}.',
    }
