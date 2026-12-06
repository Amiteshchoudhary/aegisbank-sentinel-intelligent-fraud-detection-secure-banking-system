package com.aegisbank.client;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.HashMap;
import java.util.Map;

/**
 * REST API Client connecting the Java Swing Banking Application to the Python FastAPI ML Microservice.
 */
public class FraudApiClient {
    private final String baseUrl;
    private final HttpClient httpClient;
    private final ObjectMapper mapper = new ObjectMapper();

    public record FraudPrediction(
        double fraudProbability,
        double riskScore,
        String riskCategory,
        boolean requiresSecondaryAuth,
        String decisionAdvisory,
        String modelVersion
    ) {}

    public FraudApiClient(String baseUrl) {
        this.baseUrl = baseUrl.endsWith("/") ? baseUrl.substring(0, baseUrl.length() - 1) : baseUrl;
        this.httpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(4))
            .build();
    }

    public boolean isHealthy() {
        try {
            HttpRequest request = HttpRequest.newBuilder()
                .uri(URI.create(baseUrl + "/health"))
                .timeout(Duration.ofSeconds(3))
                .GET()
                .build();
            HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
            return response.statusCode() == 200;
        } catch (Exception e) {
            return false;
        }
    }

    public FraudPrediction predict(
        double amount,
        int txFrequency24h,
        String txType,
        double accountBalance,
        int txHour,
        double prevAvgAmount,
        double locationDeviationKm,
        int accountAgeDays
    ) throws IOException, InterruptedException {
        Map<String, Object> body = new HashMap<>();
        body.put("amount", amount);
        body.put("tx_frequency_24h", txFrequency24h);
        body.put("tx_type", txType);
        body.put("account_balance", accountBalance);
        body.put("tx_hour", txHour);
        body.put("prev_avg_amount", prevAvgAmount);
        body.put("location_deviation_km", locationDeviationKm);
        body.put("account_age_days", accountAgeDays);

        String json = mapper.writeValueAsString(body);
        HttpRequest request = HttpRequest.newBuilder()
            .uri(URI.create(baseUrl + "/predict"))
            .timeout(Duration.ofSeconds(5))
            .header("Content-Type", "application/json")
            .POST(HttpRequest.BodyPublishers.ofString(json))
            .build();

        HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
        if (response.statusCode() != 200) {
            throw new IOException("FastAPI ML microservice unavailable (HTTP " + response.statusCode() + ")");
        }

        JsonNode root = mapper.readTree(response.body());
        return new FraudPrediction(
            root.path("fraud_probability").asDouble(),
            root.path("risk_score").asDouble(),
            root.path("risk_category").asText("HIGH"),
            root.path("requires_secondary_auth").asBoolean(false),
            root.path("decision_advisory").asText(""),
            root.path("model_version").asText("unknown")
        );
    }

    public JsonNode fetchModelInfo() throws IOException, InterruptedException {
        HttpRequest request = HttpRequest.newBuilder()
            .uri(URI.create(baseUrl + "/model-info"))
            .timeout(Duration.ofSeconds(4))
            .GET()
            .build();
        HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
        if (response.statusCode() != 200) {
            throw new IOException("Unable to fetch model info: HTTP " + response.statusCode());
        }
        return mapper.readTree(response.body());
    }
}
