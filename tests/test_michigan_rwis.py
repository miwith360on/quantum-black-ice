from datetime import datetime, timedelta, timezone
import pathlib
import sys
from unittest.mock import Mock, patch

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / 'backend'))
from rwis_service import RWISService


def test_machine_feed_with_fresh_stale_and_missing_pavement():
    now = datetime.now(timezone.utc)
    stamp = lambda minutes: (now - timedelta(minutes=minutes)).strftime('%Y-%m-%d %H:%M:%S')
    catalog = Mock()
    catalog.json.return_value = {'features': [
        {'id': sid, 'geometry': {'coordinates': [lon, lat]},
         'properties': {'online': True, 'sname': name}}
        for sid, lon, lat, name in [
            ('MC141', -83.17, 42.6052, 'I-75 at Crooks'),
            ('MC211', -83.1153, 42.504, 'I-75 at 12 Mile'),
            ('DISTANT', -85, 44, 'Far away'),
        ]
    ]}
    observations = Mock()
    observations.text = ('station,obtime,tfs0,tfs1,tfs2,tfs3,tmpf,subf\n'
                         f'MC141,{stamp(61)},24,,,,40,\n'
                         f'MC141,{stamp(4)},,,,,39,\n'
                         f'MC211,{stamp(13)},27,,,,40,\n'
                         f'MC211,{stamp(5)},45,44,,,40,\n'
                         f'MC211,{stamp(-2)},65,,,,40,\n'
                         f'DISTANT,{stamp(5)},21,,,,35,\n')
    service = RWISService(api_token='test')
    with patch('michigan_rwis.requests.get', side_effect=[catalog, observations]) as send:
        result = service.get_road_temp_estimate(42.6064, -83.1498)
        assert result['station_id'] == 'MC211'
        assert result['road_temp_f'] == 44
        assert result['provider'] == 'iem_michigan_rwis'
        assert result['observation_time'].startswith(stamp(5).replace(' ', 'T'))
        assert result['sensor_count'] == 1
        assert result['distance_miles'] == 7.3
        params = send.call_args.kwargs['params']
        assert ('stations', 'DISTANT') not in params
        assert all(key not in ('lat', 'lon', 'token') for key, _ in params)
        assert service.get_road_temp_estimate(42.6064, -83.1498) == result
        assert send.call_count == 2


def test_both_entry_points_publish_measured_and_missing_results():
    import quick_start
    import quick_start_no_ws

    for module in (quick_start, quick_start_no_ws):
        for result in [{'road_temp_f': None, 'source': 'none'}, {
                'road_temp_f': 32, 'source': 'rwis_sensor', 'provider': 'iem_michigan_rwis',
                'observation_time': '2026-12-07T19:22:00+00:00'}]:
            with patch.object(module.rwis, 'get_road_temp_estimate', return_value=result):
                response = module.app.test_client().get('/api/rwis/road-temp?lat=42.6064&lon=-83.1498')
                assert response.status_code == 200
                assert response.headers['Cache-Control'] == 'no-store'
                assert response.json['road_temp_data'] == result
