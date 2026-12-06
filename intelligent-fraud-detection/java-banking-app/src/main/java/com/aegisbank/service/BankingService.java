package com.aegisbank.service;

import com.aegisbank.client.FraudApiClient;
import com.aegisbank.db.DatabaseManager;
import com.aegisbank.security.PasswordHasher;

import java.sql.*;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/**
 * Core banking business logic: secure authentication, atomic SQLite ledger updates,
 * real-time FastAPI fraud scoring, and secondary OTP verification for high-risk withdrawals.
 */
public class BankingService {
    private final DatabaseManager dbManager;
    private final FraudApiClient fraudApiClient;

    public record UserSession(int userId, String fullName, String email, String role) {}

    public record AccountSummary(int accountId, String accountNumber, String accountType, double balance, String homeCity, String status) {}

    public record TransactionOutcome(
        int transactionId,
        String status,
        double riskScore,
        double fraudProbability,
        String riskCategory,
        double updatedBalance,
        Integer authRequestId,
        String simulatedOtpCode,
        String advisory
    ) {}

    public BankingService(DatabaseManager dbManager, FraudApiClient fraudApiClient) {
        this.dbManager = dbManager;
        this.fraudApiClient = fraudApiClient;
    }

    public UserSession registerCustomer(String fullName, String email, String password, String homeCity) throws SQLException {
        if (fullName == null || fullName.isBlank() || email == null || !email.contains("@")) {
            throw new IllegalArgumentException("Valid full name and email address are required.");
        }
        if (password == null || password.length() < 8) {
            throw new IllegalArgumentException("Password must be at least 8 characters.");
        }

        try (Connection conn = dbManager.getConnection()) {
            conn.setAutoCommit(false);
            try {
                int userId;
                try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO Users (full_name, email, password_hash, role) VALUES (?, ?, ?, 'CUSTOMER')",
                    Statement.RETURN_GENERATED_KEYS
                )) {
                    ps.setString(1, fullName.trim());
                    ps.setString(2, email.trim().toLowerCase());
                    ps.setString(3, PasswordHasher.hash(password));
                    ps.executeUpdate();
                    try (ResultSet keys = ps.getGeneratedKeys()) {
                        keys.next();
                        userId = keys.getInt(1);
                    }
                }

                String accNum = "CHK-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase();
                try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO Bank_Accounts (user_id, account_number, account_type, balance, home_city) VALUES (?, ?, 'CHECKING', 15000.00, ?)"
                )) {
                    ps.setInt(1, userId);
                    ps.setString(2, accNum);
                    ps.setString(3, homeCity == null || homeCity.isBlank() ? "New York" : homeCity.trim());
                    ps.executeUpdate();
                }

                logEvent(conn, userId, "USER_REGISTERED", "INFO", "Registered customer " + email);
                conn.commit();
                return new UserSession(userId, fullName.trim(), email.trim().toLowerCase(), "CUSTOMER");
            } catch (SQLException e) {
                conn.rollback();
                throw e;
            }
        }
    }

    public UserSession login(String email, String password) throws SQLException {
        try (Connection conn = dbManager.getConnection()) {
            try (PreparedStatement ps = conn.prepareStatement("SELECT * FROM Users WHERE email = ?")) {
                ps.setString(1, email.trim().toLowerCase());
                try (ResultSet rs = ps.executeQuery()) {
                    if (!rs.next()) {
                        logEvent(conn, null, "LOGIN_FAILED", "WARNING", "Unknown user login attempt: " + email);
                        throw new SecurityException("Invalid email or password.");
                    }
                    int userId = rs.getInt("id");
                    int failed = rs.getInt("failed_login_attempts");
                    if (failed >= 5) {
                        logEvent(conn, userId, "LOGIN_LOCKED", "CRITICAL", "Account locked due to repeated invalid logins.");
                        throw new SecurityException("Account temporarily locked after 5 failed attempts.");
                    }
                    if (!PasswordHasher.verify(password, rs.getString("password_hash"))) {
                        try (PreparedStatement upd = conn.prepareStatement(
                            "UPDATE Users SET failed_login_attempts = failed_login_attempts + 1 WHERE id = ?"
                        )) {
                            upd.setInt(1, userId);
                            upd.executeUpdate();
                        }
                        logEvent(conn, userId, "LOGIN_FAILED", "WARNING", "Invalid password for " + email);
                        throw new SecurityException("Invalid email or password.");
                    }
                    try (PreparedStatement reset = conn.prepareStatement(
                        "UPDATE Users SET failed_login_attempts = 0, locked_until = NULL WHERE id = ?"
                    )) {
                        reset.setInt(1, userId);
                        reset.executeUpdate();
                    }
                    logEvent(conn, userId, "LOGIN_SUCCESS", "INFO", "Successful login for " + email);
                    return new UserSession(userId, rs.getString("full_name"), rs.getString("email"), rs.getString("role"));
                }
            }
        }
    }

    public List<AccountSummary> getUserAccounts(int userId) throws SQLException {
        List<AccountSummary> list = new ArrayList<>();
        try (Connection conn = dbManager.getConnection();
             PreparedStatement ps = conn.prepareStatement("SELECT * FROM Bank_Accounts WHERE user_id = ? ORDER BY id ASC")) {
            ps.setInt(1, userId);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    list.add(new AccountSummary(
                        rs.getInt("id"),
                        rs.getString("account_number"),
                        rs.getString("account_type"),
                        rs.getDouble("balance"),
                        rs.getString("home_city"),
                        rs.getString("status")
                    ));
                }
            }
        }
        return list;
    }

    public TransactionOutcome executeTransaction(
        int userId,
        int accountId,
        String txType,
        double amount,
        String counterpartyAccount,
        String locationCity,
        double locationDeviationKm,
        int txHour,
        int txFrequency24h,
        String idempotencyKey,
        String description
    ) throws Exception {
        if (amount <= 0) {
            throw new IllegalArgumentException("Amount must be greater than zero.");
        }

        double currentBalance;
        try (Connection conn = dbManager.getConnection()) {
            if (idempotencyKey != null && !idempotencyKey.isBlank()) {
                try (PreparedStatement dup = conn.prepareStatement("SELECT id FROM Transactions WHERE idempotency_key = ?")) {
                    dup.setString(1, idempotencyKey);
                    if (dup.executeQuery().next()) {
                        throw new IllegalStateException("Duplicate transaction request blocked.");
                    }
                }
            }
            try (PreparedStatement acc = conn.prepareStatement(
                "SELECT balance, status FROM Bank_Accounts WHERE id = ? AND user_id = ?"
            )) {
                acc.setInt(1, accountId);
                acc.setInt(2, userId);
                try (ResultSet rs = acc.executeQuery()) {
                    if (!rs.next()) throw new SecurityException("Account not found.");
                    if (!"ACTIVE".equals(rs.getString("status"))) throw new IllegalStateException("Account is frozen.");
                    currentBalance = rs.getDouble("balance");
                }
            }
        }

        if (("WITHDRAWAL".equals(txType) || "TRANSFER".equals(txType)) && currentBalance < amount) {
            throw new IllegalArgumentException("Insufficient balance for requested transaction.");
        }

        // Real REST API call to Python FastAPI Random Forest microservice
        FraudApiClient.FraudPrediction prediction = fraudApiClient.predict(
            amount, txFrequency24h, txType, currentBalance, txHour, 320.0, locationDeviationKm, 240
        );

        boolean holdForOtp = prediction.requiresSecondaryAuth();
        String txStatus = holdForOtp ? "PENDING_AUTH" : "COMPLETED";

        try (Connection conn = dbManager.getConnection()) {
            conn.setAutoCommit(false);
            try {
                double newBalance = currentBalance;
                if (!holdForOtp) {
                    newBalance = "DEPOSIT".equals(txType) ? currentBalance + amount : currentBalance - amount;
                    try (PreparedStatement upd = conn.prepareStatement("UPDATE Bank_Accounts SET balance = ? WHERE id = ?")) {
                        upd.setDouble(1, newBalance);
                        upd.setInt(2, accountId);
                        upd.executeUpdate();
                    }
                }

                int txId;
                try (PreparedStatement ins = conn.prepareStatement(
                    """
                    INSERT INTO Transactions (
                        idempotency_key, account_id, counterparty_account, tx_type, amount, balance_before, balance_after,
                        location_city, location_deviation_km, tx_hour, tx_frequency_24h,
                        fraud_probability, risk_score, risk_category, status, description
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    Statement.RETURN_GENERATED_KEYS
                )) {
                    ins.setString(1, idempotencyKey);
                    ins.setInt(2, accountId);
                    ins.setString(3, counterpartyAccount);
                    ins.setString(4, txType);
                    ins.setDouble(5, amount);
                    ins.setDouble(6, currentBalance);
                    ins.setDouble(7, newBalance);
                    ins.setString(8, locationCity);
                    ins.setDouble(9, locationDeviationKm);
                    ins.setInt(10, txHour);
                    ins.setInt(11, txFrequency24h);
                    ins.setDouble(12, prediction.fraudProbability());
                    ins.setDouble(13, prediction.riskScore());
                    ins.setString(14, prediction.riskCategory());
                    ins.setString(15, txStatus);
                    ins.setString(16, description == null ? txType : description);
                    ins.executeUpdate();
                    try (ResultSet keys = ins.getGeneratedKeys()) {
                        keys.next();
                        txId = keys.getInt(1);
                    }
                }

                if (!"LOW".equals(prediction.riskCategory())) {
                    try (PreparedStatement alert = conn.prepareStatement(
                        "INSERT INTO Fraud_Alerts (transaction_id, account_id, risk_score, risk_category, fraud_probability, reason_summary) VALUES (?, ?, ?, ?, ?, ?)"
                    )) {
                        alert.setInt(1, txId);
                        alert.setInt(2, accountId);
                        alert.setDouble(3, prediction.riskScore());
                        alert.setString(4, prediction.riskCategory());
                        alert.setDouble(5, prediction.fraudProbability());
                        alert.setString(6, prediction.decisionAdvisory());
                        alert.executeUpdate();
                    }
                }

                Integer authReqId = null;
                String simulatedOtp = null;
                if (holdForOtp) {
                    simulatedOtp = PasswordHasher.generateSixDigitOtp();
                    try (PreparedStatement auth = conn.prepareStatement(
                        "INSERT INTO Authentication_Requests (transaction_id, user_id, otp_hash, otp_simulation_code, expires_at) VALUES (?, ?, ?, ?, datetime('now', '+5 minutes'))",
                        Statement.RETURN_GENERATED_KEYS
                    )) {
                        auth.setInt(1, txId);
                        auth.setInt(2, userId);
                        auth.setString(3, PasswordHasher.hash(simulatedOtp));
                        auth.setString(4, simulatedOtp);
                        auth.executeUpdate();
                        try (ResultSet keys = auth.getGeneratedKeys()) {
                            keys.next();
                            authReqId = keys.getInt(1);
                        }
                    }
                    logEvent(conn, userId, "HIGH_RISK_WITHDRAWAL_HELD", "CRITICAL",
                        "Held withdrawal #" + txId + " pending OTP verification. Balance untouched.");
                } else {
                    logEvent(conn, userId, "TRANSACTION_COMPLETED", "INFO",
                        txType + " #" + txId + " completed with risk score " + prediction.riskScore());
                }

                conn.commit();
                return new TransactionOutcome(
                    txId, txStatus, prediction.riskScore(), prediction.fraudProbability(),
                    prediction.riskCategory(), newBalance, authReqId, simulatedOtp, prediction.decisionAdvisory()
                );
            } catch (Exception e) {
                conn.rollback();
                throw e;
            }
        }
    }

    public boolean verifySecondaryOtp(int authRequestId, int userId, String otpCode) throws SQLException {
        try (Connection conn = dbManager.getConnection()) {
            conn.setAutoCommit(false);
            try (PreparedStatement ps = conn.prepareStatement(
                "SELECT ar.*, t.account_id, t.amount, a.balance FROM Authentication_Requests ar " +
                "JOIN Transactions t ON t.id = ar.transaction_id " +
                "JOIN Bank_Accounts a ON a.id = t.account_id " +
                "WHERE ar.id = ? AND ar.user_id = ? AND ar.status = 'PENDING'"
            )) {
                ps.setInt(1, authRequestId);
                ps.setInt(2, userId);
                try (ResultSet rs = ps.executeQuery()) {
                    if (!rs.next()) {
                        throw new IllegalStateException("Pending authentication request not found.");
                    }
                    int txId = rs.getInt("transaction_id");
                    int accountId = rs.getInt("account_id");
                    double amount = rs.getDouble("amount");
                    double balance = rs.getDouble("balance");
                    int attempts = rs.getInt("attempts");
                    int maxAttempts = rs.getInt("max_attempts");

                    if (PasswordHasher.verify(otpCode.trim(), rs.getString("otp_hash"))) {
                        if (balance < amount) {
                            throw new IllegalStateException("Insufficient funds at verification time.");
                        }
                        double newBal = balance - amount;
                        try (PreparedStatement u1 = conn.prepareStatement("UPDATE Bank_Accounts SET balance = ? WHERE id = ?")) {
                            u1.setDouble(1, newBal);
                            u1.setInt(2, accountId);
                            u1.executeUpdate();
                        }
                        try (PreparedStatement u2 = conn.prepareStatement(
                            "UPDATE Transactions SET status = 'COMPLETED', balance_after = ? WHERE id = ?"
                        )) {
                            u2.setDouble(1, newBal);
                            u2.setInt(2, txId);
                            u2.executeUpdate();
                        }
                        try (PreparedStatement u3 = conn.prepareStatement(
                            "UPDATE Authentication_Requests SET status = 'VERIFIED', attempts = attempts + 1, verified_at = datetime('now') WHERE id = ?"
                        )) {
                            u3.setInt(1, authRequestId);
                            u3.executeUpdate();
                        }
                        logEvent(conn, userId, "OTP_VERIFIED", "INFO", "Secondary OTP verified; withdrawal #" + txId + " settled.");
                        conn.commit();
                        return true;
                    } else {
                        int nextAttempts = attempts + 1;
                        if (nextAttempts >= maxAttempts) {
                            try (PreparedStatement u1 = conn.prepareStatement(
                                "UPDATE Authentication_Requests SET attempts = ?, status = 'FAILED' WHERE id = ?"
                            )) {
                                u1.setInt(1, nextAttempts);
                                u1.setInt(2, authRequestId);
                                u1.executeUpdate();
                            }
                            try (PreparedStatement u2 = conn.prepareStatement(
                                "UPDATE Transactions SET status = 'BLOCKED' WHERE id = ?"
                            )) {
                                u2.setInt(1, txId);
                                u2.executeUpdate();
                            }
                            logEvent(conn, userId, "OTP_BLOCKED", "CRITICAL",
                                "Failed OTP limit reached for withdrawal #" + txId + ". Funds preserved.");
                        } else {
                            try (PreparedStatement u1 = conn.prepareStatement(
                                "UPDATE Authentication_Requests SET attempts = ? WHERE id = ?"
                            )) {
                                u1.setInt(1, nextAttempts);
                                u1.setInt(2, authRequestId);
                                u1.executeUpdate();
                            }
                        }
                        conn.commit();
                        return false;
                    }
                }
            } catch (Exception e) {
                conn.rollback();
                throw e;
            }
        }
    }

    private void logEvent(Connection conn, Integer userId, String type, String severity, String details) throws SQLException {
        try (PreparedStatement ps = conn.prepareStatement(
            "INSERT INTO Security_Logs (user_id, event_type, severity, details) VALUES (?, ?, ?, ?)"
        )) {
            if (userId == null) ps.setNull(1, Types.INTEGER);
            else ps.setInt(1, userId);
            ps.setString(2, type);
            ps.setString(3, severity);
            ps.setString(4, details);
            ps.executeUpdate();
        }
    }
}
