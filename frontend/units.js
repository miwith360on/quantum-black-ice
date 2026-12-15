// Black Ice: saved settings, unit conversion and time formatting.
// Loaded before mobile.js. The server always sends °F, mph and miles; everything the user
// sees goes through the formatters here so the Settings tab changes the whole app.

const SETTINGS_KEY = 'quantumBlackIceSettings';

const DEFAULT_SETTINGS = Object.freeze({
    // Units
    tempUnit: 'F',            // 'F' | 'C'
    distanceUnit: 'mi',       // 'mi' | 'km'
    windUnit: 'mph',          // 'mph' | 'kmh' | 'ms'
    timeFormat: '12',         // '12' | '24'
    // Locations
    startLocation: 'gps',     // 'gps' | 'home'
    home: null,               // { name, lat, lng }
    routes: [],               // [{ id, name, from: {name, lat, lng}, to: {name, lat, lng} }]
    // Alerts
    alertLevel: 'moderate',   // 'moderate' (30%+) | 'high' (60%+)
    quietHoursEnabled: false,
    quietStart: '22:00',
    quietEnd: '06:00',
    soundEnabled: true,
    vibrationEnabled: true,
    // Display
    darkMode: true,
    mapStyle: 'street',       // 'street' | 'dark' | 'light'
    startTab: 'home',         // 'home' | 'map' | 'forecast' | 'alerts'
    // Updates
    autoRefreshEnabled: true,
    refreshMinutes: 5,
    // Map tab layer choices (remembered automatically)
    mapLayers: { radar: true, temperature: false, wind: false, traffic: false, hazards: true, satellite: false },
});

const SETTING_CHOICES = {
    tempUnit: ['F', 'C'],
    distanceUnit: ['mi', 'km'],
    windUnit: ['mph', 'kmh', 'ms'],
    timeFormat: ['12', '24'],
    startLocation: ['gps', 'home'],
    alertLevel: ['moderate', 'high'],
    mapStyle: ['street', 'dark', 'light'],
    startTab: ['home', 'map', 'forecast', 'alerts'],
    refreshMinutes: [1, 2, 5, 10, 15],
};

const ALERT_THRESHOLDS = { moderate: 30, high: 60 };

// One risk label scale for every tab, the same thresholds as the server's score
// (risk_trend.risk_level). key is a CSS-safe name for the band.
const RISK_BANDS = [
    { below: 10, label: 'Very low', key: 'very-low', cls: 'low', color: '#10b981' },
    { below: 30, label: 'Low', key: 'low', cls: 'low', color: '#10b981' },
    { below: 55, label: 'Moderate', key: 'moderate', cls: 'medium', color: '#eab308' },
    { below: 80, label: 'High', key: 'high', cls: 'high', color: '#f97316' },
    { below: Infinity, label: 'Very high', key: 'very-high', cls: 'high', color: '#dc2626' },
];

function riskBand(percent) {
    return Number.isFinite(percent) ? RISK_BANDS.find(b => percent < b.below) : null;
}

function cloneDefaults() {
    return JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
}

function validPlace(p) {
    return p && typeof p === 'object' && Number.isFinite(p.lat) && Number.isFinite(p.lng)
        && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180
        ? { name: String(p.name || 'Saved place').slice(0, 60), lat: p.lat, lng: p.lng } : null;
}

function validTime(t, fallback) {
    return typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t) ? t : fallback;
}

// Turn whatever is in storage (including the older settings shape) into a clean settings object
function normalizeSettings(raw) {
    const s = cloneDefaults();
    if (!raw || typeof raw !== 'object') return s;
    for (const [key, choices] of Object.entries(SETTING_CHOICES)) {
        if (choices.includes(raw[key])) s[key] = raw[key];
    }
    // Older versions stored the refresh interval in seconds
    if (raw.refreshMinutes === undefined && Number.isFinite(raw.refreshInterval)) {
        const minutes = raw.refreshInterval / 60;
        s.refreshMinutes = SETTING_CHOICES.refreshMinutes.reduce((best, m) =>
            Math.abs(m - minutes) < Math.abs(best - minutes) ? m : best, 5);
    }
    for (const key of ['quietHoursEnabled', 'soundEnabled', 'vibrationEnabled', 'darkMode', 'autoRefreshEnabled']) {
        if (typeof raw[key] === 'boolean') s[key] = raw[key];
    }
    s.quietStart = validTime(raw.quietStart, s.quietStart);
    s.quietEnd = validTime(raw.quietEnd, s.quietEnd);
    s.home = validPlace(raw.home);
    if (s.startLocation === 'home' && !s.home) s.startLocation = 'gps';
    if (Array.isArray(raw.routes)) {
        s.routes = raw.routes.map((r) => {
            const from = validPlace(r?.from);
            const to = validPlace(r?.to);
            return from && to ? { id: String(r.id || `${Date.now()}-${Math.random()}`).slice(0, 40),
                name: String(r.name || `${from.name} to ${to.name}`).slice(0, 60), from, to } : null;
        }).filter(Boolean).slice(0, 5);
    }
    if (raw.mapLayers && typeof raw.mapLayers === 'object') {
        for (const key of Object.keys(s.mapLayers)) {
            if (typeof raw.mapLayers[key] === 'boolean') s.mapLayers[key] = raw.mapLayers[key];
        }
    }
    return s;
}

const AppSettings = (() => {
    let current = cloneDefaults();
    const listeners = [];
    const storage = () => (typeof localStorage !== 'undefined' ? localStorage : null);

    function load() {
        try {
            const saved = storage()?.getItem(SETTINGS_KEY);
            current = normalizeSettings(saved ? JSON.parse(saved) : null);
        } catch {
            current = cloneDefaults();
        }
        return current;
    }

    function save() {
        try { storage()?.setItem(SETTINGS_KEY, JSON.stringify(current)); } catch { /* private mode */ }
    }

    function set(changes) {
        const before = current;
        current = normalizeSettings({ ...current, ...changes });
        save();
        const changed = Object.keys(current).filter(k => JSON.stringify(before[k]) !== JSON.stringify(current[k]));
        if (changed.length) listeners.forEach(fn => { try { fn(current, changed); } catch (e) { console.error(e); } });
        return current;
    }

    function reset() {
        return set(cloneDefaults());
    }

    load();
    return {
        get: () => current,
        load, set, reset,
        onChange: (fn) => listeners.push(fn),
    };
})();

// ---------- Units ----------

const fToC = (f) => (f - 32) * 5 / 9;

function roundTo(value, digits) {
    const factor = 10 ** digits;
    const r = Math.round(value * factor) / factor;
    return Object.is(r, -0) ? 0 : r;
}

// Temperature: fmtTemp(28.4) -> "28°F" or "-2°C". Missing values show as "--°F".
function fmtTemp(f, digits = 0) {
    const s = AppSettings.get();
    if (!Number.isFinite(f)) return `--°${s.tempUnit}`;
    const v = s.tempUnit === 'C' ? fToC(f) : f;
    return `${roundTo(v, digits).toFixed(digits)}°${s.tempUnit}`;
}

// A temperature difference (no 32° offset): 9°F -> 5°C
function fmtTempDelta(dF, digits = 0, signed = false) {
    const s = AppSettings.get();
    if (!Number.isFinite(dF)) return `--°${s.tempUnit}`;
    const v = roundTo(s.tempUnit === 'C' ? dF * 5 / 9 : dF, digits);
    return `${signed && v > 0 ? '+' : ''}${v.toFixed(digits)}°${s.tempUnit}`;
}

function tempUnitLabel() {
    return `°${AppSettings.get().tempUnit}`;
}

function fmtDist(miles, digits = 1) {
    const s = AppSettings.get();
    const unit = s.distanceUnit === 'km' ? 'km' : 'mi';
    if (!Number.isFinite(miles)) return `-- ${unit}`;
    const v = s.distanceUnit === 'km' ? miles * 1.609344 : miles;
    return `${roundTo(v, digits).toFixed(digits)} ${unit}`;
}

function fmtDistMeters(meters) {
    if (!Number.isFinite(meters)) return fmtDist(NaN);
    const s = AppSettings.get();
    if (s.distanceUnit === 'km') return meters < 1000 ? `${Math.round(meters)} m` : `${roundTo(meters / 1000, 1).toFixed(1)} km`;
    const feet = meters * 3.28084;
    return feet < 1000 ? `${Math.round(feet)} ft` : fmtDist(meters / 1609.344);
}

function fmtFeet(feet) {
    if (!Number.isFinite(feet)) return '--';
    return AppSettings.get().distanceUnit === 'km'
        ? `${Math.round(feet * 0.3048).toLocaleString()} m` : `${Math.round(feet).toLocaleString()} ft`;
}

function windUnitLabel() {
    return { mph: 'mph', kmh: 'km/h', ms: 'm/s' }[AppSettings.get().windUnit];
}

function fmtSpeed(mph, digits = 0) {
    const s = AppSettings.get();
    if (!Number.isFinite(mph)) return `-- ${windUnitLabel()}`;
    const v = s.windUnit === 'kmh' ? mph * 1.609344 : s.windUnit === 'ms' ? mph * 0.44704 : mph;
    return `${roundTo(v, digits).toFixed(digits)} ${windUnitLabel()}`;
}

// Rewrite °F / mph / miles inside text that came from the server (warnings, explanations)
function convertUnitsInText(text) {
    if (text == null) return '';
    const s = AppSettings.get();
    let out = String(text);
    if (s.tempUnit === 'C') {
        out = out.replace(/(-?\d+(?:\.\d+)?)\s*°\s*F\b/g, (_, n) => fmtTemp(parseFloat(n)));
        out = out.replace(/(-?\d+(?:\.\d+)?)\s?(?:degrees\s+)?F\b/g, (_, n) => fmtTemp(parseFloat(n)));
    }
    if (s.windUnit !== 'mph') {
        out = out.replace(/(\d+(?:\.\d+)?)\s*mph\b/g, (_, n) => fmtSpeed(parseFloat(n)));
    }
    if (s.distanceUnit === 'km') {
        out = out.replace(/(\d+(?:\.\d+)?)\s*(?:mi|miles?)\b/g, (_, n) => fmtDist(parseFloat(n), n.includes('.') ? 1 : 0));
    }
    return out;
}

function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ---------- Time ----------

function toDate(value) {
    const d = value instanceof Date ? value : new Date(value);
    return Number.isFinite(d.getTime()) ? d : null;
}

// "3:05 PM" or "15:05"
function fmtTime(value, extra = {}) {
    const d = toDate(value);
    if (!d) return '--';
    return new Intl.DateTimeFormat(undefined, {
        hour: 'numeric', minute: '2-digit', hour12: AppSettings.get().timeFormat === '12', ...extra,
    }).format(d);
}

// "3 PM" or "15:00"
function fmtHour(value) {
    const d = toDate(value);
    if (!d) return '--';
    if (AppSettings.get().timeFormat === '24') return `${String(d.getHours()).padStart(2, '0')}:00`;
    const h = d.getHours();
    return `${h % 12 || 12} ${h >= 12 ? 'PM' : 'AM'}`;
}

// "22:00" -> "10:00 PM" or "22:00"
function fmtClock(hhmm) {
    const [h, m] = String(hhmm).split(':').map(Number);
    if (!Number.isFinite(h) || !Number.isFinite(m)) return hhmm;
    if (AppSettings.get().timeFormat === '24') return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
}

// True when `date` falls inside the user's quiet hours (handles windows past midnight)
function inQuietHours(settings, date = new Date()) {
    if (!settings.quietHoursEnabled) return false;
    const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
    const start = toMin(settings.quietStart);
    const end = toMin(settings.quietEnd);
    const now = date.getHours() * 60 + date.getMinutes();
    if (start === end) return false;
    return start < end ? now >= start && now < end : now >= start || now < end;
}

// ---------- Re-render on unit change ----------
// Each display function records its last input; changing units redraws them from the real numbers.

const _renders = new Map();

function rememberRender(fn, args) {
    if (typeof fn === 'function') _renders.set(fn, Array.from(args));
}

function replayRenders() {
    for (const [fn, args] of _renders) {
        try { fn(...args); } catch (e) { console.error('Re-render failed', e); }
    }
}
