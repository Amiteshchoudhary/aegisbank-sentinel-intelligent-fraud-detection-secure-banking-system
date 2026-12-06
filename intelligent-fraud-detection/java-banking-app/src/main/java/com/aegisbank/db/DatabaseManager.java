package com.aegisbank.db;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.sql.Statement;

/**
 * Manages SQLite JDBC connections, WAL concurrency, foreign key enforcement, and schema creation.
 */
public class DatabaseManager {
    private final String jdbcUrl;

    public DatabaseManager(String jdbcUrl) {
        this.jdbcUrl = jdbcUrl;
        initializeSchema();
    }

    public Connection getConnection() throws SQLException {
        Connection conn = DriverManager.getConnection(jdbcUrl);
        try (Statement st = conn.createStatement()) {
            st.execute("PRAGMA foreign_keys = ON;");
            st.execute("PRAGMA journal_mode = WAL;");
        }
        return conn;
    }

    private void initializeSchema() {
        String[] ddlStatements = new String[] {
            """
            CREATE TABLE IF NOT EXISTS Users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                full_name TEXT NOT NULL,
                email TEXT NOT NULL UNIQUE COLLATE NOCASE,
                phone TEXT NOT NULL DEFAULT '+1-555-0100',
                password_hash TEXT NOT NULL,
                role TEXT NOT NULL CHECK(role IN ('CUSTOMER', 'ADMIN')) DEFAULT 'CUSTOMER',
                failed_login_attempts INTEGER NOT NULL DEFAULT 0,
                locked_until TEXT,
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS Bank_Accounts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                account_number TEXT NOT NULL UNIQUE,
                account_type TEXT NOT NULL CHECK(account_type IN ('CHECKING', 'SAVINGS')),
                balance REAL NOT NULL DEFAULT 0.0 CHECK(balance >= 0.0),
                currency TEXT NOT NULL DEFAULT 'USD',
                home_city TEXT NOT NULL DEFAULT 'New York',
                status TEXT NOT NULL CHECK(status IN ('ACTIVE', 'FROZEN')) DEFAULT 'ACTIVE',
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                FOREIGN KEY (user_id) REFERENCES Users(id) ON DELETE CASCADE
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS Transactions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                idempotency_key TEXT UNIQUE,
                account_id INTEGER NOT NULL,
                counterparty_account TEXT,
                tx_type TEXT NOT NULL CHECK(tx_type IN ('DEPOSIT', 'WITHDRAWAL', 'TRANSFER')),
                amount REAL NOT NULL CHECK(amount > 0),
                balance_before REAL NOT NULL,
                balance_after REAL NOT NULL,
                location_city TEXT NOT NULL DEFAULT 'New York',
                location_deviation_km REAL NOT NULL DEFAULT 0.0,
                tx_hour INTEGER NOT NULL DEFAULT 12,
                tx_frequency_24h INTEGER NOT NULL DEFAULT 1,
                fraud_probability REAL NOT NULL DEFAULT 0.0,
                risk_score REAL NOT NULL DEFAULT 0.0,
                risk_category TEXT NOT NULL CHECK(risk_category IN ('LOW', 'MEDIUM', 'HIGH')) DEFAULT 'LOW',
                status TEXT NOT NULL CHECK(status IN ('COMPLETED', 'PENDING_AUTH', 'BLOCKED', 'FAILED')) DEFAULT 'COMPLETED',
                description TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                FOREIGN KEY (account_id) REFERENCES Bank_Accounts(id) ON DELETE CASCADE
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS Fraud_Alerts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                transaction_id INTEGER NOT NULL,
                account_id INTEGER NOT NULL,
                risk_score REAL NOT NULL,
                risk_category TEXT NOT NULL CHECK(risk_category IN ('LOW', 'MEDIUM', 'HIGH')),
                fraud_probability REAL NOT NULL,
                reason_summary TEXT NOT NULL,
                alert_status TEXT NOT NULL CHECK(alert_status IN ('OPEN', 'REVIEWED', 'RESOLVED', 'FALSE_POSITIVE')) DEFAULT 'OPEN',
                reviewed_by INTEGER,
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                resolved_at TEXT,
                FOREIGN KEY (transaction_id) REFERENCES Transactions(id) ON DELETE CASCADE,
                FOREIGN KEY (account_id) REFERENCES Bank_Accounts(id) ON DELETE CASCADE
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS Authentication_Requests (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                transaction_id INTEGER NOT NULL UNIQUE,
                user_id INTEGER NOT NULL,
                otp_hash TEXT NOT NULL,
                otp_simulation_code TEXT NOT NULL,
                attempts INTEGER NOT NULL DEFAULT 0,
                max_attempts INTEGER NOT NULL DEFAULT 3,
                status TEXT NOT NULL CHECK(status IN ('PENDING', 'VERIFIED', 'FAILED', 'EXPIRED')) DEFAULT 'PENDING',
                expires_at TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                verified_at TEXT,
                FOREIGN KEY (transaction_id) REFERENCES Transactions(id) ON DELETE CASCADE,
                FOREIGN KEY (user_id) REFERENCES Users(id) ON DELETE CASCADE
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS Security_Logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER,
                event_type TEXT NOT NULL,
                severity TEXT NOT NULL CHECK(severity IN ('INFO', 'WARNING', 'CRITICAL')) DEFAULT 'INFO',
                details TEXT NOT NULL,
                ip_address TEXT NOT NULL DEFAULT '127.0.0.1',
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                FOREIGN KEY (user_id) REFERENCES Users(id) ON DELETE SET NULL
            )
            """
        };

        try (Connection conn = getConnection(); Statement st = conn.createStatement()) {
            for (String sql : ddlStatements) {
                st.execute(sql);
            }
        } catch (SQLException e) {
            throw new IllegalStateException("Failed to initialize SQLite schema", e);
        }
    }
}
