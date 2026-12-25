import os
import sys
import json
import math
from typing import Any
from fastapi import FastAPI, Body
from fastapi.staticfiles import StaticFiles
from fastapi.responses import JSONResponse, HTMLResponse
from fastapi.middleware.cors import CORSMiddleware
import uvicorn

# Root path of the project to find live_state.json and imports
ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
if ROOT_DIR not in sys.path:
    sys.path.insert(0, ROOT_DIR)

from src.common import config, soc_calculator, feature_engineering
from src.ml_model import predict

STATE_FILE = os.path.join(ROOT_DIR, "live_state.json")
RAW_DIR = os.path.join(ROOT_DIR, "data", "raw")
PROCESSED_CSV = os.path.join(ROOT_DIR, config.PROCESSED_CSV_PATH)

SEASON_2026_CALENDAR = [
    {"round": 1,  "event": "Australian Grand Prix",    "location": "Melbourne, Australia",       "date": "2026-03-08", "sprint": False, "source": "FastF1 Real Telemetry"},
    {"round": 2,  "event": "Chinese Grand Prix",       "location": "Shanghai, China",            "date": "2026-03-15", "sprint": True,  "source": "FastF1 Real Telemetry"},
    {"round": 3,  "event": "Japanese Grand Prix",      "location": "Suzuka, Japan",              "date": "2026-03-29", "sprint": False, "source": "FastF1 Real Telemetry"},
    {"round": 4,  "event": "Miami Grand Prix",         "location": "Miami Gardens, USA",         "date": "2026-05-03", "sprint": True,  "source": "FastF1 Real Telemetry"},
    {"round": 5,  "event": "Canadian Grand Prix",      "location": "Montréal, Canada",           "date": "2026-05-24", "sprint": True,  "source": "FastF1 Real Telemetry"},
    {"round": 6,  "event": "Monaco Grand Prix",        "location": "Monte Carlo, Monaco",        "date": "2026-06-07", "sprint": False, "source": "FastF1 Real Telemetry"},
    {"round": 7,  "event": "Barcelona Grand Prix",     "location": "Barcelona, Spain",           "date": "2026-06-14", "sprint": False, "source": "FastF1 Real Telemetry"},
    {"round": 8,  "event": "Austrian Grand Prix",      "location": "Spielberg, Austria",         "date": "2026-06-28", "sprint": False, "source": "FastF1 Real Telemetry"},
    {"round": 9,  "event": "British Grand Prix",       "location": "Silverstone, UK",            "date": "2026-07-05", "sprint": True,  "source": "FastF1 Real Telemetry"},
    {"round": 10, "event": "Belgian Grand Prix",       "location": "Spa-Francorchamps, Belgium", "date": "2026-07-19", "sprint": False, "source": "FastF1 Real Telemetry"},
    {"round": 11, "event": "Hungarian Grand Prix",     "location": "Budapest, Hungary",          "date": "2026-07-26", "sprint": False, "source": "FastF1 Real Telemetry"},
    {"round": 12, "event": "Dutch Grand Prix",         "location": "Zandvoort, Netherlands",     "date": "2026-08-23", "sprint": True,  "source": "FastF1 Real Telemetry"},
    {"round": 13, "event": "Italian Grand Prix",       "location": "Monza, Italy",               "date": "2026-09-06", "sprint": False, "source": "FastF1 Real Telemetry"},
    {"round": 14, "event": "Spanish Grand Prix",       "location": "Madrid, Spain",              "date": "2026-09-13", "sprint": False, "source": "FastF1 Real Telemetry"},
    {"round": 15, "event": "Azerbaijan Grand Prix",    "location": "Baku, Azerbaijan",           "date": "2026-09-26", "sprint": False, "source": "FastF1 Real Telemetry"},
    {"round": 16, "event": "Bahrain Grand Prix",       "location": "Sakhir, Bahrain",            "date": "2026-10-04", "sprint": False, "source": "Ergast Laps + Synthetic"},
    {"round": 17, "event": "Singapore Grand Prix",     "location": "Marina Bay, Singapore",      "date": "2026-10-11", "sprint": True,  "source": "Ergast Laps + Synthetic"},
    {"round": 18, "event": "United States Grand Prix", "location": "Austin, USA",                "date": "2026-10-25", "sprint": False, "source": "Ergast Laps + Synthetic"},
    {"round": 19, "event": "Mexico City Grand Prix",   "location": "Mexico City, Mexico",        "date": "2026-11-01", "sprint": False, "source": "Ergast Laps + Synthetic"},
    {"round": 20, "event": "São Paulo Grand Prix",     "location": "São Paulo, Brazil",          "date": "2026-11-08", "sprint": False, "source": "Ergast Laps + Synthetic"},
    {"round": 21, "event": "Las Vegas Grand Prix",     "location": "Las Vegas, USA",             "date": "2026-11-21", "sprint": False, "source": "Ergast Laps + Synthetic"},
    {"round": 22, "event": "Qatar Grand Prix",         "location": "Lusail, Qatar",              "date": "2026-11-29", "sprint": False, "source": "Ergast Laps + Synthetic"},
    {"round": 23, "event": "Abu Dhabi Grand Prix",     "location": "Yas Island, Abu Dhabi",      "date": "2026-12-06", "sprint": False, "source": "Ergast Laps + Synthetic"},
]

app = FastAPI(title="Push to Go - F1 Research Dashboard")

# Allow CORS for development
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# Mount the static directory
STATIC_DIR = os.path.join(os.path.dirname(__file__), "static")
if os.path.isdir(STATIC_DIR):
    app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


def _parse_gap_value(val: Any) -> float | None:
    if val is None or val == "":
        return None
    raw = str(val).strip().upper()
    if raw.startswith("LAP"):
        return None
    cleaned = raw.replace("+", "").replace("S", "").strip()
    if "L" in cleaned:
        return 999.0
    try:
        num = float(cleaned)
        if not math.isfinite(num) or num < 0:
            return None
        return num
    except (ValueError, TypeError):
        return None


def _compute_hybrid_score(
    ml_pred: int,
    gap: float | None,
    speed: float,
    ahead_speed: float | None,
    soc: float,
    ahead_soc: float | None,
    throttle: float,
) -> dict:
    """Transparent hybrid overtake heuristic combining gap, closing speed, 2026 SoC delta, and ML binary signal."""
    if gap is None or gap >= 999.0 or gap < 0:
        return {"pct": 0, "label": "NO TIMING", "tier": "none"}
    if gap > 5.0:
        pct = min(10, max(0, round(throttle * 0.1)))
        return {"pct": pct, "label": "CRUISING", "tier": "hold"}

    score = 15.0
    if gap < 0.4:
        score += 35.0
    elif gap < 0.8:
        score += 25.0
    elif gap < 1.5:
        score += 15.0
    elif gap < 3.0:
        score += 6.0

    if ml_pred == 1:
        score += 20.0

    if ahead_speed is not None:
        rel_speed = speed - ahead_speed
        if rel_speed > 10:
            score += 12.0
        elif rel_speed > 4:
            score += 6.0
        elif rel_speed < -5:
            score -= 8.0

    if ahead_soc is not None:
        soc_delta = soc - ahead_soc
        if soc_delta > 25:
            score += 10.0
        elif soc_delta > 10:
            score += 5.0
        elif soc_delta < -20:
            score -= 10.0

    if soc < 20:
        score -= 14.0

    pct = int(min(98, max(3, round(score))))
    if pct >= 75:
        return {"pct": pct, "label": "PUSH TO GO", "tier": "push"}
    if pct >= 55:
        return {"pct": pct, "label": "ATTACKING", "tier": "attack"}
    if pct >= 40:
        return {"pct": pct, "label": "IN BATTLE", "tier": "battle"}
    return {"pct": pct, "label": "CRUISING", "tier": "hold"}


def _enrich_live_state(data: dict) -> dict:
    """Safely enrich live_state.json snapshots with ML probabilities and 2026 MGU-K power."""
    positions = data.get("positions", {}) or {}
    telemetry = data.get("telemetry", {}) or {}
    tires = data.get("tires", {}) or {}
    gaps_to_ahead = data.get("gaps_to_ahead", {}) or {}
    gaps_to_leader = data.get("gaps_to_leader", {}) or {}

    for dc, tel in telemetry.items():
        if not isinstance(tel, dict):
            continue
        pos_str = str(positions.get(dc, "")).strip()
        leader_str = str(gaps_to_leader.get(dc, "")).strip().upper()
        is_leader = pos_str == "1" or leader_str.startswith("LAP")

        raw_gap_ahead = gaps_to_ahead.get(dc, "")
        parsed_gap = _parse_gap_value(raw_gap_ahead)
        tel_gap = _parse_gap_value(tel.get("gap_seconds"))
        # Flag retired/no-timing cars (e.g. P22 with empty gap_to_ahead and 0.0 gap_seconds)
        if is_leader:
            effective_gap = 9999.0
            tel["timing_status"] = "LEADER"
        elif parsed_gap is not None:
            effective_gap = parsed_gap
            tel["timing_status"] = "LAPPED" if parsed_gap >= 999.0 else "RACING"
        elif raw_gap_ahead == "" and (tel_gap is None or tel_gap == 0.0):
            effective_gap = 9999.0
            tel["timing_status"] = "NO_TIMING"
        elif tel_gap is not None:
            effective_gap = tel_gap
            tel["timing_status"] = "RACING"
        else:
            effective_gap = 9999.0
            tel["timing_status"] = "NO_TIMING"

        soc_val = float(tel.get("soc", 50.0) if tel.get("soc") is not None else 50.0)
        soc_val = max(0.0, min(100.0, soc_val))
        tel["soc"] = soc_val
        tel["mguk_kw"] = round(float(soc_calculator.calculate_available_mguk_power(soc_val, True)), 1)
        tel["effective_gap_s"] = None if effective_gap >= 9999.0 else round(effective_gap, 3)

        if "ml_prob" not in tel or tel.get("ml_prob") is None or tel.get("timing_status") in ("LEADER", "NO_TIMING"):
            tire_info = tires.get(dc, {}) or {}
            comp = feature_engineering.encode_compound(str(tire_info.get("compound", "")).upper())
            res = predict.predict_with_proba({
                "Speed": tel.get("speed", 0.0),
                "Throttle": tel.get("throttle", 0.0),
                "Brake": tel.get("brake", 0.0),
                "RPM": tel.get("rpm", 0.0),
                "DRS": 0.0,
                "Acceleration": tel.get("acceleration", 0.0),
                "Estimated_SoC": soc_val,
                "Gap_to_Ahead": effective_gap,
                "TyreLife": tire_info.get("laps", 10),
                "Compound_Encoded": comp,
            })
            tel["ml_pred"] = int(res["prediction"])
            tel["ml_prob"] = float(res["probability"])
        else:
            tel["ml_pred"] = int(tel.get("prediction", 0))

    return data


def _build_season_summary() -> dict:
    rounds = []
    real_count = 0
    synth_count = 0
    sprint_count = 0
    total_tel_mb = 0.0

    for entry in SEASON_2026_CALENDAR:
        r = entry["round"]
        laps_path = os.path.join(RAW_DIR, f"f1_2026_R{r}_R_raw_laps.csv")
        tel_path = os.path.join(RAW_DIR, f"f1_2026_R{r}_R_raw_telemetry.csv")
        sp_laps_path = os.path.join(RAW_DIR, f"f1_2026_R{r}_S_raw_laps.csv")
        sp_tel_path = os.path.join(RAW_DIR, f"f1_2026_R{r}_S_raw_telemetry.csv")

        laps_kb = round(os.path.getsize(laps_path) / 1024, 1) if os.path.exists(laps_path) else 0.0
        tel_mb = round(os.path.getsize(tel_path) / (1024 * 1024), 1) if os.path.exists(tel_path) else 0.0
        has_sprint = os.path.exists(sp_laps_path) and os.path.exists(sp_tel_path)

        total_tel_mb += tel_mb
        if entry["source"].startswith("FastF1"):
            real_count += 1
        else:
            synth_count += 1
        if entry["sprint"]:
            sprint_count += 1

        rounds.append({
            **entry,
            "laps_saved": os.path.exists(laps_path),
            "telemetry_saved": os.path.exists(tel_path),
            "sprint_saved": has_sprint,
            "laps_kb": laps_kb,
            "telemetry_mb": tel_mb,
        })

    processed_mb = round(os.path.getsize(PROCESSED_CSV) / (1024 * 1024), 1) if os.path.exists(PROCESSED_CSV) else 0.0
    return {
        "season": config.YEAR,
        "configured_rounds": len(list(config.ROUNDS)),
        "real_telemetry_rounds": real_count,
        "synthetic_telemetry_rounds": synth_count,
        "sprint_rounds": sprint_count,
        "total_raw_telemetry_mb": round(total_tel_mb, 1),
        "processed_csv_mb": processed_mb,
        "rounds": rounds,
    }


@app.get("/")
async def root():
    index_path = os.path.join(STATIC_DIR, "index.html")
    with open(index_path, "r", encoding="utf-8") as f:
        html_content = f.read()
    return HTMLResponse(
        content=html_content,
        headers={
            "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
            "Pragma": "no-cache",
            "Expires": "0",
        }
    )


@app.get("/api/health")
async def health():
    info = predict.get_model_info()
    return JSONResponse(content={
        "status": "ok",
        "model_loaded": info["model_loaded"],
        "state_file_exists": os.path.exists(STATE_FILE),
        "processed_csv_exists": os.path.exists(PROCESSED_CSV),
        "configured_rounds": f"R{min(config.ROUNDS)}-R{max(config.ROUNDS)}",
    })


@app.get("/api/telemetry")
async def get_telemetry():
    """Returns the latest enriched telemetry state from live_state.json."""
    try:
        if os.path.exists(STATE_FILE):
            with open(STATE_FILE, "r", encoding="utf-8") as f:
                data = json.load(f)
            return JSONResponse(content=_enrich_live_state(data))
        return JSONResponse(content={"error": "No data available yet. Waiting for stream..."})
    except Exception as e:
        return JSONResponse(content={"error": str(e)}, status_code=500)


@app.get("/api/model-info")
async def get_model_info():
    """Returns XGBoost metadata, feature importances, confusion matrix, and 2026 season dataset coverage."""
    return JSONResponse(content={
        "model": predict.get_model_info(),
        "dataset": _build_season_summary(),
    })


@app.post("/api/predict")
async def run_prediction(payload: dict = Body(...)):
    """Interactive condition simulator endpoint running real XGBoost inference + 2026 MGU-K checks."""
    try:
        compound_val = payload.get("Compound", payload.get("Compound_Encoded", 3))
        if isinstance(compound_val, str):
            compound_encoded = feature_engineering.encode_compound(compound_val.upper())
        else:
            compound_encoded = compound_val

        feature_input = {
            "Speed": payload.get("Speed", 0.0),
            "Throttle": payload.get("Throttle", 0.0),
            "Brake": payload.get("Brake", 0.0),
            "RPM": payload.get("RPM", 0.0),
            "DRS": payload.get("DRS", 0.0),
            "Acceleration": payload.get("Acceleration", 0.0),
            "Estimated_SoC": payload.get("Estimated_SoC", 50.0),
            "Gap_to_Ahead": payload.get("Gap_to_Ahead", 5.0),
            "TyreLife": payload.get("TyreLife", 10.0),
            "Compound_Encoded": compound_encoded,
        }

        ml_res = predict.predict_with_proba(feature_input)
        norm = ml_res["features_used"]

        ahead_speed = payload.get("Defender_Speed")
        ahead_soc = payload.get("Defender_SoC")
        try:
            ahead_speed_f = float(ahead_speed) if ahead_speed is not None and ahead_speed != "" else None
        except (ValueError, TypeError):
            ahead_speed_f = None
        try:
            ahead_soc_f = float(ahead_soc) if ahead_soc is not None and ahead_soc != "" else None
        except (ValueError, TypeError):
            ahead_soc_f = None

        gap_val = None if norm["Gap_to_Ahead"] >= 9999.0 else norm["Gap_to_Ahead"]
        hybrid = _compute_hybrid_score(
            ml_pred=ml_res["prediction"],
            gap=gap_val,
            speed=norm["Speed"],
            ahead_speed=ahead_speed_f,
            soc=norm["Estimated_SoC"],
            ahead_soc=ahead_soc_f,
            throttle=norm["Throttle"],
        )

        mguk_overtake = round(float(soc_calculator.calculate_available_mguk_power(norm["Estimated_SoC"], True)), 1)
        mguk_baseline = round(float(soc_calculator.calculate_available_mguk_power(norm["Estimated_SoC"], False)), 1)

        next_soc = round(float(soc_calculator.calculate_estimated_soc(
            throttle=norm["Throttle"],
            brake=norm["Brake"],
            acceleration=norm["Acceleration"],
            previous_soc=norm["Estimated_SoC"],
            delta_time=1.0,
            drs_active=int(norm["DRS"] > 0),
        )), 2)

        condition_flags = []
        if norm["Gap_to_Ahead"] >= 9999.0:
            condition_flags.append({"code": "LEADER_OR_NO_AHEAD", "severity": "info", "message": "No car ahead (leader / invalid negative gap) — overtake blocked."})
        elif norm["Gap_to_Ahead"] < 1.0:
            condition_flags.append({"code": "IN_OVERTAKE_WINDOW", "severity": "active", "message": "Within 1.0s training label threshold for overtake attempts."})
        if norm["Estimated_SoC"] < 20.0:
            condition_flags.append({"code": "LOW_SOC", "severity": "warn", "message": "SoC < 20% — MGU-K deployment curtailed and -14% hybrid penalty applied."})
        if norm["Speed"] == 0.0:
            condition_flags.append({"code": "STATIONARY_OR_CLAMPED", "severity": "warn", "message": "Speed is 0 km/h (pit lane, stopped, or clamped out-of-range)."})
        if norm["Brake"] > 0.0:
            condition_flags.append({"code": "HARVESTING_BRAKE", "severity": "info", "message": "Braking active — MGU-K harvests up to 350 kW (+8.75%/s max SoC)."})
        if norm["Throttle"] >= 80.0 and norm["Acceleration"] <= 0.8 and norm["Brake"] == 0.0:
            condition_flags.append({"code": "SUPER_CLIPPING", "severity": "info", "message": "High throttle with low acceleration — ICE surplus charges battery (super-clipping)."})
        if norm["DRS"] > 0:
            condition_flags.append({"code": "DRS_ZERO_IMPORTANCE", "severity": "warn", "message": "DRS has 0.00% importance in the 2026 model (all raw 2026 training rows have DRS=0)."})

        return JSONResponse(content={
            "ml": ml_res,
            "hybrid": hybrid,
            "power_unit": {
                "soc_pct": norm["Estimated_SoC"],
                "soc_after_1s_pct": next_soc,
                "mguk_overtake_zone_kw": mguk_overtake,
                "mguk_baseline_zone_kw": mguk_baseline,
            },
            "condition_flags": condition_flags,
        })
    except Exception as e:
        return JSONResponse(content={"error": str(e)}, status_code=400)


if __name__ == "__main__":
    print("Starting F1 Dashboard Server on http://localhost:8000")
    uvicorn.run(app, host="0.0.0.0", port=8000, log_level="warning")
