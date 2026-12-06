package com.aegisbank;

import com.aegisbank.client.FraudApiClient;
import com.aegisbank.db.DatabaseManager;
import com.aegisbank.service.BankingService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.IOException;
import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.*;

class BankingServiceTest {
    @TempDir
    Path tempDir;

    private BankingService bankingService;
    private StubFraudClient stubClient;

    static class StubFraudClient extends FraudApiClient {
        boolean simulateOutage = false;

        StubFraudClient() {
            super("http://127.0.0.1:8000");
        }

        @Override
        public FraudPrediction predict(double amount, int freq, String txType, double bal, int hour,
                                       double prevAvg, double locDev, int ageDays) throws IOException {
            if (simulateOutage) throw new IOException("FastAPI microservice unavailable");
            boolean highRisk = "WITHDRAWAL".equals(txType) && (locDev > 500 || amount > bal * 0.5);
            return new FraudPrediction(
                highRisk ? 0.91 : 0.06,
                highRisk ? 91.0 : 6.0,
                highRisk ? "HIGH" : "LOW",
                highRisk,
                highRisk ? "Hold withdrawal for OTP verification" : "Proceed normally",
                "rf-test-v1"
            );
        }
    }

    @BeforeEach
    void setup() {
        DatabaseManager db = new DatabaseManager("jdbc:sqlite:" + tempDir.resolve("test.sqlite"));
        stubClient = new StubFraudClient();
        bankingService = new BankingService(db, stubClient);
    }

    @Test
    void testLoginSuccessAndInvalidLogin() throws Exception {
        bankingService.registerCustomer("Alice Mercer", "alice@aegis.sim", "SecurePass!9", "New York");
        BankingService.UserSession session = bankingService.login("alice@aegis.sim", "SecurePass!9");
        assertEquals("alice@aegis.sim", session.email());
        assertThrows(SecurityException.class, () -> bankingService.login("alice@aegis.sim", "WrongPass!"));
    }

    @Test
    void testNormalAndHighRiskWithdrawalsWithOtpSuccessAndFailure() throws Exception {
        BankingService.UserSession user = bankingService.registerCustomer("Bob Chen", "bob@aegis.sim", "SecurePass!9", "New York");
        int accId = bankingService.getUserAccounts(user.userId()).get(0).accountId();

        // Normal withdrawal
        BankingService.TransactionOutcome low = bankingService.executeTransaction(
            user.userId(), accId, "WITHDRAWAL", 200.0, null, "New York", 5.0, 14, 1, "key-norm-1", "ATM"
        );
        assertEquals("COMPLETED", low.status());
        assertEquals(14800.0, low.updatedBalance(), 0.01);

        // Duplicate request rejected
        assertThrows(IllegalStateException.class, () -> bankingService.executeTransaction(
            user.userId(), accId, "WITHDRAWAL", 200.0, null, "New York", 5.0, 14, 1, "key-norm-1", "ATM"
        ));

        // High-risk withdrawal held without balance deduction
        BankingService.TransactionOutcome high = bankingService.executeTransaction(
            user.userId(), accId, "WITHDRAWAL", 9000.0, null, "Moscow", 7500.0, 2, 9, "key-high-1", "Wire"
        );
        assertEquals("PENDING_AUTH", high.status());
        assertEquals(14800.0, high.updatedBalance(), 0.01);
        assertNotNull(high.authRequestId());

        // OTP verification settles funds
        assertTrue(bankingService.verifySecondaryOtp(high.authRequestId(), user.userId(), high.simulatedOtpCode()));
        assertEquals(5800.0, bankingService.getUserAccounts(user.userId()).get(0).balance(), 0.01);

        // Second high-risk withdrawal fails OTP 3 times and preserves balance
        BankingService.TransactionOutcome high2 = bankingService.executeTransaction(
            user.userId(), accId, "WITHDRAWAL", 4000.0, null, "Lagos", 8400.0, 3, 10, "key-high-2", "Wire"
        );
        assertFalse(bankingService.verifySecondaryOtp(high2.authRequestId(), user.userId(), "000000"));
        assertFalse(bankingService.verifySecondaryOtp(high2.authRequestId(), user.userId(), "111111"));
        assertFalse(bankingService.verifySecondaryOtp(high2.authRequestId(), user.userId(), "222222"));
        assertEquals(5800.0, bankingService.getUserAccounts(user.userId()).get(0).balance(), 0.01);
    }

    @Test
    void testInsufficientBalanceAndFastApiOutagePreserveFunds() throws Exception {
        BankingService.UserSession user = bankingService.registerCustomer("Cara Diaz", "cara@aegis.sim", "SecurePass!9", "Boston");
        int accId = bankingService.getUserAccounts(user.userId()).get(0).accountId();

        assertThrows(IllegalArgumentException.class, () -> bankingService.executeTransaction(
            user.userId(), accId, "WITHDRAWAL", 25000.0, null, "Boston", 0.0, 12, 1, "key-overdraft", "Overdraft"
        ));

        stubClient.simulateOutage = true;
        assertThrows(IOException.class, () -> bankingService.executeTransaction(
            user.userId(), accId, "WITHDRAWAL", 100.0, null, "Boston", 0.0, 12, 1, "key-outage", "ATM"
        ));
        assertEquals(15000.0, bankingService.getUserAccounts(user.userId()).get(0).balance(), 0.01);
    }
}
