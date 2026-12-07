<img width="1908" height="966" alt="image" src="https://github.com/user-attachments/assets/cc63ce00-a692-4328-9aed-803493972304" />


# 🛡️ AegisBank Sentinel
### AI-Powered Intelligent Fraud Detection & Secure Banking System

AegisBank Sentinel is a full-stack banking security simulation designed to demonstrate how machine learning and secure transaction workflows can help identify suspicious banking activities.

The platform combines intelligent fraud risk scoring, transaction monitoring, OTP-based secondary verification, and secure user authentication to provide a safer digital banking experience.

## 🚀 Key Features

- **AI-Powered Fraud Detection:** Uses a Random Forest-based machine learning engine to evaluate transaction risk.
- **Intelligent Risk Scoring:** Assigns risk scores and classifies transactions into Low, Medium, and High risk categories.
- **OTP-Based Verification:** Adds secondary authentication for high-risk transactions.
- **Secure Authentication:** Supports user authentication and Google sign-in integration.
- **Transaction Monitoring:** Tracks banking activities and transaction statuses.
- **Admin Dashboard:** Provides transaction insights, fraud alerts, and risk monitoring.
- **Real-Time Updates:** Uses WebSocket-based communication for live application updates.
- **Configurable Risk Thresholds:** Allows administrators to adjust fraud detection sensitivity.
- **Database Management:** Uses SQLite for local data persistence, with PostgreSQL configuration support.

## 🧰 Technology Stack

| Technology | Purpose |
|---|---|
| React | Interactive user interface |
| TypeScript | Type-safe application development |
| Vite | Frontend development and build tooling |
| Express.js | Backend API and application server |
| Firebase Authentication | Authentication and Google sign-in integration |
| SQLite | Local database and transaction storage |
| Random Forest | Machine learning-based fraud risk prediction |
| WebSockets | Real-time application updates |
| Recharts | Dashboard charts and analytics |
| Tailwind CSS | UI styling |

## ⚙️ How It Works

1. A user signs in to the banking application.
2. The user performs a simulated banking transaction.
3. Transaction details and behavioral features are evaluated by the fraud detection engine.
4. The Random Forest model generates a fraud risk assessment.
5. The system classifies the transaction based on configurable risk thresholds.
6. High-risk transactions can require additional OTP verification or be flagged for review.
7. Transaction details and fraud alerts are stored for monitoring.
8. Administrators can review risk statistics and manage risk configurations.

## 🏗️ Project Structure

```text
AegisBank-Sentinel/
│
├── data/                       # Local database and ML artifacts
├── intelligent-fraud-detection/ # Supporting fraud detection module
├── public/                     # Static assets
├── server/                     # Backend services and database logic
├── src/                        # Frontend source code
├── tests/                      # Test files
│
├── .env.example                # Environment variable template
├── firebase-applet-config.json # Firebase web configuration
├── package.json                # Dependencies and scripts
├── server.ts                   # Express server entry point
├── vite.config.ts              # Vite configuration
└── README.md
```

## 💻 Run Locally

### Prerequisites

- Node.js
- npm
- Git

### Step 1: Clone the Repository

```bash
git clone https://github.com/Amiteshchoudhary/aegisbank-sentinel-intelligent-fraud-detection-secure-banking-system.git
```

### Step 2: Open the Project

```bash
cd aegisbank-sentinel-intelligent-fraud-detection-secure-banking-system
```

### Step 3: Install Dependencies

```bash
npm install
```

### Step 4: Configure Environment Variables

Create a `.env` file in the root directory using `.env.example` as the template.

Configure the required values:

```env
APP_URL=http://localhost:3000
DATABASE_PATH=data/aegisbank.db
RISK_MEDIUM_THRESHOLD=35
RISK_HIGH_THRESHOLD=68
```

Optional settings:

```env
ADMIN_PASSCODE=
DATABASE_URL=
```

Do not commit private credentials, passwords, or production secrets.

### Step 5: Start the Application

```bash
npm run dev
```

### Step 6: Open in Browser

```text
http://localhost:3000
```

The application server initializes the local database when it starts.

## 📊 Fraud Detection Capabilities

The fraud detection engine evaluates transaction-related features such as:

- Transaction amount
- Transaction frequency
- Transaction type
- Account balance
- Transaction time
- Previous average transaction amount
- Location deviation
- Account age
- New-device activity
- Behavioral anomaly score

The resulting risk assessment supports transaction monitoring and additional verification workflows.

## 🔐 Security Notes

- Use synthetic data for demonstrations and testing.
- Never commit private keys, passwords, service-account credentials, or real customer information.
- Configure Firebase Authentication and authorized domains before testing Google sign-in.
- Review Firebase Security Rules and API key restrictions.
- This project is an educational banking simulation, not a production banking platform.

## 👨‍💻 Author

**Amitesh Kumar Choudhary**

GitHub: https://github.com/Amiteshchoudhary

---

⭐ If you find this project interesting, consider giving the repository a star!

## Run Locally

**Prerequisites:**  Node.js

1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`
