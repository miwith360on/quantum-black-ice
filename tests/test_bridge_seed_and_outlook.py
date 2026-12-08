import json
import os
import sys
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'backend'))

from bridge_finder import BridgeFinder  # noqa: E402


def _seed(tmp_path):
    path = tmp_path / 'seed.json'
    path.write_text(json.dumps({'bbox': [42.0, -84.0, 43.0, -82.0], 'bridges': [{
        'osm_id': 1, 'name': 'I-75 over 12 Mile', 'road': 'I 75', 'road_type': 'motorway',
        'length_ft': 200, 'material': 'concrete', 'material_known': False,
        'lat': 42.50, 'lon': -83.10, 'geometry': [[42.50, -83.10], [42.5005, -83.10]]}]}))
    return str(path)


def test_saved_list_answers_when_overpass_is_down(tmp_path):
    finder = BridgeFinder(cache_path=None, seed_path=_seed(tmp_path))
    with mock.patch.object(finder, '_query_overpass_bbox', return_value=None):
        result = finder.find_bridges(42.49, -83.10)
    assert 'error' not in result
    assert result['bridges'][0]['name'] == 'I-75 over 12 Mile'
    assert result['bridges'][0]['distance_mi'] < 1


def test_outside_saved_area_still_uses_overpass(tmp_path):
    finder = BridgeFinder(cache_path=None, seed_path=_seed(tmp_path))
    with mock.patch.object(finder, '_query_overpass_bbox', return_value=None) as q:
        result = finder.find_bridges(44.5, -85.0)
    q.assert_called_once()
    assert result['bridges'] == [] and 'error' in result


def test_freeze_watch_matches_main_score_without_trend():
    import quick_start as qs
    weather = {'temperature': 30.2, 'humidity': 93, 'dew_point': 28.4,
               'precipitation': 0, 'road_temperature': 31}
    main = qs.score_current_risk(weather, qs.BridgeFreezeCalculator._dew_point_f)
    with mock.patch.object(qs, '_hourly_trend', return_value=None):
        outlook = qs._short_term_outlook(weather, 42.5, -83.1)
    assert set(outlook['freeze_probability'].values()) == {main['risk_percent']}


def test_freeze_watch_follows_cooling_trend():
    import quick_start as qs
    weather = {'temperature': 36, 'humidity': 90, 'dew_point': 33,
               'precipitation': 0, 'road_temperature': 36}
    hours = [{'temperature': t, 'dew_point': 33, 'precipitation': 0} for t in (36, 32, 30, 29)]
    with mock.patch.object(qs, '_hourly_trend', return_value=hours):
        outlook = qs._short_term_outlook(weather, 42.5, -83.1)
    p = outlook['freeze_probability']
    assert p['30_min'] < p['60_min'] < p['90_min']
    assert outlook['trend'] == 'rising'
