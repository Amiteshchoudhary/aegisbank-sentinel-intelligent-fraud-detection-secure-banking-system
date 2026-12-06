"""
Scikit-learn Random Forest Fraud Detection Pipeline.

Implements the complete 9-stage machine learning workflow:
1. Synthetic labeled dataset generation / loading
2. Data cleaning & bounds validation
3. Missing value imputation
4. Domain feature engineering
5. Stratified train-test split
6. Class-balanced Random Forest model training
7. Honest test-set evaluation (Accuracy, Precision, Recall, F1, Confusion Matrix, ROC-AUC)
8. Joblib model + metadata serialization
9. Real-time transaction inference & risk scoring
"""

from __future__ import annotations

from datetime import datetime, timezone
import json
import logging
import os
from pathlib import Path
import time
from typing import Any, Dict, List, Tuple

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import (
    accuracy_score,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
    roc_auc_score,
)
from sklearn.model_selection import train_test_split

logger = logging.getLogger("aegisbank.ml_pipeline")

BASE_DIR = Path(__file__).resolve().parent.parent
MODELS_DIR = BASE_DIR / "models"
DATASETS_DIR = BASE_DIR / "datasets"
MODEL_ARTIFACT_PATH = MODELS_DIR / "fraud_rf_model.joblib"
METADATA_ARTIFACT_PATH = MODELS_DIR / "model_metadata.json"
DATASET_PATH = DATASETS_DIR / "transactions_labeled.csv"

TX_TYPE_MAP = {"DEPOSIT": 0, "TRANSFER": 1, "WITHDRAWAL": 2}

FEATURE_COLUMNS = [
    "amount",
    "tx_frequency_24h",
    "tx_type_code",
    "account_balance",
    "tx_hour",
    "is_night_hour",
    "amount_to_avg_ratio",
    "location_deviation_km",
    "amount_to_balance_ratio",
    "account_age_days",
]


def generate_labeled_dataset(n_samples: int = 3000, random_state: int = 42) -> pd.DataFrame:
    """Create a realistic, imbalanced synthetic banking transaction dataset (~14% fraud)."""
    rng = np.random.default_rng(random_state)
    n_fraud = int(n_samples * 0.14)
    n_legit = n_samples - n_fraud

    records: List[Dict[str, Any]] = []

    for _ in range(n_legit):
        tx_type = rng.choice(["DEPOSIT", "TRANSFER", "WITHDRAWAL"], p=[0.30, 0.35, 0.35])
        balance = float(max(250.0, np.round(np.exp(rng.normal(8.9, 0.85)), 2)))
        prev_avg = float(max(40.0, np.round(balance * rng.uniform(0.03, 0.11), 2)))
        amount = float(np.clip(np.round(prev_avg * max(0.2, rng.normal(1.05, 0.55)), 2), 15.0, balance * 0.65))
        tx_freq = int(np.clip(round(abs(rng.normal(2.0, 1.4))), 1, 8))
        tx_hour = int(rng.choice([0, 1, 2, 3, 4, 23])) if rng.random() < 0.08 else int(rng.integers(7, 22))
        loc_dev = float(round(rng.uniform(120, 650), 1)) if rng.random() < 0.06 else float(round(abs(rng.normal(8, 15)), 1))
        age_days = int(rng.integers(14, 1700))

        records.append({
            "amount": amount,
            "tx_frequency_24h": tx_freq,
            "tx_type": tx_type,
            "account_balance": balance,
            "tx_hour": tx_hour,
            "prev_avg_amount": prev_avg,
            "location_deviation_km": loc_dev,
            "account_age_days": age_days,
            "is_fraud": 0,
        })

    for _ in range(n_fraud):
        archetype = rng.random()
        tx_type = rng.choice(["WITHDRAWAL", "TRANSFER", "DEPOSIT"], p=[0.68, 0.28, 0.04])
        balance = float(max(1200.0, np.round(np.exp(rng.normal(9.1, 0.75)), 2)))
        prev_avg = float(max(50.0, np.round(balance * rng.uniform(0.02, 0.07), 2)))

        if archetype < 0.45:
            amount = float(np.round(balance * rng.uniform(0.45, 0.93), 2))
            tx_freq = int(rng.integers(3, 13))
            tx_hour = int(rng.choice([0, 1, 2, 3, 4, 23])) if rng.random() < 0.72 else int(rng.integers(6, 22))
            loc_dev = float(round(rng.uniform(350, 4200), 1))
            age_days = int(rng.integers(3, 950))
        elif archetype < 0.80:
            amount = float(np.round(min(balance * 0.85, prev_avg * rng.uniform(3.2, 9.7)), 2))
            tx_freq = int(rng.integers(5, 17))
            tx_hour = int(rng.integers(0, 6)) if rng.random() < 0.5 else int(rng.integers(8, 23))
            loc_dev = float(round(rng.uniform(80, 1700), 1))
            age_days = int(rng.integers(2, 420))
        else:
            amount = float(np.round(balance * rng.uniform(0.28, 0.68), 2))
            tx_freq = int(rng.integers(2, 8))
            tx_hour = int(rng.integers(0, 5)) if rng.random() < 0.6 else int(rng.integers(10, 22))
            loc_dev = float(round(rng.uniform(450, 3300), 1))
            age_days = int(rng.integers(1, 50))

        records.append({
            "amount": max(150.0, amount),
            "tx_frequency_24h": tx_freq,
            "tx_type": tx_type,
            "account_balance": balance,
            "tx_hour": tx_hour,
            "prev_avg_amount": prev_avg,
            "location_deviation_km": loc_dev,
            "account_age_days": age_days,
            "is_fraud": 1,
        })

    df = pd.DataFrame(records).sample(frac=1.0, random_state=random_state).reset_index(drop=True)
    DATASETS_DIR.mkdir(parents=True, exist_ok=True)
    df.to_csv(DATASET_PATH, index=False)
    return df


def clean_and_engineer_features(df: pd.DataFrame) -> pd.DataFrame:
    """Clean invalid values, impute missing data, and derive domain fraud features."""
    frame = df.copy()
    frame["amount"] = pd.to_numeric(frame["amount"], errors="coerce").fillna(100.0).clip(lower=1.0)
    frame["tx_frequency_24h"] = pd.to_numeric(frame["tx_frequency_24h"], errors="coerce").fillna(1).clip(lower=0)
    frame["account_balance"] = pd.to_numeric(frame["account_balance"], errors="coerce").fillna(1000.0).clip(lower=0.0)
    frame["tx_hour"] = pd.to_numeric(frame["tx_hour"], errors="coerce").fillna(12).clip(0, 23)
    frame["prev_avg_amount"] = pd.to_numeric(frame["prev_avg_amount"], errors="coerce").fillna(250.0).clip(lower=10.0)
    frame["location_deviation_km"] = (
        pd.to_numeric(frame["location_deviation_km"], errors="coerce").fillna(0.0).clip(lower=0.0)
    )
    frame["account_age_days"] = pd.to_numeric(frame["account_age_days"], errors="coerce").fillna(180).clip(lower=1)

    frame["tx_type_code"] = frame["tx_type"].map(TX_TYPE_MAP).fillna(2).astype(int)
    frame["is_night_hour"] = ((frame["tx_hour"] <= 5) | (frame["tx_hour"] >= 23)).astype(int)
    frame["amount_to_avg_ratio"] = (frame["amount"] / frame["prev_avg_amount"]).clip(upper=25.0)
    frame["amount_to_balance_ratio"] = (frame["amount"] / frame["account_balance"].clip(lower=1.0)).clip(upper=1.5)

    return frame[FEATURE_COLUMNS]


def train_and_persist_model(
    n_estimators: int = 120,
    max_depth: int = 12,
    random_state: int = 42,
    dataset_samples: int = 3000,
) -> Tuple[RandomForestClassifier, Dict[str, Any]]:
    """Train RandomForestClassifier on stratified split, evaluate honestly, and save via joblib."""
    df = generate_labeled_dataset(n_samples=dataset_samples, random_state=random_state)
    X = clean_and_engineer_features(df)
    y = df["is_fraud"].astype(int)

    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.20, stratify=y, random_state=random_state
    )

    clf = RandomForestClassifier(
        n_estimators=n_estimators,
        max_depth=max_depth,
        min_samples_split=6,
        min_samples_leaf=2,
        class_weight="balanced_subsample",
        random_state=random_state,
        n_jobs=-1,
    )
    clf.fit(X_train, y_train)

    y_pred = clf.predict(X_test)
    y_prob = clf.predict_proba(X_test)[:, 1]
    tn, fp, fn, tp = confusion_matrix(y_test, y_pred).ravel()

    feature_importances = sorted(
        [
            {"feature": col, "importance": round(float(imp), 4)}
            for col, imp in zip(FEATURE_COLUMNS, clf.feature_importances_)
        ],
        key=lambda item: item["importance"],
        reverse=True,
    )

    trained_at = datetime.now(timezone.utc).isoformat()
    metadata: Dict[str, Any] = {
        "model_version": f"rf-{trained_at[:10]}-{n_estimators}t",
        "algorithm": "Scikit-learn RandomForestClassifier (balanced_subsample)",
        "trained_at": trained_at,
        "n_estimators": n_estimators,
        "max_depth": max_depth,
        "metrics": {
            "accuracy": round(float(accuracy_score(y_test, y_pred)), 4),
            "precision": round(float(precision_score(y_test, y_pred, zero_division=0)), 4),
            "recall": round(float(recall_score(y_test, y_pred, zero_division=0)), 4),
            "f1_score": round(float(f1_score(y_test, y_pred, zero_division=0)), 4),
            "roc_auc": round(float(roc_auc_score(y_test, y_prob)), 4),
            "confusion_matrix": {"tn": int(tn), "fp": int(fp), "fn": int(fn), "tp": int(tp)},
            "train_samples": int(len(X_train)),
            "test_samples": int(len(X_test)),
            "fraud_rate": round(float(y.mean()), 4),
        },
        "feature_importances": feature_importances,
    }

    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    joblib.dump(clf, MODEL_ARTIFACT_PATH)
    METADATA_ARTIFACT_PATH.write_text(json.dumps(metadata, indent=2), encoding="utf-8")
    logger.info("Trained & saved Random Forest model %s (Recall=%.4f, ROC-AUC=%.4f)",
                metadata["model_version"], metadata["metrics"]["recall"], metadata["metrics"]["roc_auc"])
    return clf, metadata


def load_or_train_model() -> Tuple[RandomForestClassifier, Dict[str, Any]]:
    if MODEL_ARTIFACT_PATH.exists() and METADATA_ARTIFACT_PATH.exists():
        clf = joblib.load(MODEL_ARTIFACT_PATH)
        metadata = json.loads(METADATA_ARTIFACT_PATH.read_text(encoding="utf-8"))
        return clf, metadata
    return train_and_persist_model()


def evaluate_transaction(
    clf: RandomForestClassifier,
    metadata: Dict[str, Any],
    payload: Dict[str, Any],
) -> Dict[str, Any]:
    started = time.perf_counter()
    medium_threshold = float(os.getenv("RISK_MEDIUM_THRESHOLD", "35.0"))
    high_threshold = float(os.getenv("RISK_HIGH_THRESHOLD", "68.0"))

    raw_df = pd.DataFrame([payload])
    engineered = clean_and_engineer_features(raw_df)

    fraud_prob = float(clf.predict_proba(engineered)[0][1])
    risk_score = round(fraud_prob * 100.0, 2)

    if risk_score >= high_threshold:
        risk_category = "HIGH"
    elif risk_score >= medium_threshold:
        risk_category = "MEDIUM"
    else:
        risk_category = "LOW"

    requires_secondary_auth = risk_category == "HIGH" and payload.get("tx_type") == "WITHDRAWAL"
    row = engineered.iloc[0]

    factors: List[Dict[str, str]] = []
    if row["location_deviation_km"] >= 250:
        factors.append({
            "feature": "Location Deviation",
            "value": f"{int(row['location_deviation_km'])} km from home branch",
            "impact": "HIGH" if row["location_deviation_km"] >= 600 else "MEDIUM",
        })
    if row["amount_to_balance_ratio"] >= 0.40:
        factors.append({
            "feature": "Balance Drain Ratio",
            "value": f"{row['amount_to_balance_ratio'] * 100:.1f}% of available balance",
            "impact": "HIGH" if row["amount_to_balance_ratio"] >= 0.65 else "MEDIUM",
        })
    if row["amount_to_avg_ratio"] >= 2.5:
        factors.append({
            "feature": "Historical Deviation",
            "value": f"{row['amount_to_avg_ratio']:.1f}x customer average",
            "impact": "HIGH" if row["amount_to_avg_ratio"] >= 4.5 else "MEDIUM",
        })
    if row["tx_frequency_24h"] >= 4:
        factors.append({
            "feature": "24h Transaction Velocity",
            "value": f"{int(row['tx_frequency_24h'])} transactions in 24 hours",
            "impact": "HIGH" if row["tx_frequency_24h"] >= 6 else "MEDIUM",
        })
    if row["is_night_hour"] == 1:
        factors.append({
            "feature": "Off-Hours Activity",
            "value": f"{int(row['tx_hour']):02d}:00 local time",
            "impact": "MEDIUM",
        })
    if not factors:
        factors.append({
            "feature": "Behavioral Baseline",
            "value": "Consistent with normal customer activity",
            "impact": "LOW",
        })

    if risk_category == "HIGH":
        advisory = (
            "High-risk withdrawal detected. Hold funds without debiting and trigger secondary OTP verification."
            if requires_secondary_auth
            else "High-risk anomaly detected. Flag for immediate security analyst review."
        )
    elif risk_category == "MEDIUM":
        advisory = "Moderate anomaly signals present. Proceed with enhanced monitoring and security alert logging."
    else:
        advisory = "Low risk probability. Transaction may proceed through standard banking validation."

    latency_ms = round((time.perf_counter() - started) * 1000.0, 2)
    return {
        "fraud_probability": round(fraud_prob, 4),
        "risk_score": risk_score,
        "risk_category": risk_category,
        "requires_secondary_auth": requires_secondary_auth,
        "decision_advisory": advisory,
        "top_risk_factors": factors,
        "model_version": metadata["model_version"],
        "latency_ms": latency_ms,
    }


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    _, meta = train_and_persist_model()
    print(json.dumps(meta["metrics"], indent=2))
