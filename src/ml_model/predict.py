"""
predict.py
----------
Loads the trained XGBoost model (saved_model.pkl) and runs real-time
overtake predictions for the live telemetry pipeline and research API.

Model expects 10 features (in order):
  Speed, Throttle, Brake, RPM, DRS,
  Acceleration, Estimated_SoC, Gap_to_Ahead,
  TyreLife, Compound_Encoded
"""

import json
import math
import os
import joblib
import numpy as np

# ── Load saved XGBoost model once at import time ──
_MODEL_DIR = os.path.dirname(__file__)
_MODEL_PATH = os.path.join(_MODEL_DIR, "saved_model.pkl")
_METRICS_PATH = os.path.join(_MODEL_DIR, "model_metrics.json")
_model = None

try:
    _model = joblib.load(_MODEL_PATH)
    print(f"[OK] XGBoost model loaded from {_MODEL_PATH}")
except Exception as e:
    print(f"[WARN] Could not load model ({e}). Predictions will fall back to rule-based heuristic.")


# Feature order must match train_model.py exactly
FEATURE_COLS = [
    "Speed", "Throttle", "Brake", "RPM", "DRS",
    "Acceleration", "Estimated_SoC", "Gap_to_Ahead",
    "TyreLife", "Compound_Encoded"
]

# Sensible defaults for features that may not be available from all callers
FEATURE_DEFAULTS = {
    "Speed": 0.0,
    "Throttle": 0.0,
    "Brake": 0.0,
    "RPM": 0.0,
    "DRS": 0.0,             # 0 = not active (under 2026 regs, maps to Straight Mode / Overtake Mode)
    "Acceleration": 0.0,
    "Estimated_SoC": 50.0,  # assume mid-charge if unknown
    "Gap_to_Ahead": 5.0,    # 5s gap = unlikely overtake if unknown
    "TyreLife": 10.0,       # mid-stint default
    "Compound_Encoded": 3.0,  # SOFT (1=HARD, 2=MEDIUM, 3=SOFT, 4=INTER, 5=WET)
}


def _safe_float(val, default: float) -> float:
    if val is None or val == "":
        return float(default)
    try:
        num = float(val)
        if not math.isfinite(num):
            return float(default)
        return num
    except (ValueError, TypeError):
        return float(default)


def normalize_features(data: dict) -> tuple[list[float], dict[str, float], list[str]]:
    """
    Normalize incoming telemetry dict to match training feature conventions.

    Returns:
        (ordered_values, normalized_dict, warnings)
    """
    warnings: list[str] = []
    norm: dict[str, float] = {}

    for col in FEATURE_COLS:
        raw_val = data.get(col, FEATURE_DEFAULTS[col])
        val = _safe_float(raw_val, FEATURE_DEFAULTS[col])

        if col == "Speed":
            if val < 0.0 or val > 400.0:
                warnings.append(f"Speed {val} out of [0, 400] km/h; clamped to 0.0")
                val = 0.0
        elif col == "Throttle":
            if val > 100.0:
                warnings.append(f"Throttle sentinel {val} (>100%); normalized to 0.0")
                val = 0.0
            elif val < 0.0:
                warnings.append(f"Negative throttle {val}; clamped to 0.0")
                val = 0.0
        elif col == "Brake":
            if val > 100.0:
                warnings.append(f"Brake sentinel {val} (>100%); normalized to 0.0")
                val = 0.0
            elif val > 0.0:
                if val != 1.0:
                    warnings.append(f"Brake {val}% normalized to binary 1.0 to match training schema")
                val = 1.0
            else:
                val = 0.0
        elif col == "RPM":
            if val < 0.0:
                val = 0.0
        elif col == "DRS":
            val = max(0.0, val)
        elif col == "Estimated_SoC":
            val = max(0.0, min(100.0, val))
        elif col == "Gap_to_Ahead":
            if val < 0.0:
                warnings.append(f"Negative gap {val}s treated as no car ahead (9999.0s)")
                val = 9999.0
        elif col == "TyreLife":
            if val < 0.0:
                val = 0.0
        elif col == "Compound_Encoded":
            if val not in (0.0, 1.0, 2.0, 3.0, 4.0, 5.0):
                val = 0.0

        norm[col] = val

    return [norm[col] for col in FEATURE_COLS], norm, warnings


def predict_with_proba(data: dict) -> dict:
    """
    Run overtake prediction and return binary class, probability, and diagnostics.
    """
    features, normalized, warnings = normalize_features(data)

    if _model is not None:
        X = np.array([features], dtype=np.float32)
        prediction = int(_model.predict(X)[0])
        proba = float(_model.predict_proba(X)[0][1])
        return {
            "prediction": prediction,
            "probability": round(proba, 4),
            "model_loaded": True,
            "source": "xgboost",
            "features_used": normalized,
            "warnings": warnings,
        }

    # Rule-based fallback if model failed to load
    speed = features[0]
    throttle = features[1]
    soc = features[6]
    gap = features[7]
    hit = gap < 1.0 and speed > 280 and soc > 30 and throttle > 90
    return {
        "prediction": 1 if hit else 0,
        "probability": 0.78 if hit else 0.05,
        "model_loaded": False,
        "source": "heuristic_fallback",
        "features_used": normalized,
        "warnings": warnings + ["XGBoost model not loaded; using rule-based fallback"],
    }


def predict_single(data: dict) -> int:
    """
    Predict whether an overtake is likely (1) or not (0).
    Backwards-compatible wrapper around predict_with_proba().
    """
    return int(predict_with_proba(data)["prediction"])


def get_model_info() -> dict:
    """Return live model metadata, feature importances, and saved training metrics."""
    metrics = {}
    if os.path.exists(_METRICS_PATH):
        try:
            with open(_METRICS_PATH, "r", encoding="utf-8") as f:
                metrics = json.load(f)
        except Exception:
            metrics = {}

    importances = {}
    model_size_kb = round(os.path.getsize(_MODEL_PATH) / 1024, 1) if os.path.exists(_MODEL_PATH) else 0.0
    if _model is not None and hasattr(_model, "feature_importances_"):
        for col, imp in zip(FEATURE_COLS, _model.feature_importances_):
            importances[col] = round(float(imp), 4)

    sorted_importances = [
        {"feature": k, "importance": v, "importance_pct": round(v * 100, 2)}
        for k, v in sorted(importances.items(), key=lambda kv: -kv[1])
    ]

    return {
        "model_loaded": _model is not None,
        "model_path": "src/ml_model/saved_model.pkl",
        "model_size_kb": model_size_kb,
        "feature_cols": FEATURE_COLS,
        "feature_defaults": FEATURE_DEFAULTS,
        "feature_importances": sorted_importances,
        "training": metrics,
    }
