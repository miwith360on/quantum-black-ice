import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const code = readFileSync(new URL('../frontend/mobile.js', import.meta.url), 'utf8');
const start = code.indexOf('// Only the newest location request');
const end = code.indexOf('// Get Quantum prediction', start);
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
        getAdvancedPredictions() {}, getAccuracyUpgrades() {}, getQuantumPrediction() {},
        updateWeatherDisplay() {},
        updatePredictionDisplay(data) { document.getElementById('risk-percentage').textContent = `${data.risk_percent}%`; },
    });
    vm.runInContext(code.slice(start, end), context);
    return { context, document, run: (expression) => vm.runInContext(expression, context) };
}

test('failed weather refresh erases the old rating and confidence', async () => {
    const { run, document } = harness(async () => ({ ok: false, status: 503 }));
    await run('fetchWeatherData()');
    assert.equal(document.getElementById('risk-label').textContent, 'Risk unavailable');
    assert.equal(document.getElementById('risk-circle').className, 'risk-circle');
    assert.equal(document.getElementById('risk-percentage').textContent, '--');
    assert.equal(document.getElementById('confidence-value').textContent, '--');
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
    const start = code.indexOf('async function getRoadTemperature(');
    const end = code.indexOf('// Fallback: Get modeled road temperature', start);
    for (const minutes of [10, 61]) {
        const calls = [];
        const response = { success: true, road_temp_data: {
            road_temp_f: 0, observation_time: new Date(Date.now() - minutes * 60000).toISOString()
        } };
        const context = vm.createContext({
            API_BASE: '', currentLocation: { lat: 42.6, lng: -83.14 },
            fetch: async () => ({ok: true, json: async () => response}),
            updateRoadTempDisplay: () => calls.push('measured'),
            getModeledRoadTemperature: () => calls.push('estimated'),
            console: { log() {}, info() {}, error() {} },
        });
        vm.runInContext(code.slice(start, end), context);
        await vm.runInContext('getRoadTemperature({})', context);
        assert.deepEqual(calls, [minutes < 60 ? 'measured' : 'estimated']);
    }
});
