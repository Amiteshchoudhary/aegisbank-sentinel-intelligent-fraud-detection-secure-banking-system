package com.aegisbank.ui;

import com.aegisbank.client.FraudApiClient;
import com.aegisbank.db.DatabaseManager;
import com.aegisbank.service.BankingService;

import javax.swing.*;
import javax.swing.border.EmptyBorder;
import javax.swing.table.DefaultTableModel;
import java.awt.*;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.util.List;
import java.util.UUID;

/**
 * AegisBank Sentinel — Professional Java Swing Desktop Banking & Real-Time Fraud Detection UI.
 */
public class BankingDesktopApp extends JFrame {
    private static final Color NAVY = new Color(11, 25, 44);
    private static final Color COBALT = new Color(29, 78, 216);
    private static final Color CANVAS = new Color(248, 250, 252);
    private static final Color BORDER_GRAY = new Color(226, 232, 240);

    private final DatabaseManager dbManager;
    private final FraudApiClient fraudApiClient;
    private final BankingService bankingService;

    private BankingService.UserSession currentSession;
    private final CardLayout rootCards = new CardLayout();
    private final JPanel rootPanel = new JPanel(rootCards);

    private final CardLayout mainCards = new CardLayout();
    private final JPanel mainViewport = new JPanel(mainCards);

    private final JLabel balanceValueLabel = new JLabel("$0.00");
    private final JLabel userBannerLabel = new JLabel("Not signed in");
    private final DefaultTableModel txTableModel = new DefaultTableModel(
        new String[]{"ID", "Type", "Amount", "Location", "Risk Score", "Category", "Status", "Timestamp"}, 0
    );

    public BankingDesktopApp() {
        String dbUrl = System.getenv().getOrDefault("AEGIS_DB_URL", "jdbc:sqlite:../database/aegisbank.sqlite");
        String mlUrl = System.getenv().getOrDefault("AEGIS_ML_BASE_URL", "http://127.0.0.1:8000");

        this.dbManager = new DatabaseManager(dbUrl);
        this.fraudApiClient = new FraudApiClient(mlUrl);
        this.bankingService = new BankingService(dbManager, fraudApiClient);

        setTitle("AegisBank Sentinel — Intelligent Fraud Detection & Secure Banking");
        setSize(1280, 820);
        setMinimumSize(new Dimension(1080, 700));
        setDefaultCloseOperation(JFrame.EXIT_ON_CLOSE);
        setLocationRelativeTo(null);

        rootPanel.add(buildAuthScreen(), "AUTH");
        rootPanel.add(buildWorkspaceScreen(), "WORKSPACE");
        add(rootPanel);
        rootCards.show(rootPanel, "AUTH");
    }

    private JPanel buildAuthScreen() {
        JPanel wrapper = new JPanel(new GridLayout(1, 2));

        // Institutional navy showcase panel
        JPanel left = new JPanel(new BorderLayout());
        left.setBackground(NAVY);
        left.setBorder(new EmptyBorder(64, 56, 64, 56));
        JLabel heroTitle = new JLabel("<html><div style='color:#FFFFFF;font-size:28px;font-weight:bold;'>AegisBank Sentinel</div>"
            + "<div style='color:#94A3B8;font-size:14px;margin-top:14px;'>Smart Banking. Real-Time Fraud Detection. Intelligent Security.</div>"
            + "<div style='color:#CBD5E1;font-size:13px;margin-top:28px;line-height:1.6;'>"
            + "• Java Swing Desktop Core + SQLite ACID Ledger<br/>"
            + "• Real-Time Python FastAPI Random Forest Scoring<br/>"
            + "• Secondary OTP Authentication for High-Risk Withdrawals</div></html>");
        left.add(heroTitle, BorderLayout.CENTER);

        // Login & Registration form panel
        JPanel right = new JPanel(new GridBagLayout());
        right.setBackground(Color.WHITE);
        JPanel card = new JPanel();
        card.setLayout(new BoxLayout(card, BoxLayout.Y_AXIS));
        card.setBackground(Color.WHITE);
        card.setPreferredSize(new Dimension(380, 420));

        JLabel title = new JLabel("Customer Sign In / Register");
        title.setFont(new Font("SansSerif", Font.BOLD, 20));
        title.setForeground(NAVY);

        JTextField nameField = new JTextField();
        JTextField emailField = new JTextField();
        JPasswordField passwordField = new JPasswordField();
        JLabel statusLabel = new JLabel(" ");
        statusLabel.setForeground(new Color(185, 28, 28));

        JButton loginBtn = createPrimaryButton("Sign In");
        JButton registerBtn = new JButton("Create Account");

        loginBtn.addActionListener(e -> {
            try {
                currentSession = bankingService.login(emailField.getText(), new String(passwordField.getPassword()));
                userBannerLabel.setText(currentSession.fullName() + " (" + currentSession.email() + ")");
                refreshDashboardData();
                rootCards.show(rootPanel, "WORKSPACE");
            } catch (Exception ex) {
                statusLabel.setText(ex.getMessage());
            }
        });

        registerBtn.addActionListener(e -> {
            try {
                currentSession = bankingService.registerCustomer(
                    nameField.getText().isBlank() ? "Banking Customer" : nameField.getText(),
                    emailField.getText(),
                    new String(passwordField.getPassword()),
                    "New York"
                );
                userBannerLabel.setText(currentSession.fullName() + " (" + currentSession.email() + ")");
                refreshDashboardData();
                rootCards.show(rootPanel, "WORKSPACE");
            } catch (Exception ex) {
                statusLabel.setText(ex.getMessage());
            }
        });

        card.add(title);
        card.add(Box.createVerticalStrut(16));
        card.add(new JLabel("Full Name (for Registration)"));
        card.add(nameField);
        card.add(Box.createVerticalStrut(10));
        card.add(new JLabel("Email Address"));
        card.add(emailField);
        card.add(Box.createVerticalStrut(10));
        card.add(new JLabel("Password (min 8 chars)"));
        card.add(passwordField);
        card.add(Box.createVerticalStrut(14));
        card.add(statusLabel);
        card.add(Box.createVerticalStrut(10));

        JPanel btnRow = new JPanel(new GridLayout(1, 2, 10, 0));
        btnRow.setBackground(Color.WHITE);
        btnRow.add(loginBtn);
        btnRow.add(registerBtn);
        card.add(btnRow);

        right.add(card);
        wrapper.add(left);
        wrapper.add(right);
        return wrapper;
    }

    private JPanel buildWorkspaceScreen() {
        JPanel container = new JPanel(new BorderLayout());

        // Sidebar Navigation
        JPanel sidebar = new JPanel();
        sidebar.setLayout(new BoxLayout(sidebar, BoxLayout.Y_AXIS));
        sidebar.setBackground(NAVY);
        sidebar.setPreferredSize(new Dimension(240, 0));
        sidebar.setBorder(new EmptyBorder(24, 18, 24, 18));

        JLabel brand = new JLabel("AegisBank Sentinel");
        brand.setFont(new Font("SansSerif", Font.BOLD, 17));
        brand.setForeground(Color.WHITE);
        sidebar.add(brand);
        sidebar.add(Box.createVerticalStrut(24));

        String[][] navItems = {
            {"Customer Dashboard", "DASHBOARD"},
            {"Withdrawals & Deposits", "OPERATIONS"},
            {"Transaction History", "HISTORY"},
            {"ML Service Status", "ML_STATUS"}
        };
        for (String[] item : navItems) {
            JButton btn = new JButton(item[0]);
            btn.setMaximumSize(new Dimension(Integer.MAX_VALUE, 38));
            btn.setBackground(NAVY);
            btn.setForeground(new Color(226, 232, 240));
            btn.setFocusPainted(false);
            btn.setBorderPainted(false);
            btn.setHorizontalAlignment(SwingConstants.LEFT);
            btn.addActionListener(e -> {
                refreshDashboardData();
                mainCards.show(mainViewport, item[1]);
            });
            sidebar.add(btn);
            sidebar.add(Box.createVerticalStrut(6));
        }

        sidebar.add(Box.createVerticalGlue());
        JButton logoutBtn = new JButton("Sign Out");
        logoutBtn.addActionListener(e -> {
            currentSession = null;
            rootCards.show(rootPanel, "AUTH");
        });
        sidebar.add(logoutBtn);

        // Top Bar
        JPanel topBar = new JPanel(new BorderLayout());
        topBar.setBackground(Color.WHITE);
        topBar.setBorder(BorderFactory.createMatteBorder(0, 0, 1, 0, BORDER_GRAY));
        topBar.setPreferredSize(new Dimension(0, 56));
        userBannerLabel.setBorder(new EmptyBorder(0, 20, 0, 20));
        topBar.add(userBannerLabel, BorderLayout.WEST);

        // Main Views
        mainViewport.setBackground(CANVAS);
        mainViewport.add(buildDashboardPanel(), "DASHBOARD");
        mainViewport.add(buildOperationsPanel(), "OPERATIONS");
        mainViewport.add(buildHistoryPanel(), "HISTORY");
        mainViewport.add(buildMlStatusPanel(), "ML_STATUS");

        JPanel rightShell = new JPanel(new BorderLayout());
        rightShell.add(topBar, BorderLayout.NORTH);
        rightShell.add(mainViewport, BorderLayout.CENTER);

        container.add(sidebar, BorderLayout.WEST);
        container.add(rightShell, BorderLayout.CENTER);
        return container;
    }

    private JPanel buildDashboardPanel() {
        JPanel p = new JPanel(new BorderLayout(16, 16));
        p.setBackground(CANVAS);
        p.setBorder(new EmptyBorder(24, 24, 24, 24));

        JPanel kpi = new JPanel(new BorderLayout());
        kpi.setBackground(Color.WHITE);
        kpi.setBorder(BorderFactory.createCompoundBorder(
            BorderFactory.createLineBorder(BORDER_GRAY),
            new EmptyBorder(20, 24, 20, 24)
        ));
        JLabel balTitle = new JLabel("Available Checking Balance");
        balTitle.setForeground(new Color(71, 85, 105));
        balanceValueLabel.setFont(new Font("Monospaced", Font.BOLD, 30));
        balanceValueLabel.setForeground(NAVY);
        kpi.add(balTitle, BorderLayout.NORTH);
        kpi.add(balanceValueLabel, BorderLayout.CENTER);

        JTable table = new JTable(txTableModel);
        table.setRowHeight(32);

        p.add(kpi, BorderLayout.NORTH);
        p.add(new JScrollPane(table), BorderLayout.CENTER);
        return p;
    }

    private JPanel buildOperationsPanel() {
        JPanel p = new JPanel(new GridBagLayout());
        p.setBackground(CANVAS);

        JPanel form = new JPanel(new GridLayout(0, 2, 12, 12));
        form.setBackground(Color.WHITE);
        form.setBorder(BorderFactory.createCompoundBorder(
            BorderFactory.createLineBorder(BORDER_GRAY),
            new EmptyBorder(24, 28, 24, 28)
        ));

        JComboBox<String> typeBox = new JComboBox<>(new String[]{"WITHDRAWAL", "DEPOSIT", "TRANSFER"});
        JTextField amountField = new JTextField("250.00");
        JTextField cityField = new JTextField("New York");
        JTextField deviationField = new JTextField("5");
        JTextField hourField = new JTextField("14");
        JTextField freqField = new JTextField("1");
        JButton submitBtn = createPrimaryButton("Submit Transaction");

        form.add(new JLabel("Transaction Type")); form.add(typeBox);
        form.add(new JLabel("Amount (USD)")); form.add(amountField);
        form.add(new JLabel("Location City")); form.add(cityField);
        form.add(new JLabel("Location Deviation (km)")); form.add(deviationField);
        form.add(new JLabel("Local Hour (0-23)")); form.add(hourField);
        form.add(new JLabel("24h Tx Frequency")); form.add(freqField);
        form.add(new JLabel("")); form.add(submitBtn);

        submitBtn.addActionListener(e -> {
            if (currentSession == null) return;
            try {
                List<BankingService.AccountSummary> accounts = bankingService.getUserAccounts(currentSession.userId());
                if (accounts.isEmpty()) return;
                BankingService.TransactionOutcome outcome = bankingService.executeTransaction(
                    currentSession.userId(),
                    accounts.get(0).accountId(),
                    (String) typeBox.getSelectedItem(),
                    Double.parseDouble(amountField.getText()),
                    null,
                    cityField.getText(),
                    Double.parseDouble(deviationField.getText()),
                    Integer.parseInt(hourField.getText()),
                    Integer.parseInt(freqField.getText()),
                    UUID.randomUUID().toString(),
                    "Swing Desktop Operation"
                );

                if ("PENDING_AUTH".equals(outcome.status()) && outcome.authRequestId() != null) {
                    String entered = JOptionPane.showInputDialog(
                        this,
                        "HIGH RISK WITHDRAWAL DETECTED (Risk Score: " + outcome.riskScore() + "/100)\n"
                            + "Funds are held and have NOT been deducted.\n"
                            + "Simulated OTP Code: " + outcome.simulatedOtpCode() + "\n\nEnter 6-digit OTP to authorize:",
                        "Secondary Authentication Required",
                        JOptionPane.WARNING_MESSAGE
                    );
                    if (entered != null) {
                        boolean ok = bankingService.verifySecondaryOtp(outcome.authRequestId(), currentSession.userId(), entered);
                        JOptionPane.showMessageDialog(this, ok
                            ? "OTP Verified. Withdrawal completed."
                            : "Invalid OTP. Transaction remains held or blocked.");
                    }
                } else {
                    JOptionPane.showMessageDialog(this,
                        "Transaction " + outcome.status() + " | Risk Score: " + outcome.riskScore() + "/100 (" + outcome.riskCategory() + ")");
                }
                refreshDashboardData();
            } catch (Exception ex) {
                JOptionPane.showMessageDialog(this, ex.getMessage(), "Transaction Error", JOptionPane.ERROR_MESSAGE);
            }
        });

        p.add(form);
        return p;
    }

    private JPanel buildHistoryPanel() {
        JPanel p = new JPanel(new BorderLayout());
        p.setBorder(new EmptyBorder(24, 24, 24, 24));
        p.setBackground(CANVAS);
        p.add(new JScrollPane(new JTable(txTableModel)), BorderLayout.CENTER);
        return p;
    }

    private JPanel buildMlStatusPanel() {
        JPanel p = new JPanel(new BorderLayout(12, 12));
        p.setBorder(new EmptyBorder(24, 24, 24, 24));
        p.setBackground(CANVAS);

        JTextArea area = new JTextArea();
        area.setEditable(false);
        area.setFont(new Font("Monospaced", Font.PLAIN, 13));
        JButton refreshBtn = createPrimaryButton("Query FastAPI /model-info");
        refreshBtn.addActionListener(e -> {
            try {
                boolean healthy = fraudApiClient.isHealthy();
                String info = healthy ? fraudApiClient.fetchModelInfo().toPrettyString() : "FastAPI ML Service is OFFLINE.";
                area.setText(info);
            } catch (Exception ex) {
                area.setText("Error contacting FastAPI ML service: " + ex.getMessage());
            }
        });

        p.add(refreshBtn, BorderLayout.NORTH);
        p.add(new JScrollPane(area), BorderLayout.CENTER);
        return p;
    }

    private void refreshDashboardData() {
        if (currentSession == null) return;
        try {
            List<BankingService.AccountSummary> accounts = bankingService.getUserAccounts(currentSession.userId());
            if (!accounts.isEmpty()) {
                balanceValueLabel.setText(String.format("$%,.2f", accounts.get(0).balance()));
            }
            txTableModel.setRowCount(0);
            try (Connection conn = dbManager.getConnection();
                 PreparedStatement ps = conn.prepareStatement(
                     "SELECT t.* FROM Transactions t JOIN Bank_Accounts a ON a.id = t.account_id WHERE a.user_id = ? ORDER BY t.id DESC LIMIT 50"
                 )) {
                ps.setInt(1, currentSession.userId());
                try (ResultSet rs = ps.executeQuery()) {
                    while (rs.next()) {
                        txTableModel.addRow(new Object[]{
                            rs.getInt("id"),
                            rs.getString("tx_type"),
                            String.format("$%,.2f", rs.getDouble("amount")),
                            rs.getString("location_city"),
                            String.format("%.1f/100", rs.getDouble("risk_score")),
                            rs.getString("risk_category"),
                            rs.getString("status"),
                            rs.getString("created_at")
                        });
                    }
                }
            }
        } catch (Exception ignored) {
        }
    }

    private JButton createPrimaryButton(String text) {
        JButton btn = new JButton(text);
        btn.setBackground(COBALT);
        btn.setForeground(Color.WHITE);
        btn.setFocusPainted(false);
        return btn;
    }

    public static void main(String[] args) {
        SwingUtilities.invokeLater(() -> new BankingDesktopApp().setVisible(true));
    }
}
