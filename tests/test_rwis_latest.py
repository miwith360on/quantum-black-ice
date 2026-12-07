from datetime import datetime, timedelta, timezone
import pathlib
import sys
from unittest import TestCase
from unittest.mock import Mock, patch

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / 'backend'))
from rwis_service import RWISService


class RwisLatestTests(TestCase):
    def setUp(self):
        self.service = RWISService(api_token='test-token')
        self.now = datetime.now(timezone.utc)

    def station(self, observations, lat='42.58', lon='-83.03'):
        return {'STID': 'TEST', 'NAME': 'Example Pavement Sensor', 'LATITUDE': lat, 'LONGITUDE': lon,
                'OBSERVATIONS': observations}

    def obs(self, value, minutes_ago=0):
        return {'value': value, 'date_time': (self.now - timedelta(minutes=minutes_ago)).isoformat()}

    def test_latest_shape_and_units_and_distance(self):
        result = self.service._parse_stations([
            self.station({'road_temp_value_1': self.obs(1, 1),
                          'road_temp_value_2': self.obs(0),
                          'air_temp_value_1': self.obs(36),
                          'road_subsurface_tmp_value_1': self.obs(0)}),
            self.station({'road_temp_value_1': self.obs(0)}, '44', '-83'),
        ], {'road_temp': 'Celsius', 'air_temp': 'Fahrenheit', 'road_subsurface_tmp': 'Fahrenheit'}, 42.58, -83.03, 25)
        self.assertEqual(len(result), 1)
        self.assertEqual(result[0]['road_surface_temp_f'], 32)
        self.assertEqual(result[0]['road_subsurface_temp_f'], 0)
        self.assertEqual(result[0]['air_temp_f'], 36)
        self.assertEqual(result[0]['distance_miles'], 0)
        self.assertEqual(result[0]['observation_time'], self.now.isoformat())

    def test_missing_stale_and_invalid_reports_are_not_measurements(self):
        for obs in [
            {'air_temp_value_1': self.obs(34)},
            {'road_temp_value_1': self.obs(3, 61)},
            {'road_temp_value_1': self.obs('nan')},
            {'road_temp_value_1': {'value': 0}},
        ]:
            self.assertEqual(self.service._parse_stations([self.station(obs)], {}, 42.58, -83.03, 25), [])

    def test_request_and_public_result_use_latest_window(self):
        response = Mock(status_code=200)
        response.json.return_value = {'SUMMARY': {'RESPONSE_CODE': 1}, 'UNITS': {'road_temp': 'Celsius'},
                                      'STATION': [self.station({'road_temp_value_1': self.obs(-2)})]}
        with patch.object(self.service.michigan, 'nearby', return_value=[]), \
             patch('rwis_service.requests.get', return_value=response) as fetch:
            result = self.service.get_road_temp_estimate(42.58, -83.03)
            self.assertEqual(fetch.call_args.kwargs['params']['within'], 60)
            self.assertEqual(result['source'], 'rwis_sensor')
            self.assertEqual(result['road_temp_f'], 28.4)
