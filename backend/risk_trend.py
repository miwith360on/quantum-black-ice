"""
One place for the Home tab's risk bands and the forecast temperature trend.

Every Home card that shows a risk level uses risk_level() so the labels agree, and
both the Short-term Freeze Watch and the Overnight Freeze Prediction read the same
hourly forecast trend, so the freeze watch can't climb while the cooling rate says 0.
No Flask imports here, so it can be tested on its own.
"""
from datetime import datetime, timedelta

# Same thresholds as the main risk circle (score_current_risk)
_BANDS = ((10, 'Very Low'), (30, 'Low'), (55, 'Medium'), (80, 'High'))

# Forecast changes smaller than this over 90 minutes are noise, not a trend
FLAT_CHANGE_F = 0.5
FREEZING_F = 32.0


def risk_level(percent):
    """The one label scale for a 0-100 risk score."""
    for limit, label in _BANDS:
        if percent < limit:
            return label
    return 'Very High'


def score_parts(air_f, dew_f, road_f, precip):
    """The main black ice score: how cold the pavement is times how much water is around."""
    spread = max(0.0, air_f - dew_f)
    cold = max(0.0, min(1.0, (38 - road_f) / 10))      # 0 at 38°F+, 1 at 28°F and below
    moisture = 1.0 if (precip or 0) > 0 else max(0.15, min(1.0, 1 - (spread - 2) / 10))
    risk = round(cold * moisture, 3)
    return {'risk': risk, 'percent': int(round(risk * 100)), 'cold': cold,
            'moisture': moisture, 'spread': spread}


def forecast_at(hours, field, minutes_ahead, minute_now):
    """Linear interpolation of an hourly field, minutes from now. hours[0] is the current hour."""
    if not hours:
        return None
    if len(hours) == 1:
        return hours[0].get(field)
    pos = (minute_now + minutes_ahead) / 60.0
    i = max(0, min(int(pos), len(hours) - 2))
    a, b = hours[i].get(field), hours[i + 1].get(field)
    if a is None or b is None:
        return a if a is not None else b
    return a + (b - a) * (pos - i)


def temperature_trend(hours, minute_now, minutes=90):
    """
    Forecast air temperature change over the next `minutes`.
    Returns {'change_f', 'cooling_per_hour', 'flat'} or None with no usable forecast.
    cooling_per_hour is positive when it is getting colder.
    """
    now = forecast_at(hours, 'temperature', 0, minute_now)
    then = forecast_at(hours, 'temperature', minutes, minute_now)
    if now is None or then is None:
        return None
    change = then - now
    return {'change_f': round(change, 1),
            'cooling_per_hour': round(-change * 60 / minutes, 1),
            'flat': abs(change) < FLAT_CHANGE_F}


def forecast_freeze(hours, minute_now, current_temp_f, horizon_hours, step=10):
    """
    Walk the hourly forecast up to `horizon_hours` (sunrise) or the end of the forecast.
    Returns the lowest forecast temperature and the minutes until air first reaches 32°F.
    The forecast is shifted so it starts at the observed temperature.
    """
    start = forecast_at(hours, 'temperature', 0, minute_now)
    if start is None or current_temp_f is None:
        return None
    available = (len(hours) - 1) * 60 - minute_now
    horizon = int(max(0, min(horizon_hours * 60, available)))
    bias = current_temp_f - start
    lowest, freeze_minutes = current_temp_f, None
    for m in range(step, horizon + 1, step):
        t = forecast_at(hours, 'temperature', m, minute_now)
        if t is None:
            continue
        t += bias
        lowest = min(lowest, t)
        if freeze_minutes is None and current_temp_f > FREEZING_F and t <= FREEZING_F:
            freeze_minutes = m
    return {'minimum_temp_f': round(lowest, 1), 'freeze_minutes': freeze_minutes,
            'horizon_minutes': horizon}


def apply_forecast_to_overnight(prediction, hours, minute_now, local_now, level_for):
    """
    Replace the overnight model's guessed cooling with the real hourly forecast, the same
    one the Short-term Freeze Watch uses. `level_for(will_freeze, hours_until, min_temp, now)`
    returns (risk_level, message) for a forecast-based freeze time.
    Without a forecast, a placeholder 0°F/hr becomes unknown instead of a fake number.
    """
    out = dict(prediction)
    trend = temperature_trend(hours, minute_now) if hours else None
    current = out.get('current_temp_f')
    if trend is None:
        if out.get('already_below_freezing'):
            out['cooling_rate_per_hour'] = None
            out['minimum_temp_f'] = None
        out['trend_source'] = 'model'
        return out

    out['cooling_rate_per_hour'] = 0.0 if trend['flat'] else trend['cooling_per_hour']
    out['trend_source'] = 'forecast'
    walk = forecast_freeze(hours, minute_now, current, out.get('hours_until_sunrise') or 0)
    if walk is None:
        return out
    out['minimum_temp_f'] = walk['minimum_temp_f']
    if out.get('already_below_freezing'):
        return out

    minutes = walk['freeze_minutes']
    will_freeze = minutes is not None
    hours_until = round(minutes / 60.0, 1) if will_freeze else None
    freeze_time = local_now + timedelta(minutes=minutes) if will_freeze else None
    level, message = level_for(will_freeze, hours_until, walk['minimum_temp_f'], local_now)
    out.update({
        'will_freeze_tonight': will_freeze,
        'hours_until_freeze': hours_until,
        'freeze_time': freeze_time.isoformat() if freeze_time else None,
        'freeze_time_display': freeze_time.strftime('%I:%M %p').lstrip('0').lower() if freeze_time else None,
        'risk_level': level,
        'warning_message': message,
    })
    return out


# The Forecast tab starts from Home's pavement temperature: Home's pavement-minus-air
# difference is carried into the forecast and fades out over this many hours, since
# pavement drifts back toward air temperature as conditions change.
ROAD_OFFSET_FADE_HOURS = 6.0
MAX_ROAD_OFFSET_F = 15.0


def clean_road_offset(value):
    """Home's pavement minus air temperature, in °F. Anything unusable counts as 0."""
    try:
        v = float(value)
    except (TypeError, ValueError):
        return 0.0
    if v != v or v in (float('inf'), float('-inf')):
        return 0.0
    return max(-MAX_ROAD_OFFSET_F, min(MAX_ROAD_OFFSET_F, v))


def road_offset_at(offset_f, hours_ahead):
    return offset_f * max(0.0, 1.0 - hours_ahead / ROAD_OFFSET_FADE_HOURS)


def score_forecast_hours(hours, road_offset_f, dew_point_formula):
    """
    Hourly black ice risk on the same score and scale as Home. hours[0] is the current hour.
    Without Home's pavement reading (offset 0) the pavement is taken to be at air temperature.
    """
    out = []
    for i, hour in enumerate(hours):
        temp = hour.get('temperature')
        if temp is None:
            continue
        temp = float(temp)
        dew = hour.get('dew_point')
        if dew is None:
            humidity = hour.get('humidity')
            dew = dew_point_formula(temp, humidity if humidity is not None else 70)
        road = temp + road_offset_at(road_offset_f, i)
        parts = score_parts(temp, float(dew), road, hour.get('precipitation') or 0)
        out.append({
            'time': hour.get('time'),
            'temperature': temp,
            'road_temp_f': round(road, 1),
            'black_ice_probability': parts['percent'],
            'risk_level': risk_level(parts['percent']),
            'dew_point': hour.get('dew_point'),
            'humidity': hour.get('humidity'),
            'wind_speed': hour.get('wind_speed'),
            'precipitation': hour.get('precipitation'),
            'precipitation_probability': hour.get('precipitation_probability'),
            'summary': hour.get('short_forecast'),
        })
    return out
