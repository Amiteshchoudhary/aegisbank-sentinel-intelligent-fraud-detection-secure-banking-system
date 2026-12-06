# REST API Documentation — Fraud Detection ML Microservice

Base URL (Python FastAPI): `http://127.0.0.1:8000`
Live Preview Bridge: `/api/ml/*`

## 1. `GET /health`
Returns microservice health and model readiness.

**Response `200 OK`:**
```json
{
  "status": "HEALTHY",
  "service": "aegisbank-fraud-ml-service",
  "model_loaded": true,
  "model_version": "rf-2026-12-05-120t",
  "timestamp": "2026-12-05T15:00:00Z"
}
```

## 2. `POST /predict`
Scores a banking transaction in real time using the serialized Random Forest model.

**Request Body:**
```json
{
  "amount": 9500.0,
  "tx_frequency_24h": 9,
  "tx_type": "WITHDRAWAL",
  "account_balance": 14250.0,
  "tx_hour": 2,
  "prev_avg_amount": 320.0,
  "location_deviation_km": 7500.0,
  "account_age_days": 240
}
```

**Response `200 OK`:**
```json
{
  "fraud_probability": 0.8924,
  "risk_score": 89.24,
  "risk_category": "HIGH",
  "requires_secondary_auth": true,
  "decision_advisory": "High-risk withdrawal detected. Hold funds without debiting and trigger secondary OTP verification.",
  "top_risk_factors": [
    { "feature": "Location Deviation", "value": "7500 km from home branch", "impact": "HIGH" },
    { "feature": "Balance Drain Ratio", "value": "66.7% of available balance", "impact": "HIGH" }
  ],
  "model_version": "rf-2026-12-05-120t",
  "latency_ms": 4.21
}
```

## 3. `POST /train`
Retrains the Scikit-learn Random Forest classifier on stratified train/test splits and persists the new artifact with Joblib.

## 4. `GET /model-info`
Returns model hyperparameters, feature importances, configurable thresholds, and actual test-set metrics (`accuracy`, `precision`, `recall`, `f1_score`, `roc_auc`, `confusion_matrix`).

## 5. `GET /fraud-stats`
Queries SQLite ledger totals: total transactions, normal count, suspicious count, high-risk withdrawals, pending authentication requests, blocked count, and average risk score.
