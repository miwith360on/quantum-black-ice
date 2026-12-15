import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

// Home tab cards must tell one risk story (Dec 15 screenshots: 88% very high,
// BIFI 82 extreme and "moderate risk" were all shown at the same moment).
const code = readFileSync(new URL('../frontend/mobile.js', import.meta.url), 'utf8');
const unitsCode = readFileSync(new URL('../frontend/units.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../frontend/mobile.html', import.meta.url), 'utf8');
const between = (a, b) => code.slice(code.indexOf(a), code.indexOf(b, code.indexOf(a)));

function harness() {
    const elements = new Map();
    const make = () => {
        const classes = new Set();
        return { textContent: '', innerHTML: '', className: '', style: {},
            classList: { add: c => classes.add(c), toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)),
                contains: c => classes.has(c) } };
    };
    const document = {
        getElementById(id) { if (!elements.has(id)) elements.set(id, make()); return elements.get(id); },
        querySelectorAll: () => [],
    };
    const context = vm.createContext({ document, console: { log() {}, warn() {}, error() {} },
        setTimeout: () => 1, clearTimeout() {}, DriverAlerts: { update() {} } });
    vm.runInContext(unitsCode, context);
    vm.runInContext(between('// Only the newest location request', '// Update UI functions'), context);
    vm.runInContext(between('function updatePredictionDisplay', 'function updateRadarLayers'), context);
    vm.runInContext(between('function renderSharedRiskCards', '// Update Road Temperature Display'), context);
    vm.runInContext(between('function updatePrecipTypeDisplay', '// Update Bridge Freeze Display'), context);
    return { el: id => document.getElementById(id), run: expr => vm.runInContext(expr, context) };
}

const reading = { success: true, risk_percent: 88, risk_level: 'Very High', confidence: 60,
    pavement_source: 'estimate', message: 'x',
    factors: { road_temp_f: 29.2, dew_point_spread_f: 0, precipitation_reported: false,
        cold_score: 88, moisture_score: 100 } };

test('main circle, breakdown and precipitation badge show the same level', () => {
    const h = harness();
    h.run("updatePrecipTypeDisplay({current_type:'snow', black_ice_risk:'moderate', forecast_next_hour:[]})");
    assert.equal(h.el('precip-risk-level').textContent, '--');
    h.run(`updatePredictionDisplay(${JSON.stringify(reading)})`);
    assert.equal(h.el('risk-label').textContent, 'Very high risk');
    assert.equal(h.el('precip-risk-level').textContent, 'Very high risk');
    assert.match(h.el('breakdown-summary').textContent, /^88% very high risk/);
    assert.equal(h.el('breakdown-cold-val').textContent, 88);
    assert.doesNotMatch(h.el('precip-warning').textContent, /moderate/i);
    h.run("clearCurrentRisk('x')");
    assert.equal(h.el('precip-risk-level').textContent, '--');
});

test('freeze watch bars use the same colors as the main scale', () => {
    const h = harness();
    h.run(`updateQFPMDisplay({summary:{freeze_probability:{'30_min':88,'60_min':88,'90_min':88},
        trend:'steady', peak_risk_time:'30min', alert_message:'Forecast temperature holds near 30°F'}})`);
    assert.equal(h.el('qfpm-90').textContent, '88%');
    assert.equal(h.el('qfpm-90-bar').style.background, h.run('riskBand(88).color'));
});

test('overnight card keeps words small and never shows a made-up 0 cooling rate', () => {
    const h = harness();
    h.run('updateOvernightDisplay({already_below_freezing:true, current_temp_f:30, cooling_rate_per_hour:null, minimum_temp_f:null})');
    assert.equal(h.el('freeze-time').textContent, 'Below freezing now');
    assert.ok(h.el('freeze-time').classList.contains('is-text'));
    assert.equal(h.el('cooling-rate').textContent, '--');
    h.run('updateOvernightDisplay({already_below_freezing:true, current_temp_f:30, cooling_rate_per_hour:0.8, minimum_temp_f:28.5})');
    assert.equal(h.el('cooling-rate').textContent, '0.8°F/hr');
    h.run("updateOvernightDisplay({will_freeze_tonight:true, freeze_time:'2026-12-07T07:00:00', hours_until_freeze:3.5})");
    assert.ok(!h.el('freeze-time').classList.contains('is-text'));
});

test('the demo sensor card and BIFI score are gone from Home', () => {
    assert.doesNotMatch(html, /IoT Sensor Network|toggle-sensors-btn|bifi-score/);
    assert.doesNotMatch(code, /initializeMeshNetwork|api\/bifi\/calculate|toggleSensorsOnMap/);
});

test('bridge badges use the Home risk scale', () => {
    const { run } = harness();
    run(between('const BRIDGE_RISK_COLORS', 'function updateBridgeDisplay'));
    assert.equal(run("bridgeRisk({risk_percent: 40, freeze_risk: 'moderate'}).label"), '40% moderate');
    assert.equal(run("bridgeRisk({risk_percent: 61, freeze_risk: 'high'}).color"), '#f97316');
    assert.equal(run("bridgeRisk({freeze_risk: 'low'}).label"), 'Low');
});

test('Local Route Outlook follows the live reading instead of waiting on a model', () => {
    const { el, run } = harness();
    run(`updatePredictionDisplay({ ...${JSON.stringify(reading)}, risk_percent: 40,
        pavement_source: 'rwis_sensor', pavement_distance_miles: 1.2 })`);
    assert.equal(el('ml-status-text').textContent, 'Live estimate');
    assert.match(el('outlook-inputs').textContent, /pavement sensor .* away/);
    assert.ok(!html.includes('Model Loading') && !code.includes("'Model Loading'"));
    assert.ok(!html.includes('id="confidence-bar"'));
});
