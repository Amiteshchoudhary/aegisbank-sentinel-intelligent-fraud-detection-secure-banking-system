# System Architecture — AegisBank Sentinel

## High-Level Component Diagram

```text
+--------------------------------------------------+
|          Java Swing Desktop Banking UI           |
|  Login | Dashboard | Transfer | Withdrawal | OTP |
+------------------------+-------------------------+
                         | JDBC (ACID Transactions)
                         v
+--------------------------------------------------+
|         Java Core Banking Service Layer          |
|  Auth (PBKDF2) | Validation | Idempotency | OTP  |
+----------+-----------------------------+---------+
           |                             |
           | Parameterized SQLite        | HTTP REST JSON
           |                             | POST /predict
           v                             v
+-------------------------+   +----------------------------------------+
|     SQLite Database     |   |   Python FastAPI ML Microservice       |
|  Users                  |   |   /predict  /train  /health            |
|  Bank_Accounts          |   |   /model-info       /fraud-stats       |
|  Transactions           |   +-------------------+--------------------+
|  Fraud_Alerts           |                       |
|  Authentication_Requests|                       v
|  Security_Logs          |   +----------------------------------------+
+-------------------------+   | Scikit-learn Random Forest Classifier  |
                              | Pandas / NumPy Feature Engineering     |
                              | Joblib Serialized Model Artifact       |
                              +----------------------------------------+
```

## High-Risk Withdrawal Secondary Authentication Sequence

```text
Customer -> Java Banking App: Submit Withdrawal ($9,500, Overseas, 02:00)
Java Banking App -> SQLite: Validate account status, balance, idempotency key
Java Banking App -> Python FastAPI: POST /predict (engineered features)
Python FastAPI -> Random Forest: predict_proba(X) -> probability=0.91, score=91.0 (HIGH)
Python FastAPI --> Java Banking App: { risk_category: "HIGH", requires_secondary_auth: true }
Java Banking App -> SQLite (TX): Insert Transactions(PENDING_AUTH, balance unchanged)
                                 Insert Fraud_Alerts(OPEN)
                                 Insert Authentication_Requests(PENDING, salted OTP hash)
Java Banking App --> Customer: Display Secondary OTP Challenge Dialog
Customer -> Java Banking App: Submit 6-digit OTP
alt OTP Matches & Within 5 min & <= 3 Attempts
    Java Banking App -> SQLite (TX): Deduct balance, Transactions=COMPLETED, Auth=VERIFIED
else Max Attempts Exceeded or Expired
    Java Banking App -> SQLite (TX): Balance untouched, Transactions=BLOCKED, Auth=FAILED
end
```
