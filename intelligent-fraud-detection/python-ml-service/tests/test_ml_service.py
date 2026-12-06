from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)


def test_health_endpoint():
    resp = client.get("/health")
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "HEALTHY"
    assert data["model_loaded"] is True


def test_model_info_returns_real_metrics():
    resp = client.get("/model-info")
    assert resp.status_code == 200
    data = resp.json()
    metrics = data["metrics"]
    assert 0.5 <= metrics["accuracy"] <= 1.0
    assert 0.5 <= metrics["recall"] <= 1.0
    assert 0.5 <= metrics["roc_auc"] <= 1.0
    assert metrics["confusion_matrix"]["tp"] > 0


def test_predict_low_vs_high_risk_withdrawal():
    low_payload = {
        "amount": 95.0,
        "tx_frequency_24h": 1,
        "tx_type": "WITHDRAWAL",
        "account_balance": 14000.0,
        "tx_hour": 14,
        "prev_avg_amount": 180.0,
        "location_deviation_km": 4.0,
        "account_age_days": 520,
    }
    high_payload = {
        "amount": 9800.0,
        "tx_frequency_24h": 11,
        "tx_type": "WITHDRAWAL",
        "account_balance": 11200.0,
        "tx_hour": 2,
        "prev_avg_amount": 220.0,
        "location_deviation_km": 3200.0,
        "account_age_days": 14,
    }

    low_resp = client.post("/predict", json=low_payload)
    high_resp = client.post("/predict", json=high_payload)
    assert low_resp.status_code == 200
    assert high_resp.status_code == 200

    low_data = low_resp.json()
    high_data = high_resp.json()
    assert low_data["risk_category"] == "LOW"
    assert low_data["requires_secondary_auth"] is False
    assert high_data["risk_category"] == "HIGH"
    assert high_data["requires_secondary_auth"] is True
    assert high_data["risk_score"] > low_data["risk_score"] + 40


def test_validation_rejects_negative_amount():
    resp = client.post("/predict", json={"amount": -50, "account_balance": 1000})
    assert resp.status_code == 422


def test_fraud_stats_endpoint():
    resp = client.get("/fraud-stats")
    assert resp.status_code == 200
    data = resp.json()
    assert "total_transactions" in data
