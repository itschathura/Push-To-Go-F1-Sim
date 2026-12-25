import time
import os
import sys
import json
import ast
import zlib
import base64
import random
import datetime
import asyncio

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..")))
from src.common import cassandra_compat
from cassandra.cluster import Cluster
from cassandra.io.asyncioreactor import AsyncioConnection
from cassandra.policies import AddressTranslator
from src.common import soc_calculator, feature_engineering
from src.ml_model import predict

class DockerLocalTranslator(AddressTranslator):
    def translate(self, addr):
        return '127.0.0.1'

DRIVER_MAP = {
    '12': 'ANT', '44': 'HAM', '63': 'RUS', '16': 'LEC', '1': 'NOR',
    '3': 'VER', '6': 'HAD', '81': 'PIA', '30': 'LAW', '10': 'GAS',
    '22': 'TSU', '43': 'COL', '87': 'BEA', '5': 'BOR', '55': 'SAI',
    '23': 'ALB', '31': 'OCO', '27': 'HUL', '14': 'ALO', '18': 'STR',
    '77': 'BOT', '11': 'PER', '41': 'LIN'
}

driver_state = {}
car_data_received = False

# ── Extra state for dashboard JSON ──
live_extra = {
    "weather": {},
    "flags": [],
    "session_status": "Waiting",
    "driver_meta": {},
    "positions": {},
    "best_laps": {},
    "last_laps": {},
    "sectors": {},
    "speeds": {},
    "tires": {},
    "num_laps": {},
    "gaps_to_leader": {},
    "gaps_to_ahead": {},
    "current_lap": 1,
    "total_laps": 56,
    "car_data_received": False,
    "last_update": "",
    "records_processed": 0
}

def save_state():
    live_extra["last_update"] = datetime.datetime.now().isoformat()
    # Build a map using driver codes instead of numbers for the frontend
    telemetry_by_code = {}
    for dno, state in driver_state.items():
        dc = DRIVER_MAP.get(dno, f"UNK_{dno}")
        telemetry_by_code[dc] = state
    live_extra["telemetry"] = telemetry_by_code
    
    try:
        with open("live_state.tmp", 'w', encoding='utf-8') as f:
            json.dump(live_extra, f)
        os.replace("live_state.tmp", "live_state.json")
    except Exception:
        pass

def parse_data(data_str):
    """Handle both dict (delta) and string (key-frame) data formats"""
    if isinstance(data_str, dict):
        return data_str
    try:
        return json.loads(data_str)
    except Exception:
        return None

def get_state(driver_no):
    if driver_no not in driver_state:
        driver_state[driver_no] = {
            "speed": 0.0, "throttle": 0.0, "brake": 0.0, "rpm": 0, "gear": 0,
            "gap_seconds": 9999.0, "soc": 100.0, "acceleration": 0.0, "mguk_kw": 350.0,
            "has_telemetry": False, "has_car_data": False,
            "prediction": 0, "ml_prob": 0.0, "prev_speed": 0.0
        }
    return driver_state[driver_no]

def parse_gap_seconds(value):
    if value is None or value == "":
        return None
    raw = str(value).strip().upper()
    if raw.startswith("LAP"):
        return 9999.0  # Race leader / lap counter string, not a time gap
    try:
        cleaned = raw.replace("+", "").replace("S", "").strip()
        if "L" in cleaned:
            return 999.0  # Lapped car
        num = float(cleaned)
        if num < 0:
            return None
        return num
    except Exception:
        return None

def process_and_insert(driver_no, state, session, insert_query, session_id, is_catching_up=False):
    global live_extra
    src_tag = "REAL" if state["has_car_data"] else "SIM"

    if not state["has_car_data"] and not state["has_telemetry"]:
        # Sim speed smoothly if no real speed-trap data
        target = 320.0 if random.random() > 0.2 else 120.0
        state["speed"] = state.get("speed", 0.0) * 0.8 + target * 0.2

    # Calculate acceleration (m/s^2) for SoC & Prediction
    delta_time = 0.27
    prev_speed = state.get("prev_speed", state["speed"])
    acceleration = ((state["speed"] - prev_speed) / 3.6) / delta_time
    state["prev_speed"] = state["speed"]

    # Simulate throttle/RPM/brake ONLY if real CarData.z has never arrived for this driver
    if not state["has_car_data"]:
        if acceleration < -3.0: # Braking
            state["brake"] = min(100.0, abs(acceleration) * 5.0 + random.uniform(0, 20))
            state["throttle"] = 0.0
            state["rpm"] = random.randint(7000, 10500)
        elif acceleration < 0.0: # Coasting
            state["brake"] = 0.0
            state["throttle"] = random.uniform(0, 40)
            state["rpm"] = random.randint(9000, 11000)
        else: # Accelerating
            state["brake"] = 0.0
            state["throttle"] = random.uniform(80, 100)
            state["rpm"] = random.randint(10500, 12000)
        state["gear"] = max(1, min(8, int(state["speed"] / 40.0)))
        
    # Reset per-cycle flag so next call without CarData.z doesn't think it has live data
    state["has_telemetry"] = False

    driver_code = DRIVER_MAP.get(driver_no, f"UNK_{driver_no}")

    # Leader has no car ahead to overtake
    pos_str = str(live_extra["positions"].get(driver_code, "")).strip()
    leader_gap_str = str(live_extra["gaps_to_leader"].get(driver_code, "")).strip().upper()
    effective_gap = 9999.0 if (pos_str == "1" or leader_gap_str.startswith("LAP")) else state["gap_seconds"]

    state["acceleration"] = round(float(acceleration), 3)
    state["soc"] = soc_calculator.calculate_estimated_soc(
        state["throttle"], state["brake"], acceleration, state["soc"], delta_time=delta_time
    )
    state["soc"] = max(0.0, min(100.0, state["soc"]))
    state["mguk_kw"] = round(float(soc_calculator.calculate_available_mguk_power(state["soc"], is_overtake_zone=True)), 1)

    tire_info = live_extra["tires"].get(driver_code, {})
    compound_encoded = feature_engineering.encode_compound(str(tire_info.get("compound", "")).upper())
    tyre_life = tire_info.get("laps", 10)

    pred_result = predict.predict_with_proba({
        "Speed": state["speed"],
        "Throttle": state["throttle"],
        "Brake": state["brake"],
        "RPM": state["rpm"],
        "DRS": 0,
        "Acceleration": acceleration,
        "Estimated_SoC": state["soc"],
        "Gap_to_Ahead": effective_gap,
        "TyreLife": tyre_life,
        "Compound_Encoded": compound_encoded,
    })
    prediction = int(pred_result["prediction"])
    state["prediction"] = prediction
    state["ml_prob"] = float(pred_result["probability"])

    live_extra["records_processed"] += 1

    # During initial catch-up, skip slow DB network roundtrips and terminal printing
    if is_catching_up:
        return

    try:
        session.execute(insert_query, (
            driver_code, state["speed"], state["throttle"], state["brake"],
            state["rpm"], prediction, state["soc"], state["gap_seconds"], session_id
        ))
    except Exception:
        pass

    print(f"[{src_tag}] {driver_code:>4} | Speed:{state['speed']:>6.1f} | Thr:{state['throttle']:>5.1f} | Brk:{state['brake']:>5.1f} | RPM:{state['rpm']:>5} | Gap:{state['gap_seconds']:>6.3f}s | Pred:{prediction}", flush=True)

def main():
    global car_data_received
    import argparse
    parser = argparse.ArgumentParser(description="Tail F1 live data and stream to Cassandra")
    parser.add_argument("--from-start", action="store_true", help="Process from beginning of file")
    parser.add_argument("--replay", action="store_true", help="Slow down processing for offline dashboard testing")
    parser.add_argument("--session", type=str, default="2026_US_GP_R", help="Session ID tag")
    args = parser.parse_args()
    session_id = args.session
    print(f"Session ID: {session_id}")

    if sys.platform == 'win32':
        asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())

    cluster = Cluster(['127.0.0.1'], port=9042, address_translator=DockerLocalTranslator(), connection_class=AsyncioConnection)
    session = cluster.connect('f1_live')

    insert_query = """
        INSERT INTO live_telemetry
        (driver, timestamp, speed, throttle, brake, rpm, overtake_prediction, estimated_soc, gap_to_ahead, session_id)
        VALUES (%s, toTimestamp(now()), %s, %s, %s, %s, %s, %s, %s, %s)
    """

    # Always tail from the project root regardless of CWD
    _script_dir = os.path.dirname(os.path.abspath(__file__))
    _project_root = os.path.abspath(os.path.join(_script_dir, "..", ".."))
    filename = os.path.join(_project_root, "live_session_data.txt")
    print(f"Tailing {filename}...")
    
    last_save = 0
    is_catching_up = True if args.from_start else False
    if is_catching_up:
        print("⚡ Catching up to live session data at maximum speed (0 latency)...")

    with open(filename, 'r', encoding='utf-8', errors='replace') as f:
        if not args.from_start and os.path.exists(filename):
            size = os.path.getsize(filename)
            if size > 30000:
                print(f"Fast-forwarding to end of file ({size / 1024 / 1024:.2f} MB)...")
                f.seek(size - 25000)
                f.readline()

        while True:
            line = f.readline()
            if not line:
                if is_catching_up:
                    is_catching_up = False
                    save_state()
                    print("\n" + "=" * 60)
                    print("  ⚡ CAUGHT UP TO LIVE STREAM! ZERO-DELAY REALTIME TELEMETRY ACTIVE")
                    print("=" * 60 + "\n", flush=True)
                time.sleep(0.05)
                f.seek(f.tell())
                continue
            
            try:
                record = ast.literal_eval(line.strip())
                if len(record) < 2: continue
                topic = record[0]
                data_str = record[1]

                # ── TimingData ──
                if topic == 'TimingData':
                    data = parse_data(data_str)
                    if not data: continue
                    lines = data.get('Lines', {})
                    if not isinstance(lines, dict): continue
                    for driver_no, info in lines.items():
                        if driver_no.startswith('_'): continue
                        driver_code = DRIVER_MAP.get(driver_no, f"UNK_{driver_no}")
                        state = get_state(driver_no)
                        updated = False
                        
                        if not isinstance(info, dict): continue
                        
                        if 'Position' in info:
                            live_extra["positions"][driver_code] = info['Position']
                            if str(info['Position']).strip() == '1':
                                state['gap_seconds'] = 9999.0
                        if 'GapToLeader' in info:
                            gtl = str(info['GapToLeader'])
                            live_extra["gaps_to_leader"][driver_code] = gtl
                            if gtl.strip().upper().startswith('LAP'):
                                state['gap_seconds'] = 9999.0
                        if 'IntervalToPositionAhead' in info:
                            itpa = info['IntervalToPositionAhead']
                            gap_str = itpa.get('Value', '') if isinstance(itpa, dict) else str(itpa)
                            live_extra["gaps_to_ahead"][driver_code] = gap_str
                            gap = parse_gap_seconds(gap_str)
                            if gap is not None:
                                state['gap_seconds'] = gap
                                updated = True
                        if 'BestLapTime' in info:
                            blt = info['BestLapTime']
                            if isinstance(blt, dict) and 'Value' in blt:
                                live_extra["best_laps"][driver_code] = blt['Value']
                        if 'LastLapTime' in info:
                            llt = info['LastLapTime']
                            if isinstance(llt, dict) and 'Value' in llt:
                                live_extra["last_laps"][driver_code] = llt['Value']
                        if 'NumberOfLaps' in info:
                            live_extra["num_laps"][driver_code] = info['NumberOfLaps']
                        if 'Sectors' in info:
                            if driver_code not in live_extra["sectors"]:
                                live_extra["sectors"][driver_code] = {}
                            sectors = info['Sectors']
                            if isinstance(sectors, dict):
                                for s_idx, s_data in sectors.items():
                                    if isinstance(s_data, dict) and 'Value' in s_data:
                                        live_extra["sectors"][driver_code][s_idx] = s_data['Value']

                        speeds = info.get('Speeds', {})
                        if isinstance(speeds, dict) and speeds:
                            if driver_code not in live_extra["speeds"]:
                                live_extra["speeds"][driver_code] = {}
                            for s_key in ('FL', 'ST', 'I1', 'I2'):
                                if s_key in speeds and isinstance(speeds[s_key], dict) and speeds[s_key].get('Value'):
                                    live_extra["speeds"][driver_code][s_key] = speeds[s_key]['Value']
                                    try:
                                        state['speed'] = float(speeds[s_key]['Value'])
                                        state['has_telemetry'] = True
                                        updated = True
                                    except ValueError:
                                        pass
                        if updated:
                            process_and_insert(driver_no, state, session, insert_query, session_id, is_catching_up)

                # ── CarData.z ──
                elif topic == 'CarData.z':
                    if not car_data_received:
                        car_data_received = True
                        live_extra["car_data_received"] = True
                        print("\n" + "="*60, flush=True)
                        print("  ✅✅✅ CarData.z RECEIVED! REAL TELEMETRY! ✅✅✅", flush=True)
                        print("="*60 + "\n", flush=True)
                    decompressed = json.loads(zlib.decompress(base64.b64decode(data_str), -zlib.MAX_WBITS).decode('utf-8'))
                    for entry in decompressed.get('Entries', []):
                        for driver_no, car_info in entry.get('Cars', {}).items():
                            channels = car_info.get('Channels', {})
                            state = get_state(driver_no)
                            state["has_telemetry"] = True
                            state["has_car_data"] = True  # Mark as having real car data permanently
                            if '2' in channels:
                                spd = float(channels['2'])
                                state['speed'] = spd if spd <= 400 else 0.0
                            if '4' in channels:
                                # 104 = F1 end-of-session / parked sentinel (sensor disabled)
                                thr = float(channels['4'])
                                state['throttle'] = thr if thr <= 100 else 0.0
                            if '5' in channels:
                                # 104 = F1 end-of-session / parked sentinel (sensor disabled)
                                brk = float(channels['5'])
                                state['brake'] = brk if brk <= 100 else 0.0
                            if '0' in channels: state['rpm'] = int(channels['0'])
                            if '3' in channels:
                                try:
                                    state['gear'] = int(channels['3'])
                                except (ValueError, TypeError):
                                    state['gear'] = 0
                            process_and_insert(driver_no, state, session, insert_query, session_id, is_catching_up)

                # ── WeatherData ──
                elif topic == 'WeatherData':
                    w = parse_data(data_str)
                    if isinstance(w, dict):
                        live_extra["weather"] = {
                            "air_temp": w.get("AirTemp", ""), "track_temp": w.get("TrackTemp", ""),
                            "humidity": w.get("Humidity", ""), "wind_speed": w.get("WindSpeed", ""),
                            "wind_dir": w.get("WindDirection", ""), "rain": w.get("Rainfall", "0"),
                            "pressure": w.get("Pressure", "")
                        }

                # ── RaceControlMessages ──
                elif topic == 'RaceControlMessages':
                    rcm = parse_data(data_str)
                    if isinstance(rcm, dict):
                        msgs = rcm.get("Messages", [])
                        if isinstance(msgs, dict):
                            msgs = msgs.values()
                        for msg in msgs:
                            if isinstance(msg, dict):
                                live_extra["flags"].append({
                                    "time": msg.get("Utc", ""),
                                    "message": msg.get("Message", ""),
                                    "flag": msg.get("Flag", ""),
                                })
                        live_extra["flags"] = live_extra["flags"][-20:]

                # ── DriverList ──
                elif topic == 'DriverList':
                    dl = parse_data(data_str)
                    if isinstance(dl, dict):
                        dl_items = dl.values() if isinstance(dl, dict) else dl
                        for info in dl_items:
                            if not isinstance(info, dict): continue
                            num = info.get("RacingNumber", "")
                            tla = info.get("Tla", DRIVER_MAP.get(num, ""))
                            if not tla: continue
                            live_extra["driver_meta"][tla] = {
                                "full_name": info.get("FullName", ""),
                                "team": info.get("TeamName", ""),
                                "team_color": "#" + info.get("TeamColour", "FFFFFF"),
                                "number": num,
                            }

                # ── SessionStatus ──
                elif topic == 'SessionStatus':
                    ss = parse_data(data_str)
                    if isinstance(ss, dict):
                        live_extra["session_status"] = ss.get("Status", "Unknown")

                # ── TopThree ──
                elif topic == 'TopThree':
                    tt = parse_data(data_str)
                    if isinstance(tt, dict):
                        lines = tt.get('Lines')
                        if isinstance(lines, list):
                            for entry in lines:
                                if isinstance(entry, dict) and 'Tla' in entry and 'Position' in entry:
                                    live_extra["positions"][entry['Tla']] = str(entry['Position'])
                        elif isinstance(lines, dict):
                            for idx_str, entry in lines.items():
                                if isinstance(entry, dict) and 'Position' in entry:
                                    tla = entry.get('Tla') or DRIVER_MAP.get(entry.get('RacingNumber', ''))
                                    if tla:
                                        live_extra["positions"][tla] = str(entry['Position'])

                # ── LapCount ──
                elif topic == 'LapCount':
                    lc = parse_data(data_str)
                    if isinstance(lc, dict):
                        if 'CurrentLap' in lc:
                            live_extra["current_lap"] = lc['CurrentLap']
                        if 'TotalLaps' in lc:
                            live_extra["total_laps"] = lc['TotalLaps']

                # ── TimingAppData (tires) ──
                elif topic == 'TimingAppData':
                    tad = parse_data(data_str)
                    if isinstance(tad, dict):
                        lines = tad.get('Lines', {})
                        lines_items = lines.items() if isinstance(lines, dict) else enumerate(lines)
                        for driver_no, info in lines_items:
                            if not isinstance(info, dict): continue
                            dc = DRIVER_MAP.get(driver_no, "")
                            if not dc: continue
                            stints = info.get('Stints', {})
                            if isinstance(stints, dict) and stints:
                                latest = max(stints.keys(), key=lambda x: int(x)) if stints else None
                                sd = stints[latest]
                            elif isinstance(stints, list) and stints:
                                sd = stints[-1]
                            else:
                                sd = None
                                
                            if isinstance(sd, dict):
                                live_extra["tires"][dc] = {
                                    "compound": sd.get("Compound", ""),
                                    "new": sd.get("New", ""),
                                    "laps": sd.get("TotalLaps", 0)
                                }

                # Save state every 0.1s max for realtime dashboard updates
                now = time.time()
                if now - last_save > 0.1:
                    save_state()
                    last_save = now

                # If replay mode, add a tiny delay to simulate real-time speed for testing the dashboard
                if args.replay:
                    time.sleep(0.02)

            except Exception as e:
                print(f"[ERROR] Exception processing record: {e}", flush=True)

if __name__ == '__main__':
    main()
