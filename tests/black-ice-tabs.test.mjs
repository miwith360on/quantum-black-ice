// Tests for the settings store, unit formatting, driver warnings and the 24 hour forecast summary.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const read = (name) => readFileSync(new URL(`../frontend/${name}`, import.meta.url), 'utf8');

function load(saved) {
    const store = new Map(saved ? [['quantumBlackIceSettings', JSON.stringify(saved)]] : []);
    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
    };
    const context = vm.createContext({ console, localStorage, Intl, setTimeout, clearTimeout });
    for (const file of ['units.js', 'alerts.js', 'forecast.js']) vm.runInContext(read(file), context);
    return { run: (expr) => vm.runInContext(expr, context), context, store };
}

// Local times so the tests do not depend on the machine's time zone
const at = (h, day = 11) => new Date(2026, 11, day, h, 0, 0);
const hour = (h, risk, temp, day = 11) => ({ time: at(h, day).toISOString(), black_ice_probability: risk, temperature: temp });

test('settings are cleaned on load and kept between visits', () => {
    const { run, store } = load({ tempUnit: 'K', distanceUnit: 'km', refreshMinutes: 7, routes: 'oops', quietStart: '25:99' });
    const s = run('AppSettings.get()');
    assert.equal(s.tempUnit, 'F');
    assert.equal(s.distanceUnit, 'km');
    assert.equal(s.refreshMinutes, 5);
    assert.deepEqual(Array.from(s.routes), []);
    assert.equal(s.quietStart, '22:00');
    run("AppSettings.set({ tempUnit: 'C', windUnit: 'kmh' })");
    const saved = JSON.parse(store.get('quantumBlackIceSettings'));
    assert.equal(saved.tempUnit, 'C');
    assert.equal(saved.windUnit, 'kmh');
});

test('change listeners hear only the keys that changed', () => {
    const { run } = load();
    run('globalThis.seen = []; AppSettings.onChange((s, keys) => seen.push(...keys));');
    run("AppSettings.set({ tempUnit: 'C' })");
    run("AppSettings.set({ tempUnit: 'C' })");
    assert.deepEqual(Array.from(run('seen')), ['tempUnit']);
});

test('units switch across temperature, distance, wind and text from the server', () => {
    const { run } = load();
    assert.equal(run('fmtTemp(32)'), '32°F');
    assert.equal(run('fmtSpeed(10)'), '10 mph');
    run("AppSettings.set({ tempUnit: 'C', distanceUnit: 'km', windUnit: 'kmh' })");
    assert.equal(run('fmtTemp(32)'), '0°C');
    assert.equal(run('fmtTemp(NaN)'), '--°C');
    assert.equal(run('fmtSpeed(10)'), '16 km/h');
    assert.match(run('fmtDist(1)'), /^1\.6 km$/);
    assert.equal(run("convertUnitsInText('Bridge deck near 30°F, winds 20 mph, 3 miles away')"),
        'Bridge deck near -1°C, winds 32 km/h, 5 km away');
    run("AppSettings.set({ windUnit: 'ms' })");
    assert.equal(run('fmtSpeed(10)'), '4 m/s');
});

test('12 and 24 hour time, and quiet hours past midnight', () => {
    const { run, context } = load();
    context.d = at(15);
    assert.equal(run('fmtHour(d)'), '3 PM');
    run("AppSettings.set({ timeFormat: '24' })");
    assert.equal(run('fmtHour(d)'), '15:00');
    const quiet = { quietHoursEnabled: true, quietStart: '22:00', quietEnd: '06:00' };
    context.quiet = quiet;
    context.late = at(23);
    context.early = at(5);
    context.noon = at(12);
    assert.equal(run('inQuietHours(quiet, late)'), true);
    assert.equal(run('inQuietHours(quiet, early)'), true);
    assert.equal(run('inQuietHours(quiet, noon)'), false);
    assert.equal(run('inQuietHours({ ...quiet, quietHoursEnabled: false }, late)'), false);
});

test('driver warnings name the bridge, the time and the risk, worst first', () => {
    const { run, context } = load();
    context.now = at(16);
    context.data = {
        locationName: 'Troy, MI',
        current: { risk_percent: 12 },
        forecast: { source: 'NWS', hours: [hour(17, 10, 36), hour(21, 35, 31), hour(23, 70, 28)] },
        bridges: { bridges: [
            { name: 'Big Beaver Rd bridge', road: 'I-75', distance_mi: 1.2, freeze: { freeze_risk: 'critical', estimated_deck_temp_f: 29 } },
            { name: 'Rochester Rd overpass', distance_mi: 2.0, freeze: { freeze_risk: 'low', estimated_deck_temp_f: 35 } },
        ] },
    };
    const list = run("buildDriverAlerts(data, { alertLevel: 'moderate' }, now)");
    assert.deepEqual(Array.from(list, (a) => a.kind), ['bridge', 'forecast']);
    const [bridge, later] = list;
    assert.equal(bridge.severity, 'high');
    assert.equal(bridge.title, 'Big Beaver Rd bridge');
    assert.match(bridge.where, /I-75 · 1\.2 mi away/);
    assert.equal(later.severity, 'high');
    assert.match(later.title, /around 9 PM/);
    assert.match(later.when, /9 PM tonight/);

    const highOnly = run("buildDriverAlerts(data, { alertLevel: 'high' }, now)");
    assert.ok(highOnly.every((a) => a.severity === 'high'));
});

test('no warning is made up when there is no risk', () => {
    const { run, context } = load();
    context.now = at(12);
    context.data = { current: { risk_percent: 5 }, forecast: { hours: [hour(13, 5, 45), hour(14, 8, 44)] } };
    assert.equal(run("buildDriverAlerts(data, { alertLevel: 'moderate' }, now).length"), 0);
});

test('forecast summary says when risk starts and when it is below freezing', () => {
    const { run, context } = load();
    context.now = at(16);
    context.hours = [hour(17, 10, 36), hour(21, 35, 31), hour(23, 70, 28)];
    assert.equal(run('forecastSummaryText(hours, 30, now)'),
        'Ice risk reaches 35% around 9 PM, and is at or above 30% for 2 hours, peaking at 70% around 11 PM. Below freezing from 9 PM to 11 PM.');
    context.calm = [hour(17, 5, 40), hour(18, 6, 39)];
    assert.match(run('forecastSummaryText(calm, 30, now)'), /stays below 30%.*Temperatures stay above freezing\./);
});

test('a route forecast keeps the worst risk and the coldest temperature each hour', () => {
    const { run, context } = load();
    context.a = [hour(17, 10, 36), hour(18, 40, 33)];
    context.b = [hour(17, 25, 34), hour(18, 20, 30)];
    const merged = run('combineRouteForecasts([a, b])');
    assert.deepEqual(Array.from(merged, (h) => [h.black_ice_probability, h.temperature]), [[25, 34], [40, 30]]);
});

test('forecast tab uses the Home risk scale and shows Home\'s number for the current hour', () => {
    const { run, context } = load();
    assert.equal(run('riskClass(40)'), 'moderate');
    assert.equal(run('riskClass(90)'), 'very-high');
    assert.equal(run('riskClass(5)'), 'very-low');
    // Same thresholds as Home's labels
    assert.equal(run('riskBand(54).label'), 'Moderate');
    assert.equal(run('riskBand(55).label'), 'High');
    context.sharedRisk = { risk_percent: 40, factors: { road_temp_f: 34, air_temp_f: 30.2 } };
    context.hours = [hour(8, 90, 30), hour(9, 100, 29)];
    context.now = new Date(at(8).getTime() + 20 * 60 * 1000);
    const shown = run('withLiveHour(hours, sharedRisk, now)');
    assert.equal(shown[0].black_ice_probability, 40);
    assert.equal(shown[0].live, true);
    assert.equal(shown[1].black_ice_probability, 100);
    assert.equal(run('homeRoadOffset(sharedRisk)'), 3.8);
    assert.equal(run('homeRoadOffset(null)'), 0);
});
