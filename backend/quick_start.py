"""
Quick Start Server - Quantum Only (No TensorFlow)
Fast loading for desktop testing
WITH ADVANCED FEATURES: QFPM, IoT Mesh, BIFI
Deployed on Railway - Auto-updates from GitHub
"""

from flask import Flask, jsonify, request, send_from_directory
from flask_cors import CORS
from flask_socketio import SocketIO
from datetime import datetime, timedelta, timezone
import os
import time
import requests
from dotenv import load_dotenv
from logging_config import configure_root_logging, setup_logging, log_api_request, log_prediction, log_error

from quantum_predictor import QuantumBlackIcePredictor
from advanced_weather_calculator import AdvancedWeatherCalculator
from noaa_weather_service import NOAAWeatherService
from weather_service import WeatherService
from road_risk_analyzer import RoadRiskAnalyzer
from tomtom_traffic import TomTomTraffic, ice_crash_signal

# NEW: Advanced prediction systems
from quantum_freeze_matrix import QuantumFreezeProbabilityMatrix
from road_safety_mesh import RoadSafetyMeshNetwork
from bifi_calculator import BlackIceFormationIndex

# NEW: Accuracy upgrade services
from rwis_service import RWISService
from precipitation_type_service import PrecipitationTypeService
from bridge_freeze_calculator import BridgeFreezeCalculator
from bridge_finder import BridgeFinder
from overnight_cooling_predictor import OvernightCoolingPredictor
from recent_precipitation_tracker import RecentPrecipitationTracker
from ice_risk_inputs import RiskInputError, observed_timestamp, read_number, score_current_risk

load_dotenv()

# Initialize structured logging. The imports above may have pointed the root
# logger at stderr (logging.basicConfig), so reset it after them.
configure_root_logging()
logger = setup_logging('quick_start')

# Setup Flask with frontend files
static_folder = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'frontend'))
app = Flask(__name__, static_folder=static_folder, static_url_path='')
CORS(app, resources={r"/*": {"origins": "*"}})

# Initialize SocketIO with eventlet for production
socketio = SocketIO(app, cors_allowed_origins="*", async_mode='eventlet', engineio_logger=False, logger=False)

# Initialize quantum services
quantum_predictor = QuantumBlackIcePredictor()
weather_calculator = AdvancedWeatherCalculator()
noaa_service = NOAAWeatherService()
weather_service = WeatherService(api_key=os.getenv('OPENWEATHER_API_KEY'))
road_analyzer = RoadRiskAnalyzer()
traffic = TomTomTraffic()  # TOMTOM_API_KEY: crashes, hazards, slowdowns, traffic map

# Initialize NEW advanced systems
try:
    qfpm = QuantumFreezeProbabilityMatrix(num_qubits=20)  # 20-qubit QFPM
    print("✅ QFPM initialized: 20 qubits")
except Exception as e:
    print(f"⚠️ QFPM initialization failed: {e}")
    print("⚠️ QFPM will use fallback mode (statistical prediction)")
    qfpm = None

mesh_network = RoadSafetyMeshNetwork()
bifi_calc = BlackIceFormationIndex()

# Initialize accuracy upgrade services
rwis = RWISService()  # Real road surface temps from DOT sensors
precip_service = PrecipitationTypeService()  # Freezing rain detection
bridge_calc = BridgeFreezeCalculator()  # Enhanced bridge freeze prediction
bridge_finder = BridgeFinder()  # Real bridges near the user (OpenStreetMap)
overnight_cooling = OvernightCoolingPredictor()  # 2-6 AM freeze prediction
recent_precip_tracker = RecentPrecipitationTracker()  # Wet pavement detection

print("✅ Quantum predictor initialized: 10 qubits")
print("✅ IoT Mesh Network ready")
print("✅ BIFI Calculator ready")
print("✅ Road Risk Analyzer ready (OpenStreetMap)")
print(f"🚦 Traffic (TomTom): {'Active' if traffic.available else 'Inactive (set TOMTOM_API_KEY)'}")
print("✅ RWIS Service ready (Real road temps)")
print("✅ Precipitation Type Service ready (Freezing rain detection)")
print("✅ Bridge Freeze Calculator ready")
print("✅ Overnight Cooling Predictor ready (2-6 AM freeze timing)")
print("✅ Recent Precipitation Tracker ready (Wet pavement detection)")
print("✅ NOAA weather service ready")
print("✅ Advanced weather calculator ready")

# Serve frontend with cache-busting
@app.route('/')
def index():
    """Serve mobile PWA by default"""
    response = send_from_directory(static_folder, 'mobile.html')
    response.headers['Cache-Control'] = 'no-cache, no-store, must-revalidate'
    response.headers['Pragma'] = 'no-cache'
    response.headers['Expires'] = '0'
    return response

@app.route('/mobile')
@app.route('/mobile.html')
def mobile():
    """Explicitly serve mobile interface"""
    response = send_from_directory(static_folder, 'mobile.html')
    response.headers['Cache-Control'] = 'no-cache, no-store, must-revalidate'
    response.headers['Pragma'] = 'no-cache'
    response.headers['Expires'] = '0'
    return response

@app.route('/desktop')
@app.route('/index.html')
def desktop():
    """Serve desktop interface"""
    response = send_from_directory(static_folder, 'index.html')
    response.headers['Cache-Control'] = 'no-cache, no-store, must-revalidate'
    response.headers['Pragma'] = 'no-cache'
    response.headers['Expires'] = '0'
    return response

@app.route('/route-dashboard')
@app.route('/route-dashboard.html')
def route_dashboard():
    """Serve route monitoring dashboard"""
    response = send_from_directory(static_folder, 'route-dashboard.html')
    response.headers['Cache-Control'] = 'no-cache, no-store, must-revalidate'
    response.headers['Pragma'] = 'no-cache'
    response.headers['Expires'] = '0'
    return response

@app.route('/advanced')
@app.route('/advanced-dashboard.html')
def advanced_dashboard():
    """Serve advanced dashboard"""
    response = send_from_directory(static_folder, 'advanced-dashboard.html')
    response.headers['Cache-Control'] = 'no-cache, no-store, must-revalidate'
    response.headers['Pragma'] = 'no-cache'
    response.headers['Expires'] = '0'
    return response

@app.route('/<path:path>')
def serve_static(path):
    response = send_from_directory(static_folder, path)
    # Disable caching for JavaScript and CSS files to ensure updates
    if path.endswith(('.js', '.css', '.html')):
        response.headers['Cache-Control'] = 'no-cache, no-store, must-revalidate'
        response.headers['Pragma'] = 'no-cache'
        response.headers['Expires'] = '0'
    return response

# Health check
@app.route('/api/health', methods=['GET'])
def health_check():
    return jsonify({
        'status': 'healthy',
        'timestamp': datetime.now().isoformat(),
        'quantum_qubits': 10,
        'service': 'Quantum Black Ice Detection (Fast Mode)',
        'version': '3.0-advanced-features',
        'endpoints': [
            '/api/advanced/predict',
            '/api/bifi/calculate', 
            '/api/qfpm/predict',
            '/api/mesh/initialize',
            '/api/road/analyze',
            '/api/traffic/tile-url'
        ]
    })

# Weather endpoint with enhancements
@app.route('/api/weather/current', methods=['GET'])
def get_current_weather():
    lat = request.args.get('lat', type=float)
    lon = request.args.get('lon', type=float)
    
    if not lat or not lon:
        return jsonify({'error': 'Latitude and longitude required'}), 400
    
    try:
        # Try OpenWeather first (if API key exists)
        weather_data = None
        openweather_key = os.getenv('OPENWEATHER_API_KEY')
        
        if openweather_key and openweather_key != 'your_api_key_here':
            try:
                weather_data = weather_service.get_current_weather(lat, lon)
            except Exception as e:
                print(f"⚠️ OpenWeather API failed: {e}, falling back to OpenMeteo")
        
        # Fallback to OpenMeteo (no API key needed)
        if not weather_data:
            import requests
            url = f"https://api.open-meteo.com/v1/forecast?latitude={lat}&longitude={lon}&current=temperature_2m,relative_humidity_2m,dew_point_2m,precipitation,weather_code,wind_speed_10m,wind_direction_10m,cloud_cover,is_day&temperature_unit=fahrenheit&wind_speed_unit=mph"
            # Units must match the rest of the app (°F and mph); Open-Meteo defaults to °C and km/h
            response = requests.get(url, timeout=10)
            if response.status_code == 200:
                meteo_data = response.json()['current']
                weather_data = {
                    'temperature': meteo_data['temperature_2m'],
                    'humidity': meteo_data['relative_humidity_2m'],
                    'dew_point': meteo_data.get('dew_point_2m'),
                    'clouds': meteo_data.get('cloud_cover'),
                    'is_day': meteo_data.get('is_day'),
                    'wind_speed': meteo_data['wind_speed_10m'],
                    'wind_direction': meteo_data['wind_direction_10m'],
                    'precipitation': meteo_data['precipitation'],
                    'weather_code': meteo_data['weather_code'],
                    'location': {'lat': lat, 'lon': lon},
                    'source': 'OpenMeteo',
                    'timestamp': meteo_data.get('time')
                }
        
        if not weather_data:
            return jsonify({'error': 'Unable to fetch weather data'}), 500
        
        weather_data['timestamp'] = observed_timestamp(weather_data.get('timestamp'))

        # Try NOAA for US locations
        try:
            noaa_data = noaa_service.get_current_observations(lat, lon)
            if noaa_data:
                noaa_observed_at = observed_timestamp(noaa_data.get('timestamp'))
                # Age the mix by its oldest input: precipitation still comes from the base source.
                weather_data.update({k: v for k, v in noaa_data.items() if v is not None and k != 'timestamp'})
                weather_data['timestamp'] = min(weather_data['timestamp'], noaa_observed_at)
        except Exception:
            pass
        
        # Enhance with calculations
        # The enhancer can calculate a dew point, but its generic defaults
        # must not manufacture moisture inputs for the risk score.
        read_number(weather_data.get('temperature'), 'air temperature', -160, 150)
        read_number(weather_data.get('precipitation'), 'precipitation', 0, 1000)
        source_dew = weather_data.get('dew_point')
        if source_dew is None:
            read_number(weather_data.get('humidity'), 'humidity or dew point', 0, 100)
        else:
            read_number(source_dew, 'dew point', -180, 150)
        weather_data = weather_calculator.enhance_weather_data(weather_data)
        if source_dew is not None:
            weather_data['dew_point'] = source_dew
        
        return jsonify(weather_data), 200, {'Cache-Control': 'no-store'}
    except RiskInputError as e:
        return jsonify({'error': str(e)}), 503, {'Cache-Control': 'no-store'}
    except Exception as e:
        print(f"❌ Weather endpoint error: {e}")
        return jsonify({'error': str(e)}), 500

def _black_ice_score(temp_f, humidity, dew_f=None, precip=0.0, road_f=None):
    """
    Fast, explainable black ice score (0-100).
    Needs two things: a road at/near freezing, and water on it (wet road or air near saturation).
    """
    if dew_f is None:
        dew_f = BridgeFreezeCalculator._dew_point_f(temp_f, humidity if humidity is not None else 70)
    surface = road_f if road_f is not None else temp_f
    cold = max(0.0, min(1.0, (38 - surface) / 10))      # 0 at 38°F+, 1 at 28°F and below
    spread = temp_f - dew_f
    moisture = 1.0 if (precip or 0) > 0 else max(0.15, min(1.0, 1 - (spread - 2) / 10))
    risk = round(cold * moisture, 3)
    percent = int(round(risk * 100))
    level = ("Very Low" if percent < 10 else "Low" if percent < 30 else
             "Medium" if percent < 55 else "High" if percent < 80 else "Very High")
    return {'risk': risk, 'percent': percent, 'level': level, 'spread': spread}


# ML prediction endpoint with flexible input
@app.route('/api/ml/predict', methods=['POST'])
def ml_predict():
    """Return a risk estimate only when the required inputs are available."""
    try:
        data = request.get_json(silent=True)
        result = score_current_risk(
            data, BridgeFreezeCalculator._dew_point_f,
            require_timestamp=isinstance(data, dict) and data.get('require_fresh_weather') is True,
        )
        return jsonify(result), 200, {'Cache-Control': 'no-store'}
    except RiskInputError as e:
        return jsonify({'success': False, 'risk_level': 'Unavailable', 'error': str(e)}), 422, {'Cache-Control': 'no-store'}

@app.route('/api/ml/model-info', methods=['GET'])
def ml_model_info():
    """Get ML model information"""
    return jsonify({
        "success": True,
        "model": "Black Ice Risk Predictor",
        "version": "1.0",
        "algorithm": "Gradient-based freeze risk analysis",
        "features": ["temperature", "humidity", "dew_point", "road_temp"]
    })

# Quantum prediction endpoint
@app.route('/api/quantum/predict', methods=['POST'])
def quantum_predict():
    data = request.json
    
    if not data or 'weather_data' not in data:
        return jsonify({'error': 'Weather data required'}), 400
    
    try:
        weather_data = data['weather_data']
        
        # Enhance weather data
        enhanced = weather_calculator.enhance_weather_data(weather_data.copy())
        
        # Run quantum prediction
        result = quantum_predictor.predict(enhanced)
        
        return jsonify({
            'success': True,
            'quantum_prediction': result
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500

# Quantum model info
@app.route('/api/quantum/model-info', methods=['GET'])
def quantum_model_info():
    return jsonify({
        'success': True,
        'model_info': {
            'name': 'Quantum Black Ice Predictor',
            'num_qubits': 10,
            'qubit_mapping': {
                '0': 'Temperature Risk',
                '1': 'Humidity/Moisture Risk',
                '2': 'Wind Chill Risk',
                '3': 'Precipitation Risk',
                '4': 'Time of Day Risk',
                '5': 'Dew Point Risk',
                '6': 'Road Surface Temperature Risk',
                '7': 'Solar Radiation Risk',
                '8': 'Visibility Risk',
                '9': 'Pressure Change Risk'
            },
            'quantum_gates': ['Hadamard', 'RY Rotation', 'CNOT', 'CZ'],
            'simulator': 'AerSimulator',
            'shots': 8192,
            'quantum_volume': 1024,
            'features': [
                'Quantum superposition for uncertainty modeling',
                'Entanglement for variable correlations',
                'Quantum interference for pattern detection',
                'Probabilistic output from quantum measurements',
                'Dew point calculation',
                'Road surface temperature estimation',
                'NOAA weather integration',
                'Enhanced accuracy with 10 qubits'
            ]
        }
    })

# Weather alerts
@app.route('/api/weather/alerts', methods=['GET'])
def get_weather_alerts():
    lat = request.args.get('lat', type=float)
    lon = request.args.get('lon', type=float)
    
    if not lat or not lon:
        return jsonify({'error': 'Latitude and longitude required'}), 400
    
    try:
        alerts = noaa_service.get_weather_alerts(lat, lon)
        return jsonify({'alerts': alerts, 'count': len(alerts)})
    except Exception as e:
        return jsonify({'error': str(e), 'alerts': []}), 200

# ============ NEW ADVANCED ENDPOINTS ============

# QFPM - Quantum Freeze Probability Matrix
@app.route('/api/qfpm/predict', methods=['POST'])
def qfpm_predict():
    """30/60/90-minute black ice outlook, using the same score as the main risk circle."""
    data = request.get_json(silent=True)
    if not isinstance(data, dict) or not isinstance(data.get('weather_data'), dict):
        return jsonify({'error': 'Weather data required'}), 400
    summary = _short_term_outlook(data['weather_data'], data.get('lat'), data.get('lon'))
    if summary is None:
        return jsonify({'error': 'temperature required'}), 400
    return jsonify({'success': True, 'summary': summary, 'method': summary['method'],
                    'timestamp': datetime.now().isoformat()}), 200, {'Cache-Control': 'no-store'}


_trend_cache = {}


def _hourly_trend(lat, lon):
    """Next few hours of Open-Meteo forecast (cached 15 min). None if unavailable."""
    try:
        lat, lon = float(lat), float(lon)
    except (TypeError, ValueError):
        return None
    key = (round(lat, 2), round(lon, 2))
    cached = _trend_cache.get(key)
    if cached and time.time() - cached[0] < 15 * 60:
        return cached[1]
    try:
        hours = _openmeteo_hourly(lat, lon, hours=4)
    except Exception as e:
        app.logger.warning(f"Short-term trend unavailable: {e}")
        return None
    if len(hours) < 3 or any(h.get('temperature') is None for h in hours[:3]):
        return None
    _trend_cache[key] = (time.time(), hours)
    return hours


def _forecast_at(hours, field, minutes_ahead):
    """Linear interpolation of an hourly field, minutes from now."""
    now = datetime.now()
    pos = (now.minute + minutes_ahead) / 60.0      # hours[0] is the current hour
    i = min(int(pos), len(hours) - 2)
    a, b = hours[i].get(field), hours[i + 1].get(field)
    if a is None or b is None:
        return a if a is not None else b
    return a + (b - a) * (pos - i)


def _short_term_outlook(weather_data, lat=None, lon=None):
    """
    Projects the main black ice score forward. Air and road temperature move with the
    hourly forecast trend; dew point too. With no forecast, the outlook stays at the
    current score instead of inventing a trend. None if there is no temperature.
    """
    temp = _first_present(weather_data, 'temperature', 'temp')
    if temp is None:
        return None
    temp = float(temp)
    humidity = _first_present(weather_data, 'humidity', default=None)
    dew = _first_present(weather_data, 'dew_point', 'dew', default=None)
    if dew is None:
        dew = BridgeFreezeCalculator._dew_point_f(temp, float(humidity) if humidity is not None else 70)
    dew = float(dew)
    road = _first_present(weather_data, 'road_temperature', 'road_temp', default=None)
    road = float(road) if road is not None else temp
    precip = float(_first_present(weather_data, 'precipitation', default=0) or 0)

    hours = _hourly_trend(lat if lat is not None else weather_data.get('lat'),
                          lon if lon is not None else weather_data.get('lon'))
    probs = {}
    for m in (30, 60, 90):
        d_temp = d_dew = 0.0
        p = precip
        if hours:
            t_now, t_then = _forecast_at(hours, 'temperature', 0), _forecast_at(hours, 'temperature', m)
            dw_now, dw_then = _forecast_at(hours, 'dew_point', 0), _forecast_at(hours, 'dew_point', m)
            if t_now is not None and t_then is not None:
                d_temp = t_then - t_now
            if dw_now is not None and dw_then is not None:
                d_dew = dw_then - dw_now
            p = max(precip, _forecast_at(hours, 'precipitation', m) or 0)
        score = _black_ice_score(temp + d_temp, humidity, dew + d_dew, p, road + d_temp)
        probs[f'{m}_min'] = score['percent']

    top = max(probs.values())
    level = 'CRITICAL' if top >= 80 else 'HIGH' if top >= 55 else 'MODERATE' if top >= 30 else 'LOW'
    color = {'CRITICAL': '#FF0000', 'HIGH': '#FF6B00', 'MODERATE': '#FFD700', 'LOW': '#00FF00'}[level]
    peak = max(('30min', '60min', '90min'), key=lambda k: probs[k.replace('min', '_min')])
    change = probs['90_min'] - probs['30_min']
    trend = 'rising' if change >= 5 else 'falling' if change <= -5 else 'steady'
    return {
        'risk_level': level,
        'color': color,
        'freeze_probability': probs,
        'peak_risk_time': peak,
        'trend': trend,
        'alert_message': (f'Black ice risk {trend} over the next 90 minutes' if hours else
                          'Forecast trend unavailable: showing current risk'),
        'method': 'trend' if hours else 'current',
    }


# Kept for older callers
def _statistical_freeze_summary(weather_data):
    return _short_term_outlook(weather_data)


def _qfpm_statistical(data):
    summary = _short_term_outlook(data.get('weather_data') or {}, data.get('lat'), data.get('lon'))
    if summary is None:
        return jsonify({'error': 'temperature required'}), 400
    return jsonify({'success': True, 'summary': summary, 'method': summary['method'],
                    'timestamp': datetime.now().isoformat()})

# IoT Mesh Network - Initialize sensors
@app.route('/api/mesh/initialize', methods=['POST'])
def mesh_initialize():
    """Create simulated IoT sensors around location"""
    data = request.json
    
    lat = data.get('lat')
    lon = data.get('lon')
    radius = data.get('radius_miles', 10)
    count = data.get('sensor_count', 15)
    
    if not lat or not lon:
        return jsonify({'error': 'Latitude and longitude required'}), 400
    
    try:
        sensor_ids = mesh_network.create_simulated_sensors(lat, lon, radius, count)
        return jsonify({
            'success': True,
            'sensors_created': len(sensor_ids),
            'sensor_ids': sensor_ids
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500

# IoT Mesh Network - Update sensor reading
@app.route('/api/mesh/sensor/update', methods=['POST'])
def mesh_sensor_update():
    """Update individual sensor reading"""
    data = request.json
    
    sensor_id = data.get('sensor_id')
    if not sensor_id:
        return jsonify({'error': 'sensor_id required'}), 400
    
    try:
        updated = mesh_network.update_sensor_reading(
            sensor_id,
            temperature=data.get('temperature'),
            friction=data.get('friction'),
            humidity=data.get('humidity'),
            surface_temp=data.get('surface_temp')
        )
        return jsonify({
            'success': True,
            'sensor': updated
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500

# IoT Mesh Network - Simulate all sensors
@app.route('/api/mesh/simulate', methods=['POST'])
def mesh_simulate():
    """Simulate readings for all sensors based on weather"""
    data = request.json
    
    if not data or 'weather_data' not in data:
        return jsonify({'error': 'Weather data required'}), 400
    
    try:
        weather_data = data['weather_data']
        updated_count = mesh_network.simulate_sensor_readings(weather_data)
        
        return jsonify({
            'success': True,
            'sensors_updated': updated_count
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500

# IoT Mesh Network - Get sensors in area
@app.route('/api/mesh/sensors', methods=['GET'])
def mesh_get_sensors():
    """Get all sensors within radius of location"""
    lat = request.args.get('lat', type=float)
    lon = request.args.get('lon', type=float)
    radius = request.args.get('radius_miles', type=float, default=5)
    
    if not lat or not lon:
        return jsonify({'error': 'Latitude and longitude required'}), 400
    
    try:
        sensors = mesh_network.get_sensors_in_area(lat, lon, radius)
        summary = mesh_network.get_mesh_network_summary(lat, lon, radius)
        
        return jsonify({
            'success': True,
            'sensors': sensors,
            'summary': summary
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500

# BIFI - Calculate Black Ice Formation Index
@app.route('/api/bifi/calculate', methods=['POST'])
def bifi_calculate():
    """Calculate BIFI score for current conditions"""
    data = request.json
    
    if not data or 'weather_data' not in data:
        return jsonify({'error': 'Weather data required'}), 400
    
    try:
        weather_data = data['weather_data']
        bifi_result = bifi_calc.calculate(weather_data)
        interpretation = bifi_calc.get_bifi_interpretation(bifi_result['bifi_score'])
        
        return jsonify({
            'success': True,
            'bifi': bifi_result,
            'interpretation': interpretation
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500

# Combined Advanced Prediction
@app.route('/api/advanced/predict', methods=['POST'])
def advanced_predict():
    """Get QFPM, IoT Mesh, and BIFI in one call"""
    data = request.json
    
    if not data or 'weather_data' not in data:
        return jsonify({'error': 'Weather data required'}), 400
    
    try:
        weather_data = data['weather_data']
        lat = data.get('lat')
        lon = data.get('lon')
        
        results = {}
        
        # Calculate BIFI
        results['bifi'] = bifi_calc.calculate(weather_data)
        results['bifi']['interpretation'] = bifi_calc.get_bifi_interpretation(results['bifi']['bifi_score'])
        
        # Short-term outlook uses the same score as the main risk circle
        outlook = _short_term_outlook(weather_data, lat, lon)
        if outlook is not None:
            results['qfpm'] = {'summary': outlook}

        # Get IoT mesh data if location provided
        if lat and lon:
            sensors = mesh_network.get_sensors_in_area(lat, lon)
            results['mesh'] = mesh_network.get_mesh_network_summary(lat, lon)
            results['mesh']['sensor_count'] = len(sensors)
        
        return jsonify({
            'success': True,
            'predictions': results,
            'timestamp': datetime.now().isoformat()
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500

# ============ ACCURACY UPGRADE ENDPOINTS ============

# RWIS - Real Road Surface Temperatures
@app.route('/api/rwis/road-temp', methods=['GET'])
def get_rwis_road_temp():
    """Get real road surface temperature from nearest DOT sensor"""
    lat = request.args.get('lat', type=float)
    lon = request.args.get('lon', type=float)
    radius_miles = request.args.get('radius_miles', type=float, default=25)
    
    if lat is None or lon is None or not -90 <= lat <= 90 or not -180 <= lon <= 180:
        return jsonify({'error': 'Latitude and longitude required'}), 400
    
    try:
        road_temp_data = rwis.get_road_temp_estimate(lat, lon, radius_miles=radius_miles)
        return jsonify({
            'success': True,
            'road_temp_data': road_temp_data,
            'timestamp': datetime.now().isoformat()
        }), 200, {'Cache-Control': 'no-store'}
    except Exception as e:
        return jsonify({'error': str(e)}), 500

# RWIS - Regional Freeze Map
@app.route('/api/rwis/freeze-map', methods=['GET'])
def get_rwis_freeze_map():
    """Get freeze status from multiple nearby sensors"""
    lat = request.args.get('lat', type=float)
    lon = request.args.get('lon', type=float)
    radius_miles = request.args.get('radius_miles', type=float, default=50)
    
    if not lat or not lon:
        return jsonify({'error': 'Latitude and longitude required'}), 400
    
    try:
        freeze_map = rwis.get_regional_freeze_map(lat, lon, radius_miles=radius_miles)
        return jsonify({
            'success': True,
            'freeze_map': freeze_map,
            'timestamp': datetime.now().isoformat()
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500

# Precipitation Type Detection
@app.route('/api/precipitation/type', methods=['GET'])
def get_precipitation_type():
    """Detect freezing rain, sleet, snow, etc."""
    lat = request.args.get('lat', type=float)
    lon = request.args.get('lon', type=float)
    
    if not lat or not lon:
        return jsonify({'error': 'Latitude and longitude required'}), 400
    
    try:
        precip_data = precip_service.get_precipitation_type(lat, lon)
        return jsonify({
            'success': True,
            'precipitation': precip_data,
            'timestamp': datetime.now().isoformat()
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500

# Hourly Precipitation Forecast
@app.route('/api/precipitation/forecast', methods=['GET'])
def get_precipitation_forecast():
    """Get hour-by-hour precipitation forecast with black ice risk"""
    lat = request.args.get('lat', type=float)
    lon = request.args.get('lon', type=float)
    hours = request.args.get('hours', type=int, default=6)
    
    if not lat or not lon:
        return jsonify({'error': 'Latitude and longitude required'}), 400
    
    try:
        forecast = precip_service.get_hourly_precipitation_forecast(lat, lon, hours)
        return jsonify({
            'success': True,
            'hourly_forecast': forecast,
            'hours': len(forecast),
            'timestamp': datetime.now().isoformat()
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500

# Bridge Freeze Calculation
@app.route('/api/bridge/freeze-risk', methods=['POST'])
def calculate_bridge_freeze():
    """Calculate when a bridge will freeze (bridges freeze at warmer temps)"""
    data = request.json
    
    if not data:
        return jsonify({'error': 'Request body required'}), 400
    
    try:
        w = _bridge_weather_inputs(data)
        if w['air_temp_f'] is None:
            return jsonify({'error': 'temperature data required (air_temp_f, current_temp_f, or temperature)'}), 400

        freeze_data = bridge_calc.calculate_bridge_freeze_temp(
            bridge_material=_first_present(data, 'bridge_material', 'bridge_type', default='concrete'),
            bridge_length_ft=_first_present(data, 'bridge_length_ft'),
            **w
        )

        return jsonify({
            'success': True,
            'bridge_freeze': freeze_data,
            'timestamp': datetime.now().isoformat()
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500


def _first_present(data, *keys, default=None):
    """First key that is present and not None. Unlike `a or b`, keeps real zeros (0°F, 0 mph)."""
    for k in keys:
        if data.get(k) is not None:
            return data[k]
    return default


def _bridge_weather_inputs(data):
    """Pull weather fields (°F, mph) out of a request body, accepting the app's key names."""
    is_day = _first_present(data, 'is_day')
    is_night = _first_present(data, 'is_night')
    if is_night is None and is_day is not None:
        is_night = not bool(is_day)
    if is_night is None:
        hour = datetime.now().hour  # fallback: server clock
        is_night = hour >= 18 or hour < 7
    return {
        'air_temp_f': _first_present(data, 'air_temp_f', 'current_temp_f', 'temperature'),
        'wind_speed_mph': _first_present(data, 'wind_speed_mph', 'wind_speed', default=5),
        'humidity_percent': _first_present(data, 'humidity_percent', 'humidity', default=70),
        'dew_point_f': _first_present(data, 'dew_point_f', 'dew_point'),
        'cloud_cover_percent': _first_present(data, 'cloud_cover', 'clouds'),
        'is_night': is_night,
        'recent_precip': bool(_first_present(data, 'precipitation', 'recent_precip', default=0)),
    }


# Real bridges near the user, each with its own freeze risk
@app.route('/api/bridge/nearby', methods=['GET', 'POST'])
def nearby_bridges():
    """
    Body: { lat, lon, radius_m (optional, default 8000), temperature (°F), wind_speed (mph),
            humidity, dew_point, clouds, is_day, precipitation }
    Returns the nearest real drivable bridges from OpenStreetMap with a freeze risk for each.
    """
    if request.method == 'GET':
        # Browser-friendly test: /api/bridge/nearby?lat=42.33&lon=-83.05&temperature=34
        data = {k: v for k, v in request.args.items()}
        for k in ('lat', 'lon', 'temperature', 'wind_speed', 'humidity', 'dew_point', 'clouds', 'radius_m', 'limit', 'precipitation'):
            if k in data:
                try:
                    data[k] = float(data[k])
                except ValueError:
                    return jsonify({'error': f'{k} must be a number'}), 400
        if 'is_day' in data:
            data['is_day'] = data['is_day'] in ('1', 'true', 'True')
    else:
        data = request.get_json(silent=True) or {}
    lat, lon = data.get('lat'), data.get('lon')
    if lat is None or lon is None:
        return jsonify({'error': 'lat and lon required'}), 400

    w = _bridge_weather_inputs(data)
    if w['air_temp_f'] is None:
        return jsonify({'error': 'temperature (°F) required'}), 400

    try:
        general = bridge_calc.calculate_bridge_freeze_temp(**w)
    except Exception as e:
        return jsonify({'error': f'Bridge calculation failed: {e}'}), 500

    try:
        found = bridge_finder.find_bridges(float(lat), float(lon),
                                           radius_m=data.get('radius_m', 8000),
                                           limit=int(data.get('limit', 10)))
        rank = {'critical': 0, 'high': 1, 'moderate': 2, 'low': 3}
        bridges = []
        for b in found['bridges']:
            risk = bridge_calc.calculate_bridge_freeze_temp(
                bridge_material=b['material'], bridge_length_ft=b['length_ft'], **w)
            bridges.append({**b, 'freeze': risk})

        # Most dangerous first, then closest
        bridges.sort(key=lambda b: (rank[b['freeze']['freeze_risk']], b['distance_m']))
        counts = {lvl: sum(1 for b in bridges if b['freeze']['freeze_risk'] == lvl) for lvl in rank}

        return jsonify({
            'success': True,
            'bridges': bridges,
            'summary': {
                'count': len(bridges),
                'risk_counts': counts,
                'worst_risk': bridges[0]['freeze']['freeze_risk'] if bridges else None,
            },
            'general': general,  # typical bridge, for the headline
            'source': found.get('source'),
            'lookup_error': found.get('error'),
            'timestamp': datetime.now().isoformat()
        })
    except Exception as e:
        # Bridge lookup broke: still return the general bridge risk so the card isn't empty
        app.logger.error(f"Bridge lookup failed: {e}")
        return jsonify({
            'success': True,
            'bridges': [],
            'summary': {'count': 0, 'risk_counts': {}, 'worst_risk': None},
            'general': general,
            'source': 'OpenStreetMap',
            'lookup_error': str(e),
            'timestamp': datetime.now().isoformat()
        })

# Bridge vs Road Comparison
@app.route('/api/bridge/compare', methods=['POST'])
def compare_bridge_road():
    """Compare freeze risk: bridge vs regular road"""
    data = request.json
    
    if not data:
        return jsonify({'error': 'Request body required'}), 400
    
    try:
        comparison = bridge_calc.compare_bridge_vs_road(
            data.get('air_temp_f'),
            data.get('wind_speed_mph', 5),
            data.get('humidity_percent', 70),
            data.get('bridge_material', 'concrete')
        )
        
        return jsonify({
            'success': True,
            'comparison': comparison,
            'timestamp': datetime.now().isoformat()
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500

# Overnight Cooling Prediction
@app.route('/api/overnight/freeze-prediction', methods=['POST'])
def predict_overnight_freeze():
    """Predict when roads will freeze overnight (critical for 2-6 AM)"""
    data = request.json
    
    if not data:
        return jsonify({'error': 'Request body required'}), 400
    
    try:
        from datetime import datetime
        
        # The server clock is UTC; sunrise/overnight math needs the user's local time
        local_now = datetime.now()
        if data.get('local_time'):
            try:
                local_now = datetime.fromisoformat(str(data['local_time'])[:19])
            except ValueError:
                pass
        if data.get('current_temp_f') is None:
            return jsonify({'error': 'current_temp_f required'}), 400

        prediction = overnight_cooling.predict_freeze_time(
            current_temp_f=float(data.get('current_temp_f')),
            current_time=local_now,
            dew_point_f=data.get('dew_point_f'),
            wind_speed_mph=data.get('wind_speed_mph', 5),
            cloud_cover_percent=data.get('cloud_cover_percent', 0)
        )
        
        return jsonify({
            'success': True,
            'overnight_prediction': prediction,
            'timestamp': datetime.now().isoformat()
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500

# Hourly Cooling Forecast
@app.route('/api/overnight/hourly-forecast', methods=['POST'])
def get_hourly_cooling():
    """Get hour-by-hour temperature drop forecast"""
    data = request.json
    
    if not data:
        return jsonify({'error': 'Request body required'}), 400
    
    try:
        forecast = overnight_cooling.get_hourly_cooling_forecast(
            current_temp_f=data.get('current_temp_f'),
            dew_point_f=data.get('dew_point_f'),
            wind_speed_mph=data.get('wind_speed_mph', 5),
            cloud_cover_percent=data.get('cloud_cover_percent', 0),
            hours=data.get('hours', 12)
        )
        
        return jsonify({
            'success': True,
            'hourly_forecast': forecast,
            'hours': len(forecast),
            'timestamp': datetime.now().isoformat()
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500

# Recent Precipitation Check
@app.route('/api/precipitation/recent', methods=['GET'])
def check_recent_precipitation():
    """Check if roads are wet from recent rain/snow"""
    lat = request.args.get('lat', type=float)
    lon = request.args.get('lon', type=float)
    hours_back = request.args.get('hours_back', type=int, default=6)
    
    if not lat or not lon:
        return jsonify({'error': 'Latitude and longitude required'}), 400
    
    try:
        precip_data = recent_precip_tracker.check_recent_precipitation(
            lat, lon, hours_back
        )
        
        return jsonify({
            'success': True,
            'recent_precipitation': precip_data,
            'timestamp': datetime.now().isoformat()
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500

# Road Hazard Analysis
@app.route('/api/road/analyze', methods=['GET'])
def analyze_road_risks():
    """
    Analyze road features for black ice risk zones (bridges, overpasses, tunnels)
    Query params: lat, lon, radius (optional, default 5000m)
    """
    lat = request.args.get('lat', type=float)
    lon = request.args.get('lon', type=float)
    radius = request.args.get('radius', type=float, default=5000)
    
    if not lat or not lon:
        return jsonify({'error': 'Latitude and longitude required'}), 400
    
    try:
        road_features = road_analyzer.get_high_risk_roads(lat, lon, radius)
        return jsonify(road_features)
    except Exception as e:
        return jsonify({'error': str(e)}), 500

# Traffic - current conditions
@app.route('/api/traffic/current', methods=['GET'])
def get_traffic_conditions():
    """
    Crashes, ice reports, closures and slowdowns near the user (TomTom).
    Query: lat, lon, radius_mi (default 6), temperature (°F, optional: enables the ice-crash warning)
    """
    lat = request.args.get('lat', type=float)
    lon = request.args.get('lon', type=float)
    if lat is None or lon is None:
        return jsonify({'error': 'Latitude and longitude required'}), 400
    if not traffic.available:
        return jsonify({'available': False, 'message': 'Traffic data needs TOMTOM_API_KEY'})

    radius_mi = min(request.args.get('radius_mi', 6, type=float), 25)
    temp = request.args.get('temperature', type=float)
    found = traffic.get_incidents(lat, lon, radius_km=radius_mi * 1.609)
    flow = traffic.get_flow(lat, lon)
    incidents = found.get('incidents', [])
    return jsonify({
        'available': True,
        'incidents': incidents[:25],
        'summary': {
            'total': len(incidents),
            'crashes': sum(1 for i in incidents if i['is_crash']),
            'ice_reports': sum(1 for i in incidents if i['is_ice']),
            'closures': sum(1 for i in incidents if i['category_code'] == 8),
        },
        'ice_signal': ice_crash_signal(incidents, temp),
        'flow': flow,
        'error': found.get('error'),
        'source': 'TomTom',
        'radius_mi': radius_mi,
    })


@app.route('/api/traffic/tile-url', methods=['GET'])
def get_traffic_tile_url():
    """Traffic map layer. Tiles come through our server so the API key is never exposed."""
    if not traffic.available:
        return jsonify({'available': False, 'message': 'Traffic map needs TOMTOM_API_KEY'})
    return jsonify({'available': True, 'tile_url': '/api/traffic/tiles/{z}/{x}/{y}.png',
                    'attribution': 'Traffic © TomTom'})


@app.route('/api/traffic/tiles/<int:z>/<int:x>/<int:y>.png', methods=['GET'])
def traffic_tile(z, x, y):
    data = traffic.get_flow_tile(z, x, y)
    if data is None:
        return ('', 204)
    resp = app.response_class(data, mimetype='image/png')
    resp.headers['Cache-Control'] = 'public, max-age=60'
    return resp

# ============ VISUALIZATION API ENDPOINTS ============

_forecast_cache = {}


def _openmeteo_hourly(lat, lon, hours=24):
    """Real hourly forecast from Open-Meteo (free, no key, worldwide), in °F and mph."""
    url = ("https://api.open-meteo.com/v1/forecast"
           f"?latitude={lat}&longitude={lon}"
           "&hourly=temperature_2m,relative_humidity_2m,dew_point_2m,precipitation,cloud_cover,wind_speed_10m"
           "&temperature_unit=fahrenheit&wind_speed_unit=mph&precipitation_unit=inch&timezone=auto&forecast_days=2")
    r = requests.get(url, timeout=10)
    r.raise_for_status()
    body = r.json()
    h = body['hourly']
    # Times come back in the location's local time; compare against that, not the server clock
    offset = timedelta(seconds=body.get('utc_offset_seconds', 0))
    now = (datetime.now(timezone.utc) + offset).strftime('%Y-%m-%dT%H:00')
    start = next((i for i, t in enumerate(h['time']) if t >= now), 0)
    out = []
    for i in range(start, min(start + hours, len(h['time']))):
        out.append({
            'time': h['time'][i],
            'temperature': h['temperature_2m'][i],
            'humidity': h['relative_humidity_2m'][i],
            'dew_point': h['dew_point_2m'][i],
            'precipitation': h['precipitation'][i],
            'wind_speed': h['wind_speed_10m'][i],
            'cloud_cover': h['cloud_cover'][i],
        })
    return out


@app.route('/api/forecast/24hour', methods=['GET'])
def get_24hour_forecast():
    """24-hour black ice risk forecast from REAL forecast data (NOAA in the US, Open-Meteo elsewhere)."""
    lat = request.args.get('lat', type=float)
    lon = request.args.get('lon', type=float)
    if lat is None or lon is None:
        return jsonify({'success': False, 'error': 'Latitude and longitude required'}), 400

    key = (round(lat, 2), round(lon, 2))
    cached = _forecast_cache.get(key)
    if cached and time.time() - cached[0] < 15 * 60:
        return jsonify(cached[1])

    hours, source = None, None
    try:
        noaa = noaa_service.get_hourly_forecast(lat, lon, hours=24)
        if noaa:
            hours, source = noaa, 'NOAA'
    except Exception as e:
        app.logger.warning(f"NOAA hourly forecast failed: {e}")
    if not hours:
        try:
            hours, source = _openmeteo_hourly(lat, lon), 'Open-Meteo'
        except Exception as e:
            app.logger.error(f"Open-Meteo hourly forecast failed: {e}")

    if not hours:
        # No real data: say so instead of drawing made-up numbers
        return jsonify({'success': False, 'error': 'Forecast is temporarily unavailable'}), 503

    hourly_data = []
    for hour in hours:
        temp = hour.get('temperature')
        if temp is None:
            continue
        score = _black_ice_score(float(temp), hour.get('humidity'), hour.get('dew_point'),
                                 hour.get('precipitation') or 0)
        hourly_data.append({
            'time': hour.get('time'),
            'temperature': temp,
            'black_ice_probability': score['percent'],
            'risk_level': score['level'],
        })

    result = {'success': True, 'hourly_forecast': hourly_data, 'source': source,
              'location': {'lat': lat, 'lon': lon}}
    _forecast_cache[key] = (time.time(), result)
    return jsonify(result)


@app.route('/api/historical/yesterday', methods=['GET'])
def get_yesterday_data():
    """Get yesterday's weather data for comparison"""
    lat = request.args.get('lat', type=float)
    lon = request.args.get('lon', type=float)
    
    if not lat or not lon:
        return jsonify({'error': 'Latitude and longitude required'}), 400
    
    try:
        # For now, return simulated data
        # In production, this would query a historical weather database
        from datetime import timedelta
        yesterday = datetime.now() - timedelta(days=1)
        
        hourly_data = []
        for i in range(24):
            hour_time = yesterday + timedelta(hours=i)
            temp = 30 + (i % 12) - 4  # Slightly different pattern
            
            hourly_data.append({
                'time': hour_time.strftime('%Y-%m-%dT%H:%M:%S'),
                'temperature': temp,
                'black_ice_probability': max(0, min(100, 40 + (i % 30) - 15)),
                'risk_level': 'Medium' if i % 3 == 0 else 'Low'
            })
        
        return jsonify({
            'success': True,
            'hourly_data': hourly_data,
            'location': {'lat': lat, 'lon': lon}
        })
    except Exception as e:
        print(f"Yesterday data error: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500


@app.route('/api/historical/6hours', methods=['GET'])
def get_6hour_history():
    """Get 6-hour historical data for time-lapse"""
    lat = request.args.get('lat', type=float)
    lon = request.args.get('lon', type=float)
    
    if not lat or not lon:
        return jsonify({'error': 'Latitude and longitude required'}), 400
    
    try:
        from datetime import timedelta
        now = datetime.now()
        
        hourly_data = []
        for i in range(6):
            hour_time = now - timedelta(hours=6-i)
            temp = 34 - i  # Cooling trend
            
            hourly_data.append({
                'time': hour_time.strftime('%Y-%m-%dT%H:%M:%S'),
                'temperature': temp,
                'black_ice_probability': min(80, 20 + i * 12),
                'risk_level': 'High' if i > 4 else 'Medium'
            })
        
        return jsonify({
            'success': True,
            'hourly_data': hourly_data,
            'location': {'lat': lat, 'lon': lon}
        })
    except Exception as e:
        print(f"6-hour history error: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500


@app.route('/api/heatmap/<layer_type>', methods=['GET'])
def get_heatmap_data(layer_type):
    """Get heatmap data for temperature, precipitation, or wind"""
    import math
    import random
    
    lat = request.args.get('lat', type=float)
    lon = request.args.get('lon', type=float)
    radius = request.args.get('radius', default=50000, type=int)  # meters
    
    if not lat or not lon:
        return jsonify({'error': 'Latitude and longitude required'}), 400
    
    try:
        # Validate layer type
        valid_types = ['temperature', 'precipitation', 'wind']
        if layer_type not in valid_types:
            return jsonify({
                'success': False,
                'error': f'Invalid layer type. Must be one of: {valid_types}'
            }), 400
        
        # Generate heatmap grid points
        heatmap_data = []
        
        # Create a grid of points around the location
        grid_size = 20
        lat_range = radius / 111000  # Approximate degrees per meter
        lon_range = radius / (111000 * abs(math.cos(math.radians(lat))))
        
        for i in range(grid_size):
            for j in range(grid_size):
                point_lat = lat - lat_range/2 + (i / grid_size) * lat_range
                point_lon = lon - lon_range/2 + (j / grid_size) * lon_range
                
                # Generate value based on layer type
                if layer_type == 'temperature':
                    value = 0.3 + random.random() * 0.7  # 0-1 normalized
                elif layer_type == 'precipitation':
                    value = random.random()
                elif layer_type == 'wind':
                    value = random.random()
                else:
                    value = 0.5
                
                heatmap_data.append({
                    'lat': point_lat,
                    'lon': point_lon,
                    'value': value
                })
        
        print(f"Generated {len(heatmap_data)} heatmap points for {layer_type}")
        
        return jsonify({
            'success': True,
            'heatmap_data': heatmap_data,
            'layer_type': layer_type
        })
    except Exception as e:
        print(f"Heatmap error for {layer_type}: {e}")
        return jsonify({
            'success': False,
            'error': str(e)
        }), 500

# ============ WEBSOCKET HANDLERS ============

@socketio.on('connect')
def handle_connect():
    print('✅ WebSocket client connected')

@socketio.on('disconnect')
def handle_disconnect():
    print('🔌 WebSocket client disconnected')


# ==================== ROAD TEMPERATURE MODEL ====================
@app.route('/api/heat-balance', methods=['POST'])
def heat_balance():
    """
    Estimate road surface temperature when no DOT road sensor is nearby.
    Body: air_temp (°F), wind_speed (mph), cloud_cover (0-100), is_daytime, dew_point (optional)

    Day: sun warms pavement (less when cloudy).
    Night: pavement radiates heat to the sky and drops below air temp on clear, calm nights.
    Wind keeps pavement close to air temperature (it does not make it colder than the air).
    """
    data = request.get_json(silent=True) or {}
    air_temp = data.get('air_temp')
    if air_temp is None:
        return jsonify({'error': 'air_temp is required'}), 400
    try:
        air_temp = float(air_temp)
        wind = float(_first_present(data, 'wind_speed', default=5))
        clouds = float(_first_present(data, 'cloud_cover', default=50))
        is_day = bool(data.get('is_daytime', True))
    except (TypeError, ValueError):
        return jsonify({'error': 'numbers required'}), 400

    clear = 1 - min(max(clouds, 0), 100) / 100
    calm = 1.0 if wind < 5 else 0.6 if wind < 10 else 0.35 if wind < 15 else 0.2
    solar_gain = 10 * clear * calm if is_day else 0.0
    sky_cooling = 0.0 if is_day else 4 * clear * calm
    road = air_temp + solar_gain - sky_cooling

    if road <= 28:
        level, prob = 'EXTREME', 0.85
    elif road <= 32:
        level, prob = 'HIGH', 0.6
    elif road <= 35:
        level, prob = 'LOW', 0.1
    else:
        level, prob = 'MINIMAL', 0.0

    explanation = f"Air {air_temp:.0f}°F"
    if is_day:
        explanation += f" + sun {solar_gain:.1f}°F"
    else:
        explanation += f" - night sky cooling {sky_cooling:.1f}°F"
    explanation += f" = road about {road:.0f}°F"

    return jsonify({
        'success': True,
        'air_temp': air_temp,
        'estimated_road_temp': round(road, 1),
        'risk_level': level,
        'black_ice_probability': prob,
        'components': {'solar_gain': round(solar_gain, 1), 'sky_cooling': round(sky_cooling, 1)},
        'explanation': explanation,
        'is_daytime': is_day,
        'wind_speed': wind,
        'cloud_cover': clouds
    })


# ==================== DRIVER REPORTS ====================
# Kept in memory: reports are only useful for a couple of hours anyway.
# They reset when the server restarts or redeploys.
import math as _math
import threading as _threading
_driver_reports = []
_driver_reports_lock = _threading.Lock()
_VALID_CONDITIONS = {'dry', 'wet', 'icy', 'snow'}
_MAX_REPORTS = 5000


def _miles_between(lat1, lon1, lat2, lon2):
    r = 3958.8
    p1, p2 = _math.radians(lat1), _math.radians(lat2)
    dp, dl = _math.radians(lat2 - lat1), _math.radians(lon2 - lon1)
    a = _math.sin(dp / 2) ** 2 + _math.cos(p1) * _math.cos(p2) * _math.sin(dl / 2) ** 2
    return 2 * r * _math.asin(_math.sqrt(a))


@app.route('/api/feedback/submit', methods=['POST'])
def feedback_submit():
    data = request.get_json(silent=True) or {}
    try:
        lat, lon = float(data['lat']), float(data['lon'])
    except (KeyError, TypeError, ValueError):
        return jsonify({'success': False, 'error': 'lat and lon required'}), 400
    condition = str(data.get('actual_condition', '')).lower()
    if condition not in _VALID_CONDITIONS:
        return jsonify({'success': False, 'error': f'actual_condition must be one of {sorted(_VALID_CONDITIONS)}'}), 400

    report = {
        'lat': round(lat, 4),   # ~10 m precision is plenty and avoids storing exact spots
        'lon': round(lon, 4),
        'actual_condition': condition,
        'predicted_condition': str(data.get('predicted_condition') or '')[:40],
        'timestamp': datetime.utcnow().isoformat() + 'Z',
        '_t': time.time(),
    }
    with _driver_reports_lock:
        cutoff = time.time() - 24 * 3600
        _driver_reports[:] = [r for r in _driver_reports if r['_t'] > cutoff][-(_MAX_REPORTS - 1):]
        _driver_reports.append(report)
    return jsonify({'success': True})


@app.route('/api/feedback/nearby', methods=['GET'])
def feedback_nearby():
    lat = request.args.get('lat', type=float)
    lon = request.args.get('lon', type=float)
    if lat is None or lon is None:
        return jsonify({'success': False, 'error': 'lat and lon required'}), 400
    radius = min(request.args.get('radius', 5, type=float), 50)
    max_age_h = min(request.args.get('max_age_hours', 2, type=float), 24)
    cutoff = time.time() - max_age_h * 3600

    with _driver_reports_lock:
        recent = [r for r in _driver_reports if r['_t'] > cutoff]
    out = []
    for r in recent:
        d = _miles_between(lat, lon, r['lat'], r['lon'])
        if d <= radius:
            out.append({k: v for k, v in r.items() if k != '_t'} | {'distance_miles': round(d, 1)})
    out.sort(key=lambda r: r['timestamp'], reverse=True)
    counts = {c: sum(1 for r in out if r['actual_condition'] == c) for c in _VALID_CONDITIONS}
    return jsonify({'success': True, 'reports': out[:50], 'counts': counts})


if __name__ == '__main__':
    port = int(os.getenv('PORT', 5000))
    print(f"\n🚀 Starting Quantum Black Ice Server (Fast Mode)")
    print(f"📱 Desktop: http://localhost:{port}")
    print(f"📱 Mobile: http://localhost:{port}/mobile.html")
    print(f"⚛️ 20-Qubit QFPM System Ready!")
    print(f"🌐 IoT Mesh Network Active!")
    print(f"📊 BIFI Calculator Online!")
    print(f"📡 WebSocket: Enabled\n")
    
    # Production mode: use eventlet worker for WebSocket support
    # Development mode: allow unsafe werkzeug for testing
    # Treat Railway (and legacy Render flag if still set) as production
    is_production = os.getenv('RAILWAY_ENVIRONMENT') or os.getenv('RENDER')
    
    if is_production:
        print("🔧 Production mode: Using eventlet worker for WebSocket (or fallback if started directly)")
    # Note: On Railway we normally start via gunicorn/eventlet (Procfile). If this file is executed directly
    # in production, allow_unsafe_werkzeug=True prevents Flask 3.0 RuntimeError and keeps service up.
        socketio.run(app, host='0.0.0.0', port=port, debug=False, allow_unsafe_werkzeug=True)
    else:
        print("🔧 Development mode: Using unsafe Werkzeug (local only)")
        socketio.run(app, host='0.0.0.0', port=port, debug=False, allow_unsafe_werkzeug=True)
