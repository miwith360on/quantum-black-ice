from datetime import datetime, timedelta, timezone
import pathlib
import sys
from unittest.mock import patch

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / 'backend'))
import quick_start
import quick_start_no_ws


def test_current_risk_uses_only_fresh_nearby_measurements():
    now = datetime.now(timezone.utc)
    weather = {'temperature': 37, 'dew_point': 36, 'precipitation': .3, 'road_temperature': 39,
               'timestamp': now.isoformat(), 'require_fresh_weather': True}
    sensor = {'source': 'rwis_sensor', 'road_temp_f': 29, 'distance_miles': 5.1,
              'observation_time': (now - timedelta(minutes=20)).isoformat()}
    for module in (quick_start, quick_start_no_ws):
        client = module.app.test_client()
        def score(sample, **overrides):
            response = client.post('/api/ml/predict', json={**weather, **overrides, 'pavement_observation': sample})
            assert response.status_code == 200
            return response.json

        measured = score(sensor)
        assert measured['risk_percent'] == 90
        assert measured['pavement_source'] == 'rwis_sensor'
        assert measured['pavement_observed_at'] == sensor['observation_time']
        assert measured['pavement_distance_miles'] == 5.1
        for invalid in [
            {**sensor, 'distance_miles': 10.1},
            {**sensor, 'road_temp_f': True},
            {**sensor, 'source': 'estimate'},
            {**sensor, 'observation_time': (now - timedelta(minutes=61)).isoformat()},
            {**sensor, 'observation_time': now.replace(tzinfo=None).isoformat()},
            {**sensor, 'observation_time': (now + timedelta(minutes=6)).isoformat()},
            None,
        ]:
            estimated = score(invalid)
            assert estimated['pavement_source'] == 'estimate'
            assert estimated['factors']['road_temp_f'] == 39
        conservative = score({**sensor, 'road_temp_f': 40}, road_temperature=30)
        assert conservative['pavement_source'] == 'estimate'
        assert conservative['factors']['road_temp_f'] == 30


def test_overnight_and_precipitation_dont_infer_road_safety():
    for module in (quick_start, quick_start_no_ws):
        client = module.app.test_client()
        forecast = client.post('/api/overnight/freeze-prediction',
                               json={'current_temp_f': 31, 'local_time': '2026-12-07T22:00:00'})
        assert forecast.status_code == 200
        assert 'Pavement conditions are unverified' in forecast.json['overnight_prediction']['warning_message']
        tracker = getattr(module, 'recent_precip_tracker', None) or module.recent_precip
        with patch.object(tracker, '_fetch_recent_precipitation', return_value={'hourly': {'precipitation': [0]}}):
            report = client.get('/api/precipitation/recent?lat=42.6064&lon=-83.1498')
        assert report.status_code == 200
        assert 'Pavement moisture was not measured' in report.json['recent_precipitation']['warning_message']
