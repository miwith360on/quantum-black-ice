// Black Ice: the Alerts tab.
// Builds driver warnings (which bridge or road, when ice is expected, how risky) from data
// the app already loads, then shows them and, outside quiet hours, plays a sound or vibrates
// for new ones. Loaded after units.js and before mobile.js.

const AlertData = {
    locationName: null,
    current: null,      // /api/ml/predict result
    forecast: null,     // { hours: [...], source }
    bridges: null,      // /api/bridge/nearby result
    overnight: null,    // overnight_prediction
    precip: null,       // precipitation type payload
    traffic: null,      // /api/traffic/current result
    nws: null,          // [{ event, severity, headline, onset, expires, instruction }]
    routes: [],         // [{ route, peak: {percent, time, temperature}, firstRisky: {percent, time} }]
    updatedAt: null,
};

const SEVERITY_ORDER = { high: 0, moderate: 1 };

function severityForPercent(percent) {
    if (!Number.isFinite(percent)) return null;
    if (percent >= ALERT_THRESHOLDS.high) return 'high';
    if (percent >= ALERT_THRESHOLDS.moderate) return 'moderate';
    return null;
}

function levelWord(severity) {
    return severity === 'high' ? 'High' : 'Moderate';
}

function futureHours(hours, now) {
    // Keep the current hour and later
    const cutoff = now.getTime() - 60 * 60 * 1000;
    return (hours || []).filter(h => {
        const t = toDate(h.time);
        return t && t.getTime() > cutoff;
    });
}

// Summary of a forecast: first hour at or above `threshold`, the peak, and below-freezing span
function summarizeForecast(hours, threshold = ALERT_THRESHOLDS.moderate, now = new Date()) {
    const list = futureHours(hours, now).filter(h => Number.isFinite(h.black_ice_probability));
    if (!list.length) return null;
    const peak = list.reduce((best, h) => (h.black_ice_probability > best.black_ice_probability ? h : best), list[0]);
    const firstRisky = list.find(h => h.black_ice_probability >= threshold) || null;
    const freezing = list.filter(h => Number.isFinite(h.temperature) && h.temperature <= 32);
    return {
        peak,
        firstRisky,
        freezeStart: freezing[0] || null,
        freezeEnd: freezing.length ? freezing[freezing.length - 1] : null,
        hoursAtRisk: list.filter(h => h.black_ice_probability >= threshold).length,
        count: list.length,
    };
}

function whenText(time, now = new Date()) {
    const d = toDate(time);
    if (!d) return 'Now';
    if (d.getTime() <= now.getTime() + 30 * 60 * 1000) return 'Now';
    const sameDay = d.toDateString() === now.toDateString();
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).toDateString() === d.toDateString();
    const day = sameDay ? (d.getHours() >= 18 ? 'tonight' : 'today') : tomorrow ? (d.getHours() < 12 ? 'tomorrow morning' : 'tomorrow') : d.toLocaleDateString(undefined, { weekday: 'short' });
    return `${fmtHour(d)} ${day}`;
}

function nwsSeverity(s) {
    return s === 'Extreme' || s === 'Severe' ? 'high' : 'moderate';
}

// Pure: turn the loaded data into a sorted list of warnings at or above the chosen level
function buildDriverAlerts(data, settings, now = new Date()) {
    const out = [];
    const threshold = ALERT_THRESHOLDS[settings.alertLevel] ?? ALERT_THRESHOLDS.moderate;
    const add = (a) => { if (a.severity) out.push(a); };
    const fc = data.forecast?.hours?.length ? summarizeForecast(data.forecast.hours, threshold, now) : null;
    const here = data.locationName || 'your area';

    // Official National Weather Service alerts
    (data.nws || []).forEach((a, i) => {
        if (!a?.event) return;
        add({
            id: `nws:${a.event}:${a.onset || i}`, kind: 'official', icon: '📢',
            severity: nwsSeverity(a.severity), title: a.event,
            where: here, when: a.onset ? whenText(a.onset, now) : 'Now',
            whenTime: toDate(a.onset) || now,
            detail: a.headline || a.instruction || '', source: 'National Weather Service',
        });
    });

    // Ice risk right now
    const cur = data.current;
    if (cur && Number.isFinite(cur.risk_percent)) {
        const sev = severityForPercent(cur.risk_percent);
        add({
            id: `current:${sev}`, kind: 'risk', icon: '🧊', severity: sev,
            title: `${levelWord(sev)} ice risk right now`, where: here, when: 'Now', whenTime: now,
            detail: `Estimated risk is ${Math.round(cur.risk_percent)}%. Slow down on bridges, ramps and shaded roads.`,
            source: 'Black Ice risk model',
        });
    }

    // Ice risk later in the next 24 hours
    let forecastAlert = false;
    if (fc?.firstRisky) {
        const first = fc.firstRisky;
        const firstTime = toDate(first.time);
        const isNow = firstTime && firstTime.getTime() <= now.getTime() + 30 * 60 * 1000;
        const sev = severityForPercent(fc.peak.black_ice_probability);
        if (!(isNow && cur && severityForPercent(cur.risk_percent))) {
            forecastAlert = true;
            const peakPart = fc.peak !== first
                ? ` Peaks at ${Math.round(fc.peak.black_ice_probability)}% around ${fmtHour(fc.peak.time)}.` : '';
            add({
                id: `forecast:${first.time}:${sev}`, kind: 'forecast', icon: '🕒', severity: sev,
                title: `Ice risk turns ${levelWord(severityForPercent(first.black_ice_probability) || sev).toLowerCase()} ${isNow ? 'now' : `around ${fmtHour(first.time)}`}`,
                where: here, when: whenText(first.time, now), whenTime: firstTime || now,
                detail: `${Math.round(first.black_ice_probability)}% at ${fmtTemp(first.temperature)}.${peakPart}`,
                source: `24-hour forecast${data.forecast.source ? ` (${data.forecast.source})` : ''}`,
            });
        }
    }

    // Bridges: the ones at risk now, each with its road and distance
    const bridges = (data.bridges?.bridges || []).filter(b => b?.freeze);
    const bridgeSev = { critical: 'high', high: 'high', moderate: 'moderate' };
    const riskyBridges = bridges.filter(b => bridgeSev[b.freeze.freeze_risk]).slice(0, 6);
    riskyBridges.forEach(b => {
        const sev = bridgeSev[b.freeze.freeze_risk];
        add({
            id: `bridge:${b.osm_id || b.name}:${sev}`, kind: 'bridge', icon: '🌉', severity: sev,
            title: b.name,
            where: [b.road && b.road !== b.name ? b.road : null, Number.isFinite(b.distance_mi) ? `${fmtDist(b.distance_mi)} away` : null].filter(Boolean).join(' · ') || here,
            when: 'Now', whenTime: now,
            detail: `${b.freeze.freeze_risk === 'critical' ? 'Ice likely' : sev === 'high' ? 'High risk' : 'Watch for ice'}. Deck about ${fmtTemp(b.freeze.estimated_deck_temp_f)}.`,
            source: 'Bridge freeze estimate',
        });
    });

    // Bridges later: when the forecast drops below the air temperature at which decks can ice
    const bridgeFreezeF = data.bridges?.general?.bridge_freeze_temp_f;
    if (!riskyBridges.length && Number.isFinite(bridgeFreezeF) && data.forecast?.hours?.length) {
        const cold = futureHours(data.forecast.hours, now).find(h => Number.isFinite(h.temperature) && h.temperature <= bridgeFreezeF);
        if (cold) {
            const names = bridges.slice(0, 3).map(b => b.name);
            const sev = severityForPercent(cold.black_ice_probability) || 'moderate';
            add({
                id: `bridge-later:${cold.time}`, kind: 'bridge', icon: '🌉', severity: sev,
                title: `Bridges may ice from about ${fmtHour(cold.time)}`,
                where: names.length ? names.join(', ') : 'Bridges and overpasses near you',
                when: whenText(cold.time, now), whenTime: toDate(cold.time) || now,
                detail: `Air is forecast to reach ${fmtTemp(cold.temperature)}. Bridge decks can ice below about ${fmtTemp(bridgeFreezeF)}.`,
                source: 'Bridge freeze estimate + forecast',
            });
        }
    }

    // Overnight freeze model, only when the forecast did not already cover it
    const on = data.overnight;
    if (!forecastAlert && on && !on.unavailable && on.will_freeze_tonight && on.freeze_time) {
        const lvl = String(on.risk_level || '').toUpperCase();
        const sev = lvl === 'CRITICAL' || lvl === 'HIGH' ? 'high' : lvl === 'MODERATE' ? 'moderate' : null;
        add({
            id: `overnight:${on.freeze_time}:${sev}`, kind: 'overnight', icon: '🌙', severity: sev,
            title: `Roads may freeze around ${fmtHour(on.freeze_time)}`, where: here,
            when: whenText(on.freeze_time, now), whenTime: toDate(on.freeze_time) || now,
            detail: Number.isFinite(on.minimum_temp_f) ? `Low near ${fmtTemp(on.minimum_temp_f)}. Timing is estimated.` : 'Timing is estimated.',
            source: 'Overnight freeze estimate',
        });
    }

    // Freezing rain, sleet or snow now
    const p = data.precip;
    if (p) {
        const lvl = String(p.black_ice_risk || '').toLowerCase();
        const sev = p.current_type === 'freezing_rain' || lvl === 'critical' || lvl === 'high' ? 'high' : lvl === 'moderate' ? 'moderate' : null;
        const type = String(p.current_type || 'precipitation').replace(/_/g, ' ');
        add({
            id: `precip:${p.current_type}:${sev}`, kind: 'precip', icon: '🌨️', severity: sev,
            title: `${type.charAt(0).toUpperCase()}${type.slice(1)} falling`, where: here, when: 'Now', whenTime: now,
            detail: convertUnitsInText(p.warning_message || 'Wet or icy patches can form quickly.'),
            source: 'Precipitation type',
        });
    }

    // Ice reports and crashes from live traffic
    const sig = data.traffic?.ice_signal;
    if (sig?.message) {
        add({
            id: `traffic:${sig.message}`, kind: 'traffic', icon: '🚨', severity: sig.level === 'high' ? 'high' : 'moderate',
            title: (data.traffic.incidents || []).some(i => i.is_ice) ? 'Ice reported on the road' : 'Crashes in freezing weather',
            where: (data.traffic.incidents || []).find(i => i.is_ice)?.from || here, when: 'Now', whenTime: now,
            detail: convertUnitsInText(sig.message.replace(/^[^\w]+/u, '')), source: 'Live traffic (TomTom)',
        });
    }

    // Saved routes
    (data.routes || []).forEach(r => {
        if (!r?.route || !r.peak) return;
        const sev = severityForPercent(r.peak.percent);
        const start = r.firstRisky || r.peak;
        add({
            id: `route:${r.route.id}:${start.time}:${sev}`, kind: 'route', icon: '🛣️', severity: sev,
            title: `${r.route.name}: ${levelWord(sev || 'moderate').toLowerCase()} risk ${whenText(start.time, now) === 'Now' ? 'now' : `around ${fmtHour(start.time)}`}`,
            where: `${r.route.from.name} to ${r.route.to.name}`, when: whenText(start.time, now), whenTime: toDate(start.time) || now,
            detail: `Highest risk on this route is ${Math.round(r.peak.percent)}% around ${fmtHour(r.peak.time)}.`,
            source: 'Saved route forecast',
        });
    });

    const allowed = settings.alertLevel === 'high' ? ['high'] : ['high', 'moderate'];
    return out
        .filter(a => allowed.includes(a.severity))
        .sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]
            || (a.whenTime?.getTime?.() ?? 0) - (b.whenTime?.getTime?.() ?? 0));
}

// ---------- Rendering and notifying ----------

const DriverAlerts = (() => {
    const notified = new Set((() => {
        try { return JSON.parse(sessionStorage.getItem('bi-notified') || '[]'); } catch { return []; }
    })());
    let lastList = [];
    let audioCtx = null;

    function beep() {
        try {
            audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
            [0, 0.25].forEach(offset => {
                const osc = audioCtx.createOscillator();
                const gain = audioCtx.createGain();
                osc.frequency.value = 880;
                gain.gain.setValueAtTime(0.0001, audioCtx.currentTime + offset);
                gain.gain.exponentialRampToValueAtTime(0.2, audioCtx.currentTime + offset + 0.02);
                gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + offset + 0.2);
                osc.connect(gain).connect(audioCtx.destination);
                osc.start(audioCtx.currentTime + offset);
                osc.stop(audioCtx.currentTime + offset + 0.22);
            });
        } catch { /* audio blocked until the user taps the page */ }
    }

    function notify(newAlerts, settings) {
        if (!newAlerts.length || inQuietHours(settings)) return;
        const top = newAlerts[0];
        if (typeof showAlert === 'function') {
            showAlert(`${top.icon} ${top.title}${newAlerts.length > 1 ? ` (+${newAlerts.length - 1} more in Alerts)` : ''}`,
                top.severity === 'high' ? 'error' : 'warning');
        }
        if (settings.vibrationEnabled && typeof navigator !== 'undefined' && 'vibrate' in navigator) {
            navigator.vibrate(top.severity === 'high' ? [200, 100, 200] : [150]);
        }
        if (settings.soundEnabled) beep();
    }

    function card(a) {
        return `<div class="driver-alert ${a.severity}">
            <div class="driver-alert-icon">${a.icon}</div>
            <div class="driver-alert-body">
                <div class="driver-alert-top">
                    <span class="driver-alert-badge ${a.severity}">${levelWord(a.severity)}</span>
                    <span class="driver-alert-when">${escapeHtml(a.when)}</span>
                </div>
                <div class="driver-alert-title">${escapeHtml(a.title)}</div>
                <div class="driver-alert-where">📍 ${escapeHtml(a.where)}</div>
                ${a.detail ? `<div class="driver-alert-detail">${escapeHtml(a.detail)}</div>` : ''}
                <div class="driver-alert-source">${escapeHtml(a.source)}</div>
            </div>
        </div>`;
    }

    function render(list, settings) {
        const el = document.getElementById('alerts-list');
        const summary = document.getElementById('alerts-summary');
        const badge = document.getElementById('alerts-badge');
        if (badge) {
            badge.textContent = list.length > 9 ? '9+' : String(list.length);
            badge.style.display = list.length ? '' : 'none';
            badge.classList.toggle('high', list.some(a => a.severity === 'high'));
        }
        if (summary) {
            const high = list.filter(a => a.severity === 'high').length;
            summary.textContent = !list.length
                ? (settings.alertLevel === 'high' ? 'No high-risk ice warnings near you right now.' : 'No ice warnings near you right now.')
                : `${list.length} warning${list.length > 1 ? 's' : ''}${high ? `, ${high} high risk` : ''}`;
        }
        const quiet = document.getElementById('alerts-quiet');
        if (quiet) {
            quiet.style.display = inQuietHours(settings) ? '' : 'none';
            quiet.textContent = `🌙 Quiet hours until ${fmtClock(settings.quietEnd)}. Warnings still show here without sound or vibration.`;
        }
        if (!el) return;
        el.innerHTML = list.length ? list.map(card).join('')
            : `<div class="alerts-empty">
                <div class="alerts-empty-icon">✅</div>
                <div>Nothing at your alert level for ${escapeHtml(AlertData.locationName || 'your area')}${AlertData.routes.length ? ' or your saved routes' : ''}.</div>
                <div class="alerts-empty-note">This is not an all-clear. Bridges, ramps and shaded roads can still ice.</div>
            </div>`;
        const updated = document.getElementById('alerts-updated');
        if (updated) updated.textContent = AlertData.updatedAt ? `Checked ${fmtTime(AlertData.updatedAt)}` : '';
    }

    function refresh() {
        const settings = AppSettings.get();
        AlertData.updatedAt = new Date();
        lastList = buildDriverAlerts(AlertData, settings);
        render(lastList, settings);
        const fresh = lastList.filter(a => !notified.has(a.id));
        fresh.forEach(a => notified.add(a.id));
        try { sessionStorage.setItem('bi-notified', JSON.stringify([...notified].slice(-200))); } catch { /* ignore */ }
        notify(fresh, settings);
    }

    // Data arrives from several requests at once; draw once they settle
    let timer = null;
    function update(key, value) {
        if (key) AlertData[key] = value;
        clearTimeout(timer);
        timer = setTimeout(refresh, 400);
    }

    return { update, refresh, rerender: () => render(lastList = buildDriverAlerts(AlertData, AppSettings.get()), AppSettings.get()), list: () => lastList };
})();
