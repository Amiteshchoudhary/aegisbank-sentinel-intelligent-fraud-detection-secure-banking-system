"""FastAPI REST Microservice for Real-Time Banking Fraud Detection."""

from __future__ import annotations

from datetime import datetime, timezone
import logging
import os
from pathlib import Path
import sqlite3
from typing import Any, Dict

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException

from app.ml_pipeline import evaluate_transaction, load_or_train_model, train_and_persist_model
from app.schemas import (
    FraudStatsResponse,
    ModelInfoResponse,
    TrainRequest,
    TransactionPredictRequest,
    TransactionPredictResponse,
)

load_dotenv()

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s - %(message)s",
)
logger = logging.getLogger("aegisbank.fastapi")

app = FastAPI(
    title="AegisBank Sentinel — Fraud Detection ML Microservice",
    description="Real-time Scikit-learn Random Forest risk scoring and model lifecycle API.",
    version="1.0.0",
)

model_state: Dict[str, Any] = {"classifier": None, "metadata": None}


@app.on_event("startup")
def startup_load_model() -> None:
    clf, metadata = load_or_train_model()
    model_state["classifier"] = clf
    model_state["metadata"] = metadata
    logger.info("ML Microservice ready with model %s", metadata["model_version"])


def _ensure_model():
    if model_state["classifier"] is None:
        startup_load_model()
    return model_state["classifier"], model_state["metadata"]


@app.get("/health")
def health_check() -> Dict[str, Any]:
    _, metadata = _ensure_model()
    return {
        "status": "HEALTHY",
        "service": "aegisbank-fraud-ml-service",
        "model_loaded": True,
        "model_version": metadata["model_version"],
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@app.post("/predict", response_model=TransactionPredictResponse)
def predict_fraud(request: TransactionPredictRequest) -> Dict[str, Any]:
    try:
        clf, metadata = _ensure_model()
        result = evaluate_transaction(clf, metadata, request.model_dump())
        logger.info(
            "Predicted %s $%.2f -> risk=%.2f (%s) auth=%s",
            request.tx_type,
            request.amount,
            result["risk_score"],
            result["risk_category"],
            result["requires_secondary_auth"],
        )
        return result
    except Exception as exc:
        logger.exception("Prediction failed")
        raise HTTPException(status_code=500, detail="Internal ML prediction error.") from exc


@app.post("/train", response_model=ModelInfoResponse)
def retrain_model(request: TrainRequest) -> Dict[str, Any]:
    try:
        clf, metadata = train_and_persist_model(
            n_estimators=request.n_estimators,
            max_depth=request.max_depth,
            random_state=request.random_state,
            dataset_samples=request.dataset_samples,
        )
        model_state["classifier"] = clf
        model_state["metadata"] = metadata
        return _format_model_info(metadata)
    except Exception as exc:
        logger.exception("Model training failed")
        raise HTTPException(status_code=500, detail="Internal model training error.") from exc


@app.get("/model-info", response_model=ModelInfoResponse)
def get_model_info() -> Dict[str, Any]:
    _, metadata = _ensure_model()
    return _format_model_info(metadata)


def _format_model_info(metadata: Dict[str, Any]) -> Dict[str, Any]:
    return {
        **metadata,
        "risk_medium_threshold": float(os.getenv("RISK_MEDIUM_THRESHOLD", "35.0")),
        "risk_high_threshold": float(os.getenv("RISK_HIGH_THRESHOLD", "68.0")),
    }


@app.get("/fraud-stats", response_model=FraudStatsResponse)
def get_fraud_stats() -> Dict[str, Any]:
    db_path = Path(os.getenv("DATABASE_PATH", "../database/aegisbank.sqlite")).resolve()
    if not db_path.exists():
        return {
            "total_transactions": 0,
            "normal_transactions": 0,
            "suspicious_transactions": 0,
            "high_risk_withdrawals": 0,
            "pending_auth_requests": 0,
            "blocked_transactions": 0,
            "average_risk_score": 0.0,
            "source": "sqlite",
            "note": "Database not yet initialized.",
        }

    with sqlite3.connect(db_path) as conn:
        cur = conn.cursor()
        cur.execute(
            """
            SELECT
                COUNT(*),
                COALESCE(SUM(CASE WHEN risk_category = 'LOW' THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN risk_category IN ('MEDIUM', 'HIGH') THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN risk_category = 'HIGH' AND tx_type IN ('WITHDRAWAL', 'ATM_WITHDRAWAL', 'UPI', 'IMPS', 'NEFT', 'RTGS', 'CARD_PAYMENT') THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN status = 'BLOCKED' THEN 1 ELSE 0 END), 0),
                COALESCE(AVG(risk_score), 0.0)
            FROM Transactions
            """
        )
        total, normal, suspicious, high_w, blocked, avg_risk = cur.fetchone()
        cur.execute("SELECT COUNT(*) FROM Authentication_Requests WHERE status = 'PENDING'")
        pending_auth = cur.fetchone()[0]

    return {
        "total_transactions": int(total),
        "normal_transactions": int(normal),
        "suspicious_transactions": int(suspicious),
        "high_risk_withdrawals": int(high_w),
        "pending_auth_requests": int(pending_auth),
        "blocked_transactions": int(blocked),
        "average_risk_score": round(float(avg_risk), 2),
        "source": "sqlite",
    }
