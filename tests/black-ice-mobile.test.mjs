import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const code = readFileSync(new URL('../frontend/mobile.js', import.meta.url), 'utf8');
const unitsCode = readFileSync(new URL('../frontend/units.js', import.meta.url), 'utf8');
const start = code.indexOf('// Only the newest location request');
const end = code.indexOf('// Update UI functions', start);
assert.ok(start >= 0 && end > start);

function harness(fetch) {
    const elements = new Map();
    const document = { getElementById(id) {
        if (!elements.has(id)) elements.set(id, { textContent: '10%', className: 'risk-circle low', style: {} });
        return elements.get(id);
    } };
    const context = vm.createContext({
        AbortController, fetch, document, console: { error() {} }, setTimeout: () => 1, clearTimeout() {},
        API_BASE: '', currentLocation: { lat: 42.6, lng: -83.14 },
        getAdvancedPredictions() {}, getAccuracyUpgrades() {},
        updateWeatherDisplay() {},
        updatePredictionDisplay(data) { document.getElementById('risk-percentage').textContent = `${data.risk_percent}%`; },
        DriverAlerts: { update() {}, rerender() {} }, refreshOutlook() {},
    });
    vm.runInContext(unitsCode, context);
    vm.runInContext(code.slice(start, end), context);
    return { context, document, run: (expression) => vm.runInContext(expression, context) };
}

test('failed weather refresh erases the old rating and confidence', async () => {
    const { run, document } = harness(async () => ({ ok: false, status: 503 }));
    await run('fetchWeatherData()');
    assert.equal(document.getElementById('risk-label').textContent, 'Risk unavailable');
    assert.equal(document.getElementById('risk-circle').className, 'risk-circle');
    assert.equal(document.getElementById('risk-percentage').textContent, '--');
    // The Local Route Outlook says it has no reading instead of showing an old one
    assert.equal(document.getElementById('ml-status-text').textContent, 'No current reading');
    assert.equal(document.getElementById('outlook-inputs').textContent, '');
});

test('incomplete prediction does not become zero percent', async () => {
    const { run, document } = harness(async () => ({ ok: true, json: async () => ({ success: true, confidence: 70 }) }));
    await run('getPrediction({}, currentRiskRequest)');
    assert.equal(document.getElementById('risk-label').textContent, 'Risk unavailable');
    assert.equal(document.getElementById('risk-percentage').textContent, '--');
});

test('an earlier location response cannot overwrite a later request', async () => {
    let resolveOld;
    let calls = 0;
    const { run, document } = harness(async () => {
        if (++calls === 1) return new Promise((resolve) => { resolveOld = resolve; });
        return { ok: false, status: 503 };
    });
    const old = run('fetchWeatherData()');
    const newer = run("currentLocation = {lat: 43, lng: -84}; fetchWeatherData()");
    await newer;
    resolveOld({ ok: true, json: async () => ({ timestamp: new Date().toISOString() }) });
    await old;
    assert.equal(calls, 2);
    assert.equal(document.getElementById('risk-label').textContent, 'Risk unavailable');
});

test('source observation gets rejected after the allowed age', () => {
    const { run } = harness(async () => {});
    assert.equal(run("riskObservationTime('2026-12-07T12:00:00Z', Date.parse('2026-12-07T13:30:01Z'))"), null);
    assert.ok(run("riskObservationTime('2026-12-07T12:00:00Z', Date.parse('2026-12-07T13:00:00Z'))"));
});

test('pavement card uses a fresh reading and estimates when an old response arrives', async () => {
    const start = code.indexOf('let lastWeatherForRoadTemp');
    const end = code.indexOf('// Fallback: Get modeled road temperature', start);
    for (const minutes of [10, 61]) {
        const calls = [];
        const h = harness(async () => {});
        Object.assign(h.context, {
            reading: { road_temp_f: 0, observation_time: new Date(Date.now() - minutes * 60000).toISOString() },
            updateRoadTempDisplay: (value) => calls.push(Number.isFinite(value.road_temp_f) ? 'measured' : 'estimated'),
            getModeledRoadTemperature: () => calls.push('estimated'),
        });
        h.run(code.slice(start, end));
        await h.run('getRoadTemperature({}, Promise.resolve(reading))');
        assert.deepEqual(calls, [minutes < 60 ? 'measured' : 'estimated']);
    }
});

test('the Current Risk request includes the same nearby measurement, without replacing its modeled fallback', async () => {
    const payloads = [];
    const stamp = new Date().toISOString();
    const h = harness(async (url, options) => {
        if (url.startsWith('/api/weather/current')) return {
            ok: true, json: async () => ({ timestamp: stamp, temperature: 36, road_temperature: 39 })
        };
        if (url.startsWith('/api/rwis/road-temp')) return {
            ok: true, json: async () => ({ success: true, road_temp_data: {
                source: 'rwis_sensor', road_temp_f: 30, distance_miles: 5, observation_time: stamp
            } })
        };
        payloads.push(JSON.parse(options.body));
        return {ok: false, status: 503};
    });
    await h.run('fetchWeatherData()');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(payloads.length, 1);
    assert.equal(payloads[0].road_temperature, 39);
    assert.equal(payloads[0].pavement_observation.road_temp_f, 30);
});

test('wet pavement and overnight cards communicate uncertainty', () => {
    const h = harness(async () => {});
    const start = code.indexOf('function updateOvernightDisplay');
    const end = code.indexOf('// Update Road Temperature Display', start);
    const indicator = h.document.getElementById('pavement-wet-indicator');
    indicator.querySelector = () => ({ style: {} });
    h.context.console.log = () => {};
    h.run(code.slice(start, end));
    h.run("updateWetPavementDisplay({precipitation_type:'unknown'})");
    assert.equal(h.document.getElementById('pavement-status-text').textContent, 'Recent precipitation unavailable');
    h.run("updateWetPavementDisplay({precipitation_type:'none'})");
    assert.equal(h.document.getElementById('pavement-status-text').textContent, 'No recent precipitation reported');
    h.run("updateWetPavementDisplay({pavement_likely_wet:true, hours_since_precip:1, black_ice_risk_multiplier:1.5})");
    assert.equal(h.document.getElementById('pavement-status-text').textContent, 'Pavement may be wet');
    assert.equal(h.document.getElementById('hours-since-precip').textContent, 'About 1 hour ago');
    h.run("updateWetPavementDisplay({had_recent_precipitation:true, hours_since_precip:0.2})");
    assert.equal(h.document.getElementById('hours-since-precip').textContent, 'Within the last hour');
    h.run("updateWetPavementDisplay({had_recent_precipitation:false, precipitation_type:'none', hours_back:6})");
    assert.equal(h.document.getElementById('hours-since-precip').textContent, 'None in the last 6 hours');
    h.run("updateOvernightDisplay({will_freeze_tonight:true, freeze_time:'2026-12-07T07:00:00', hours_until_freeze:3.5, risk_level:'high'})");
    assert.match(h.document.getElementById('overnight-message').textContent, /Possible freezing in about 3.5 hours/);
    h.run("updateOvernightDisplay({will_freeze_tonight:false})");
    assert.match(h.document.getElementById('overnight-message').textContent, /not an all-clear/);
});
