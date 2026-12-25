# 🏎️ Push to Go — F1 Overtake Prediction Simulation

A real-time Formula 1 overtake prediction system that ingests live telemetry from the F1 SignalR stream, runs an ML model on every data point, and displays results on a premium live dashboard.

---

## Architecture

```
Live F1 SignalR Stream
        │
        ▼
fastf1_recorder.py   ─── appends raw lines to live_session_data.txt
        │
        ▼
tail_streamer.py     ─── reads file tail, computes SoC + prediction, writes to ScyllaDB
        │                  also saves live_state.json every 100ms
        ▼
server.py (FastAPI)  ─── serves /api/telemetry (reads live_state.json)
        │
        ▼
React Dashboard      ─── polls /api/telemetry every 100ms, renders live UI
```

---

## Quick Start

### 1. Setup Environment

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
pip install fastf1 pandas numpy plotly joblib cassandra-driver fastapi uvicorn
```

### 2. Start ScyllaDB (Docker required)

```powershell
docker run --name scylladb -d -p 9042:9042 scylladb/scylla
# Wait ~30s for it to be ready, then:
python src/layer_2_live/db_setup.py
```

### 3. Layer 1 — Build Training Data (offline/historical)

```powershell
# Fetch historical race telemetry from FastF1 API
python src/layer_1_training/fetch_telemetry.py

# Train the ML overtake prediction model
python src/ml_model/train_model.py
```

> A pre-trained `saved_model.pkl` is already included — skip this step to use it.

### 4. Build the Frontend

```powershell
cd src/dashboard/frontend
npm install
npm run build
cd ../../..
```

> The built assets are output to `src/dashboard/static/` and served by FastAPI.

### 5. Run Everything

```powershell
# Single command — starts recorder, streamer, and dashboard server together
python src/run_practice.py
```

Then open **http://localhost:8000** in your browser.

---

## Manual Service Control

Run each service individually if you need more control:

```powershell
# Dashboard server only
python src/dashboard/server.py

# Live SignalR recorder (connects to F1 timing feed)
python src/layer_2_live/fastf1_recorder.py

# Tail streamer — replays from recorded file (offline testing)
python src/layer_2_live/tail_streamer.py --from-start --session "2026_Madrid_GP_R"

# Tail streamer — live tail mode (production)
python src/layer_2_live/tail_streamer.py --session "2026_Madrid_GP_R"
```

---

## Dashboard Features

| Panel | Description |
|-------|-------------|
| **Header & Navigation** | Session status, lap counter, track/air weather, data-source indicator, and view switcher (`Live`, `Model & Data`, `Simulator`) |
| **Battle Comparison** | Select any 2 drivers (with swap & top-battle quick select); shows hybrid overtake probability ring, raw XGBoost probability, gap, closing speed, SoC delta, MGU-K kW, and pedal/tyre comparison |
| **Weather & Race Control** | Live air/track temperature, humidity, wind, pressure, rain flag, and expandable FIA Race Control message feed |
| **Full Field Table** | All 22 drivers sorted by position; live ML probability, hybrid signal, gap, speed, gear/RPM, SoC/MGU-K kW, tyre compound + age, throttle/brake bars, filters, and quick battle selection |
| **Model & 2026 Data View** | XGBoost metrics (`18,603,060` rows, confusion matrix, precision/recall/F1), dynamic feature importances, and full Rounds 1–23 data provenance table (Real FastF1 vs Ergast + Synthetic) |
| **Condition Simulator** | Interactive 10-feature tester calling `POST /api/predict` with edge-case presets and automated condition audit checklist |

---

## 🏁 2026 Season Grand Prix Coverage (Rounds 1–23)

The project ingests historical and live data from the complete 2026 Formula 1 championship through **Round 23: Abu Dhabi Grand Prix**:

| Round | Grand Prix | Circuit / Location | Event Date | Format | Raw Laps | Raw Telemetry | Sprint Data | Source |
|:-----:|:-----------|:-------------------|:----------:|:------:|:--------:|:-------------:|:-----------:|:------:|
| **R01** | Australian Grand Prix | Melbourne, Australia | 2026-03-08 | Conventional | ✅ Saved | ✅ Saved | — | FastF1 Real |
| **R02** | Chinese Grand Prix | Shanghai, China | 2026-03-15 | Sprint | ✅ Saved | ✅ Saved | ✅ Saved | FastF1 Real |
| **R03** | Japanese Grand Prix | Suzuka, Japan | 2026-03-29 | Conventional | ✅ Saved | ✅ Saved | — | FastF1 Real |
| **R04** | Miami Grand Prix | Miami Gardens, United States | 2026-05-03 | Sprint | ✅ Saved | ✅ Saved | ✅ Saved | FastF1 Real |
| **R05** | Canadian Grand Prix | Montréal, Canada | 2026-05-24 | Sprint | ✅ Saved | ✅ Saved | ✅ Saved | FastF1 Real |
| **R06** | Monaco Grand Prix | Monte Carlo, Monaco | 2026-06-07 | Conventional | ✅ Saved | ✅ Saved | — | FastF1 Real |
| **R07** | Barcelona Grand Prix | Barcelona, Spain | 2026-06-14 | Conventional | ✅ Saved | ✅ Saved | — | FastF1 Real |
| **R08** | Austrian Grand Prix | Spielberg, Austria | 2026-06-28 | Conventional | ✅ Saved | ✅ Saved | — | FastF1 Real |
| **R09** | British Grand Prix | Silverstone, United Kingdom | 2026-07-05 | Sprint | ✅ Saved | ✅ Saved | ✅ Saved | FastF1 Real |
| **R10** | Belgian Grand Prix | Spa-Francorchamps, Belgium | 2026-07-19 | Conventional | ✅ Saved | ✅ Saved | — | FastF1 Real |
| **R11** | Hungarian Grand Prix | Budapest, Hungary | 2026-07-26 | Conventional | ✅ Saved | ✅ Saved | — | FastF1 Real |
| **R12** | Dutch Grand Prix | Zandvoort, Netherlands | 2026-08-23 | Sprint | ✅ Saved | ✅ Saved | ✅ Saved | FastF1 Real |
| **R13** | Italian Grand Prix | Monza, Italy | 2026-09-06 | Conventional | ✅ Saved | ✅ Saved | — | FastF1 Real |
| **R14** | Spanish Grand Prix | Madrid, Spain | 2026-09-13 | Conventional | ✅ Saved | ✅ Saved | — | FastF1 Real |
| **R15** | Azerbaijan Grand Prix | Baku, Azerbaijan | 2026-09-26 | Conventional | ✅ Saved | ✅ Saved | — | FastF1 Real |
| **R16** | Bahrain Grand Prix | Sakhir, Bahrain | 2026-10-04 | Conventional | ✅ Saved | ✅ Saved | — | Ergast + Synthetic |
| **R17** | Singapore Grand Prix | Marina Bay, Singapore | 2026-10-11 | Sprint | ✅ Saved | ✅ Saved | ✅ Saved | Ergast + Synthetic |
| **R18** | United States Grand Prix | Austin, United States | 2026-10-25 | Conventional | ✅ Saved | ✅ Saved | — | Ergast + Synthetic |
| **R19** | Mexico City Grand Prix | Mexico City, Mexico | 2026-11-01 | Conventional | ✅ Saved | ✅ Saved | — | Ergast + Synthetic |
| **R20** | São Paulo Grand Prix | São Paulo, Brazil | 2026-11-08 | Conventional | ✅ Saved | ✅ Saved | — | Ergast + Synthetic |
| **R21** | Las Vegas Grand Prix | Las Vegas, United States | 2026-11-21 | Conventional | ✅ Saved | ✅ Saved | — | Ergast + Synthetic |
| **R22** | Qatar Grand Prix | Lusail, Qatar | 2026-11-29 | Conventional | ✅ Saved | ✅ Saved | — | Ergast + Synthetic |
| **R23** | Abu Dhabi Grand Prix | Yas Island, Abu Dhabi | 2026-12-06 | Conventional | ✅ Saved | ✅ Saved | — | Ergast + Synthetic |

> **Data Pipeline Note:** Telemetry and lap timing files are downloaded into `data/raw/` and processed into `data/processed/f1_2026_training_layer1.csv` for machine learning feature extraction and model training.

---

## ML Model

- **Algorithm:** XGBoost (binary classification)
- **Features (10):** `Speed`, `Throttle`, `Brake`, `RPM`, `DRS`, `Acceleration`, `Estimated_SoC`, `Gap_to_Ahead`, `TyreLife`, `Compound_Encoded`
- **Label:** Overtake likely (`1`) / not likely (`0`) within ~5s lookahead and `< 1.0s` gap
- **Training data:** 2026 season Rounds 1–23 (`18,603,060` rows: `18,569,373` negative, `33,687` positive, `scale_pos_weight = 551.23`)
- **Test set performance (`3,720,612` rows):** `99.2%` overtake recall (`6,686 / 6,737`), `0.55%` overtake precision, `67.5%` accuracy
- **Artifacts:** `src/ml_model/saved_model.pkl` and `src/ml_model/model_metrics.json`

