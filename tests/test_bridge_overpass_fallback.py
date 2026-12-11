import json
import logging
import os
import sys
import time
from unittest import mock

import requests

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'backend'))

import bridge_finder  # noqa: E402
from bridge_finder import BridgeFinder  # noqa: E402
from logging_config import RailwayLineFormatter, configure_root_logging  # noqa: E402


class FakeResponse:
    def __init__(self, status=200, payload=None, text='', ctype='application/json'):
        self.status_code = status
        self._payload = payload
        self.text = text
        self.headers = {'Content-Type': ctype}

    def json(self):
        if self._payload is None:
            raise ValueError('Expecting value: line 1 column 1 (char 0)')
        return self._payload


class FakeSession:
    def __init__(self, responses):
        self.responses = list(responses)
        self.calls = []

    def post(self, url, **kwargs):
        self.calls.append(url)
        r = self.responses.pop(0)
        if isinstance(r, Exception):
            raise r
        return r


BBOX = (42.0, -83.2, 42.1, -83.1)


def test_non_json_reply_moves_on_to_next_server():
    session = FakeSession([
        requests.Timeout('read timed out'),
        FakeResponse(payload=None, text='<html>busy</html>', ctype='text/html'),
        FakeResponse(payload={'elements': []}),
    ])
    finder = BridgeFinder(session=session, cache_path=None, seed_path=None)
    assert finder._query_overpass_bbox(BBOX) == {'elements': []}
    assert len(session.calls) == 3


def test_all_servers_failing_logs_once_and_pauses(caplog):
    session = FakeSession([
        requests.Timeout('t'), FakeResponse(status=502),
        FakeResponse(payload=None, ctype='text/html'), FakeResponse(status=504),
    ])
    finder = BridgeFinder(session=session, cache_path=None, seed_path=None)
    with caplog.at_level(logging.INFO, logger='bridge_finder'):
        assert finder._query_overpass_bbox(BBOX) is None
        # A second lookup right away doesn't hit the servers again
        assert finder._query_overpass_bbox(BBOX) is None
    assert len(session.calls) == 4
    warnings = [r for r in caplog.records if r.levelno >= logging.WARNING]
    assert len(warnings) == 1
    assert 'HTTP 502' in warnings[0].getMessage()


def test_failed_background_refresh_is_not_retried_on_every_request(tmp_path):
    seed = tmp_path / 'seed.json'
    seed.write_text(json.dumps({'bbox': [42.0, -84.0, 43.0, -82.0], 'bridges': [{
        'osm_id': 1, 'name': 'Bridge', 'road': 'I 75', 'road_type': 'motorway',
        'length_ft': 200, 'material': 'concrete', 'material_known': False,
        'lat': 42.50, 'lon': -83.10, 'geometry': [[42.50, -83.10], [42.5005, -83.10]]}]}))
    finder = BridgeFinder(cache_path=None, seed_path=str(seed))

    class InlineThread:
        def __init__(self, target, daemon):
            self.target = target

        def start(self):
            self.target()

    with mock.patch.object(finder, '_query_overpass_bbox', return_value=None) as q, \
            mock.patch.object(bridge_finder.threading, 'Thread', InlineThread):
        for _ in range(5):
            result = finder.find_bridges(42.50, -83.10)
            assert result['bridges'][0]['name'] == 'Bridge'
        assert q.call_count == 1

        # After the retry window it tries again
        key = finder._tile_key(42.50, -83.10)
        finder._refresh_failed_at[key] = time.time() - bridge_finder.REFRESH_RETRY_SECONDS - 1
        finder.find_bridges(42.50, -83.10)
        assert q.call_count == 2


def test_log_lines_go_to_stdout_with_their_real_level(capsys, monkeypatch):
    monkeypatch.setenv('RAILWAY_ENVIRONMENT', 'production')
    root = logging.getLogger()
    saved = (list(root.handlers), root.level)
    try:
        logging.basicConfig(level=logging.INFO)  # what several modules do on import
        configure_root_logging()
        logging.getLogger('road_safety_mesh').info('Sensor updated')
        logging.getLogger('bridge_finder').warning('Overpass down')
        out, err = capsys.readouterr()
    finally:
        root.handlers[:] = saved[0]
        root.setLevel(saved[1])
    assert err == ''
    lines = [json.loads(line) for line in out.strip().splitlines()]
    assert lines[0] == {'message': 'Sensor updated', 'level': 'info', 'logger': 'road_safety_mesh'}
    assert lines[1]['level'] == 'warn'


def test_railway_formatter_maps_error_levels():
    record = logging.LogRecord('x', logging.CRITICAL, __file__, 1, 'boom', None, None)
    assert json.loads(RailwayLineFormatter().format(record))['level'] == 'error'
