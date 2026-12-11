// Mobile PWA - Main JavaScript
// Quantum Black Ice Detection System - Mobile Version

// Configuration with overrides
const __params = new URLSearchParams(window.location.search);
const __API_OVERRIDE = __params.get('api');
const __WS_OVERRIDE = __params.get('ws');

const API_BASE = (typeof window !== 'undefined' && window.API_BASE_URL)
    ? window.API_BASE_URL
    : (__API_OVERRIDE || (window.location.origin.includes('localhost') 
        ? 'http://localhost:5000' 
        : window.location.origin));

const WS_BASE = (typeof window !== 'undefined' && window.WS_BASE_URL)
    ? window.WS_BASE_URL
    : (__WS_OVERRIDE || API_BASE);

// App version for cache detection
const APP_VERSION = '3.1.2';

console.log('🔧 API_BASE configured as:', API_BASE);
console.log('🌍 Current origin:', window.location.origin);
console.log('📱 App version:', APP_VERSION);

// Developer badge (version + API server). Hidden for normal users; add ?debug=1 to the URL to show it.
try {
    const badge = document.getElementById('env-badge');
    const debug = new URLSearchParams(window.location.search).has('debug');
    if (badge && !debug) badge.style.display = 'none';
    if (badge && debug) {
        const txt = document.getElementById('env-text');
        txt.textContent = `UI ${APP_VERSION} • API ${(API_BASE.replace('https://','')).split('?')[0]}`;
        badge.style.display = 'flex';
    }
} catch(e) { /* ignore */ }

// Dark mode comes from Settings (applied before anything draws)
function applyTheme(settings = AppSettings.get()) {
    document.documentElement.classList.toggle('theme-light', !settings.darkMode);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', settings.darkMode ? '#1a1a2e' : '#f1f5f9');
}
applyTheme();

// Check if accuracy upgrades are available
if (typeof getAccuracyUpgrades !== 'function') {
    console.error('❌ CRITICAL: Accuracy upgrade functions missing! Browser cache issue detected.');
    console.warn('🔄 Please do a hard refresh: Ctrl+Shift+R (Windows) or Cmd+Shift+R (Mac)');
    
    // Show alert to user
    setTimeout(() => {
        if (typeof showAlert === 'function') {
            showAlert('⚠️ App update detected! Please refresh your browser (Ctrl+Shift+R) to load new features.', 'warning');
        } else {
            alert('⚠️ App update detected! Please refresh your browser (Ctrl+Shift+R or pull down to refresh on mobile) to load new accuracy features.');
        }
    }, 2000);
} else {
    console.log('✅ Accuracy upgrades loaded successfully');
}

// Global state
let map = null;
let socket = null;
let currentLocation = { lat: null, lng: null };
let userMarker = null;
let radarLayer = null;
let temperatureLayer = null;
let windLayer = null;
let satelliteLayer = null;
let trafficLayer = null;

let currentView = 'home';
let baseLayer = null;
// Where the current location came from; GPS tracking only moves the app when this is 'gps'
let locationSource = 'gps';

// Initialize app when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    console.log('🌨️ Black Ice Alert PWA initializing...');
    initializeApp();
});

// Main initialization
async function initializeApp() {
    // Test API connection first
    await testAPIConnection();
    
    // Register service worker
    registerServiceWorker();
    
    // Initialize map
    initializeMap();
    
    const settings = AppSettings.get();
    if (settings.startLocation === 'home' && settings.home) {
        // Start at the saved home (Settings > Locations)
        setLocation(settings.home.lat, settings.home.lng, settings.home.name, 'home');
    } else {
        // Show manual location option immediately
        showManualLocationPrompt();

        // Try to get user location (will override manual if successful)
        getUserLocation();
    }
    
    // Initialize WebSocket
    initializeWebSocket();
    
    // Check ML model status
    checkMLStatus();
    
    // Setup event listeners
    setupEventListeners();
    SettingsTab.init();
    AppSettings.onChange(onSettingsChanged);

    // Open on the tab chosen in Settings
    switchView(settings.startTab);

    // Start periodic updates
    startPeriodicUpdates();
    
    // Initialize performance optimizations
    initBatteryMonitoring();
    precacheAssets();
    startBackgroundLocationTracking();
    
    console.log('✅ App initialized successfully');
}

// Test API connection
async function testAPIConnection() {
    console.log('🔍 Testing API connection to:', API_BASE);
    try {
        const response = await fetch(`${API_BASE}/api/health`);
        if (response.ok) {
            const data = await response.json();
            console.log('✅ API health check passed:', data);
        } else {
            console.error('❌ API health check failed:', response.status, response.statusText);
            showAlert('Cannot connect to server. Please check your connection.', 'error');
        }
    } catch (error) {
        console.error('❌ API connection error:', error);
        showAlert(`Server connection failed: ${error.message}`, 'error');
    }
}

// Register Service Worker for PWA
function registerServiceWorker() {
    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('/sw.js')
            .then(registration => {
                console.log('✅ Service Worker registered:', registration.scope);
                
                // Check for updates
                registration.addEventListener('updatefound', () => {
                    const newWorker = registration.installing;
                    newWorker.addEventListener('statechange', () => {
                        if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
                            showAlert('Update available! Refresh to get the latest version.', 'info');
                        }
                    });
                });
            })
            .catch(error => {
                console.error('❌ Service Worker registration failed:', error);
            });
    }
}

// Helper function to use default location
function useDefaultLocation(reason) {
    console.log('📍 Using default location:', reason);
    // If the background tracker already found the real position, keep it
    if (currentLocation.lat && currentLocation.lng) {
        const label = document.getElementById('location-text')?.textContent || '';
        if (label.includes('Getting location')) {
            updateLocationText(`${currentLocation.lat.toFixed(4)}, ${currentLocation.lng.toFixed(4)}`);
            reverseGeocode(currentLocation.lat, currentLocation.lng).catch(() => {});
        }
        return;
    }
    currentLocation.lat = 42.3314;
    currentLocation.lng = -83.0458;
    updateLocationText('Detroit, MI (default)');
    
    // Update map to default location
    map.setView([currentLocation.lat, currentLocation.lng], 12);
    
    // Add marker for default location
    if (userMarker) {
        map.removeLayer(userMarker);
    }
    userMarker = L.marker([currentLocation.lat, currentLocation.lng], {
        icon: L.divIcon({
            className: 'user-location-marker',
            html: '<div style="background: #FF6B6B; width: 16px; height: 16px; border-radius: 50%; border: 3px solid white; box-shadow: 0 2px 8px rgba(0,0,0,0.3);"></div>',
            iconSize: [22, 22]
        })
    }).addTo(map);
    
    showAlert(reason + ' Using Detroit, MI. You can manually set your location.', 'warning');
    showManualLocationPrompt();
    
    // Fetch weather data for default location
    fetchWeatherData();
}

// Initialize Leaflet map
function initializeMap() {
    map = L.map('map', {
        zoomControl: false,
        attributionControl: false
    }).setView([42.3314, -83.0458], 10); // Default to Detroit
    
    // Base map in the style chosen in Settings
    applyBaseLayer();
    const credits = L.control.attribution({ position: 'bottomleft', prefix: false }).addTo(map);
    // Credits stay on one short line; a tap shows them in full
    const creditsEl = credits.getContainer();
    L.DomEvent.disableClickPropagation(creditsEl);
    creditsEl.addEventListener('click', (e) => {
        if (e.target.tagName !== 'A') creditsEl.classList.toggle('expanded');
    });
    
    console.log('🗺️ Map initialized');
}

// Get user's GPS location
async function getUserLocation() {
    if (!navigator.geolocation) {
        console.error('Geolocation not supported');
        updateLocationText('Location not available');
        showManualLocationPrompt();
        return;
    }
    
    // Check permission status first
    if (navigator.permissions) {
        try {
            const permissionStatus = await navigator.permissions.query({ name: 'geolocation' });
            console.log('📍 Geolocation permission:', permissionStatus.state);
            
            if (permissionStatus.state === 'denied') {
                console.warn('⚠️ Location permission denied by user');
                showAlert('📍 Location access denied. Please enable in browser settings or enter location manually.', 'warning');
                showManualLocationPrompt();
                return;
            }
        } catch (e) {
            console.log('⚠️ Permission API not available, proceeding with location request');
        }
    }
    
    updateLocationText('Getting location...');
    console.log('📍 Requesting location...');
    
    // Show helpful message for network access
    const isLocalIP = window.location.hostname.match(/^192\.168\.|^10\.|^172\.(1[6-9]|2[0-9]|3[01])\./);
    if (isLocalIP) {
        console.log('💡 Accessing via local IP - some browsers may block geolocation');
        showAlert('💡 If location prompt doesn\'t appear, try accessing via localhost or use manual entry', 'info');
    }
    
    // Add manual timeout fallback (in case browser timeout fails)
    let locationTimeout = setTimeout(() => {
        console.warn('⏰ Manual location timeout triggered (15s)');
        useDefaultLocation('Location request timed out after 15 seconds.');
    }, 15000);
    
    navigator.geolocation.getCurrentPosition(
        async (position) => {
            clearTimeout(locationTimeout);
            locationSource = 'gps';
            currentLocation.lat = position.coords.latitude;
            currentLocation.lng = position.coords.longitude;
            
            console.log('✅ Location obtained:', currentLocation);
            
            // Update location text immediately with coordinates
            updateLocationText(`${currentLocation.lat.toFixed(4)}, ${currentLocation.lng.toFixed(4)}`);
            showAlert('✅ Location detected successfully!', 'success');
            
            // Update map
            map.setView([currentLocation.lat, currentLocation.lng], 12);
            
            // Add user marker
            if (userMarker) {
                map.removeLayer(userMarker);
            }
            
            userMarker = L.marker([currentLocation.lat, currentLocation.lng], {
                icon: L.divIcon({
                    className: 'user-location-marker',
                    html: '<div style="background: #007AFF; width: 16px; height: 16px; border-radius: 50%; border: 3px solid white; box-shadow: 0 2px 8px rgba(0,0,0,0.3);"></div>',
                    iconSize: [22, 22]
                })
            }).addTo(map);
            
            // Get location name (non-blocking)
            reverseGeocode(currentLocation.lat, currentLocation.lng).catch(err => {
                console.warn('Reverse geocoding failed, keeping coordinates:', err);
            });
            
            // Subscribe to WebSocket updates for this location
            if (socket && socket.connected) {
                socket.emit('subscribe_location', {
                    lat: currentLocation.lat,
                    lng: currentLocation.lng
                });
            }
            
            // Fetch weather data
            fetchWeatherData();
            
            // Fetch road risks if layer is enabled
            if (AppSettings.get().mapLayers.hazards) {
                fetchRoadRisks();
            }
        },
        (error) => {
            clearTimeout(locationTimeout);
            console.error('❌ Location error:', error);
            
            let errorMessage = 'Unable to get your location. ';
            
            switch(error.code) {
                case error.PERMISSION_DENIED:
                    errorMessage += 'Permission denied.';
                    console.error('📍 User denied location permission');
                    break;
                case error.POSITION_UNAVAILABLE:
                    errorMessage += 'Location unavailable.';
                    console.error('📍 Position unavailable');
                    break;
                case error.TIMEOUT:
                    errorMessage += 'Location request timed out.';
                    console.error('📍 Location timeout');
                    break;
                default:
                    errorMessage += 'Unknown error.';
            }
            
            useDefaultLocation(errorMessage);
        },
        {
            enableHighAccuracy: true,
            timeout: 10000, // 10 seconds timeout
            maximumAge: 300000 // 5 minutes
        }
    );
}

// Show manual location input
function showManualLocationPrompt() {
    const alertBanner = document.getElementById('alert-banner');
    const alertText = document.getElementById('alert-text');
    
    alertText.innerHTML = `
        <div style="width: 100%;">
            <div style="margin-bottom: 12px;">
                <strong>📍 Set Your Location</strong><br>
                <span style="font-size: 13px;">Enter your city or ZIP code, or use demo location</span>
            </div>
            <div style="display: flex; gap: 8px; flex-wrap: wrap; align-items: center;">
                <input type="text" id="manual-location-input" placeholder="e.g., New York, 10001" 
                       style="flex: 1; min-width: 180px; padding: 10px 12px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.3); background: rgba(0,0,0,0.3); color: white; font-size: 14px;">
                <button onclick="searchManualLocation()" 
                        style="padding: 10px 20px; background: linear-gradient(135deg, #4F46E5, #06B6D4); color: white; border: none; border-radius: 8px; cursor: pointer; font-weight: 600; font-size: 14px;">
                    🔍 Search
                </button>
                <button onclick="useDemoLocation()" 
                        style="padding: 10px 16px; background: rgba(255,255,255,0.1); color: white; border: 1px solid rgba(255,255,255,0.2); border-radius: 8px; cursor: pointer; font-size: 14px;">
                    🎯 Demo
                </button>
            </div>
        </div>
    `;
    
    alertBanner.style.display = 'flex';
    alertBanner.classList.remove('success', 'error', 'info');
    alertBanner.classList.add('warning');
    
    // Add enter key support
    setTimeout(() => {
        const input = document.getElementById('manual-location-input');
        if (input) {
            input.addEventListener('keypress', (e) => {
                if (e.key === 'Enter') {
                    searchManualLocation();
                }
            });
            input.focus();
        }
    }, 100);
}

// Search manual location
async function searchManualLocation() {
    const input = document.getElementById('manual-location-input');
    const query = input?.value.trim();
    
    if (!query) {
        showAlert('Please enter a location', 'warning');
        return;
    }
    
    showAlert('🔍 Searching for location...', 'info');
    
    try {
        const response = await fetch(
            `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}&format=json&limit=1`
        );
        const data = await response.json();
        
        if (data && data.length > 0) {
            currentLocation.lat = parseFloat(data[0].lat);
            currentLocation.lng = parseFloat(data[0].lon);
            locationSource = 'manual';
            
            console.log('✅ Manual location set:', currentLocation);
            
            updateLocationText(data[0].display_name.split(',')[0]);
            map.setView([currentLocation.lat, currentLocation.lng], 12);
            
            // Add marker
            if (userMarker) {
                map.removeLayer(userMarker);
            }
            
            userMarker = L.marker([currentLocation.lat, currentLocation.lng], {
                icon: L.divIcon({
                    className: 'user-location-marker',
                    html: '<div style="background: #10B981; width: 16px; height: 16px; border-radius: 50%; border: 3px solid white; box-shadow: 0 2px 8px rgba(0,0,0,0.3);"></div>',
                    iconSize: [22, 22]
                })
            }).addTo(map);
            
            // Fetch weather
            fetchWeatherData();
            
            showAlert('✅ Location set successfully!', 'success');
            
            // Close alert after 2 seconds
            setTimeout(() => {
                document.getElementById('alert-banner').style.display = 'none';
            }, 2000);
        } else {
            showAlert('❌ Location not found. Try a different search term.', 'error');
        }
    } catch (error) {
        console.error('Manual location search error:', error);
        showAlert('❌ Search failed. Please try again.', 'error');
    }
}

// Use default demo location
function useDemoLocation() {
    locationSource = 'demo';
    currentLocation.lat = 42.3314;
    currentLocation.lng = -83.0458;
    
    updateLocationText('Detroit, MI (Demo)');
    map.setView([currentLocation.lat, currentLocation.lng], 12);
    
    if (userMarker) {
        map.removeLayer(userMarker);
    }
    
    userMarker = L.marker([currentLocation.lat, currentLocation.lng], {
        icon: L.divIcon({
            className: 'user-location-marker',
            html: '<div style="background: #F59E0B; width: 16px; height: 16px; border-radius: 50%; border: 3px solid white; box-shadow: 0 2px 8px rgba(0,0,0,0.3);"></div>',
            iconSize: [22, 22]
        })
    }).addTo(map);
    
    fetchWeatherData();
    
    showAlert('✅ Using demo location (Detroit)', 'success');
    
    setTimeout(() => {
        document.getElementById('alert-banner').style.display = 'none';
    }, 2000);
}

// Make functions globally accessible
window.searchManualLocation = searchManualLocation;
window.useDemoLocation = useDemoLocation;

// Move the app to a saved place (home from Settings)
function setLocation(lat, lng, label, source) {
    locationSource = source;
    currentLocation.lat = lat;
    currentLocation.lng = lng;
    updateLocationText(label);
    map.setView([lat, lng], 12);
    if (userMarker) map.removeLayer(userMarker);
    userMarker = L.marker([lat, lng], {
        icon: L.divIcon({
            className: 'user-location-marker',
            html: '<div style="background: #10B981; width: 16px; height: 16px; border-radius: 50%; border: 3px solid white; box-shadow: 0 2px 8px rgba(0,0,0,0.3);"></div>',
            iconSize: [22, 22]
        })
    }).addTo(map);
    fetchWeatherData();
    if (AppSettings.get().mapLayers.hazards) fetchRoadRisks();
}

// Reverse geocode to get location name
async function reverseGeocode(lat, lng) {
    try {
        const response = await fetch(
            `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lng}&format=json`
        );
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        const a = data.address || {};
        const place = a.city || a.town || a.village || a.suburb || a.township || a.municipality || a.county;
        const state = a['ISO3166-2-lvl4'] ? a['ISO3166-2-lvl4'].split('-')[1] : a.state;
        if (!place) throw new Error('No place name');
        updateLocationText(state ? `${place}, ${state}` : place);
    } catch (error) {
        console.error('Reverse geocode error:', error);
        updateLocationText(`${lat.toFixed(2)}, ${lng.toFixed(2)}`);
    }
}

// Initialize WebSocket connection
function initializeWebSocket() {
    // Prefer polling on localhost/dev to avoid websocket upgrade errors with
    // Werkzeug dev server. Use real websockets in production.
    const wsTransports = (API_BASE.includes('localhost') || API_BASE.includes('127.0.0.1'))
        ? ['polling']
        : ['websocket', 'polling'];
    
    socket = io(WS_BASE, {
        transports: wsTransports,
        reconnection: true,
        reconnectionDelay: 1000,
        reconnectionAttempts: 5
    });
    
    socket.on('connect', () => {
        console.log('✅ WebSocket connected:', socket.id);
        updateConnectionStatus(true);
        
        // Subscribe to current location
        if (currentLocation.lat && currentLocation.lng) {
            socket.emit('subscribe_location', currentLocation);
        }
    });
    
    socket.on('disconnect', () => {
        console.log('❌ WebSocket disconnected');
        updateConnectionStatus(false);
    });
    
    socket.on('weather_update', (data) => {
        console.log('🌤️ Weather update:', data);
        updateWeatherDisplay(data);
    });
    
    socket.on('prediction_update', (data) => {
        console.log('🤖 Prediction update:', data);
        // The current card is updated only by the location-scoped weather request.
    });
    
    socket.on('radar_update', (data) => {
        console.log('📡 Radar update:', data);
        updateRadarLayers(data);
    });
    
    socket.on('weather_alert', (data) => {
        console.log('⚠️ Weather alert:', data);
        showAlert(data.message, data.severity);
    });
    
    socket.on('connect_error', (error) => {
        console.error('WebSocket connection error:', error);
        updateConnectionStatus(false);
    });
}

// Check ML model status
async function checkMLStatus() {
    try {
        const response = await fetch(`${API_BASE}/api/ml/model-info`);
        const data = await response.json();
        
        updateMLStatus(data);
    } catch (error) {
        console.error('ML status check failed:', error);
        updateMLStatus({ status: 'error', message: 'Connection error' });
    }
}

// Only the newest location request may update the on-screen risk.
let currentRiskRequest = 0;
let riskExpiryTimer;
const MAX_WEATHER_AGE_MS = 90 * 60 * 1000;
const MAX_WEATHER_FUTURE_MS = 5 * 60 * 1000;
const MAX_PAVEMENT_AGE_MS = 60 * 60 * 1000;

function pavementObservationTime(value, now = Date.now()) {
    const timestamp = Date.parse(value);
    return Number.isFinite(timestamp) && now - timestamp < MAX_PAVEMENT_AGE_MS
        && timestamp - now <= MAX_WEATHER_FUTURE_MS ? timestamp : null;
}

function riskObservationTime(value, now = Date.now()) {
    if (typeof value !== 'string') return null;
    const timestamp = Date.parse(value);
    if (!Number.isFinite(timestamp) || now - timestamp >= MAX_WEATHER_AGE_MS
        || timestamp - now > MAX_WEATHER_FUTURE_MS) return null;
    return timestamp;
}

function clearCurrentRisk(message, loading = false) {
    clearTimeout(riskExpiryTimer);
    DriverAlerts.update('current', null);
    document.getElementById('risk-circle').className = 'risk-circle';
    document.getElementById('risk-percentage').textContent = '--';
    document.getElementById('risk-label').textContent = loading ? 'Updating risk…' : 'Risk unavailable';
    document.getElementById('risk-pavement-source').textContent = '';
    const action = document.getElementById('risk-action-text');
    if (action) action.textContent = message;
    document.getElementById('confidence-bar').style.width = '0%';
    document.getElementById('confidence-value').textContent = '--';
}

async function fetchRiskJson(url, options = {}, timeoutMs = 20000) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const response = await fetch(url, { ...options, cache: 'no-store', signal: controller.signal });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return await response.json();
    } finally {
        clearTimeout(timeout);
    }
}

async function fetchPavementReading(lat, lng) {
    try {
        const data = await fetchRiskJson(
            `${API_BASE}/api/rwis/road-temp?lat=${lat}&lon=${lng}&radius_miles=25`, {}, 9500
        );
        const reading = data.road_temp || data.road_temp_data;
        return data.success && reading?.source === 'rwis_sensor' && Number.isFinite(reading.road_temp_f)
            && pavementObservationTime(reading.observation_time) !== null ? reading : null;
    } catch {
        return null;
    }
}

// Fetch weather data
async function fetchWeatherData() {
    const { lat, lng } = currentLocation;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    const requestId = ++currentRiskRequest;
    clearCurrentRisk('Checking the latest weather and nearby pavement readings.', true);
    refreshOutlook();
    try {
        const data = await fetchRiskJson(`${API_BASE}/api/weather/current?lat=${lat}&lon=${lng}`);
        if (requestId !== currentRiskRequest) return;
        if (riskObservationTime(data.timestamp) === null) throw new Error('Weather is stale or unverified');
        updateWeatherDisplay(data);
        const pavement = fetchPavementReading(lat, lng);
        void getPrediction(data, requestId, pavement);
        getAdvancedPredictions(data);
        getAccuracyUpgrades(data, pavement, requestId);
    } catch (error) {
        if (requestId !== currentRiskRequest) return;
        console.error('Weather fetch failed:', error);
        clearCurrentRisk('Fresh weather data is unavailable. This is not an all-clear.');
        for (const [id, value] of [['temp-text', fmtTemp(NaN)], ['humidity-text', '--%'], ['wind-text', fmtSpeed(NaN)]]) {
            document.getElementById(id).textContent = value;
        }
    }
}

// Get the current risk estimate
async function getPrediction(weatherData, requestId, pavement = null) {
    try {
        const pavementObservation = await pavement;
        if (requestId !== currentRiskRequest) return;
        const data = await fetchRiskJson(`${API_BASE}/api/ml/predict`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...weatherData, require_fresh_weather: true,
                pavement_observation: pavementObservation })
        });
        if (requestId !== currentRiskRequest) return;
        const observedAt = riskObservationTime(data.observed_at);
        if (data.success !== true || observedAt === null || !Number.isFinite(data.risk_percent)
            || !Number.isFinite(data.confidence) || typeof data.risk_level !== 'string') {
            throw new Error('Risk result unavailable');
        }
        const weatherExpiry = observedAt + MAX_WEATHER_AGE_MS;
        const measured = data.pavement_source === 'rwis_sensor';
        const pavementTime = measured ? pavementObservationTime(data.pavement_observed_at) : null;
        if (measured && (pavementTime === null || !Number.isFinite(data.pavement_distance_miles))) {
            // A response can age out while in flight. Re-score without that input.
            if (!pavementObservation) throw new Error('Invalid pavement data');
            void getPrediction(weatherData, requestId);
            return;
        }
        const pavementExpiry = measured ? pavementTime + MAX_PAVEMENT_AGE_MS : Infinity;
        updatePredictionDisplay(data);
        DriverAlerts.update('current', data);
        // Freeze watch projects this same score forward, with the same road temperature
        void getQFPMPrediction({ ...weatherData, road_temperature: data.factors?.road_temp_f });
        riskExpiryTimer = setTimeout(() => {
            if (requestId !== currentRiskRequest) return;
            if (pavementExpiry < weatherExpiry && Date.now() < weatherExpiry) {
                clearCurrentRisk('The pavement reading expired. Updating with a weather estimate.', true);
                void getPrediction(weatherData, requestId);
            } else {
                clearCurrentRisk('This weather observation expired. Risk cannot be verified.');
            }
        }, Math.max(0, Math.min(weatherExpiry, pavementExpiry) - Date.now()));
        getQuantumPrediction(weatherData);
    } catch (error) {
        if (requestId !== currentRiskRequest) return;
        console.error('Prediction failed:', error);
        clearCurrentRisk('There is not enough current weather or pavement data to estimate ice risk.');
    }
}

// Get Quantum prediction
async function getQuantumPrediction(weatherData) {
    try {
        const response = await fetch(`${API_BASE}/api/quantum/predict`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ weather_data: weatherData })
        });
        const data = await response.json();
        
        if (data.success && data.quantum_prediction) {
            updateQuantumDisplay(data.quantum_prediction);
        }
    } catch (error) {
        console.error('Quantum prediction failed:', error);
    }
}

// Update UI functions
function updateConnectionStatus(connected) {
    ['connection-status', 'alerts-connection'].forEach(id => {
        const statusEl = document.getElementById(id);
        if (!statusEl) return;
        statusEl.classList.toggle('connected', connected);
        statusEl.classList.toggle('error', !connected);
        statusEl.querySelector('.status-text').textContent = connected ? 'Live' : 'Offline';
    });
}

function updateLocationText(text) {
    document.getElementById('location-text').textContent = text;
    const place = document.getElementById('forecast-place');
    if (place && !/Getting location/.test(text)) place.textContent = `Ice risk and temperature for ${text}`;
    if (!/Getting location/.test(text)) DriverAlerts.update('locationName', text.replace(/ \((default|Demo)\)$/, ''));
}

function updateWeatherDisplay(data) {
    // Guard against missing data
    if (!data) {
        console.warn('⚠️ updateWeatherDisplay called without data');
        return;
    }
    
    rememberRender(updateWeatherDisplay, arguments);

    // Temperature and wind in the units chosen in Settings
    const temp = data.temperature ?? data.temp;
    document.getElementById('temp-text').textContent = fmtTemp(temp, 1);
    
    // Update humidity - round to whole number
    const humidity = data.humidity;
    const humidityText = Number.isFinite(humidity) ? Math.round(humidity) : '--';
    document.getElementById('humidity-text').textContent = `${humidityText}%`;
    
    const wind = data.wind_speed ?? data.wind;
    document.getElementById('wind-text').textContent = fmtSpeed(wind, 1);
}

function updatePredictionDisplay(data) {
    rememberRender(updatePredictionDisplay, arguments);
    const riskLevel = data.risk_level || data.prediction || 'Unknown';
    const confidence = data.confidence || 0;
    
    // Update risk circle
    const riskCircle = document.getElementById('risk-circle');
    const riskPercentage = document.getElementById('risk-percentage');
    const riskLabel = document.getElementById('risk-label');
    const riskActionText = document.getElementById('risk-action-text');
    
    // Map risk level to percentage
    const riskMap = {
        'Very Low': 5,
        'Low': 25,
        'Medium': 50,
        'High': 75,
        'Very High': 95
    };
    
    // Prefer the real number from the server; fall back to the level name
    let riskValue;
    if (typeof data.risk_percent === 'number') riskValue = data.risk_percent;
    else if (typeof data.risk === 'number') riskValue = Math.round(data.risk * 100);
    else if (typeof data.probability === 'number') riskValue = Math.round(data.probability * 100);
    else riskValue = riskMap[riskLevel] ?? 0;
    riskValue = Math.max(0, Math.min(100, riskValue));

    // Friendly label: "low_risk" -> "Low risk"
    const prettyLevel = String(riskLevel).replace(/_/g, ' ').toLowerCase().replace(/^\w/, c => c.toUpperCase());

    const pavementSource = document.getElementById('risk-pavement-source');
    if (pavementSource) {
        const road = data.factors?.road_temp_f;
        const temp = Number.isFinite(road) ? ` (${fmtTemp(road)})` : '';
        pavementSource.textContent = data.pavement_source === 'rwis_sensor'
            ? `Nearby pavement sensor${temp} · ${fmtDist(data.pavement_distance_miles)} away`
            : `Pavement estimated from weather${temp}`;
    }

    riskPercentage.textContent = `${riskValue}%`;
    riskLabel.textContent = /risk$/i.test(prettyLevel) ? prettyLevel : `${prettyLevel} risk`;
    
    // Update circle color
    riskCircle.className = 'risk-circle';
    if (riskValue < 30) riskCircle.classList.add('low');
    else if (riskValue < 60) riskCircle.classList.add('medium');
    else riskCircle.classList.add('high');

    if (riskActionText) {
        if (riskValue < 30) {
            riskActionText.textContent = 'Estimated risk is low, not an all-clear. Watch for ice on bridges and shaded roads.';
        } else if (riskValue < 60) {
            riskActionText.textContent = 'Use extra caution on bridges, ramps, and untreated roads. Allow more stopping distance and reduce speed.';
        } else if (riskValue < 80) {
            riskActionText.textContent = 'Black ice risk is elevated. Avoid unnecessary travel and treat overpasses and cold corners as hazardous.';
        } else {
            riskActionText.textContent = 'High risk for black ice. Delay travel if possible and avoid bridges, ramps, and shaded pavement.';
        }
    }
    
    // Update confidence bar
    const confidenceBar = document.getElementById('confidence-bar');
    const confidenceValue = document.getElementById('confidence-value');
    
    confidenceBar.style.width = `${confidence}%`;
    confidenceValue.textContent = `${Math.round(confidence)}%`;
    
    // Update prediction result
    const predictionResult = document.getElementById('prediction-result');
    let resultText = convertUnitsInText(data.message) || `Risk: ${prettyLevel} (${Math.round(confidence)}% confidence)`;
    
    // Add data freshness info if available
    if (data.data_freshness) {
        const freshness = data.data_freshness;
        if (freshness.freshness_penalty > 0.1) {
            resultText += `\n⚠️ Confidence reduced by ${Math.round(freshness.freshness_penalty * 100)}% due to ${freshness.explanation}`;
        }
    }
    
    predictionResult.textContent = resultText;
    
    // Display data freshness indicators (if available)
    if (data.data_freshness && typeof displayDataFreshness === 'function') {
        displayDataFreshness(data.data_freshness);
    }
    
    // Show feedback buttons (if available)
    if (typeof displayFeedbackButtons === 'function') {
        displayFeedbackButtons(data);
    }
}

function updateQuantumDisplay(quantumData) {
    const quantumSection = document.getElementById('quantum-section');
    
    if (!quantumSection) {
        // Create quantum section if it doesn't exist
        const aiSection = document.querySelector('.ai-prediction');
        const quantumHTML = `
            <div id="quantum-section" class="quantum-prediction">
                <div class="section-header">
                    <h3>⚛️ Quantum Analysis</h3>
                    <div class="quantum-badge">5-Qubit Circuit</div>
                </div>
                <div class="quantum-metrics">
                    <div class="quantum-metric">
                        <div class="metric-label">Quantum Probability</div>
                        <div class="metric-value" id="quantum-probability">--</div>
                    </div>
                    <div class="quantum-metric">
                        <div class="metric-label">Entropy</div>
                        <div class="metric-value" id="quantum-entropy">--</div>
                    </div>
                    <div class="quantum-metric">
                        <div class="metric-label">Confidence</div>
                        <div class="metric-value" id="quantum-confidence">--</div>
                    </div>
                </div>
                <div class="qubit-states">
                    <div class="qubit-state" id="qubit-temp">
                        <span class="qubit-icon">Q0</span>
                        <span class="qubit-label">Temp</span>
                    </div>
                    <div class="qubit-state" id="qubit-humidity">
                        <span class="qubit-icon">Q1</span>
                        <span class="qubit-label">Humidity</span>
                    </div>
                    <div class="qubit-state" id="qubit-wind">
                        <span class="qubit-icon">Q2</span>
                        <span class="qubit-label">Wind</span>
                    </div>
                    <div class="qubit-state" id="qubit-precip">
                        <span class="qubit-icon">Q3</span>
                        <span class="qubit-label">Precip</span>
                    </div>
                    <div class="qubit-state" id="qubit-time">
                        <span class="qubit-icon">Q4</span>
                        <span class="qubit-label">Time</span>
                    </div>
                </div>
            </div>
        `;
        aiSection.insertAdjacentHTML('afterend', quantumHTML);
    }
    
    // Update quantum metrics
    const probability = (quantumData.probability * 100).toFixed(1);
    const entropy = quantumData.entropy.toFixed(3);
    const confidence = (quantumData.confidence * 100).toFixed(1);
    
    document.getElementById('quantum-probability').textContent = `${probability}%`;
    document.getElementById('quantum-entropy').textContent = entropy;
    document.getElementById('quantum-confidence').textContent = `${confidence}%`;
    
    // Update qubit state colors based on risk factors
    const qubits = ['temp', 'humidity', 'wind', 'precip', 'time'];
    const riskFactors = quantumData.quantum_metrics?.risk_factors || {};
    
    qubits.forEach((qubit, index) => {
        const qubitEl = document.getElementById(`qubit-${qubit}`);
        if (qubitEl) {
            const riskKey = Object.keys(riskFactors)[index];
            const riskValue = riskFactors[riskKey] || 0;
            
            // Color based on risk level
            if (riskValue < 0.3) {
                qubitEl.style.background = 'linear-gradient(135deg, #34C759, #30D158)';
            } else if (riskValue < 0.6) {
                qubitEl.style.background = 'linear-gradient(135deg, #FF9500, #FFB340)';
            } else {
                qubitEl.style.background = 'linear-gradient(135deg, #FF3B30, #FF6961)';
            }
        }
    });
}

function updateMLStatus(data) {
    const statusEl = document.getElementById('ml-status');
    const statusText = document.getElementById('ml-status-text');
    
    if (data.status === 'ready' || data.is_trained) {
        statusEl.querySelector('.status-dot').style.background = '#34C759';
        statusText.textContent = 'Model Active';
    } else if (data.status === 'error') {
        statusEl.querySelector('.status-dot').style.background = '#FF3B30';
        statusText.textContent = data.message || 'Connection error';
    } else {
        statusEl.querySelector('.status-dot').style.background = '#FF9500';
        statusText.textContent = 'Model Loading';
    }
}

function updateRadarLayers() {
    // The server sends no radar events; the Map tab loads radar tiles itself
}

function showAlert(message, severity = 'info') {
    const banner = document.getElementById('alert-banner');
    const text = document.getElementById('alert-text');
    
    text.textContent = message;
    banner.style.display = 'flex';
    
    // Auto-hide after 5 seconds
    setTimeout(() => {
        banner.style.display = 'none';
    }, 5000);
}

// ============ ADVANCED PREDICTIONS ============

// Get all advanced predictions in one call
async function getAdvancedPredictions(weatherData) {
    try {
        // Try the combined endpoint first
        const response = await fetch(`${API_BASE}/api/advanced/predict`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                weather_data: { ...weatherData, local_time: localIsoTime() },
                lat: currentLocation.lat,
                lon: currentLocation.lng
            })
        });
        
        if (response.ok) {
            const data = await response.json();
            console.log('✅ Advanced predictions received:', data);
            
            if (data.success) {
                updateBIFIDisplay(data.predictions.bifi);
                if (data.predictions.mesh) {
                    updateMeshDisplay(data.predictions.mesh);
                }
                
                // Initialize IoT sensors if not already done
                if (!window.sensorsInitialized && currentLocation.lat) {
                    initializeMeshNetwork();
                }
                return; // Success, exit early
            }
        }
    } catch (error) {
        console.error('❌ Advanced predictions error:', error);
    }
    
    // Fallback: Call endpoints individually
    console.log('⚠️ Using fallback individual endpoints');
    await getBIFIPrediction(weatherData);
    if (!window.sensorsInitialized && currentLocation.lat) {
        initializeMeshNetwork();
    }
}

// Fallback: Get BIFI individually
async function getBIFIPrediction(weatherData, retryCount = 0) {
    const maxRetries = 2;
    
    try {
        const response = await fetch(`${API_BASE}/api/bifi/calculate`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ weather_data: { ...weatherData, local_time: localIsoTime() } }),
        });
        
        if (!response.ok) {
            const errorText = await response.text().catch(() => 'Unknown error');
            throw new Error(`BIFI HTTP ${response.status}: ${errorText}`);
        }
        
        const data = await response.json();
        if (data.success && data.bifi) {
            // Add interpretation to bifi object
            data.bifi.interpretation = data.interpretation;
            updateBIFIDisplay(data.bifi);
            clearBIFIError();
        } else {
            console.warn('⚠️ BIFI missing data:', Object.keys(data));
            showBIFIFallback('Incomplete data received');
        }
    } catch (error) {
        console.error('❌ BIFI prediction failed:', error);
        
        // Retry logic for network errors
        if (retryCount < maxRetries && (error.name === 'TypeError' || error.message.includes('fetch'))) {
            console.log(`🔄 Retrying BIFI calculation (${retryCount + 1}/${maxRetries})...`);
            await new Promise(resolve => setTimeout(resolve, 1000 * (retryCount + 1))); // Exponential backoff
            return getBIFIPrediction(weatherData, retryCount + 1);
        }
        
        // Show fallback UI after retries exhausted
        showBIFIFallback(error.message);
    }
}

// Show BIFI fallback UI when calculation fails
function showBIFIFallback(errorMessage) {
    const bifiCard = document.querySelector('.bifi-card');
    const scoreEl = document.getElementById('bifi-score');
    const levelEl = document.getElementById('bifi-level');
    const interpretEl = document.getElementById('bifi-interpretation');
    
    if (bifiCard) {
        bifiCard.className = 'card bifi-card bifi-moderate';
    }
    
    // Calculate simple fallback score
    const temp = currentLocation.weather?.temperature || 32;
    const humidity = currentLocation.weather?.humidity || 70;
    
    let score = 0;
    if (temp < 28) score += 40;
    else if (temp < 32) score += 35;
    else if (temp < 35) score += 25;
    else if (temp < 40) score += 15;
    
    if (humidity > 80) score += 30;
    else if (humidity > 70) score += 20;
    else if (humidity > 60) score += 10;
    
    score = Math.min(score, 100);
    
    if (scoreEl) scoreEl.textContent = Math.round(score);
    if (levelEl) {
        const level = score > 60 ? 'HIGH' : score > 40 ? 'MODERATE' : 'LOW';
        levelEl.textContent = level + ' (Est.)';
        levelEl.style.color = score > 60 ? '#FF4500' : score > 40 ? '#FFD700' : '#32CD32';
    }
    if (interpretEl) {
        interpretEl.textContent = '⚠️ Using estimated values - Full calculation unavailable';
    }
    
    console.warn('⚠️ Using fallback BIFI estimation:', errorMessage);
}

// Clear BIFI error state
function clearBIFIError() {
    // Error state cleared - normal display active
}

// Fallback: Get QFPM individually
async function getQFPMPrediction(weatherData, retryCount = 0) {
    const maxRetries = 2;
    
    try {
        // Use standard QFPM endpoint (quick_start.py only has /predict)
        const endpoint = '/api/qfpm/predict';
        
        const requestBody = {
            weather_data: weatherData
        };
        
        // Add location context if available
        if (currentLocation.lat && currentLocation.lng) {
            requestBody.lat = currentLocation.lat;
            requestBody.lon = currentLocation.lng;
            console.log('🛣️ Using QFPM with location context');
        }
        
        const response = await fetch(`${API_BASE}${endpoint}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(requestBody),
            timeout: 10000 // 10 second timeout
        });
        
        if (!response.ok) {
            const errorText = await response.text().catch(() => 'Unknown error');
            
            // Handle 503 specifically - service may not be available yet
            if (response.status === 503) {
                console.warn('⚠️ QFPM service unavailable (503) - using fallback');
                showQFPMFallback('Service temporarily unavailable', weatherData);
                return; // Don't throw error, just use fallback
            }
            
            throw new Error(`QFPM HTTP ${response.status}: ${errorText}`);
        }
        
        const data = await response.json();
        console.log('⚛️ QFPM response received:', data);
        
        // Log if using real RWIS data
        if (data.data_sources && data.data_sources.rwis_available) {
            console.log('✅ Using REAL road surface temp from RWIS sensor!');
            if (data.rwis_sensor) {
                console.log(`📍 Sensor: ${data.rwis_sensor.name} (${data.rwis_sensor.distance_miles.toFixed(1)} mi away)`);
                console.log(`🌡️ Road temp: ${data.rwis_sensor.road_temp}°F`);
            }
        }
        
        // Log precipitation data
        if (data.precipitation) {
            console.log(`🌧️ Precipitation: ${data.precipitation.type} - Risk: ${data.precipitation.black_ice_risk}`);
        }
        
        if (data.success && data.summary) {
            updateQFPMDisplay({ summary: data.summary, data_sources: data.data_sources, rwis_sensor: data.rwis_sensor, precipitation: data.precipitation });
            // Clear any previous error messages
            clearQFPMError();
        } else {
            console.warn('⚠️ QFPM missing summary:', Object.keys(data));
            showQFPMFallback('Incomplete data received', weatherData);
        }
    } catch (error) {
        console.error('❌ QFPM error:', error.message);
        
        // Retry logic for network errors (not for 503)
        if (retryCount < maxRetries && (error.name === 'TypeError' || error.message.includes('fetch'))) {
            console.log(`🔄 Retrying QFPM prediction (${retryCount + 1}/${maxRetries})...`);
            await new Promise(resolve => setTimeout(resolve, 1000 * (retryCount + 1))); // Exponential backoff
            return getQFPMPrediction(weatherData, retryCount + 1);
        }
        
        // Show fallback UI after retries exhausted
        showQFPMFallback(error.message, weatherData);
    }
}

// Show QFPM fallback UI when prediction fails.
// Uses the real current weather. If there is no temperature, show nothing rather than a made-up number.
function showQFPMFallback(errorMessage, weatherData) {
    // Never guess with a different formula: that is how the numbers stopped agreeing.
    const qfpmAlert = document.getElementById('qfpm-alert');
    if (qfpmAlert) qfpmAlert.textContent = '⚠️ Freeze watch unavailable right now. See the main risk above.';
    ['30', '60', '90'].forEach(m => {
        const el = document.getElementById(`qfpm-${m}`);
        const bar = document.getElementById(`qfpm-${m}-bar`);
        if (el) el.textContent = '--%';
        if (bar) bar.style.width = '0%';
    });
    console.warn('⚠️ Freeze watch unavailable:', errorMessage);
}

// Clear QFPM error state
function clearQFPMError() {
    const qfpmAlert = document.getElementById('qfpm-alert');
    if (qfpmAlert) {
        qfpmAlert.style.backgroundColor = '';
    }
}

// Update BIFI display
function updateBIFIDisplay(bifiData) {
    if (!bifiData) return;
    rememberRender(updateBIFIDisplay, arguments);
    
    const score = bifiData.bifi_score;
    const level = bifiData.risk_level;
    const interpretation = bifiData.interpretation;
    const components = bifiData.components;
    
    // Update score circle
    document.getElementById('bifi-score').textContent = Math.round(score);
    document.getElementById('bifi-level').textContent = level;
    document.getElementById('bifi-level').style.color = bifiData.risk_color;
    
    // Add risk level class
    const bifiCard = document.querySelector('.bifi-card');
    bifiCard.className = 'card bifi-card bifi-' + level.toLowerCase();
    
    // Update interpretation
    document.getElementById('bifi-interpretation').textContent = convertUnitsInText(interpretation);
    
    // Update component bars
    updateComponentBar('temp', components.temperature);
    updateComponentBar('humidity', components.humidity);
    updateComponentBar('dewpoint', components.dew_point);
    updateComponentBar('wind', components.wind);
    
    console.log(`📊 BIFI: ${score}/100 (${level})`);
}

function updateComponentBar(name, value) {
    const bar = document.getElementById(`bifi-${name}-bar`);
    const val = document.getElementById(`bifi-${name}-val`);
    
    if (bar && val) {
        bar.style.width = value + '%';
        val.textContent = Math.round(value);
        
        // Color based on value
        if (value > 70) {
            bar.style.background = 'linear-gradient(90deg, #FF4500, #8B0000)';
        } else if (value > 40) {
            bar.style.background = 'linear-gradient(90deg, #FFD700, #FF4500)';
        } else {
            bar.style.background = 'linear-gradient(90deg, #32CD32, #9ACD32)';
        }
    }
}

// Update QFPM forecast display
function updateQFPMDisplay(qfpmData) {
    if (!qfpmData || !qfpmData.summary) {
        console.warn('⚠️ QFPM display called with missing data:', qfpmData);
        return;
    }
    
    rememberRender(updateQFPMDisplay, arguments);
    const summary = qfpmData.summary;
    const probs = summary.freeze_probability;
    
    if (!probs) {
        console.warn('⚠️ QFPM summary missing freeze_probability:', summary);
        return;
    }
    
    // Update 30-min forecast
    updateForecastItem('30', probs['30_min']);
    updateForecastItem('60', probs['60_min']);
    updateForecastItem('90', probs['90_min']);
    
    // Update alert message
    document.getElementById('qfpm-alert').textContent = convertUnitsInText(summary.alert_message) || '❄️ Short-term freeze watch updated';
    document.getElementById('qfpm-alert').style.borderColor = summary.color || '#667eea';
    
    // Highlight peak risk time
    const peakTime = summary.peak_risk_time;
    document.querySelectorAll('.forecast-item').forEach(item => {
        item.style.borderLeftColor = 'transparent';
    });
    const peakEl = document.getElementById(`forecast-${peakTime}`);
    if (peakEl) {
        peakEl.style.borderLeftColor = summary.color || '#667eea';
    }
    
    console.log(`⚛️ QFPM: Peak risk at ${peakTime} (${summary.risk_level})`);
}

function updateForecastItem(timeKey, probability) {
    const probEl = document.getElementById(`qfpm-${timeKey}`);
    const barEl = document.getElementById(`qfpm-${timeKey}-bar`);
    
    if (probEl && barEl) {
        probEl.textContent = probability + '%';
        barEl.style.width = probability + '%';
        
        // Color based on probability
        if (probability > 70) {
            barEl.style.background = 'linear-gradient(90deg, #8B0000, #FF0000)';
        } else if (probability > 40) {
            barEl.style.background = 'linear-gradient(90deg, #FFD700, #FF4500)';
        } else {
            barEl.style.background = 'linear-gradient(90deg, #667eea, #764ba2)';
        }
    }
}

// Update IoT mesh network display
function updateMeshDisplay(meshData) {
    if (!meshData) return;
    
    document.getElementById('mesh-sensor-count').textContent = meshData.nearby_sensors || 0;
    document.getElementById('mesh-confidence').textContent = meshData.confidence || 'LOW';
    document.getElementById('mesh-freeze-alerts').textContent = meshData.freeze_alerts?.length || 0;
    // Demo data: keep it calm so it never reads like a real alert
    const msgEl = document.getElementById('mesh-message');
    msgEl.textContent = `Demo: ${meshData.nearby_sensors || 0} simulated sensors. See the cards above for real conditions.`;
    msgEl.style.opacity = '0.8';

    // Neutral colors for demo numbers
    const confidenceEl = document.getElementById('mesh-confidence');
    confidenceEl.style.color = 'var(--text-primary)';
    
    console.log(`🌐 Mesh: ${meshData.nearby_sensors} sensors, ${meshData.confidence} confidence`);
}

// ==================== NEW ACCURACY UPGRADES ====================

// Get all accuracy upgrade data
async function getAccuracyUpgrades(weatherData, pavement, requestId) {
    if (!currentLocation.lat || !currentLocation.lng) return;
    
    console.log('🎯 Fetching accuracy upgrades...');
    
    // Fetch all new data in parallel
    await Promise.all([
        getOvernightPrediction(weatherData, requestId),
        getWetPavementStatus(requestId),
        getRoadTemperature(weatherData, pavement, requestId),
        getPrecipitationType(),
        getBridgeFreezeRisk(weatherData),
        getTrafficHazards(weatherData)
    ]);
}

// Crashes, ice reports and closures near the user (TomTom, via our server)
let hazardLayer = null;
async function getTrafficHazards(weatherData) {
    const card = document.getElementById('traffic-card');
    const summaryEl = document.getElementById('traffic-summary');
    const listEl = document.getElementById('traffic-list');
    const signalEl = document.getElementById('traffic-signal');
    if (!card) return;
    try {
        const params = new URLSearchParams({ lat: currentLocation.lat, lon: currentLocation.lng, radius_mi: 6 });
        if (weatherData?.temperature != null) params.set('temperature', weatherData.temperature);
        const response = await fetch(`${API_BASE}/api/traffic/current?${params}`);
        const data = await response.json();
        DriverAlerts.update('traffic', data.available ? data : null);
        renderTrafficHazards(data);
    } catch (error) {
        console.error('❌ Traffic hazards error:', error);
        summaryEl.textContent = '⚠️ Traffic data unavailable right now';
    }
}

function renderTrafficHazards(data) {
    rememberRender(renderTrafficHazards, arguments);
    const card = document.getElementById('traffic-card');
    const summaryEl = document.getElementById('traffic-summary');
    const listEl = document.getElementById('traffic-list');
    const signalEl = document.getElementById('traffic-signal');
    if (!card) return;
    {
        if (!data.available) {
            card.style.display = 'none';   // no key configured: hide the card instead of showing an error
            return;
        }
        card.style.display = '';

        if (data.ice_signal) {
            signalEl.className = `traffic-signal ${data.ice_signal.level}`;
            signalEl.textContent = convertUnitsInText(data.ice_signal.message);
            signalEl.style.display = '';
        } else {
            signalEl.style.display = 'none';
        }

        const sm = data.summary || {};
        const flow = data.flow || {};
        let summary;
        if (data.error && !sm.total) {
            summary = `⚠️ ${data.error}`;
        } else if (!sm.total) {
            summary = `✅ No crashes or hazards reported within ${fmtDist(data.radius_mi, 0)}`;
        } else {
            const parts = [];
            if (sm.ice_reports) parts.push(`${sm.ice_reports} ice report${sm.ice_reports > 1 ? 's' : ''}`);
            if (sm.crashes) parts.push(`${sm.crashes} crash${sm.crashes > 1 ? 'es' : ''}`);
            if (sm.closures) parts.push(`${sm.closures} closure${sm.closures > 1 ? 's' : ''}`);
            summary = `${parts.length ? parts.join(', ') : `${sm.total} incident${sm.total > 1 ? 's' : ''}`} within ${fmtDist(data.radius_mi, 0)}`;
        }
        if (flow.slowdown_percent != null && flow.slowdown_percent >= 25) {
            summary += ` · Nearest road ${flow.slowdown_percent}% slower than normal`;
        }
        summaryEl.textContent = summary;

        const shown = (data.incidents || []).slice(0, 5);
        listEl.innerHTML = shown.map(i => {
            const where = i.from ? (i.to && i.to !== i.from ? `${i.from} → ${i.to}` : i.from) : (i.roads || []).join(', ');
            const meta = [
                fmtDist(i.distance_mi),
                where ? escapeHtml(where) : null,
                i.delay_min ? `+${i.delay_min} min delay` : null
            ].filter(Boolean).join(' · ');
            return `<div class="traffic-row">
                <span class="traffic-icon">${i.icon}</span>
                <div class="traffic-info">
                    <div class="traffic-title">${escapeHtml(i.description)}</div>
                    <div class="traffic-meta">${meta}</div>
                </div>
            </div>`;
        }).join('');

        // Map markers
        if (typeof map !== 'undefined' && map && typeof L !== 'undefined') {
            if (!hazardLayer) hazardLayer = showWithHazards(L.layerGroup());
            hazardLayer.clearLayers();
            (data.incidents || []).filter(i => i.is_crash || i.is_hazard || i.category_code === 8).forEach(i => {
                L.marker([i.lat, i.lon], {
                    icon: L.divIcon({ className: '', html: `<div style="font-size:20px">${i.icon}</div>`, iconSize: [24, 24] })
                }).bindPopup(`<b>${escapeHtml(i.description)}</b><br>${escapeHtml(i.from || '')}`).addTo(hazardLayer);
            });
        }
    }
}

// The user's local date/time without a timezone, e.g. 2026-11-24T08:40:00 (the server runs on UTC)
function localIsoTime() {
    const d = new Date();
    const p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

// Overnight Freeze Prediction
async function getOvernightPrediction(weatherData, requestId = currentRiskRequest) {
    try {
        const data = await fetchRiskJson(`${API_BASE}/api/overnight/freeze-prediction`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                current_temp_f: weatherData.temperature,
                dew_point_f: weatherData.dew_point,
                wind_speed_mph: weatherData.wind_speed,
                cloud_cover_percent: weatherData.cloud_cover ?? weatherData.clouds ?? 0,
                local_time: localIsoTime()
            })
        });
        if (!data.success || !data.overnight_prediction) throw new Error('No overnight estimate');
        if (requestId === currentRiskRequest) {
            updateOvernightDisplay(data.overnight_prediction);
            DriverAlerts.update('overnight', data.overnight_prediction);
        }
    } catch {
        if (requestId === currentRiskRequest) {
            updateOvernightDisplay({ unavailable: true });
            DriverAlerts.update('overnight', null);
        }
    }
}

// Wet Pavement Status
async function getWetPavementStatus(requestId = currentRiskRequest) {
    const { lat, lng } = currentLocation;
    const unknown = { precipitation_type: 'unknown' };
    try {
        const data = await fetchRiskJson(
            `${API_BASE}/api/precipitation/recent?lat=${lat}&lon=${lng}&hours_back=6`
        );
        if (requestId === currentRiskRequest) {
            updateWetPavementDisplay(data.success && data.recent_precipitation || unknown);
        }
    } catch {
        if (requestId === currentRiskRequest) updateWetPavementDisplay(unknown);
    }
}

// Real Road Temperature from RWIS
let lastWeatherForRoadTemp = null;
let roadCardExpiryTimer;
async function getRoadTemperature(weatherData, pavement, requestId = currentRiskRequest) {
    if (weatherData) lastWeatherForRoadTemp = weatherData;
    const reading = await pavement;
    if (requestId !== currentRiskRequest) return;
    const renderEstimate = async () => {
        if (Number.isFinite(weatherData?.road_temperature) && riskObservationTime(weatherData.timestamp) !== null) {
            updateRoadTempDisplay({ road_temp_f: weatherData.road_temperature, air_temp_f: weatherData.temperature,
                confidence: 'estimate', is_estimate: true,
                message: 'No fresh pavement sensor reading. Temperature is estimated from weather.' });
        } else if (reading) {
            updateRoadTempDisplay({ road_temp_f: null, message: 'Pavement reading expired. Refresh for an updated estimate.' });
        } else {
            await getModeledRoadTemperature(requestId);
        }
    };
    const observedAt = pavementObservationTime(reading?.observation_time);
    if (observedAt !== null && Number.isFinite(reading?.road_temp_f)) {
        if (roadCardExpiryTimer !== undefined) clearTimeout(roadCardExpiryTimer);
        updateRoadTempDisplay(reading);
        roadCardExpiryTimer = setTimeout(() => {
            if (requestId !== currentRiskRequest) return;
            void renderEstimate();
        }, Math.max(0, observedAt + MAX_PAVEMENT_AGE_MS - Date.now()));
    } else {
        await renderEstimate();
    }
}

// Fallback: Get modeled road temperature using heat balance formula
async function getModeledRoadTemperature(requestId = currentRiskRequest) {
    const render = (payload) => {
        if (requestId === currentRiskRequest) updateRoadTempDisplay(payload);
    };
    try {
        // Use the weather numbers we already have (the screen may show °C or km/h)
        const w = lastWeatherForRoadTemp || {};
        const airTempText = Number.isFinite(w.temperature) ? String(w.temperature) : null;
        const windText = Number.isFinite(w.wind_speed) ? String(w.wind_speed) : null;
        
        if (!airTempText) {
            console.warn('⚠️ No weather data available for heat balance model');
            const errorPayload = {
                road_temp_f: null,
                message: 'Error: No weather data available yet'
            };
            render(errorPayload);
            return;
        }
        
        const airTemp = parseFloat(airTempText);
        const windSpeed = windText && windText !== '--' ? parseFloat(windText) : 5;
        
        // Day or night: use the weather service's answer when we have it
        const hour = new Date().getHours();
        const isDatetime = w.is_day != null ? Boolean(w.is_day) : (hour >= 7 && hour < 17);
        const cloudCover = w.cloud_cover ?? w.clouds ?? 50;
        
        console.log(`📊 Calling heat balance model: temp=${airTemp}F, wind=${windSpeed}mph, daytime=${isDatetime}`);
        console.log(`📊 API Base URL: ${API_BASE}`);
        console.log(`📊 Full URL: ${API_BASE}/api/heat-balance`);
        
        const heatBalanceResponse = await fetch(`${API_BASE}/api/heat-balance`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                air_temp: airTemp,
                wind_speed: windSpeed,
                cloud_cover: cloudCover,
                is_daytime: isDatetime
            })
        });
        
        console.log(`📊 Heat balance response status: ${heatBalanceResponse.status} ${heatBalanceResponse.statusText}`);
        
        if (!heatBalanceResponse.ok) {
            // Attempt to get error details from server
            let errorDetail = `HTTP ${heatBalanceResponse.status}: ${heatBalanceResponse.statusText}`;
            try {
                const errorData = await heatBalanceResponse.json();
                if (errorData.error) {
                    errorDetail += ` - ${errorData.error}`;
                }
            } catch (e) {
                // If response isn't JSON, just use the status text
            }
            
            console.error(`❌ Heat balance HTTP error: ${errorDetail}`);
            
            const errorPayload = {
                road_temp_f: null,
                message: `Error: Heat Balance API - ${errorDetail}`
            };
            render(errorPayload);
            return;
        }
        
        const heatData = await heatBalanceResponse.json();
        console.log('🌡️ Heat balance model result:', heatData);
        
        if (heatData.success) {
            // Create modeled payload matching the updateRoadTempDisplay format
            const modeledPayload = {
                road_temp_f: heatData.estimated_road_temp,
                air_temp_f: airTemp,
                distance_miles: 0,
                is_estimate: true,
                confidence: 'ESTIMATE',
                message: `🔬 Estimated, no fresh road sensor reading. ${heatData.explanation}`
            };
            
            render(modeledPayload);
        } else {
            const errorMsg = heatData.error || 'Unknown error from server';
            console.error(`❌ Heat balance returned error: ${errorMsg}`);
            
            const errorPayload = {
                road_temp_f: null,
                message: `Error: ${errorMsg}`
            };
            render(errorPayload);
        }
    } catch (error) {
        console.error('❌ Heat balance model error:', error);
        
        // Determine error type and provide specific message
        let errorMessage = 'Unknown error';
        
        if (error instanceof TypeError && error.message.includes('fetch')) {
            errorMessage = `Network Error: Cannot reach ${API_BASE}`;
        } else if (error instanceof SyntaxError) {
            errorMessage = `JSON Parse Error: Invalid response from server`;
        } else if (error.message.includes('HTTP')) {
            errorMessage = error.message;
        } else {
            errorMessage = error.message || 'Unable to estimate temperature';
        }
        
        console.error(`📌 Error type detected: ${errorMessage}`);
        
        // Display error to user
        const errorPayload = {
            road_temp_f: null,
            message: `Error: ${errorMessage}`
        };
        render(errorPayload);
    }
}

// Precipitation Type
async function getPrecipitationType() {
    try {
        // Fetch current precip type
        const typeRes = await fetch(
            `${API_BASE}/api/precipitation/type?lat=${currentLocation.lat}&lon=${currentLocation.lng}`
        );
        if (!typeRes.ok) throw new Error(`Precip Type HTTP ${typeRes.status}`);
        const typeData = await typeRes.json();
        console.log('🌨️ Precipitation type response received:', typeData);
        
        const precipPayload = typeData.precipitation_type || typeData.precipitation;

        // Also fetch next hours forecast for the timeline UI
        let hourly = [];
        try {
            const fcRes = await fetch(
                `${API_BASE}/api/precipitation/forecast?lat=${currentLocation.lat}&lon=${currentLocation.lng}&hours=3`
            );
            if (fcRes.ok) {
                const fc = await fcRes.json();
                hourly = Array.isArray(fc.hourly_forecast) ? fc.hourly_forecast : [];
            }
        } catch (e) {
            console.warn('⚠️ Precipitation hourly forecast unavailable:', e.message);
        }

        if (typeData.success && precipPayload) {
            // Normalize shape to include an array for forecast_next_hour that UI expects
            const normalized = {
                ...precipPayload,
                forecast_next_hour: hourly.map(h => ({
                    time: h.time,
                    type: h.precipitation_type
                }))
            };
            updatePrecipTypeDisplay(normalized);
            DriverAlerts.update('precip', normalized);
        } else {
            console.warn('⚠️ Precipitation type payload missing expected key:', Object.keys(typeData));
        }
    } catch (error) {
        console.error('❌ Precipitation type error:', error);
    }
}

// Bridge Freeze Risk
// Looks up REAL bridges near the user (OpenStreetMap) and rates each one
async function getBridgeFreezeRisk(weatherData) {
    if (!weatherData || currentLocation.lat == null || currentLocation.lng == null) {
        showBridgeUnavailable('Waiting for your location and weather...');
        return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);
    try {
        const response = await fetch(`${API_BASE}/api/bridge/nearby`, {
            method: 'POST',
            signal: controller.signal,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                lat: currentLocation.lat,
                lon: currentLocation.lng,
                temperature: weatherData.temperature,      // °F
                wind_speed: weatherData.wind_speed,        // mph
                humidity: weatherData.humidity,
                dew_point: weatherData.dew_point,
                clouds: weatherData.clouds,
                is_day: weatherData.is_day,
                precipitation: weatherData.precipitation,
                radius_m: 8000,
                limit: 10
            })
        });

        const data = await response.json().catch(() => null);
        if (response.ok && data?.success) {
            updateBridgeDisplay(data);
            DriverAlerts.update('bridges', data);
        } else {
            showBridgeUnavailable(data?.error ? `Bridge check failed: ${data.error}` : `Bridge check failed (HTTP ${response.status})`);
        }
    } catch (error) {
        console.error('❌ Bridge freeze error:', error);
        showBridgeUnavailable(error.name === 'AbortError'
            ? 'Bridge lookup is taking too long. Will try again on the next refresh.'
            : 'Could not reach the bridge service.');
    } finally {
        clearTimeout(timer);
    }
}

// Never leave the bridge card stuck on "Finding bridges..."
function showBridgeUnavailable(message) {
    const listEl = document.getElementById('bridge-list');
    const warningEl = document.getElementById('bridge-warning');
    const factorsEl = document.getElementById('bridge-factors');
    if (listEl) listEl.innerHTML = `<div class="bridge-empty">${escapeHtml(message)}</div>`;
    if (factorsEl && factorsEl.textContent.includes('Calculating')) {
        factorsEl.innerHTML = '<div class="factor-item">• Bridge data unavailable right now</div>';
    }
    if (warningEl && warningEl.textContent.includes('Analyzing')) {
        warningEl.textContent = '⚠️ Bridges ice before roads. Use extra caution on bridges and overpasses when it is near freezing.';
        warningEl.style.color = '#eab308';
    }
}

// Update Overnight Freeze Display
function updateOvernightDisplay(overnightData) {
    if (!overnightData) return;
    rememberRender(updateOvernightDisplay, arguments);
    
    const freezeTimeEl = document.getElementById('freeze-time');
    const countdownEl = document.getElementById('freeze-countdown');
    const minTempEl = document.getElementById('overnight-min-temp');
    const coolingRateEl = document.getElementById('cooling-rate');
    const riskBadgeEl = document.getElementById('overnight-risk-badge');
    const riskLevelEl = document.getElementById('overnight-risk-level');
    const messageEl = document.getElementById('overnight-message');
    
    const setRiskColor = (level) => {
        riskBadgeEl.style.background = level === 'CRITICAL' ? '#dc2626' : level === 'HIGH' ? '#f59e0b'
            : level === 'MODERATE' ? '#eab308' : '#10b981';
    };

    if (overnightData.unavailable) {
        freezeTimeEl.textContent = 'Unavailable';
        countdownEl.textContent = '';
        minTempEl.textContent = fmtTemp(NaN);
        coolingRateEl.textContent = `${fmtTempDelta(NaN)}/hr`;
        riskLevelEl.textContent = 'Unavailable';
        riskBadgeEl.style.background = '#6b7280';
        messageEl.textContent = 'No current overnight estimate. This is not an all-clear.';
        return;
    }
    if (overnightData.already_below_freezing) {
        // It's already freezing: no future freeze time to show
        freezeTimeEl.textContent = 'Air near or below freezing';
        countdownEl.textContent = `Air: ${fmtTemp(overnightData.current_temp_f)}`;
        const level = (overnightData.risk_level || 'MODERATE').toUpperCase();
        riskLevelEl.textContent = level;
        setRiskColor(level);
        messageEl.textContent = 'Air is at or below freezing. This does not confirm ice or dry pavement.';
    } else if (overnightData.will_freeze_tonight && overnightData.freeze_time) {
        freezeTimeEl.textContent = fmtTime(overnightData.freeze_time);
        countdownEl.textContent = overnightData.hours_until_freeze != null
            ? `in about ${overnightData.hours_until_freeze.toFixed(1)} hours` : 'tonight';
        
        // Risk level styling
        const riskLevel = (overnightData.risk_level || 'Unknown').toUpperCase();
        riskLevelEl.textContent = riskLevel;
        
        if (riskLevel === 'CRITICAL') {
            riskBadgeEl.style.background = '#dc2626';
        } else if (riskLevel === 'HIGH') {
            riskBadgeEl.style.background = '#f59e0b';
        } else if (riskLevel === 'MODERATE') {
            riskBadgeEl.style.background = '#eab308';
        } else {
            riskBadgeEl.style.background = '#10b981';
        }
        
        messageEl.textContent = Number.isFinite(overnightData.hours_until_freeze)
            ? `Possible freezing in about ${overnightData.hours_until_freeze.toFixed(1)} hours. Timing is estimated.`
            : 'Possible freezing overnight. Timing is estimated.';
    } else {
        freezeTimeEl.textContent = 'No freeze indicated';
        countdownEl.textContent = 'by this model';
        riskLevelEl.textContent = 'LOW';
        riskBadgeEl.style.background = '#10b981';
        messageEl.textContent = 'No freeze indicated by this model. This is not an all-clear for every road.';
    }
    
    if (overnightData.minimum_temp_f != null) minTempEl.textContent = fmtTemp(overnightData.minimum_temp_f);
    if (overnightData.cooling_rate_per_hour != null) coolingRateEl.textContent = `${fmtTempDelta(overnightData.cooling_rate_per_hour, 1)}/hr`;
    
    console.log('🌙 Overnight prediction updated:', overnightData.freeze_time);
}

// Update Wet Pavement Display
function updateWetPavementDisplay(precipData) {
    if (!precipData) return;
    
    const indicatorEl = document.getElementById('pavement-wet-indicator');
    const statusTextEl = document.getElementById('pavement-status-text');
    const multiplierEl = document.getElementById('risk-multiplier');
    const hoursSinceEl = document.getElementById('hours-since-precip');
    const warningEl = document.getElementById('wet-pavement-warning');
    
    const unknown = precipData.precipitation_type === 'unknown' || precipData.evaporation_status === 'unknown';
    const wet = !unknown && precipData.pavement_likely_wet === true;
    const hours = precipData.hours_since_precip ?? precipData.hours_since_precipitation;
    const multiplier = precipData.black_ice_risk_multiplier;
    const color = wet ? '#3b82f6' : '#9ca3af';
    indicatorEl.querySelector('.indicator-circle').style.background = color;
    statusTextEl.style.color = color;
    statusTextEl.textContent = unknown ? 'Recent precipitation unavailable'
        : wet ? 'Pavement may be wet'
        : precipData.had_recent_precipitation ? 'Recent precipitation reported'
        : 'No recent precipitation reported';
    hoursSinceEl.textContent = !unknown && Number.isFinite(hours) ? `${hours.toFixed(1)} hours ago` : '—';
    multiplierEl.textContent = !unknown && Number.isFinite(multiplier) ? `${multiplier.toFixed(1)}x` : '—';
    multiplierEl.style.color = wet ? '#f59e0b' : '#9ca3af';
    warningEl.textContent = unknown ? 'Pavement moisture could not be assessed.'
        : wet ? 'Recent precipitation suggests wet spots. Pavement moisture was not measured.'
        : 'Pavement moisture was not measured; this does not mean roads are dry.';
    warningEl.style.color = wet ? '#f59e0b' : '#9ca3af';

    console.log('💧 Wet pavement updated:', precipData.pavement_likely_wet);
}

// Update Road Temperature Display
function updateRoadTempDisplay(roadTempData) {
    if (!roadTempData) {
        console.warn('⚠️ Road temp display called with null data');
        return;
    }
    rememberRender(updateRoadTempDisplay, arguments);
    
    const tempValueEl = document.getElementById('road-temp-value');
    const distanceEl = document.getElementById('sensor-distance');
    const confidenceEl = document.getElementById('sensor-confidence');
    const airTempEl = document.getElementById('air-temp-compare');
    const diffEl = document.getElementById('temp-difference');
    const messageEl = document.getElementById('road-temp-message');
    
    const sourceEl = document.getElementById('road-temp-source');
    airTempEl.textContent = '--';
    diffEl.textContent = '--';
    diffEl.style.color = '';
    if (roadTempData.road_temp_f !== null && roadTempData.road_temp_f !== undefined) {
        tempValueEl.textContent = fmtTemp(roadTempData.road_temp_f);
        
        if (roadTempData.road_temp_f <= 32) {
            tempValueEl.style.color = '#dc2626';
        } else if (roadTempData.road_temp_f <= 35) {
            tempValueEl.style.color = '#f59e0b';
        } else {
            tempValueEl.style.color = '#10b981';
        }
        
        if (sourceEl) sourceEl.textContent = roadTempData.is_estimate ? 'estimated from weather'
            : (roadTempData.provider === 'iem_michigan_rwis' ? 'from Michigan DOT sensor' : 'from DOT sensor');
        distanceEl.textContent = roadTempData.is_estimate ? 'No fresh reading'
            : (roadTempData.distance_miles != null ? `${fmtDist(roadTempData.distance_miles)} away` : '--');
        
        const confidence = (roadTempData.confidence || 'low').toUpperCase();
        confidenceEl.textContent = confidence;
        
        if (confidence === 'ESTIMATE') {
            confidenceEl.style.background = '#8b5cf6';
        } else if (confidence === 'HIGH') {
            confidenceEl.style.background = '#10b981';
        } else if (confidence === 'MEDIUM') {
            confidenceEl.style.background = '#f59e0b';
        } else {
            confidenceEl.style.background = '#dc2626';
        }
        
        if (roadTempData.air_temp_f !== null && roadTempData.air_temp_f !== undefined) {
            airTempEl.textContent = fmtTemp(roadTempData.air_temp_f);
            const diff = roadTempData.air_temp_f - roadTempData.road_temp_f;
            diffEl.textContent = fmtTempDelta(diff, 0, true);
            
            if (Math.abs(diff) >= 5) {
                diffEl.style.color = '#f59e0b';
            }
        }
        
        // Determine if this is a modeled or real temperature
        if (roadTempData.is_estimate) {
            messageEl.textContent = convertUnitsInText(roadTempData.message);
            messageEl.style.color = '#c4b5fd';  // Purple for estimated
        } else {
            const observedAt = new Date(roadTempData.observation_time);
            const localTime = Number.isFinite(observedAt.getTime())
                ? new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit',
                    hour12: AppSettings.get().timeFormat === '12',
                    timeZoneName: 'short', ...(roadTempData.provider === 'iem_michigan_rwis'
                        ? { timeZone: 'America/Detroit' } : {}) }).format(observedAt) : null;
            messageEl.textContent = [roadTempData.station_name || 'Nearby DOT sensor',
                localTime && `Measured at ${localTime}`].filter(Boolean).join(' · ');
            messageEl.style.color = '#10b981';
        }
    } else {
        // No sensor data available, but heat balance model should have been called
        // This handles the case where even the heat balance model returned no data
        tempValueEl.textContent = fmtTemp(NaN);
        if (sourceEl) sourceEl.textContent = 'unavailable';
        distanceEl.textContent = 'No data';
        confidenceEl.textContent = 'N/A';
        confidenceEl.style.background = '#6b7280';
        messageEl.textContent = roadTempData.message || 'Unable to estimate temperature';
        messageEl.style.color = '#9ca3af';
    }
    
    console.log('🌡️ Road temp updated:', roadTempData.road_temp_f);
}

function updatePrecipTypeDisplay(precipTypeData) {
    if (!precipTypeData) {
        console.warn('⚠️ Precipitation display called with null data');
        return;
    }
    rememberRender(updatePrecipTypeDisplay, arguments);
    
    const iconEl = document.getElementById('precip-icon');
    const typeEl = document.getElementById('precip-type');
    const riskBadgeEl = document.getElementById('precip-risk-badge');
    const riskLevelEl = document.getElementById('precip-risk-level');
    const hourlyEl = document.getElementById('precip-hourly');
    const warningEl = document.getElementById('precip-warning');
    
    const precipType = precipTypeData.current_type || 'unknown';
    
    // Set icon based on type
    const icons = {
        'none': '☀️',
        'rain': '🌧️',
        'snow': '❄️',
        'sleet': '🌨️',
        'freezing_rain': '🧊',
        'unknown': '🌫️'
    };
    
    iconEl.textContent = icons[precipType] || '❓';
    typeEl.textContent = precipType.replace('_', ' ').toUpperCase();
    
    // Risk level styling
    const riskLevel = (precipTypeData.black_ice_risk || 'low').toUpperCase();
    riskLevelEl.textContent = `${riskLevel} RISK`;
    
    if (riskLevel === 'CRITICAL') {
        riskBadgeEl.style.background = '#dc2626';
        typeEl.style.color = '#dc2626';
        warningEl.textContent = '🚨 FREEZING RAIN - IMMEDIATE BLACK ICE DANGER!';
        warningEl.style.color = '#dc2626';
        warningEl.style.fontWeight = 'bold';
    } else if (riskLevel === 'HIGH') {
        riskBadgeEl.style.background = '#f59e0b';
        typeEl.style.color = '#f59e0b';
        warningEl.textContent = convertUnitsInText(precipTypeData.warning_message) || '⚠️ High black ice risk';
        warningEl.style.color = '#f59e0b';
    } else if (riskLevel === 'MODERATE') {
        riskBadgeEl.style.background = '#eab308';
        typeEl.style.color = '#eab308';
        warningEl.textContent = convertUnitsInText(precipTypeData.warning_message) || 'ℹ️ Moderate black ice risk';
        warningEl.style.color = '#eab308';
    } else {
        riskBadgeEl.style.background = '#10b981';
        typeEl.style.color = '#10b981';
        warningEl.textContent = '✅ Low black ice risk from precipitation';
        warningEl.style.color = '#10b981';
    }
    
    // Update hourly forecast (show next 3 hours)
    if (Array.isArray(precipTypeData.forecast_next_hour) && precipTypeData.forecast_next_hour.length > 0) {
        const hourlyHTML = precipTypeData.forecast_next_hour.slice(0, 3).map(hour => {
            const displayTime = hour.time ? fmtHour(hour.time) : '--';
            
            return `
                <div class="hour-item">
                    <div class="hour-time">${displayTime}</div>
                    <div class="hour-type">${icons[hour.type] || '❓'} ${(hour.type || 'unknown').replace('_', ' ')}</div>
                </div>
            `;
        }).join('');
        
        hourlyEl.innerHTML = hourlyHTML;
    } else {
        hourlyEl.innerHTML = '<div class="hour-item"><div class="hour-time">N/A</div><div class="hour-type">No forecast available</div></div>';
    }
    
    console.log('🌨️ Precipitation type updated:', precipType);
}

// Update Bridge Freeze Display
const BRIDGE_RISK_COLORS = { critical: '#dc2626', high: '#f97316', moderate: '#eab308', low: '#10b981' };
const BRIDGE_RISK_LABELS = { critical: 'Ice likely', high: 'High risk', moderate: 'Watch', low: 'Low risk' };
let bridgeLayer = null;

// data = response from /api/bridge/nearby
function updateBridgeDisplay(data) {
    if (!data) return;
    rememberRender(updateBridgeDisplay, arguments);
    const general = data.general;
    const bridges = data.bridges || [];

    const freezeTempEl = document.getElementById('bridge-freeze-temp');
    const dangerZoneEl = document.getElementById('bridge-danger-zone');
    const deckTempEl = document.getElementById('bridge-deck-temp');
    const factorsEl = document.getElementById('bridge-factors');
    const warningEl = document.getElementById('bridge-warning');
    const listEl = document.getElementById('bridge-list');

    // Headline: air temperature at which a typical bridge deck reaches 32°F tonight
    if (general && freezeTempEl) {
        freezeTempEl.textContent = fmtTemp(general.bridge_freeze_temp_f);
        freezeTempEl.style.color = BRIDGE_RISK_COLORS[general.freeze_risk];
        if (dangerZoneEl) dangerZoneEl.textContent = `${fmtTempDelta(general.temp_difference)} warmer`;
        if (deckTempEl) deckTempEl.textContent = fmtTemp(Math.floor(general.estimated_deck_temp_f));
    }

    // Why: plain-language factors
    if (general && factorsEl) {
        const f = [];
        const sky = general.factors.sky_cooling_f;
        if (sky >= 3) f.push(`Clear, calm sky: deck about ${fmtTempDelta(sky)} colder than the air`);
        else if (sky >= 1) f.push(`Some sky cooling: deck about ${fmtTempDelta(sky)} colder than the air`);
        else f.push('Clouds or wind keep the deck close to air temperature');
        f.push(general.moisture_present
            ? (general.wet_deck ? 'Moisture: wet deck or near-saturated air' : 'Moisture: frost can form (deck at dew point)')
            : 'Dry: no frost or wet pavement expected');
        factorsEl.innerHTML = f.map(x => `<div class="factor-item">• ${escapeHtml(x)}</div>`).join('');
    }

    // Overall warning = worst real bridge nearby (falls back to typical bridge)
    const worst = bridges[0]?.freeze || general;
    if (worst && warningEl) {
        let msg = convertUnitsInText(worst.warning_message);
        const n = data.summary?.risk_counts || {};
        const atRisk = (n.critical || 0) + (n.high || 0);
        if (bridges.length && atRisk) msg = `${atRisk} of ${bridges.length} bridges near you at high risk. ${msg}`;
        warningEl.textContent = msg;
        warningEl.style.color = BRIDGE_RISK_COLORS[worst.freeze_risk];
        warningEl.style.fontWeight = worst.freeze_risk === 'critical' ? 'bold' : '';
    }

    // List of real bridges
    if (listEl) {
        if (!bridges.length) {
            listEl.innerHTML = `<div class="bridge-empty">${data.lookup_error
                ? 'Bridge lookup unavailable right now. Showing general bridge risk.'
                : 'No drivable bridges found within ' + fmtDist(5, 0) + '.'}</div>`;
        } else {
            listEl.innerHTML = bridges.map(b => {
                const r = b.freeze.freeze_risk;
                const meta = [
                    b.road && b.road !== b.name ? escapeHtml(b.road) : null,
                    fmtDist(b.distance_mi),
                    fmtFeet(b.length_ft),
                    b.material_known ? escapeHtml(b.material) : null,
                    `deck ~${fmtTemp(Math.floor(b.freeze.estimated_deck_temp_f))}`
                ].filter(Boolean).join(' · ');
                return `<div class="bridge-row">
                    <span class="bridge-dot" style="background:${BRIDGE_RISK_COLORS[r]}"></span>
                    <div class="bridge-info">
                        <div class="bridge-name">${escapeHtml(b.name)}</div>
                        <div class="bridge-meta">${meta}</div>
                    </div>
                    <span class="bridge-badge" style="color:${BRIDGE_RISK_COLORS[r]};border-color:${BRIDGE_RISK_COLORS[r]}">${BRIDGE_RISK_LABELS[r]}</span>
                </div>`;
            }).join('') + `<div class="bridge-source">Bridges from OpenStreetMap. Deck temperatures are estimates.</div>`;
        }
    }

    // Map markers, colored by risk
    if (typeof map !== 'undefined' && map && typeof L !== 'undefined') {
        if (!bridgeLayer) bridgeLayer = showWithHazards(L.layerGroup());
        bridgeLayer.clearLayers();
        bridges.forEach(b => {
            const c = BRIDGE_RISK_COLORS[b.freeze.freeze_risk];
            L.circleMarker([b.lat, b.lon], { radius: 7, color: '#fff', weight: 2, fillColor: c, fillOpacity: 0.95 })
                .bindPopup(`<b>🌉 ${escapeHtml(b.name)}</b><br>${BRIDGE_RISK_LABELS[b.freeze.freeze_risk]} · deck ~${fmtTemp(Math.floor(b.freeze.estimated_deck_temp_f))}<br>${escapeHtml(convertUnitsInText(b.freeze.warning_message))}`)
                .addTo(bridgeLayer);
        });
    }

    console.log(`🌉 Bridges: ${bridges.length} nearby, worst = ${worst?.freeze_risk}`);
}

// ==================== END ACCURACY UPGRADES ====================

// Initialize IoT mesh network
async function initializeMeshNetwork() {
    if (!currentLocation.lat || !currentLocation.lng) return;
    
    try {
        const response = await fetch(`${API_BASE}/api/mesh/initialize`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                lat: currentLocation.lat,
                lon: currentLocation.lng,
                radius_miles: 10,
                sensor_count: 15
            })
        });
        
        if (!response.ok) throw new Error('Mesh initialization failed');
        
        const data = await response.json();
        console.log('✅ IoT Mesh initialized:', data.sensors_created, 'sensors');
        
        window.sensorsInitialized = true;
        
        // Simulate sensor readings
        simulateSensorReadings();
    } catch (error) {
        console.error('❌ Mesh initialization error:', error);
    }
}

// Simulate sensor readings based on current weather
async function simulateSensorReadings() {
    try {
        const weatherResponse = await fetch(
            `${API_BASE}/api/weather/current?lat=${currentLocation.lat}&lon=${currentLocation.lng}`
        );
        const weatherData = await weatherResponse.json();
        
        const response = await fetch(`${API_BASE}/api/mesh/simulate`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                weather_data: weatherData
            })
        });
        
        if (!response.ok) throw new Error('Sensor simulation failed');
        
        const data = await response.json();
        console.log('✅ Simulated', data.sensors_updated, 'sensor readings');
        
        // Fetch updated sensor data
        fetchSensorData();
    } catch (error) {
        console.error('❌ Sensor simulation error:', error);
    }
}

// Fetch and display sensor data on map
let sensorMarkers = [];
let showingSensors = false;

async function fetchSensorData() {
    if (!currentLocation.lat || !currentLocation.lng) return;
    
    try {
        const response = await fetch(
            `${API_BASE}/api/mesh/sensors?lat=${currentLocation.lat}&lon=${currentLocation.lng}&radius_miles=10`
        );
        
        if (!response.ok) throw new Error('Sensor fetch failed');
        
        const data = await response.json();
        
        if (data.success && data.sensors) {
            window.sensorData = data.sensors;
            updateMeshDisplay(data.summary);
            
            if (showingSensors) {
                displaySensorsOnMap(data.sensors);
            }
        }
    } catch (error) {
        console.error('❌ Sensor fetch error:', error);
    }
}

// Display sensor markers on map
function displaySensorsOnMap(sensors) {
    rememberRender(displaySensorsOnMap, arguments);
    if (!showingSensors) return;
    // Clear existing markers
    sensorMarkers.forEach(marker => map.removeLayer(marker));
    sensorMarkers = [];
    
    sensors.forEach(sensor => {
        const isFreezing = sensor.readings.surface_temp <= 32;
        
        const marker = L.marker([sensor.location.lat, sensor.location.lon], {
            icon: L.divIcon({
                className: isFreezing ? 'sensor-marker freeze-alert' : 'sensor-marker',
                html: '🌡️',
                iconSize: [32, 32]
            })
        });
        
        // Create popup with sensor data
        const popup = `
            <div class="sensor-popup">
                <div class="popup-title">${sensor.type.replace('_', ' ').toUpperCase()}</div>
                <div class="popup-data">
                    <div class="data-item">
                        <span class="data-label">Air Temp</span>
                        <span class="data-value">${fmtTemp(sensor.readings.temperature, 1)}</span>
                    </div>
                    <div class="data-item">
                        <span class="data-label">Surface</span>
                        <span class="data-value">${fmtTemp(sensor.readings.surface_temp, 1)}</span>
                    </div>
                    <div class="data-item">
                        <span class="data-label">Friction</span>
                        <span class="data-value">${sensor.readings.friction_index?.toFixed(2)}</span>
                    </div>
                    <div class="data-item">
                        <span class="data-label">Humidity</span>
                        <span class="data-value">${sensor.readings.humidity?.toFixed(0)}%</span>
                    </div>
                </div>
                <div style="margin-top: 8px; font-size: 11px; color: #666;">
                    ${fmtDist(sensor.distance_miles)} away
                </div>
            </div>
        `;
        
        marker.bindPopup(popup);
        marker.addTo(map);
        sensorMarkers.push(marker);
    });
    
    console.log('📍 Displayed', sensors.length, 'sensor markers');
}

// Toggle sensor display
function toggleSensorsOnMap() {
    showingSensors = !showingSensors;
    
    if (showingSensors) {
        switchView('map');
        if (window.sensorData) {
            displaySensorsOnMap(window.sensorData);
        } else {
            fetchSensorData();
        }
        document.getElementById('toggle-sensors-btn').querySelector('.btn-text').textContent = 'Hide Sensors';
    } else {
        sensorMarkers.forEach(marker => map.removeLayer(marker));
        sensorMarkers = [];
        document.getElementById('toggle-sensors-btn').querySelector('.btn-text').textContent = 'Show Sensors on Map';
    }
}

// ============================================================================
// PERFORMANCE OPTIMIZATIONS
// ============================================================================

// Smart Caching System
const dataCache = new Map();

function cacheData(key, data, ttl = 5 * 60 * 1000) {
    dataCache.set(key, {
        data: data,
        timestamp: Date.now(),
        ttl: ttl
    });
}

function getCachedData(key) {
    const cached = dataCache.get(key);
    
    if (!cached) return null;
    
    const age = Date.now() - cached.timestamp;
    
    if (age > cached.ttl) {
        dataCache.delete(key);
        return null;
    }
    
    console.log(`💾 Using cached ${key} (${(age / 1000).toFixed(0)}s old)`);
    return cached.data;
}

// Battery-Aware Update System
let batteryLevel = 1.0;
let isCharging = true;

async function initBatteryMonitoring() {
    if ('getBattery' in navigator) {
        try {
            const battery = await navigator.getBattery();
            
            batteryLevel = battery.level;
            isCharging = battery.charging;
            adjustUpdateFrequency();
            
            battery.addEventListener('levelchange', () => {
                batteryLevel = battery.level;
                adjustUpdateFrequency();
            });
            
            battery.addEventListener('chargingchange', () => {
                isCharging = battery.charging;
                adjustUpdateFrequency();
            });
            
            console.log(`🔋 Battery: ${(batteryLevel * 100).toFixed(0)}% (${isCharging ? 'charging' : 'discharging'})`);
        } catch (error) {
            console.log('⚠️ Battery API not available');
        }
    }
}

// Battery saver: when low and not charging, refresh no more often than every 5 minutes
let batterySaverNoted = false;
function adjustUpdateFrequency() {
    const saving = batteryLevel < 0.2 && !isCharging;
    if (saving && !batterySaverNoted && AppSettings.get().autoRefreshEnabled && AppSettings.get().refreshMinutes < 5) {
        showAlert('⚡ Battery is low, so auto-refresh waits at least 5 minutes', 'info');
    }
    batterySaverNoted = saving;
    startPeriodicUpdates();
}

// Lazy Loading for Map Layers
const layerLoadQueue = [];
let isLoadingLayers = false;

function queueLayerLoad(layerType, loadFunction) {
    layerLoadQueue.push({ type: layerType, load: loadFunction });
    
    if (!isLoadingLayers) {
        processLayerQueue();
    }
}

async function processLayerQueue() {
    if (layerLoadQueue.length === 0) {
        isLoadingLayers = false;
        return;
    }
    
    isLoadingLayers = true;
    const layer = layerLoadQueue.shift();
    
    console.log(`🗺️ Loading layer: ${layer.type}`);
    
    try {
        await layer.load();
    } catch (error) {
        console.error(`❌ Failed to load ${layer.type}:`, error);
    }
    
    // Wait a bit before loading next layer
    setTimeout(processLayerQueue, 500);
}

// Image Compression for User Uploads (future feature)
function compressImage(file, maxWidth = 800, quality = 0.8) {
    return new Promise((resolve) => {
        const reader = new FileReader();
        
        reader.onload = (e) => {
            const img = new Image();
            
            img.onload = () => {
                const canvas = document.createElement('canvas');
                let width = img.width;
                let height = img.height;
                
                if (width > maxWidth) {
                    height *= maxWidth / width;
                    width = maxWidth;
                }
                
                canvas.width = width;
                canvas.height = height;
                
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, width, height);
                
                canvas.toBlob((blob) => {
                    resolve(new File([blob], file.name, {
                        type: 'image/jpeg',
                        lastModified: Date.now()
                    }));
                }, 'image/jpeg', quality);
            };
            
            img.src = e.target.result;
        };
        
        reader.readAsDataURL(file);
    });
}

// Background Location Updates
let backgroundLocationWatcher = null;

function startBackgroundLocationTracking() {
    if (!navigator.geolocation) return;
    
    backgroundLocationWatcher = navigator.geolocation.watchPosition(
        (position) => {
            const newLat = position.coords.latitude;
            const newLng = position.coords.longitude;
            
            // Only update if moved significantly (>100m)
            const distance = calculateDistance(
                currentLocation.lat, currentLocation.lng,
                newLat, newLng
            );
            
            if (locationSource === 'gps' && distance > 0.1) { // 100m
                currentLocation.lat = newLat;
                currentLocation.lng = newLng;
                
                console.log(`📍 Location updated: moved ${(distance * 1000).toFixed(0)}m`);

                // Show where we are (this path used to leave the label stuck on "Getting location...")
                updateLocationText(`${newLat.toFixed(4)}, ${newLng.toFixed(4)}`);
                reverseGeocode(newLat, newLng).catch(() => {});
                
                // Update map
                map.setView([newLat, newLng]);
                
                if (userMarker) {
                    userMarker.setLatLng([newLat, newLng]);
                }
                
                // Fetch new data for location
                fetchWeatherData();
            }
        },
        (error) => {
            console.error('Background location error:', error);
        },
        {
            enableHighAccuracy: false, // Save battery
            timeout: 30000,
            maximumAge: 300000 // 5 minutes
        }
    );
}

function calculateDistance(lat1, lon1, lat2, lon2) {
    const R = 6371; // Earth's radius in km
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    
    const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
              Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
              Math.sin(dLon/2) * Math.sin(dLon/2);
    
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
    
    return R * c; // Distance in km
}

// Progressive Web App Caching
async function precacheAssets() {
    if ('caches' in window) {
        try {
            const cache = await caches.open('black-ice-v1');
            
            const assets = [
                '/mobile.html',
                '/mobile.js',
                '/mobile-styles.css',
                '/icons/icon-192.png',
                '/icons/icon-512.png'
            ];
            
            await cache.addAll(assets);
            console.log('✅ Assets pre-cached');
        } catch (error) {
            console.error('❌ Pre-cache failed:', error);
        }
    }
}

// Event listeners
function setupEventListeners() {
    // Refresh button
    document.getElementById('refresh-btn').addEventListener('click', () => {
        refreshAll(true);
    });
    
    // Toggle sensors button
    document.getElementById('toggle-sensors-btn').addEventListener('click', toggleSensorsOnMap);
    
    // Alert close
    document.getElementById('alert-close').addEventListener('click', () => {
        document.getElementById('alert-banner').style.display = 'none';
    });
    
    // Map controls
    document.getElementById('locate-btn').addEventListener('click', () => {
        if (currentLocation.lat && currentLocation.lng) {
            map.setView([currentLocation.lat, currentLocation.lng], 12);
        } else {
            getUserLocation();
        }
    });

    // Map layer chips (choices are remembered in Settings)
    document.querySelectorAll('.map-chip').forEach(chip => {
        chip.addEventListener('click', () => {
            const key = chip.dataset.layer;
            const layers = AppSettings.get().mapLayers;
            AppSettings.set({ mapLayers: { ...layers, [key]: !layers[key] } });
        });
    });
    
    // Bottom navigation
    document.querySelectorAll('.nav-btn').forEach(btn => {
        btn.addEventListener('click', () => switchView(btn.dataset.view));
    });
}

// ============================================================================
// SETTINGS: apply each change to the whole app
// ============================================================================

function onSettingsChanged(settings, changed) {
    const has = (...keys) => keys.some(k => changed.includes(k));
    if (has('darkMode')) applyTheme(settings);
    if (has('tempUnit', 'distanceUnit', 'windUnit', 'timeFormat')) {
        replayRenders();
        ForecastTab.rerender();
        renderGridLayers();
        renderMapLegend();
    }
    if (has('mapStyle')) applyBaseLayer();
    if (has('mapLayers')) applyMapLayers();
    if (has('autoRefreshEnabled', 'refreshMinutes')) startPeriodicUpdates();
    if (has('routes', 'alertLevel')) ForecastTab.loadRoutes(false).catch(() => {});
    if (has('alertLevel', 'quietHoursEnabled', 'quietStart', 'quietEnd', 'tempUnit', 'distanceUnit', 'windUnit', 'timeFormat')) {
        DriverAlerts.rerender();
        ForecastTab.rerender();
    }
    if (has('startLocation') && settings.startLocation === 'home' && settings.home) {
        setLocation(settings.home.lat, settings.home.lng, settings.home.name, 'home');
    } else if (has('startLocation') && settings.startLocation === 'gps' && locationSource === 'home') {
        getUserLocation();
    }
}

// ============================================================================
// MAP TAB: one full-screen map with every layer
// ============================================================================

const BASE_STYLES = {
    street: ['https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', '© OpenStreetMap contributors'],
    dark: ['https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', '© OpenStreetMap contributors © CARTO'],
    light: ['https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', '© OpenStreetMap contributors © CARTO'],
};

function applyBaseLayer() {
    if (!map) return;
    const [url, attribution] = BASE_STYLES[AppSettings.get().mapStyle] || BASE_STYLES.street;
    if (baseLayer) map.removeLayer(baseLayer);
    baseLayer = L.tileLayer(url, { maxZoom: 19, zIndex: 1, attribution }).addTo(map);
}

// Bridges, crashes and road hazards all follow the "Bridges & hazards" chip
let roadRiskLayer = null;
function hazardLayers() {
    return [bridgeLayer, hazardLayer, roadRiskLayer].filter(Boolean);
}
function showWithHazards(layer) {
    if (map && AppSettings.get().mapLayers.hazards) layer.addTo(map);
    return layer;
}

function inContiguousUS(lat, lng) {
    return lat >= 24 && lat <= 50 && lng >= -125 && lng <= -66;
}

// Radar: NEXRAD in the lower 48 (Iowa Environmental Mesonet), RainViewer everywhere else
async function fetchRadarLayer() {
    const { lat, lng } = currentLocation;
    try {
        let layer;
        if (!Number.isFinite(lat) || inContiguousUS(lat, lng)) {
            layer = L.tileLayer(`https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0q-900913/{z}/{x}/{y}.png?_=${Date.now()}`, {
                opacity: 0.6, zIndex: 5, attribution: 'Radar: IEM / NWS'
            });
        } else {
            const res = await fetch('https://api.rainviewer.com/public/weather-maps.json');
            const data = await res.json();
            const frame = data.radar?.past?.[data.radar.past.length - 1];
            if (!frame) throw new Error('No radar frame');
            layer = L.tileLayer(`${data.host}${frame.path}/256/{z}/{x}/{y}/2/1_1.png`, {
                opacity: 0.6, zIndex: 5, maxNativeZoom: 7, attribution: 'Radar: RainViewer'
            });
        }
        if (radarLayer) map.removeLayer(radarLayer);
        radarLayer = layer;
        if (AppSettings.get().mapLayers.radar) radarLayer.addTo(map);
    } catch (error) {
        console.error('Radar layer fetch failed:', error);
        showAlert('Radar is unavailable right now', 'info');
    }
}

function fetchSatelliteLayer() {
    if (!satelliteLayer) {
        satelliteLayer = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
            maxZoom: 19, zIndex: 2, attribution: 'Imagery: Esri, Maxar, Earthstar Geographics'
        });
    }
    if (AppSettings.get().mapLayers.satellite) satelliteLayer.addTo(map);
}

async function fetchTrafficLayer() {
    try {
        const response = await fetch(`${API_BASE}/api/traffic/tile-url`);
        const data = await response.json();
        if (data.available && data.tile_url) {
            if (trafficLayer) map.removeLayer(trafficLayer);
            const url = data.tile_url.startsWith('http') ? data.tile_url : `${API_BASE}${data.tile_url}`;
            trafficLayer = L.tileLayer(url, { opacity: 0.7, zIndex: 6, attribution: data.attribution || 'Traffic: TomTom' });
            if (AppSettings.get().mapLayers.traffic) trafficLayer.addTo(map);
        } else {
            showAlert(data.message || 'Traffic map is not available right now', 'info');
            AppSettings.set({ mapLayers: { ...AppSettings.get().mapLayers, traffic: false } });
        }
    } catch (error) {
        console.error('❌ Traffic layer fetch failed:', error);
        showAlert('Unable to load traffic data', 'error');
        AppSettings.set({ mapLayers: { ...AppSettings.get().mapLayers, traffic: false } });
    }
}

// Temperature and wind: real readings on a grid around you (Open-Meteo, via the server)
let gridData = null;
let gridFetchedAt = 0;

async function fetchGridData(force = false) {
    const { lat, lng } = currentLocation;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    const near = gridData && Math.abs(gridData.lat - lat) < 0.05 && Math.abs(gridData.lng - lng) < 0.05;
    if (!force && near && Date.now() - gridFetchedAt < 10 * 60 * 1000) return renderGridLayers();
    try {
        const res = await fetch(`${API_BASE}/api/map/grid?lat=${lat}&lon=${lng}`);
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.error || 'Grid unavailable');
        gridData = { ...data, lat, lng };
        gridFetchedAt = Date.now();
        renderGridLayers();
    } catch (error) {
        console.warn('Temperature and wind map unavailable:', error.message);
        showAlert('Temperature and wind map is unavailable right now', 'info');
    }
}

function tempColor(f) {
    if (!Number.isFinite(f)) return '#6b7280';
    if (f <= 20) return '#7c3aed';
    if (f <= 28) return '#2563eb';
    if (f <= 32) return '#06b6d4';
    if (f <= 36) return '#eab308';
    if (f <= 50) return '#f97316';
    return '#dc2626';
}

function renderGridLayers() {
    if (!map || typeof L === 'undefined') return;
    if (!temperatureLayer) temperatureLayer = L.layerGroup();
    if (!windLayer) windLayer = L.layerGroup();
    temperatureLayer.clearLayers();
    windLayer.clearLayers();
    (gridData?.points || []).forEach(p => {
        L.marker([p.lat, p.lon], {
            interactive: false,
            icon: L.divIcon({ className: 'grid-temp', iconSize: [46, 22],
                html: `<span style="background:${tempColor(p.temperature_f)}">${fmtTemp(p.temperature_f)}</span>` })
        }).addTo(temperatureLayer);
        if (Number.isFinite(p.wind_mph)) {
            const toward = ((p.wind_direction ?? 0) + 180) % 360;  // arrows point where the wind blows
            L.marker([p.lat, p.lon], {
                interactive: false,
                icon: L.divIcon({ className: 'grid-wind', iconSize: [56, 40], iconAnchor: [28, 6],
                    html: `<i style="transform:rotate(${toward}deg)">↑</i><span>${fmtSpeed(p.wind_mph)}</span>` })
            }).addTo(windLayer);
        }
    });
    const layers = AppSettings.get().mapLayers;
    [[temperatureLayer, layers.temperature], [windLayer, layers.wind]].forEach(([layer, on]) => {
        if (on && !map.hasLayer(layer)) layer.addTo(map);
        if (!on && map.hasLayer(layer)) map.removeLayer(layer);
    });
}

function renderMapLegend() {
    const el = document.getElementById('map-legend');
    if (!el) return;
    const layers = AppSettings.get().mapLayers;
    const parts = [];
    if (layers.radar) parts.push('<div class="legend-row"><span class="legend-label">Radar</span><span class="legend-bar radar"></span><span class="legend-ends">light → heavy</span></div>');
    if (layers.temperature) {
        const stops = [20, 28, 32, 36, 50].map(t => `<span class="legend-chip" style="background:${tempColor(t)}">${fmtTemp(t)}</span>`).join('');
        parts.push(`<div class="legend-row"><span class="legend-label">Temp</span>${stops}</div>`);
    }
    if (layers.wind) parts.push(`<div class="legend-row"><span class="legend-label">Wind</span><span class="legend-ends">arrows show where it blows, in ${windUnitLabel()}</span></div>`);
    if (layers.hazards) {
        parts.push(`<div class="legend-row"><span class="legend-label">Bridges</span>${['critical', 'high', 'moderate', 'low'].map(r =>
            `<span class="legend-dot" style="background:${BRIDGE_RISK_COLORS[r]}"></span>${BRIDGE_RISK_LABELS[r]}`).join(' ')}</div>`);
    }
    if (gridData?.observed_at && (layers.temperature || layers.wind)) {
        parts.push(`<div class="legend-note">Temperature and wind from Open-Meteo, ${fmtTime(gridData.observed_at)}</div>`);
    }
    el.innerHTML = parts.join('');
    el.style.display = parts.length ? '' : 'none';
}

// Turn each layer on or off to match the chips
function applyMapLayers() {
    if (!map) return;
    const layers = AppSettings.get().mapLayers;
    document.querySelectorAll('.map-chip').forEach(chip => {
        const on = !!layers[chip.dataset.layer];
        chip.classList.toggle('active', on);
        chip.setAttribute('aria-pressed', String(on));
    });

    const toggleLayer = (layer, on, load) => {
        if (on && !layer) { load(); return; }
        if (!layer) return;
        if (on && !map.hasLayer(layer)) layer.addTo(map);
        if (!on && map.hasLayer(layer)) map.removeLayer(layer);
    };
    toggleLayer(radarLayer, layers.radar, fetchRadarLayer);
    toggleLayer(satelliteLayer, layers.satellite, fetchSatelliteLayer);
    toggleLayer(trafficLayer, layers.traffic, fetchTrafficLayer);
    if (layers.temperature || layers.wind) fetchGridData();
    else renderGridLayers();
    hazardLayers().forEach(layer => {
        if (layers.hazards && !map.hasLayer(layer)) layer.addTo(map);
        if (!layers.hazards && map.hasLayer(layer)) map.removeLayer(layer);
    });
    if (layers.hazards && !roadRiskLayer && currentLocation.lat) fetchRoadRisks();
    renderMapLegend();
}

// Overpasses and tunnels from OpenStreetMap (bridges come from the bridge freeze check)
async function fetchRoadRisks() {
    if (!currentLocation.lat || !currentLocation.lng) return;
    try {
        const response = await fetch(
            `${API_BASE}/api/road/analyze?lat=${currentLocation.lat}&lon=${currentLocation.lng}&radius=5000`
        );
        const data = await response.json();
        if (!roadRiskLayer) roadRiskLayer = showWithHazards(L.layerGroup());
        roadRiskLayer.clearLayers();
        const add = (item, icon, size, title, note) => {
            if (!Array.isArray(item.center)) return;
            L.marker(item.center, {
                icon: L.divIcon({ className: 'road-risk-marker', html: `<span class="marker-icon">${icon}</span>`, iconSize: [size, size] })
            }).bindPopup(`<div class="risk-popup"><h3>${title}</h3><p><strong>${escapeHtml(item.name || '')}</strong></p>
                <p>${note}</p><p>${fmtDistMeters(item.distance)} away</p></div>`).addTo(roadRiskLayer);
        };
        (data.overpasses || []).forEach(o => add(o, '🛣️', 28, '⚠️ Overpass', 'Elevated roads freeze before ground level.'));
        (data.tunnels || []).forEach(t => add(t, '🚇', 26, '⚠️ Tunnel entrance', 'Ice can form where temperatures change.'));
    } catch (error) {
        console.error('❌ Road risk fetch failed:', error);
    }
}

// ============================================================================
// TABS
// ============================================================================

const VIEWS = ['home', 'map', 'forecast', 'alerts', 'settings'];

// Fit the full-screen map exactly between the header and the tab bar, whatever their real
// height on this phone (notch, home bar, larger text), so nothing on the map sits under them.
function fitMapView() {
    const header = document.querySelector('.mobile-header');
    const nav = document.querySelector('.bottom-nav');
    const root = document.documentElement.style;
    if (header) root.setProperty('--map-top', `${Math.max(0, Math.round(header.getBoundingClientRect().bottom))}px`);
    if (nav) root.setProperty('--map-bottom', `${Math.max(0, Math.round(window.innerHeight - nav.getBoundingClientRect().top))}px`);
    if (map) map.invalidateSize();
}
['resize', 'orientationchange'].forEach(evt => window.addEventListener(evt, () => {
    if (currentView === 'map') setTimeout(fitMapView, 100);
}));

function switchView(view) {
    if (!VIEWS.includes(view)) view = 'home';
    currentView = view;
    document.querySelectorAll('.nav-btn').forEach(btn => btn.classList.toggle('active', btn.dataset.view === view));
    VIEWS.forEach(v => document.getElementById(`view-${v}`)?.classList.toggle('active', v === view));
    document.body.classList.toggle('map-open', view === 'map');
    window.scrollTo({ top: 0 });

    if (view === 'map' && map) {
        requestAnimationFrame(fitMapView);
        setTimeout(fitMapView, 300);
        applyMapLayers();
    } else if (view === 'forecast') {
        ForecastTab.load();
    } else if (view === 'alerts') {
        DriverAlerts.rerender();
    } else if (view === 'settings') {
        SettingsTab.sync();
    }
}

// ============================================================================
// REFRESHING
// ============================================================================

// Forecast, routes and official alerts for the current place
function refreshOutlook() {
    ForecastTab.load();
    fetchNwsAlerts();
}

const WINTER_ALERT = /winter|ice|icy|freez|snow|sleet|blizzard|frost|cold|wind chill/i;
async function fetchNwsAlerts() {
    const { lat, lng } = currentLocation;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    try {
        const res = await fetch(`${API_BASE}/api/weather/alerts?lat=${lat}&lon=${lng}`);
        const data = await res.json();
        DriverAlerts.update('nws', (data.alerts || []).filter(a => WINTER_ALERT.test(`${a.event} ${a.headline || ''}`)));
    } catch (error) {
        console.warn('Weather service alerts unavailable:', error.message);
    }
}

function refreshAll(force = false) {
    if (!currentLocation.lat || !currentLocation.lng) return;
    fetchWeatherData();
    if (force) ForecastTab.load(true);
    const layers = AppSettings.get().mapLayers;
    if (radarLayer && layers.radar) fetchRadarLayer();
    if (layers.temperature || layers.wind) fetchGridData(force);
    if (layers.hazards) fetchRoadRisks();
}

let refreshTimer = null;
let mlStatusTimer = null;
function startPeriodicUpdates() {
    clearInterval(refreshTimer);
    refreshTimer = null;
    const settings = AppSettings.get();
    if (settings.autoRefreshEnabled) {
        const batterySaving = batteryLevel < 0.2 && !isCharging;
        const minutes = batterySaving ? Math.max(5, settings.refreshMinutes) : settings.refreshMinutes;
        refreshTimer = setInterval(() => refreshAll(false), minutes * 60 * 1000);
    }
    // Check ML status every minute
    if (!mlStatusTimer) mlStatusTimer = setInterval(checkMLStatus, 60000);
}

// Display data freshness indicators
function displayDataFreshness(freshnessData) {
    if (!freshnessData || !freshnessData.sources) return;
    
    // Find or create freshness container
    let freshnessContainer = document.getElementById('data-freshness-container');
    if (!freshnessContainer) {
        freshnessContainer = document.createElement('div');
        freshnessContainer.id = 'data-freshness-container';
        freshnessContainer.className = 'data-freshness-container';
        
        // Insert after prediction display
        const predictionSection = document.querySelector('.ai-prediction');
        if (predictionSection && predictionSection.parentNode) {
            predictionSection.parentNode.insertBefore(freshnessContainer, predictionSection.nextSibling);
        }
    }
    
    // Build freshness HTML
    let html = '<div class="freshness-header">📊 Data Sources</div>';
    html += '<div class="freshness-items">';
    
    for (const source of freshnessData.sources) {
        const statusIcon = source.status === 'fresh' ? '✅' :
                          source.status === 'recent' ? '🟡' :
                          source.status === 'stale' ? '🟠' :
                          source.status === 'very_stale' ? '🔴' : '⚫';
        
        html += `
            <div class="freshness-item" style="border-left: 3px solid ${source.color}">
                <span class="freshness-icon">${statusIcon}</span>
                <span class="freshness-source">${source.source.toUpperCase()}</span>
                <span class="freshness-age">${source.age_display} ago</span>
            </div>
        `;
    }
    
    html += '</div>';
    
    // Add overall confidence info
    if (freshnessData.freshness_penalty > 0.05) {
        html += `
            <div class="freshness-warning">
                ⚠️ Confidence reduced by ${Math.round(freshnessData.freshness_penalty * 100)}%: ${freshnessData.explanation}
            </div>
        `;
    }
    
    freshnessContainer.innerHTML = html;
}

// Display feedback buttons for user to report actual conditions
function displayFeedbackButtons(predictionData) {
    let feedbackContainer = document.getElementById('feedback-container');
    
    if (!feedbackContainer) {
        feedbackContainer = document.createElement('div');
        feedbackContainer.id = 'feedback-container';
        feedbackContainer.className = 'feedback-container';
        
        // Insert after data freshness or prediction
        const freshnessContainer = document.getElementById('data-freshness-container');
        const predictionSection = document.querySelector('.ai-prediction');
        const insertAfter = freshnessContainer || predictionSection;
        
        if (insertAfter && insertAfter.parentNode) {
            insertAfter.parentNode.insertBefore(feedbackContainer, insertAfter.nextSibling);
        }
    }
    
    const html = `
        <div class="feedback-header">🚗 What are road conditions actually like?</div>
        <div class="feedback-subtitle">Help improve predictions</div>
        <div class="feedback-buttons">
            <button class="feedback-btn feedback-dry" onclick="submitFeedback('dry')">
                <span class="feedback-icon">☀️</span>
                <span class="feedback-label">Dry</span>
            </button>
            <button class="feedback-btn feedback-wet" onclick="submitFeedback('wet')">
                <span class="feedback-icon">💧</span>
                <span class="feedback-label">Wet</span>
            </button>
            <button class="feedback-btn feedback-icy" onclick="submitFeedback('icy')">
                <span class="feedback-icon">🧊</span>
                <span class="feedback-label">Icy</span>
            </button>
            <button class="feedback-btn feedback-snow" onclick="submitFeedback('snow')">
                <span class="feedback-icon">❄️</span>
                <span class="feedback-label">Snow</span>
            </button>
        </div>
        <div id="feedback-status" class="feedback-status"></div>
    `;
    
    feedbackContainer.innerHTML = html;
    
    // Store prediction data for feedback submission
    window.currentPredictionData = predictionData;
}

// Submit feedback report
async function submitFeedback(actualCondition) {
    if (!currentLocation.lat || !currentLocation.lng) {
        showFeedbackStatus('❌ Location required', 'error');
        return;
    }
    
    try {
        const predictionData = window.currentPredictionData || {};
        
        const response = await fetch(`${API_BASE}/api/feedback/submit`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                lat: currentLocation.lat,
                lon: currentLocation.lng,
                actual_condition: actualCondition,
                predicted_condition: predictionData.risk_level || predictionData.prediction,
                predicted_probability: predictionData.probability,
                metadata: {
                    temperature: predictionData.temperature,
                    timestamp: new Date().toISOString()
                }
            })
        });
        
        const data = await response.json();
        
        if (data.success) {
            showFeedbackStatus('✅ Thank you! Report submitted', 'success');
            // Also fetch and show nearby reports
            fetchNearbyReports();
        } else {
            showFeedbackStatus('❌ Failed to submit', 'error');
        }
    } catch (error) {
        console.error('Feedback submission error:', error);
        showFeedbackStatus('❌ Error submitting report', 'error');
    }
}

// Show feedback status message
function showFeedbackStatus(message, type) {
    const statusEl = document.getElementById('feedback-status');
    if (!statusEl) return;
    
    statusEl.textContent = message;
    statusEl.className = `feedback-status feedback-status-${type}`;
    statusEl.style.display = 'block';
    
    // Hide after 3 seconds
    setTimeout(() => {
        statusEl.style.display = 'none';
    }, 3000);
}

// Fetch and display nearby reports
async function fetchNearbyReports() {
    if (!currentLocation.lat || !currentLocation.lng) return;
    
    try {
        const response = await fetch(
            `${API_BASE}/api/feedback/nearby?lat=${currentLocation.lat}&lon=${currentLocation.lng}&radius=5&max_age_hours=2`
        );
        
        const data = await response.json();
        
        if (data.success && data.reports.length > 0) {
            displayNearbyReports(data.reports);
        }
    } catch (error) {
        console.error('Error fetching nearby reports:', error);
    }
}

// Display nearby reports
function displayNearbyReports(reports) {
    let reportsContainer = document.getElementById('nearby-reports-container');
    
    if (!reportsContainer) {
        reportsContainer = document.createElement('div');
        reportsContainer.id = 'nearby-reports-container';
        reportsContainer.className = 'nearby-reports-container';
        
        const feedbackContainer = document.getElementById('feedback-container');
        if (feedbackContainer && feedbackContainer.parentNode) {
            feedbackContainer.parentNode.insertBefore(reportsContainer, feedbackContainer.nextSibling);
        }
    }
    
    let html = '<div class="reports-header">📍 Nearby Reports (last 2 hours)</div>';
    html += '<div class="reports-list">';
    
    for (const report of reports.slice(0, 5)) {
        const conditionEmoji = {
            'dry': '☀️',
            'wet': '💧',
            'icy': '🧊',
            'snow': '❄️'
        }[report.actual_condition] || '🚗';
        
        const timeAgo = getTimeAgo(report.timestamp);
        
        html += `
            <div class="report-item">
                <span class="report-icon">${conditionEmoji}</span>
                <div class="report-details">
                    <div class="report-condition">${report.actual_condition.toUpperCase()}</div>
                    <div class="report-meta">${fmtDist(report.distance_miles)} away • ${timeAgo}</div>
                </div>
            </div>
        `;
    }
    
    html += '</div>';
    reportsContainer.innerHTML = html;
}

// Get human-readable time ago
function getTimeAgo(timestamp) {
    const now = new Date();
    const then = new Date(timestamp);
    const diffMs = now - then;
    const diffMins = Math.floor(diffMs / 60000);
    
    if (diffMins < 1) return 'just now';
    if (diffMins < 60) return `${diffMins}min ago`;
    
    const diffHours = Math.floor(diffMins / 60);
    return `${diffHours}hr ago`;
}

// Handle app install prompt
let deferredPrompt;

window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    
    // Show install button/banner
    showAlert('Add Black Ice Alert to your home screen for the best experience!', 'info');
});

window.addEventListener('appinstalled', () => {
    console.log('✅ PWA installed successfully');
    deferredPrompt = null;
});

console.log('📱 Mobile app script loaded');
