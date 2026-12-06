# Intelligent Fraud Detection & Secure Banking System (AegisBank Sentinel)

**Smart Banking. Real-Time Fraud Detection. Intelligent Security.**

A modular, industry-style banking security platform combining a **Java Swing desktop banking application**, a **Python FastAPI + Scikit-learn Random Forest ML microservice**, and a **SQLite relational ledger**.

## Repository Layout

```text
intelligent-fraud-detection/
├── java-banking-app/          # Java 17 + Swing Desktop UI, JDBC SQLite DAO, FastAPI HttpClient, JUnit 5 tests
│   ├── pom.xml
│   └── src/
│       ├── main/java/com/aegisbank/
│       └── test/java/com/aegisbank/
├── python-ml-service/         # Python FastAPI REST Microservice + Scikit-learn Random Forest Engine + Pytest
│   ├── requirements.txt
│   ├── app/
│   ├── models/
│   ├── datasets/
│   └── tests/
├── database/                  # SQLite schema & initialization script (6 relational tables)
├── docs/                      # Architecture diagrams & REST API documentation
├── .env.example
├── .gitignore
└── README.md
```

## Quick Start (Local Development)

### 1. Initialize SQLite Database
```bash
python3 database/init_db.py
```

### 2. Start Python FastAPI ML Microservice
```bash
cd python-ml-service
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python -m app.ml_pipeline        # Generates labeled dataset, trains Random Forest, serializes via joblib
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```
Interactive OpenAPI docs will be available at `http://127.0.0.1:8000/docs`.

### 3. Run Python Unit & API Tests
```bash
cd python-ml-service
pytest -v
```

### 4. Build & Launch Java Swing Banking Desktop Application
```bash
cd java-banking-app
mvn clean test                   # Runs JUnit 5 end-to-end banking & security tests
mvn exec:java -Dexec.mainClass="com.aegisbank.ui.BankingDesktopApp"
```

## End-to-End Security Workflow

1. **Customer Login**: PBKDF2-HMAC-SHA256 salted password verification with failed-attempt lockout and audit logging.
2. **Transaction Initiation**: Customer submits Deposit, Withdrawal, or Money Transfer with client-side & server-side validation.
3. **Real-Time ML Risk Scoring**: Java `HttpClient` calls `POST http://127.0.0.1:8000/predict` with engineered behavioral features.
4. **Random Forest Inference**: Scikit-learn `RandomForestClassifier` computes fraud probability, 0–100 risk score, and LOW / MEDIUM / HIGH classification.
5. **Secondary OTP Authentication**: High-risk withdrawals are held in `PENDING_AUTH` (account balance untouched) until the simulated 6-digit OTP challenge succeeds. Failed or expired attempts permanently `BLOCK` the withdrawal without debiting funds.
6. **Atomic SQLite Persistence**: All balance mutations, transaction records, fraud alerts, and security logs execute inside JDBC database transactions.
