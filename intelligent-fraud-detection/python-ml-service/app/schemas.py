from typing import List, Literal, Optional
from pydantic import BaseModel, Field


class TransactionPredictRequest(BaseModel):
    amount: float = Field(..., gt=0, le=1_000_000, description="Transaction amount in USD")
    tx_frequency_24h: int = Field(1, ge=0, le=500, description="Count of transactions on account in last 24h")
    tx_type: Literal["DEPOSIT", "WITHDRAWAL", "TRANSFER"] = Field("WITHDRAWAL")
    account_balance: float = Field(..., ge=0, description="Available account balance prior to transaction")
    tx_hour: int = Field(12, ge=0, le=23, description="Local hour of day (0-23)")
    prev_avg_amount: float = Field(300.0, gt=0, description="Historical mean transaction amount")
    location_deviation_km: float = Field(0.0, ge=0, description="Distance in km from customer home branch")
    account_age_days: int = Field(180, ge=1, description="Account age in days")


class RiskFactor(BaseModel):
    feature: str
    value: str
    impact: Literal["LOW", "MEDIUM", "HIGH"]


class TransactionPredictResponse(BaseModel):
    fraud_probability: float
    risk_score: float
    risk_category: Literal["LOW", "MEDIUM", "HIGH"]
    requires_secondary_auth: bool
    decision_advisory: str
    top_risk_factors: List[RiskFactor]
    model_version: str
    latency_ms: float


class TrainRequest(BaseModel):
    n_estimators: int = Field(120, ge=20, le=500)
    max_depth: int = Field(12, ge=4, le=30)
    random_state: int = Field(42, ge=0)
    dataset_samples: int = Field(3000, ge=500, le=20000)


class ConfusionMatrixResponse(BaseModel):
    tn: int
    fp: int
    fn: int
    tp: int


class ModelEvaluationMetrics(BaseModel):
    accuracy: float
    precision: float
    recall: float
    f1_score: float
    roc_auc: float
    confusion_matrix: ConfusionMatrixResponse
    train_samples: int
    test_samples: int
    fraud_rate: float


class FeatureImportanceItem(BaseModel):
    feature: str
    importance: float


class ModelInfoResponse(BaseModel):
    model_version: str
    algorithm: str
    trained_at: str
    n_estimators: int
    max_depth: int
    risk_medium_threshold: float
    risk_high_threshold: float
    metrics: ModelEvaluationMetrics
    feature_importances: List[FeatureImportanceItem]


class FraudStatsResponse(BaseModel):
    total_transactions: int
    normal_transactions: int
    suspicious_transactions: int
    high_risk_withdrawals: int
    pending_auth_requests: int
    blocked_transactions: int
    average_risk_score: float
    source: str
    note: Optional[str] = None
