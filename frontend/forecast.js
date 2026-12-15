// Black Ice: the 24 Hour Forecast tab.
// One summary line, a chart of ice risk and temperature, an hour-by-hour list in the user's
// units, and the outlook for each saved route. Loaded after units.js and alerts.js.
// Risk uses the same score and label scale as the Home tab (riskBand in units.js).

function riskClass(percent) {
    return riskBand(percent)?.key || 'none';
}

// Home's live reading, if mobile.js has one (null in tests and before the first reading)
function homeRisk() {
    return typeof sharedRisk !== 'undefined' && sharedRisk && Number.isFinite(sharedRisk.risk_percent)
        ? sharedRisk : null;
}

// Home's pavement minus air temperature, so the forecast starts from the same pavement
function homeRoadOffset(risk = homeRisk()) {
    const road = risk?.factors?.road_temp_f, air = risk?.factors?.air_temp_f;
    return Number.isFinite(road) && Number.isFinite(air) ? Math.round((road - air) * 10) / 10 : 0;
}

// The hour that contains "now" shows Home's live number, so the two tabs never disagree
function withLiveHour(hours, risk = homeRisk(), now = new Date()) {
    if (!risk) return hours;
    return hours.map(h => {
        const start = toDate(h.time);
        if (!start || start.getTime() > now.getTime() || now.getTime() - start.getTime() >= 3600000) return h;
        return { ...h, black_ice_probability: risk.risk_percent, live: true };
    });
}

// Plain-language summary of the next 24 hours (pure, for tests)
function forecastSummaryText(hours, threshold = ALERT_THRESHOLDS.moderate, now = new Date()) {
    const s = summarizeForecast(hours, threshold, now);
    if (!s) return 'No forecast hours available.';
    const parts = [];
    if (!s.firstRisky) {
        parts.push(`Ice risk stays below ${threshold}% for the next ${s.count} hours, peaking at ${Math.round(s.peak.black_ice_probability)}% around ${fmtHour(s.peak.time)}.`);
    } else {
        const startsNow = toDate(s.firstRisky.time).getTime() <= now.getTime() + 30 * 60 * 1000;
        parts.push(`${startsNow ? 'Ice risk is' : `Ice risk reaches ${Math.round(s.firstRisky.black_ice_probability)}% around ${fmtHour(s.firstRisky.time)}, and is`} at or above ${threshold}% for ${s.hoursAtRisk} hour${s.hoursAtRisk === 1 ? '' : 's'}, peaking at ${Math.round(s.peak.black_ice_probability)}% around ${fmtHour(s.peak.time)}.`);
    }
    if (s.freezeStart) {
        parts.push(s.freezeStart === s.freezeEnd
            ? `Below freezing around ${fmtHour(s.freezeStart.time)}.`
            : `Below freezing from ${fmtHour(s.freezeStart.time)} to ${fmtHour(s.freezeEnd.time)}.`);
    } else {
        parts.push('Temperatures stay above freezing.');
    }
    return parts.join(' ');
}

// Combine forecasts for points along a route: the worst risk and coldest temperature each hour
function combineRouteForecasts(lists) {
    const byTime = new Map();
    lists.filter(Array.isArray).forEach(list => list.forEach(h => {
        const d = toDate(h.time);
        if (!d) return;
        const key = Math.floor(d.getTime() / 3600000);
        const prev = byTime.get(key);
        if (!prev) { byTime.set(key, { ...h }); return; }
        if (h.black_ice_probability > prev.black_ice_probability) {
            prev.black_ice_probability = h.black_ice_probability;
            prev.risk_level = h.risk_level;
        }
        if (Number.isFinite(h.temperature) && !(h.temperature >= prev.temperature)) prev.temperature = h.temperature;
    }));
    return [...byTime.entries()].sort((a, b) => a[0] - b[0]).map(([, h]) => h);
}

const ForecastTab = (() => {
    const cache = new Map(); // "lat,lon" -> { at, data }
    const CACHE_MS = 15 * 60 * 1000;
    let current = null;
    let loading = false;

    async function fetchForecast(lat, lon, force = false, offset = homeRoadOffset()) {
        const key = `${lat.toFixed(2)},${lon.toFixed(2)},${offset}`;
        const hit = cache.get(key);
        if (!force && hit && Date.now() - hit.at < CACHE_MS) return hit.data;
        const res = await fetch(`${API_BASE}/api/forecast/24hour?lat=${lat}&lon=${lon}&road_offset_f=${offset}`);
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success || !data.hourly_forecast?.length) {
            throw new Error(data.error || 'Forecast is temporarily unavailable');
        }
        cache.set(key, { at: Date.now(), data });
        return data;
    }

    function chartSvg(hours) {
        const W = 340, H = 170, padL = 30, padR = 30, padT = 12, padB = 26;
        const n = hours.length;
        const plotW = W - padL - padR, plotH = H - padT - padB;
        const step = plotW / n;
        const temps = hours.map(h => h.temperature).filter(Number.isFinite);
        let tMin = Math.min(...temps, 32) - 3, tMax = Math.max(...temps, 32) + 3;
        if (!temps.length) { tMin = 20; tMax = 45; }
        const yRisk = p => padT + plotH - (Math.max(0, Math.min(100, p)) / 100) * plotH;
        const yTemp = t => padT + plotH - ((t - tMin) / (tMax - tMin)) * plotH;

        const bars = hours.map((h, i) => {
            const p = h.black_ice_probability ?? 0;
            const y = yRisk(p);
            return `<rect class="fc-bar ${riskClass(p)}" x="${(padL + i * step + 1).toFixed(1)}" y="${y.toFixed(1)}" width="${Math.max(step - 2, 1).toFixed(1)}" height="${(padT + plotH - y).toFixed(1)}" rx="1.5"><title>${fmtHour(h.time)}: ${Math.round(p)}% risk, ${fmtTemp(h.temperature)}</title></rect>`;
        }).join('');

        const pts = hours.map((h, i) => Number.isFinite(h.temperature)
            ? `${(padL + i * step + step / 2).toFixed(1)},${yTemp(h.temperature).toFixed(1)}` : null).filter(Boolean);
        const line = pts.length > 1 ? `<polyline class="fc-temp-line" points="${pts.join(' ')}"/>` : '';
        const freezeY = yTemp(32).toFixed(1);

        const labels = hours.map((h, i) => (i % 4 === 0
            ? `<text class="fc-axis" x="${(padL + i * step + step / 2).toFixed(1)}" y="${H - 8}" text-anchor="middle">${fmtHour(h.time)}</text>` : '')).join('');
        const riskTicks = [0, 50, 100].map(p => `<text class="fc-axis" x="${padL - 4}" y="${(yRisk(p) + 3).toFixed(1)}" text-anchor="end">${p}%</text>`).join('');
        const tempTicks = [tMin + 3, (tMin + tMax) / 2, tMax - 3].map(t => `<text class="fc-axis temp" x="${W - padR + 4}" y="${(yTemp(t) + 3).toFixed(1)}">${fmtTemp(t)}</text>`).join('');

        return `<svg class="fc-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Ice risk and temperature for the next 24 hours">
            <line class="fc-grid" x1="${padL}" x2="${W - padR}" y1="${yRisk(50)}" y2="${yRisk(50)}"/>
            ${bars}
            <line class="fc-freeze" x1="${padL}" x2="${W - padR}" y1="${freezeY}" y2="${freezeY}"/>
            <text class="fc-axis freeze" x="${W - padR - 2}" y="${(+freezeY - 3).toFixed(1)}" text-anchor="end">freezing</text>
            ${line}${labels}${riskTicks}${tempTicks}
        </svg>`;
    }

    function hourRow(h) {
        const p = h.black_ice_probability;
        const precip = Number.isFinite(h.precipitation_probability) ? `${Math.round(h.precipitation_probability)}%` : '';
        return `<div class="fc-row">
            <div class="fc-row-time">${h.live ? 'Now' : fmtHour(h.time)}</div>
            <div class="fc-row-temp ${Number.isFinite(h.temperature) && h.temperature <= 32 ? 'freezing' : ''}">${fmtTemp(h.temperature)}</div>
            <div class="fc-row-sky">${escapeHtml(h.summary || '')}${precip ? ` <span class="fc-row-precip">💧${precip}</span>` : ''}</div>
            <div class="fc-row-wind">${Number.isFinite(h.wind_speed) ? fmtSpeed(h.wind_speed) : ''}</div>
            <div class="fc-row-risk ${riskClass(p)}" title="${escapeHtml(riskBand(p)?.label || '')}">${Math.round(p ?? 0)}%</div>
        </div>`;
    }

    function render(data) {
        rememberRender(render, [data]);
        const el = document.getElementById('forecast-content');
        if (!el) return;
        const settings = AppSettings.get();
        const hours = withLiveHour(futureHours(data.hourly_forecast, new Date()));
        if (!hours.length) {
            el.innerHTML = '<div class="fc-empty">No forecast hours available.</div>';
            return;
        }
        el.innerHTML = `
            <div class="card fc-summary-card">
                <div class="fc-summary">${escapeHtml(forecastSummaryText(hours, ALERT_THRESHOLDS[settings.alertLevel]))}</div>
                ${chartSvg(hours)}
                <div class="fc-legend">
                    <span><i class="fc-swatch low"></i>Low</span>
                    <span><i class="fc-swatch moderate"></i>Moderate</span>
                    <span><i class="fc-swatch high"></i>High</span>
                    <span><i class="fc-swatch very-high"></i>Very high</span>
                    <span><i class="fc-swatch line"></i>Temperature</span>
                </div>
                <div class="fc-source">Same risk score as Home, starting from Home's pavement reading. Forecast from ${escapeHtml(data.source || 'weather service')}, updated ${fmtTime(new Date())}</div>
            </div>
            <div class="card fc-hours-card">
                <div class="card-header"><span class="card-title">Hour by hour</span></div>
                <div class="fc-row fc-row-head"><div>Time</div><div>Temp</div><div>Sky</div><div>Wind</div><div>Ice risk</div></div>
                ${hours.map(hourRow).join('')}
            </div>`;
    }

    function renderRoutes(results) {
        rememberRender(renderRoutes, [results]);
        const el = document.getElementById('forecast-routes');
        if (!el) return;
        if (!results.length) {
            el.innerHTML = `<div class="card fc-routes-card">
                <div class="card-header"><span class="card-title">Your routes</span></div>
                <div class="fc-routes-empty">Save a route in Settings to see its ice risk for the next 24 hours here.</div>
            </div>`;
            return;
        }
        el.innerHTML = `<div class="card fc-routes-card">
            <div class="card-header"><span class="card-title">Your routes</span></div>
            ${results.map(r => r.error
                ? `<div class="fc-route"><div class="fc-route-name">${escapeHtml(r.route.name)}</div><div class="fc-route-detail">Forecast unavailable right now.</div></div>`
                : `<div class="fc-route">
                    <div class="fc-route-top">
                        <div class="fc-route-name">${escapeHtml(r.route.name)}</div>
                        <div class="fc-row-risk ${riskClass(r.peak.percent)}">${Math.round(r.peak.percent)}%</div>
                    </div>
                    <div class="fc-route-detail">${escapeHtml(r.route.from.name)} to ${escapeHtml(r.route.to.name)}</div>
                    <div class="fc-route-detail">${r.firstRisky
                        ? `Risk reaches your alert level around ${fmtHour(r.firstRisky.time)}, highest around ${fmtHour(r.peak.time)}. Coldest ${fmtTemp(r.coldest)}.`
                        : `Highest risk ${Math.round(r.peak.percent)}% around ${fmtHour(r.peak.time)}. Coldest ${fmtTemp(r.coldest)}.`}</div>
                </div>`).join('')}
        </div>`;
    }

    async function loadRoutes(force) {
        const settings = AppSettings.get();
        const threshold = ALERT_THRESHOLDS[settings.alertLevel];
        const results = await Promise.all((settings.routes || []).map(async route => {
            const mid = { lat: (route.from.lat + route.to.lat) / 2, lng: (route.from.lng + route.to.lng) / 2 };
            const points = [route.from, mid, route.to];
            const lists = await Promise.all(points.map(p => fetchForecast(p.lat, p.lng, force)
                .then(d => d.hourly_forecast).catch(() => null)));
            const combined = futureHours(combineRouteForecasts(lists), new Date());
            if (!combined.length) return { route, error: true };
            const s = summarizeForecast(combined, threshold);
            const temps = combined.map(h => h.temperature).filter(Number.isFinite);
            return {
                route,
                peak: { percent: s.peak.black_ice_probability, time: s.peak.time, temperature: s.peak.temperature },
                firstRisky: s.firstRisky ? { percent: s.firstRisky.black_ice_probability, time: s.firstRisky.time } : null,
                coldest: temps.length ? Math.min(...temps) : null,
            };
        }));
        renderRoutes(results);
        DriverAlerts.update('routes', results.filter(r => !r.error));
    }

    async function load(force = false) {
        if (loading || typeof currentLocation === 'undefined' || !currentLocation) return;
        loading = true;
        const el = document.getElementById('forecast-content');
        if (el && !current) el.innerHTML = '<div class="fc-empty">Loading the 24-hour forecast…</div>';
        try {
            current = await fetchForecast(currentLocation.lat, currentLocation.lng, force);
            render(current);
            DriverAlerts.update('forecast', { hours: current.hourly_forecast, source: current.source });
        } catch (e) {
            console.warn('24-hour forecast unavailable:', e.message);
            if (el && !current) el.innerHTML = '<div class="fc-empty">The 24-hour forecast is unavailable right now. It will try again on the next refresh.</div>';
        } finally {
            loading = false;
        }
        if (pending) { pending = false; load(false); return; }
        loadRoutes(force).catch(e => console.warn('Route forecasts unavailable:', e.message));
    }

    // Home's reading changed: show its number for this hour, and refetch if the pavement moved
    let lastOffset = null, pending = false;
    function onSharedRisk() {
        if (current) render(current);
        const offset = homeRoadOffset();
        if (lastOffset !== null && Math.abs(offset - lastOffset) < 1) return;
        lastOffset = offset;
        if (loading) { pending = true; return; }
        if (current) load(false);
    }

    return { load, loadRoutes, onSharedRisk, rerender: () => current && render(current) };
})();
