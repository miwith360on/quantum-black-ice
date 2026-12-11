// Black Ice: the Settings tab.
// Draws the settings and saves each change at once (no Save button). mobile.js listens with
// AppSettings.onChange and applies the change to the rest of the app.

const SettingsTab = (() => {
    let built = false;

    const seg = (key, options) => `<div class="seg" data-setting="${key}">${options.map(([v, label]) =>
        `<button type="button" class="seg-btn" data-value="${v}">${label}</button>`).join('')}</div>`;
    const toggle = (key) => `<label class="set-toggle"><input type="checkbox" data-setting="${key}"><span></span></label>`;
    const row = (label, control, hint = '') => `<div class="set-row"><div class="set-row-text"><div class="set-row-label">${label}</div>${hint ? `<div class="set-row-hint">${hint}</div>` : ''}</div><div class="set-row-control">${control}</div></div>`;
    const placeSearch = (id, placeholder) => `<div class="place-search" id="${id}">
        <input type="search" class="setting-input" placeholder="${placeholder}" autocomplete="off">
        <div class="place-results"></div></div>`;

    function html() {
        return `
        <section class="set-section">
            <h3 class="set-title">📍 Locations</h3>
            ${row('Start with', seg('startLocation', [['gps', 'My location'], ['home', 'Home']]), 'Where the app looks when it opens.')}
            <div class="set-block">
                <div class="set-row-label">Home</div>
                <div class="set-home" id="set-home-current"></div>
                ${placeSearch('set-home-search', 'Search a town or address')}
            </div>
            <div class="set-block">
                <div class="set-row-label">Saved routes</div>
                <div class="set-row-hint">Each route's ice risk shows on the Forecast tab, and warnings for it show in Alerts. Up to 5.</div>
                <div id="set-routes-list"></div>
                <div class="route-form" id="route-form">
                    <input type="text" class="setting-input" id="route-name" placeholder="Name, like Work commute" maxlength="60">
                    ${placeSearch('route-from', 'From')}
                    ${placeSearch('route-to', 'To')}
                    <button type="button" class="btn-primary small" id="route-add">Add route</button>
                </div>
            </div>
        </section>

        <section class="set-section">
            <h3 class="set-title">🔔 Alerts</h3>
            ${row('Warn me at', seg('alertLevel', [['moderate', 'Moderate+'], ['high', 'High only']]), 'Moderate is 30% ice risk or more. High is 60% or more.')}
            ${row('Quiet hours', toggle('quietHoursEnabled'), 'No sound or vibration overnight. Warnings still show in Alerts.')}
            <div class="set-row set-sub" id="quiet-times">
                <label>From <input type="time" class="setting-input time" data-setting="quietStart"></label>
                <label>to <input type="time" class="setting-input time" data-setting="quietEnd"></label>
            </div>
            ${row('Sound', toggle('soundEnabled'))}
            ${row('Vibration', toggle('vibrationEnabled'), 'On phones that support it.')}
        </section>

        <section class="set-section">
            <h3 class="set-title">📏 Units</h3>
            <div class="set-quick">
                <button type="button" class="chip-btn" data-preset="us">US (°F, mi, mph)</button>
                <button type="button" class="chip-btn" data-preset="metric">Metric (°C, km, km/h)</button>
            </div>
            ${row('Temperature', seg('tempUnit', [['F', '°F'], ['C', '°C']]))}
            ${row('Distance', seg('distanceUnit', [['mi', 'mi'], ['km', 'km']]))}
            ${row('Wind speed', seg('windUnit', [['mph', 'mph'], ['kmh', 'km/h'], ['ms', 'm/s']]))}
            ${row('Time', seg('timeFormat', [['12', '12-hour'], ['24', '24-hour']]))}
        </section>

        <section class="set-section">
            <h3 class="set-title">🎨 Display</h3>
            ${row('Dark mode', toggle('darkMode'))}
            ${row('Map style', `<select class="setting-select" data-setting="mapStyle">
                <option value="street">Street</option><option value="dark">Dark</option><option value="light">Light</option></select>`)}
            ${row('Open the app on', `<select class="setting-select" data-setting="startTab">
                <option value="home">Home</option><option value="map">Map</option><option value="forecast">24 Hour Forecast</option><option value="alerts">Alerts</option></select>`)}
        </section>

        <section class="set-section">
            <h3 class="set-title">🔄 Updates</h3>
            ${row('Auto-refresh', toggle('autoRefreshEnabled'), 'The refresh button at the top always works.')}
            ${row('Every', `<select class="setting-select" data-setting="refreshMinutes">
                ${SETTING_CHOICES.refreshMinutes.map(m => `<option value="${m}">${m} min</option>`).join('')}</select>`, 'When the battery is under 20% and not charging, it waits at least 5 minutes.')}
        </section>

        <section class="set-section">
            <h3 class="set-title">ℹ️ About</h3>
            <div class="set-about">
                <strong>Winter Watch</strong><br>
                Black ice warnings for drivers in Michigan, the Midwest and beyond.<br>
                <small>Settings are saved on this device.</small>
            </div>
            <div class="set-credits">
                <h4>Where the data comes from</h4>
                <ul>
                    <li><strong>National Weather Service (NOAA):</strong> forecasts, weather alerts and rain or snow type</li>
                    <li><strong>Open-Meteo:</strong> hourly forecast, current conditions and the temperature map. <a href="https://open-meteo.com/" target="_blank" rel="noopener">Weather data by Open-Meteo.com</a> (CC BY 4.0)</li>
                    <li><strong>OpenWeather:</strong> current conditions, when available</li>
                    <li><strong>Michigan DOT road sensors:</strong> pavement temperatures, shared through the Iowa Environmental Mesonet</li>
                    <li><strong>Synoptic Data (MesoWest):</strong> road sensors outside Michigan</li>
                    <li><strong>Iowa Environmental Mesonet:</strong> NEXRAD radar from the National Weather Service</li>
                    <li><strong>RainViewer:</strong> radar</li>
                    <li><strong>TomTom:</strong> traffic, crashes and road hazards</li>
                    <li><strong>OpenStreetMap:</strong> bridges and overpasses (through Overpass) and address search (through Nominatim). <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a></li>
                    <li><strong>Map tiles:</strong> OpenStreetMap and CARTO; satellite imagery from Esri, Maxar and Earthstar Geographics</li>
                </ul>
                <h4>Built with</h4>
                <ul>
                    <li><strong>Railway:</strong> hosts the app</li>
                    <li><strong>Leaflet:</strong> the map</li>
                    <li><strong>Socket.IO:</strong> live updates</li>
                    <li><strong>Google Fonts:</strong> the Inter typeface</li>
                </ul>
            </div>
            <button type="button" class="btn-secondary" id="settings-reset">Reset all settings</button>
        </section>`;
    }

    function sync() {
        const s = AppSettings.get();
        const root = document.getElementById('settings-content');
        if (!root) return;
        root.querySelectorAll('.seg[data-setting]').forEach(el => {
            el.querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('active', String(s[el.dataset.setting]) === b.dataset.value));
        });
        root.querySelectorAll('input[type="checkbox"][data-setting]').forEach(el => { el.checked = !!s[el.dataset.setting]; });
        root.querySelectorAll('select[data-setting], input[type="time"][data-setting]').forEach(el => {
            if (document.activeElement !== el) el.value = String(s[el.dataset.setting]);
        });
        const homeBtn = root.querySelector('.seg[data-setting="startLocation"] .seg-btn[data-value="home"]');
        if (homeBtn) homeBtn.disabled = !s.home;
        const quiet = document.getElementById('quiet-times');
        if (quiet) quiet.style.display = s.quietHoursEnabled ? '' : 'none';
        const refreshSel = root.querySelector('select[data-setting="refreshMinutes"]');
        if (refreshSel) refreshSel.disabled = !s.autoRefreshEnabled;

        const home = document.getElementById('set-home-current');
        if (home) {
            home.innerHTML = s.home
                ? `<span>🏠 ${escapeHtml(s.home.name)}</span> <button type="button" class="link-btn" id="home-clear">Remove</button>`
                : '<span class="set-row-hint">No home saved yet.</span>';
        }
        const list = document.getElementById('set-routes-list');
        if (list) {
            list.innerHTML = s.routes.map(r => `<div class="route-item">
                <div><div class="route-item-name">🛣️ ${escapeHtml(r.name)}</div>
                <div class="set-row-hint">${escapeHtml(r.from.name)} to ${escapeHtml(r.to.name)}</div></div>
                <button type="button" class="link-btn" data-route-remove="${escapeHtml(r.id)}">Remove</button></div>`).join('');
        }
        const form = document.getElementById('route-form');
        if (form) form.style.display = s.routes.length >= 5 ? 'none' : '';
    }

    // Town or address search through OpenStreetMap (the same service the app already uses)
    function wirePlaceSearch(id, onPick) {
        const box = document.getElementById(id);
        if (!box) return;
        const input = box.querySelector('input');
        const results = box.querySelector('.place-results');
        let timer = null;
        let seq = 0;
        box.picked = null;
        input.addEventListener('input', () => {
            box.picked = null;
            clearTimeout(timer);
            const q = input.value.trim();
            if (q.length < 3) { results.innerHTML = ''; return; }
            timer = setTimeout(async () => {
                const mine = ++seq;
                try {
                    const res = await fetch(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=json&limit=5`);
                    const data = await res.json();
                    if (mine !== seq) return;
                    results.innerHTML = (data || []).map((p, i) => `<button type="button" class="place-result" data-i="${i}">${escapeHtml(p.display_name)}</button>`).join('')
                        || '<div class="set-row-hint">No places found.</div>';
                    results.querySelectorAll('.place-result').forEach(btn => btn.addEventListener('click', () => {
                        const p = data[Number(btn.dataset.i)];
                        const place = { name: p.display_name.split(',').slice(0, 2).join(',').trim(), lat: parseFloat(p.lat), lng: parseFloat(p.lon) };
                        results.innerHTML = '';
                        input.value = place.name;
                        box.picked = place;
                        onPick(place, box);
                    }));
                } catch {
                    if (mine === seq) results.innerHTML = '<div class="set-row-hint">Search is unavailable right now.</div>';
                }
            }, 400);
        });
    }

    function wire(root) {
        root.addEventListener('click', (e) => {
            const segBtn = e.target.closest('.seg-btn');
            if (segBtn && !segBtn.disabled) {
                const key = segBtn.closest('.seg').dataset.setting;
                const value = key === 'refreshMinutes' ? Number(segBtn.dataset.value) : segBtn.dataset.value;
                AppSettings.set({ [key]: value });
                return;
            }
            const preset = e.target.closest('[data-preset]');
            if (preset) {
                AppSettings.set(preset.dataset.preset === 'metric'
                    ? { tempUnit: 'C', distanceUnit: 'km', windUnit: 'kmh', timeFormat: '24' }
                    : { tempUnit: 'F', distanceUnit: 'mi', windUnit: 'mph', timeFormat: '12' });
                return;
            }
            if (e.target.id === 'home-clear') { AppSettings.set({ home: null }); return; }
            const remove = e.target.closest('[data-route-remove]');
            if (remove) {
                AppSettings.set({ routes: AppSettings.get().routes.filter(r => r.id !== remove.dataset.routeRemove) });
                return;
            }
            if (e.target.id === 'settings-reset') {
                if (confirm('Reset every setting to the default? Your home and saved routes will be removed.')) AppSettings.reset();
            }
        });
        root.addEventListener('change', (e) => {
            const el = e.target;
            const key = el.dataset?.setting;
            if (!key) return;
            if (el.type === 'checkbox') AppSettings.set({ [key]: el.checked });
            else if (key === 'refreshMinutes') AppSettings.set({ [key]: Number(el.value) });
            else AppSettings.set({ [key]: el.value });
        });

        wirePlaceSearch('set-home-search', (place, box) => {
            AppSettings.set({ home: place });
            box.querySelector('input').value = '';
            if (typeof showAlert === 'function') showAlert(`🏠 Home set to ${place.name}`, 'success');
        });
        wirePlaceSearch('route-from', () => {});
        wirePlaceSearch('route-to', () => {});
        document.getElementById('route-add')?.addEventListener('click', () => {
            const from = document.getElementById('route-from').picked;
            const to = document.getElementById('route-to').picked;
            if (!from || !to) {
                if (typeof showAlert === 'function') showAlert('Pick a start and an end from the search results first.', 'warning');
                return;
            }
            const nameEl = document.getElementById('route-name');
            const name = nameEl.value.trim() || `${from.name.split(',')[0]} to ${to.name.split(',')[0]}`;
            AppSettings.set({ routes: [...AppSettings.get().routes, { id: `r${Date.now()}`, name, from, to }] });
            nameEl.value = '';
            ['route-from', 'route-to'].forEach(id => {
                const box = document.getElementById(id);
                box.picked = null;
                box.querySelector('input').value = '';
            });
        });
    }

    function init() {
        const root = document.getElementById('settings-content');
        if (!root || built) return;
        root.innerHTML = html();
        wire(root);
        built = true;
        sync();
        AppSettings.onChange(sync);
    }

    return { init, sync };
})();
