"""Home tab risk agreement: one label scale, one forecast trend (no Flask needed)."""
from datetime import datetime
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'backend'))

import risk_trend  # noqa: E402
from ice_risk_inputs import score_current_risk  # noqa: E402


def _dew(temp, humidity):
    return temp - (100 - humidity) / 5


def _hours(*temps):
    return [{'temperature': t, 'dew_point': t, 'precipitation': 0} for t in temps]


def _levels(will_freeze, hours_until, minimum, now):
    return ('high' if will_freeze else 'low', 'message')


def test_one_label_scale_matches_main_circle():
    assert [risk_trend.risk_level(p) for p in (5, 20, 40, 70, 88)] == \
        ['Very Low', 'Low', 'Medium', 'High', 'Very High']
    result = score_current_risk({'temperature': 30.2, 'humidity': 100, 'precipitation': 0,
                                 'road_temperature': 29.2}, _dew)
    assert result['risk_percent'] == 88
    assert result['risk_level'] == risk_trend.risk_level(88) == 'Very High'
    assert result['factors']['cold_score'] == 88
    assert result['factors']['moisture_score'] == 100


def test_flat_forecast_is_steady_and_reports_zero_cooling():
    trend = risk_trend.temperature_trend(_hours(30.2, 30.3, 30.1, 30.2), minute_now=5)
    assert trend['flat'] is True
    below = {'already_below_freezing': True, 'current_temp_f': 30.2, 'hours_until_sunrise': 5,
             'cooling_rate_per_hour': 0.0, 'minimum_temp_f': 30.2}
    out = risk_trend.apply_forecast_to_overnight(below, _hours(30.2, 30.3, 30.1, 30.2), 5,
                                                 datetime(2026, 12, 15, 2, 5), _levels)
    assert out['cooling_rate_per_hour'] == 0.0
    assert out['trend_source'] == 'forecast'


def test_cooling_forecast_gives_the_same_rate_to_both_cards():
    hours = _hours(30.2, 29.4, 28.6, 28.0)
    trend = risk_trend.temperature_trend(hours, minute_now=0)
    assert trend['flat'] is False and trend['change_f'] == -1.2
    assert trend['cooling_per_hour'] == 0.8
    below = {'already_below_freezing': True, 'current_temp_f': 30.2, 'hours_until_sunrise': 5,
             'cooling_rate_per_hour': 0.0, 'minimum_temp_f': 30.2}
    out = risk_trend.apply_forecast_to_overnight(below, hours, 0, datetime(2026, 12, 15, 2, 0), _levels)
    assert out['cooling_rate_per_hour'] == 0.8
    assert out['minimum_temp_f'] == 28.0


def test_no_forecast_shows_unknown_rate_not_a_fake_zero():
    below = {'already_below_freezing': True, 'current_temp_f': 30.2, 'hours_until_sunrise': 5,
             'cooling_rate_per_hour': 0.0, 'minimum_temp_f': 30.2}
    out = risk_trend.apply_forecast_to_overnight(below, None, 0, datetime(2026, 12, 15, 2, 0), _levels)
    assert out['cooling_rate_per_hour'] is None
    assert out['minimum_temp_f'] is None


def test_freeze_time_comes_from_the_forecast_when_above_freezing():
    above = {'already_below_freezing': False, 'current_temp_f': 34.0, 'hours_until_sunrise': 6,
             'will_freeze_tonight': False, 'cooling_rate_per_hour': 1.5}
    out = risk_trend.apply_forecast_to_overnight(above, _hours(34, 33, 32, 31, 30), 0,
                                                 datetime(2026, 12, 14, 22, 0), _levels)
    assert out['will_freeze_tonight'] is True
    assert out['hours_until_freeze'] == 2.0
    assert out['freeze_time'].startswith('2026-12-15T00:00')
    assert out['cooling_rate_per_hour'] == 1.0
    assert out['risk_level'] == 'high'


def test_forecast_that_stays_above_freezing_is_not_a_freeze():
    above = {'already_below_freezing': False, 'current_temp_f': 40.0, 'hours_until_sunrise': 6,
             'will_freeze_tonight': True, 'freeze_time': 'x'}
    out = risk_trend.apply_forecast_to_overnight(above, _hours(40, 39, 38, 38), 0,
                                                 datetime(2026, 12, 14, 22, 0), _levels)
    assert out['will_freeze_tonight'] is False and out['freeze_time'] is None
    assert out['minimum_temp_f'] == 38.0
