"""Regression tests for both supported Gunicorn entry points."""
from datetime import datetime, timedelta, timezone
import importlib
import pathlib
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / 'backend'))


class IceRiskTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.apps = [importlib.import_module(name) for name in ('quick_start', 'quick_start_no_ws')]

    def test_pavement_handoff_and_legacy_alias(self):
        weather = {'temperature': 37, 'dew_point': 36, 'precipitation': .3}
        for module in self.apps:
            for key in ('road_temperature', 'road_temp'):
                with self.subTest(app=module.__name__, key=key):
                    response = module.app.test_client().post('/api/ml/predict', json={**weather, key: 29})
                    self.assertEqual(response.status_code, 200)
                    self.assertEqual(response.json['risk_percent'], 90)
                    self.assertEqual(response.json['pavement_source'], 'estimate')

    def test_missing_inputs_and_bad_readings_never_return_low_risk(self):
        incomplete = [
            {'temperature': 38},
            {'temperature': 38, 'road_temperature': 35, 'precipitation': 0},
            {'temperature': 38, 'road_temperature': 35, 'dew_point': 25, 'precipitation': 'unknown'},
        ]
        for module in self.apps:
            for payload in incomplete:
                response = module.app.test_client().post('/api/ml/predict', json=payload)
                self.assertEqual(response.status_code, 422)
                self.assertEqual(response.json['risk_level'], 'Unavailable')
                self.assertNotIn('risk_percent', response.json)

    def test_fresh_inputs_accept_zero_but_stale_observations_do_not_score(self):
        valid = {'temperature': 0, 'road_temperature': 0, 'dew_point': -2, 'precipitation': 0, 'require_fresh_weather': True}
        for module in self.apps:
            client = module.app.test_client()
            missing = client.post('/api/ml/predict', json=valid)
            self.assertEqual(missing.status_code, 422)
            for age, status in ((0, 200), (91, 422)):
                timestamp = (datetime.now(timezone.utc) - timedelta(minutes=age)).isoformat()
                response = client.post('/api/ml/predict', json={**valid, 'timestamp': timestamp})
                self.assertEqual(response.status_code, status)
                if status == 200:
                    self.assertEqual(response.json['factors']['road_temp_f'], 0)
                    self.assertEqual(response.json['observed_at'], timestamp)

    def test_weather_route_does_not_replace_fresh_observation_with_stale_noaa(self):
        now = datetime.now(timezone.utc)
        base = {'temperature': 37, 'humidity': 90, 'precipitation': 0, 'wind_speed': 0, 'timestamp': now.isoformat()}
        stale = {'temperature': 10, 'timestamp': (now - timedelta(hours=5)).isoformat()}
        for module in self.apps:
            with patch.dict('os.environ', {'OPENWEATHER_API_KEY': 'test-placeholder'}), \
                 patch.object(module.weather_service, 'get_current_weather', return_value=base.copy()), \
                 patch.object(module.noaa_service, 'get_current_observations', return_value=stale):
                response = module.app.test_client().get('/api/weather/current?lat=42.60&lon=-83.14')
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.json['temperature'], 37)
                self.assertIn('road_temperature', response.json)
                self.assertEqual(response.headers['Cache-Control'], 'no-store')


if __name__ == '__main__':
    unittest.main()
