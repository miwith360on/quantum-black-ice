import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'backend'))

import weather_grid  # noqa: E402


class FakeResponse:
    def __init__(self, payload, status=200):
        self._payload = payload
        self.status_code = status

    def raise_for_status(self):
        if self.status_code >= 400:
            raise weather_grid.requests.HTTPError(f'HTTP {self.status_code}')

    def json(self):
        return self._payload


class FakeSession:
    def __init__(self, payload, status=200):
        self.payload = payload
        self.status = status
        self.calls = []

    def get(self, url, params=None, timeout=None):
        self.calls.append(params)
        return FakeResponse(self.payload, self.status)


def _rows(n, temp=28.4, wind=12.0):
    return [{'current': {'time': '2026-12-11T19:00', 'temperature_2m': temp + i * .1,
                         'wind_speed_10m': wind, 'wind_direction_10m': 270}} for i in range(n)]


def setup_function():
    weather_grid.clear_cache()


def test_grid_is_centered_and_square():
    points = weather_grid.grid_points(42.33, -83.05)
    assert len(points) == weather_grid.GRID_SIZE ** 2
    lats = sorted({p[0] for p in points})
    lons = sorted({p[1] for p in points})
    assert abs((lats[0] + lats[-1]) / 2 - 42.33) < 0.01
    assert abs((lons[0] + lons[-1]) / 2 - -83.05) < 0.01
    # about 60 km tall
    assert 0.45 < lats[-1] - lats[0] < 0.6


def test_one_request_returns_every_point_in_f_and_mph():
    session = FakeSession(_rows(25))
    grid = weather_grid.fetch_grid(42.33, -83.05, session=session)
    assert len(session.calls) == 1
    params = session.calls[0]
    assert params['temperature_unit'] == 'fahrenheit' and params['wind_speed_unit'] == 'mph'
    assert len(params['latitude'].split(',')) == 25
    assert len(grid['points']) == 25
    assert grid['points'][0]['temperature_f'] == 28.4
    assert grid['points'][0]['wind_direction'] == 270
    assert grid['observed_at'] == '2026-12-11T19:00Z'


def test_nearby_requests_share_the_cache():
    session = FakeSession(_rows(25))
    weather_grid.fetch_grid(42.33, -83.05, session=session, now=1000)
    weather_grid.fetch_grid(42.34, -83.04, session=session, now=1100)
    assert len(session.calls) == 1
    weather_grid.fetch_grid(42.34, -83.04, session=session, now=1000 + weather_grid.CACHE_SECONDS + 1)
    assert len(session.calls) == 2


def test_empty_answer_is_an_error_not_made_up_numbers():
    with pytest.raises(ValueError):
        weather_grid.fetch_grid(42.33, -83.05, session=FakeSession([{'current': {}}] * 25))
    with pytest.raises(weather_grid.requests.HTTPError):
        weather_grid.fetch_grid(42.33, -83.05, session=FakeSession({}, status=503))
