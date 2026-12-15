"""Dec 15 follow-up: Forecast tab, bridges and last precipitation agree with Home (no Flask needed)."""
from datetime import datetime, timedelta, timezone
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'backend'))

import risk_trend  # noqa: E402
from bridge_freeze_calculator import BridgeFreezeCalculator  # noqa: E402
from ice_risk_inputs import score_current_risk  # noqa: E402
from recent_precipitation_tracker import RecentPrecipitationTracker  # noqa: E402


def _dew(temp, humidity):
    return BridgeFreezeCalculator._dew_point_f(temp, humidity)


def test_forecast_starts_from_homes_pavement_not_air_temperature():
    # Dec 15, 8 AM: air 30°F in snow, pavement sensor about 34°F. Home said 40%,
    # the Forecast tab said 90% because it treated the pavement as 30°F.
    home = score_current_risk({'temperature': 30.2, 'dew_point': 28.0, 'precipitation': 0,
                               'road_temperature': 34.2}, _dew)
    offset = home['factors']['road_temp_f'] - home['factors']['air_temp_f']
    hours = [{'temperature': 30.2, 'dew_point': 28.0, 'precipitation': 0},
             {'temperature': 29.0, 'dew_point': 27.0, 'precipitation': 0}]
    scored = risk_trend.score_forecast_hours(hours, offset, _dew)
    assert scored[0]['black_ice_probability'] == home['risk_percent']
    assert scored[0]['risk_level'] == home['risk_level']
    # Without Home's reading it falls back to air temperature, as before
    bare = risk_trend.score_forecast_hours(hours, 0, _dew)
    assert bare[0]['black_ice_probability'] > scored[0]['black_ice_probability']
    # The pavement difference fades: gone after six hours
    assert risk_trend.road_offset_at(4.0, 6) == 0
    assert risk_trend.road_offset_at(4.0, 3) == 2.0


def test_road_offset_input_is_cleaned():
    assert risk_trend.clean_road_offset(None) == 0
    assert risk_trend.clean_road_offset('nan') == 0
    assert risk_trend.clean_road_offset('abc') == 0
    assert risk_trend.clean_road_offset('99') == risk_trend.MAX_ROAD_OFFSET_F
    assert risk_trend.clean_road_offset('3.8') == 3.8


def test_bridges_use_the_home_score_and_scale():
    calc = BridgeFreezeCalculator()
    # Cold deck, dry air: no longer automatically "high"
    dry = calc.calculate_bridge_freeze_temp(30.2, 8, 55, cloud_cover_percent=100, is_night=True)
    assert dry['estimated_deck_temp_f'] < 32
    assert dry['risk_level'] == risk_trend.risk_level(dry['risk_percent'])
    assert dry['freeze_risk'] == 'low'
    assert 'and dry' in dry['warning_message']
    # Same deck, wet: ice likely
    wet = calc.calculate_bridge_freeze_temp(30.2, 8, 55, cloud_cover_percent=100, is_night=True,
                                            recent_precip=True)
    assert wet['freeze_risk'] == 'critical'
    assert wet['risk_percent'] > dry['risk_percent']
    # A bridge scores the same as Home would for pavement at the deck temperature
    deck = wet['estimated_deck_temp_f']
    parts = risk_trend.score_parts(30.2, wet['dew_point_f'], deck, 1)
    assert wet['risk_percent'] == parts['percent']


def _open_meteo(precip, hours_ago_of_last_slot=0):
    now = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
    n = len(precip)
    times = [(now - timedelta(hours=hours_ago_of_last_slot + n - 1 - i)).strftime('%Y-%m-%dT%H:%M')
             for i in range(n)]
    return {'hourly': {'time': times, 'precipitation': precip, 'rain': [0] * n,
                       'snowfall': [p * 10 for p in precip], 'temperature_2m': [30] * n}}


def test_last_precipitation_counts_from_the_newest_wet_hour():
    tracker = RecentPrecipitationTracker()
    # Snowing the whole window: it was "6.0 hours ago" at 2 AM and again at 8 AM
    ongoing = tracker._analyze_precipitation_risk(_open_meteo([0.02] * 7), 6)
    assert ongoing['hours_since_precip'] < 1
    stopped = tracker._analyze_precipitation_risk(_open_meteo([0.02, 0.02, 0, 0, 0, 0, 0]), 6)
    assert 4.5 < stopped['hours_since_precip'] < 6
    dry = tracker._analyze_precipitation_risk(_open_meteo([0] * 7), 6)
    assert dry['hours_since_precip'] is None and dry['hours_back'] == 6
