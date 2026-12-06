import fs from 'node:fs';
import path from 'node:path';
import type { RiskFactorSignal, TransactionType } from '../src/types.ts';

export interface TransactionFeatureInput {
  amount: number; // INR
  txFrequency24h: number;
  txType: TransactionType;
  accountBalance: number; // INR
  txHour: number; // IST 0..23
  prevAvgAmount: number; // INR
  locationDeviationKm: number;
  accountAgeDays: number;
  isNewDevice?: boolean;
  behaviorAnomalyScore?: number; // 0..1
}

export interface EngineeredFeatures {
  amount_log10: number;
  tx_frequency_24h: number;
  tx_rail_risk_code: number;
  account_balance_log10: number;
  tx_hour: number;
  is_night_hour: number;
  amount_to_avg_ratio: number;
  location_deviation_km: number;
  amount_to_balance_ratio: number;
  account_age_days: number;
  is_new_device: number;
  behavior_anomaly_score: number;
}

export const FEATURE_NAMES: (keyof EngineeredFeatures)[] = [
  'amount_log10',
  'tx_frequency_24h',
  'tx_rail_risk_code',
  'account_balance_log10',
  'tx_hour',
  'is_night_hour',
  'amount_to_avg_ratio',
  'location_deviation_km',
  'amount_to_balance_ratio',
  'account_age_days',
  'is_new_device',
  'behavior_anomaly_score',
];

export const FEATURE_LABELS: Record<keyof EngineeredFeatures, string> = {
  amount_log10: 'Transaction Value Scale (INR)',
  tx_frequency_24h: '24h Transaction Velocity',
  tx_rail_risk_code: 'Indian Payment Rail Risk',
  account_balance_log10: 'Account Liquidity Scale',
  tx_hour: 'Transaction Hour (IST)',
  is_night_hour: 'Late-Night Window (IST)',
  amount_to_avg_ratio: 'Historical Pattern Ratio',
  location_deviation_km: 'Geo-Location Deviation (km)',
  amount_to_balance_ratio: 'Balance Drain Ratio',
  account_age_days: 'Account Tenure (Days)',
  is_new_device: 'Unrecognized Device Flag',
  behavior_anomaly_score: 'Behavioural Anomaly Index',
};

interface TreeNode {
  leaf: boolean;
  prob?: number;
  featureIdx?: number;
  threshold?: number;
  left?: TreeNode;
  right?: TreeNode;
}

export interface EvaluationMetrics {
  accuracy: number;
  precision: number;
  recall: number;
  f1Score: number;
  rocAuc: number;
  confusionMatrix: {
    tn: number;
    fp: number;
    fn: number;
    tp: number;
  };
  rocCurve: { fpr: number; tpr: number }[];
  trainSamples: number;
  testSamples: number;
  fraudRate: number;
}

export interface SerializedRandomForest {
  schemaVersion: number;
  version: string;
  algorithm: string;
  trainedAt: string;
  nEstimators: number;
  maxDepth: number;
  minSamplesSplit: number;
  featureNames: (keyof EngineeredFeatures)[];
  featureImportances: { feature: string; label: string; importance: number }[];
  metrics: EvaluationMetrics;
  trees: TreeNode[];
}

export interface PredictionResult {
  fraudProbability: number;
  riskScore: number;
  riskCategory: 'LOW' | 'MEDIUM' | 'HIGH';
  requiresSecondaryAuth: boolean;
  decisionAdvisory: string;
  topRiskFactors: RiskFactorSignal[];
  modelVersion: string;
  treeVotes: { fraudTrees: number; totalTrees: number };
  latencyMs: number;
  engineeredFeatures: EngineeredFeatures;
}

const MODEL_SCHEMA_VERSION = 2;
const MODEL_DIR = path.resolve(process.cwd(), 'data');
const MODEL_PATH = path.join(MODEL_DIR, 'fraud_rf_model_in_v2.json');

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normalSample(rng: () => number, mean: number, std: number): number {
  const u1 = Math.max(1e-7, rng());
  const u2 = rng();
  const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  return mean + z * std;
}

export function encodeRailRisk(txType: TransactionType): number {
  switch (txType) {
    case 'BANK_DEPOSIT':
      return 0;
    case 'NEFT':
      return 1;
    case 'UPI':
      return 2;
    case 'IMPS':
      return 2.5;
    case 'CARD_PAYMENT':
      return 3;
    case 'RTGS':
      return 3.5;
    case 'ATM_WITHDRAWAL':
      return 4;
    default:
      return 2;
  }
}

export function engineerFeatures(raw: TransactionFeatureInput): EngineeredFeatures {
  const amount = Number.isFinite(raw.amount) && raw.amount > 0 ? raw.amount : 500;
  const txFreq = Number.isFinite(raw.txFrequency24h) && raw.txFrequency24h >= 0 ? raw.txFrequency24h : 1;
  const balance = Number.isFinite(raw.accountBalance) && raw.accountBalance >= 0 ? raw.accountBalance : 50000;
  const hour = Number.isFinite(raw.txHour) ? Math.min(23, Math.max(0, Math.round(raw.txHour))) : 12;
  const prevAvg = Number.isFinite(raw.prevAvgAmount) && raw.prevAvgAmount > 100 ? raw.prevAvgAmount : 12000;
  const locDev = Number.isFinite(raw.locationDeviationKm) && raw.locationDeviationKm >= 0 ? raw.locationDeviationKm : 0;
  const ageDays = Number.isFinite(raw.accountAgeDays) && raw.accountAgeDays >= 1 ? raw.accountAgeDays : 365;
  const isNewDevice = raw.isNewDevice ? 1 : 0;
  const behaviorAnomaly = Number.isFinite(raw.behaviorAnomalyScore)
    ? Math.min(1, Math.max(0, Number(raw.behaviorAnomalyScore)))
    : 0.08;

  const isNight = hour <= 5 || hour >= 23 ? 1 : 0;
  const amountToAvg = Math.min(25, Number((amount / prevAvg).toFixed(4)));
  const amountToBalance = Math.min(1.5, Number((amount / Math.max(balance, 1)).toFixed(4)));

  return {
    amount_log10: Number(Math.log10(Math.max(10, amount)).toFixed(4)),
    tx_frequency_24h: txFreq,
    tx_rail_risk_code: encodeRailRisk(raw.txType),
    account_balance_log10: Number(Math.log10(Math.max(100, balance)).toFixed(4)),
    tx_hour: hour,
    is_night_hour: isNight,
    amount_to_avg_ratio: amountToAvg,
    location_deviation_km: locDev,
    amount_to_balance_ratio: amountToBalance,
    account_age_days: ageDays,
    is_new_device: isNewDevice,
    behavior_anomaly_score: Number(behaviorAnomaly.toFixed(3)),
  };
}

function featureVector(ef: EngineeredFeatures): number[] {
  return FEATURE_NAMES.map((k) => ef[k]);
}

interface DatasetRow {
  x: number[];
  y: number;
}

const LEGIT_RAILS: TransactionType[] = [
  'UPI',
  'UPI',
  'UPI',
  'IMPS',
  'NEFT',
  'BANK_DEPOSIT',
  'BANK_DEPOSIT',
  'ATM_WITHDRAWAL',
  'CARD_PAYMENT',
  'RTGS',
];

const FRAUD_RAILS: TransactionType[] = [
  'ATM_WITHDRAWAL',
  'ATM_WITHDRAWAL',
  'IMPS',
  'IMPS',
  'UPI',
  'CARD_PAYMENT',
  'RTGS',
  'NEFT',
];

// Generate realistic Indian INR banking dataset (₹100 to ₹25,00,000+) with natural borderline overlap
function buildIndianLabeledDataset(totalSamples = 1800, seed = 912026): DatasetRow[] {
  const rng = createRng(seed);
  const rows: DatasetRow[] = [];
  const fraudTarget = Math.round(totalSamples * 0.165);

  for (let i = 0; i < totalSamples; i++) {
    const isFraud = i < fraudTarget ? 1 : 0;

    if (isFraud === 0) {
      const txType = LEGIT_RAILS[Math.floor(rng() * LEGIT_RAILS.length)];
      const balance = Math.max(18000, Math.round(Math.exp(normalSample(rng, 12.6, 0.85)))); // ~₹3L median
      const prevAvg = Math.max(1500, Math.round(balance * (0.025 + rng() * 0.065)));
      const rawAmt =
        txType === 'RTGS'
          ? Math.min(balance * 0.65, Math.max(200000, Math.round(balance * (0.25 + rng() * 0.3))))
          : Math.max(
              250,
              Math.min(balance * 0.55, Math.round(prevAvg * Math.max(0.2, normalSample(rng, 1.02, 0.52))))
            );

      const isEdgeLegit = rng() < 0.055;
      const txFreq = isEdgeLegit
        ? Math.max(4, Math.min(10, Math.round(4 + rng() * 5)))
        : Math.max(1, Math.min(8, Math.round(Math.abs(normalSample(rng, 2.2, 1.5)))));
      const isLate = isEdgeLegit ? rng() < 0.45 : rng() < 0.12;
      const txHour = isLate ? (rng() < 0.5 ? Math.floor(rng() * 5) : 23) : Math.floor(7 + rng() * 15);
      const isTraveler = isEdgeLegit ? rng() < 0.55 : rng() < 0.11;
      const locDev = isTraveler
        ? Math.round(350 + rng() * 1950) // Mumbai->Bengaluru / Delhi->Chennai / Dubai business travel
        : Math.max(0, Math.round(Math.abs(normalSample(rng, 14, 24))));
      const ageDays = Math.max(15, Math.round(90 + rng() * 1800));
      const isNewDevice = isEdgeLegit ? rng() < 0.55 : rng() < 0.08;
      const behaviorAnomaly = isEdgeLegit
        ? Number((0.32 + rng() * 0.42).toFixed(3))
        : isNewDevice
          ? Number((0.2 + rng() * 0.28).toFixed(3))
          : Number(Math.max(0.01, Math.min(0.48, Math.abs(normalSample(rng, 0.1, 0.09)))).toFixed(3));
      const finalAmt = isEdgeLegit ? Math.round(balance * (0.28 + rng() * 0.34)) : rawAmt;

      const ef = engineerFeatures({
        amount: finalAmt,
        txFrequency24h: isTraveler && rng() < 0.35 ? txFreq + 2 : txFreq,
        txType,
        accountBalance: balance,
        txHour,
        prevAvgAmount: prevAvg,
        locationDeviationKm: locDev,
        accountAgeDays: ageDays,
        isNewDevice,
        behaviorAnomalyScore: behaviorAnomaly,
      });
      rows.push({ x: featureVector(ef), y: 0 });
    } else {
      const archetype = rng();
      const txType = FRAUD_RAILS[Math.floor(rng() * FRAUD_RAILS.length)];
      const balance = Math.max(60000, Math.round(Math.exp(normalSample(rng, 12.8, 0.78))));
      const prevAvg = Math.max(2000, Math.round(balance * (0.02 + rng() * 0.045)));

      let amount: number;
      let txFreq: number;
      let txHour: number;
      let locDev: number;
      let ageDays: number;
      let isNewDevice: boolean;
      let behaviorAnomaly: number;

      if (archetype < 0.4) {
        // Account takeover / SIM-swap drain from distant city or overseas on new device at night
        amount = Math.round(balance * (0.46 + rng() * 0.46));
        txFreq = Math.max(4, Math.round(5 + rng() * 9));
        txHour = rng() < 0.74 ? (rng() < 0.7 ? Math.floor(rng() * 5) : 23) : Math.floor(6 + rng() * 16);
        locDev = Math.round(800 + rng() * 4800);
        ageDays = Math.max(3, Math.round(15 + rng() * 900));
        isNewDevice = rng() < 0.85;
        behaviorAnomaly = Number((0.62 + rng() * 0.36).toFixed(3));
      } else if (archetype < 0.7) {
        // Rapid UPI/IMPS mule structuring burst
        amount = Math.round(Math.min(balance * 0.82, prevAvg * (3.2 + rng() * 6.5)));
        txFreq = Math.max(6, Math.round(7 + rng() * 12));
        txHour = rng() < 0.5 ? Math.floor(rng() * 6) : Math.floor(8 + rng() * 15);
        locDev = Math.round(150 + rng() * 1800);
        ageDays = Math.max(2, Math.round(5 + rng() * 420));
        isNewDevice = rng() < 0.65;
        behaviorAnomaly = Number((0.48 + rng() * 0.42).toFixed(3));
      } else if (archetype < 0.86) {
        // Card cloning / distant ATM withdrawal with elevated anomaly
        amount = Math.round(balance * (0.26 + rng() * 0.38));
        txFreq = Math.max(2, Math.round(3 + rng() * 5));
        txHour = rng() < 0.55 ? Math.floor(rng() * 5) : Math.floor(11 + rng() * 11);
        locDev = Math.round(500 + rng() * 2600);
        ageDays = Math.max(1, Math.round(1 + rng() * 75));
        isNewDevice = rng() < 0.55;
        behaviorAnomaly = Number((0.42 + rng() * 0.38).toFixed(3));
      } else {
        // Borderline subtle probing fraud (creates realistic precision/recall trade-off)
        amount = Math.round(prevAvg * (0.85 + rng() * 1.35));
        txFreq = Math.max(1, Math.round(1 + rng() * 3));
        txHour = Math.floor(9 + rng() * 12);
        locDev = Math.round(5 + rng() * 160);
        ageDays = Math.max(30, Math.round(60 + rng() * 600));
        isNewDevice = rng() < 0.22;
        behaviorAnomaly = Number((0.12 + rng() * 0.24).toFixed(3));
      }

      const ef = engineerFeatures({
        amount: Math.max(4500, amount),
        txFrequency24h: txFreq,
        txType,
        accountBalance: balance,
        txHour,
        prevAvgAmount: prevAvg,
        locationDeviationKm: locDev,
        accountAgeDays: ageDays,
        isNewDevice,
        behaviorAnomalyScore: behaviorAnomaly,
      });
      rows.push({ x: featureVector(ef), y: 1 });
    }
  }

  return rows;
}

function weightedGini(posWeight: number, negWeight: number): number {
  const total = posWeight + negWeight;
  if (total <= 0) return 0;
  const p1 = posWeight / total;
  const p0 = negWeight / total;
  return 1 - p1 * p1 - p0 * p0;
}

function buildDecisionTree(
  rows: DatasetRow[],
  depth: number,
  maxDepth: number,
  minSamplesSplit: number,
  mTry: number,
  posClassWeight: number,
  rng: () => number,
  importanceAccum: number[]
): TreeNode {
  let posW = 0;
  let negW = 0;
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].y === 1) posW += posClassWeight;
    else negW += 1;
  }
  const totalW = posW + negW;
  const leafProb = totalW > 0 ? posW / totalW : 0;

  if (depth >= maxDepth || rows.length < minSamplesSplit || posW === 0 || negW === 0) {
    return { leaf: true, prob: Number(leafProb.toFixed(4)) };
  }

  const parentGini = weightedGini(posW, negW);
  const nFeatures = FEATURE_NAMES.length;

  const indices = Array.from({ length: nFeatures }, (_, i) => i);
  for (let i = indices.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [indices[i], indices[j]] = [indices[j], indices[i]];
  }
  const candidateFeatures = indices.slice(0, mTry);

  let bestGain = 0;
  let bestFeature = -1;
  let bestThreshold = 0;

  const BINS = 16;
  const posBins = new Float64Array(BINS);
  const negBins = new Float64Array(BINS);

  for (const fIdx of candidateFeatures) {
    let minVal = rows[0].x[fIdx];
    let maxVal = minVal;
    for (let i = 1; i < rows.length; i++) {
      const v = rows[i].x[fIdx];
      if (v < minVal) minVal = v;
      if (v > maxVal) maxVal = v;
    }
    if (minVal === maxVal) continue;

    posBins.fill(0);
    negBins.fill(0);
    const span = maxVal - minVal;
    const scale = (BINS - 1) / span;

    for (let i = 0; i < rows.length; i++) {
      const b = Math.min(BINS - 1, Math.floor((rows[i].x[fIdx] - minVal) * scale));
      if (rows[i].y === 1) posBins[b] += posClassWeight;
      else negBins[b] += 1;
    }

    let lPos = 0;
    let lNeg = 0;
    for (let b = 0; b < BINS - 1; b++) {
      lPos += posBins[b];
      lNeg += negBins[b];
      const lTotal = lPos + lNeg;
      const rPos = posW - lPos;
      const rNeg = negW - lNeg;
      const rTotal = rPos + rNeg;

      if (lTotal === 0 || rTotal === 0) continue;

      const splitGini =
        (lTotal / totalW) * weightedGini(lPos, lNeg) + (rTotal / totalW) * weightedGini(rPos, rNeg);
      const gain = parentGini - splitGini;

      if (gain > bestGain) {
        bestGain = gain;
        bestFeature = fIdx;
        bestThreshold = minVal + ((b + 1) / BINS) * span;
      }
    }
  }

  if (bestFeature === -1 || bestGain <= 1e-5) {
    return { leaf: true, prob: Number(leafProb.toFixed(4)) };
  }

  importanceAccum[bestFeature] += bestGain * totalW;

  const leftRows: DatasetRow[] = [];
  const rightRows: DatasetRow[] = [];
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].x[bestFeature] <= bestThreshold) leftRows.push(rows[i]);
    else rightRows.push(rows[i]);
  }

  return {
    leaf: false,
    featureIdx: bestFeature,
    threshold: Number(bestThreshold.toFixed(4)),
    left: buildDecisionTree(
      leftRows,
      depth + 1,
      maxDepth,
      minSamplesSplit,
      mTry,
      posClassWeight,
      rng,
      importanceAccum
    ),
    right: buildDecisionTree(
      rightRows,
      depth + 1,
      maxDepth,
      minSamplesSplit,
      mTry,
      posClassWeight,
      rng,
      importanceAccum
    ),
  };
}

function predictTree(node: TreeNode, x: number[]): number {
  let curr = node;
  while (!curr.leaf) {
    if (x[curr.featureIdx!] <= curr.threshold!) {
      curr = curr.left!;
    } else {
      curr = curr.right!;
    }
  }
  return curr.prob ?? 0;
}

function evaluateForest(trees: TreeNode[], testRows: DatasetRow[], trainCount: number): EvaluationMetrics {
  const probs = testRows.map((row) => {
    let sum = 0;
    for (let t = 0; t < trees.length; t++) sum += predictTree(trees[t], row.x);
    return sum / trees.length;
  });

  let tn = 0;
  let fp = 0;
  let fn = 0;
  let tp = 0;

  for (let i = 0; i < testRows.length; i++) {
    const pred = probs[i] >= 0.5 ? 1 : 0;
    const actual = testRows[i].y;
    if (actual === 1 && pred === 1) tp++;
    else if (actual === 0 && pred === 1) fp++;
    else if (actual === 1 && pred === 0) fn++;
    else tn++;
  }

  const total = testRows.length || 1;
  const accuracy = (tp + tn) / total;
  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const f1Score = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;

  const paired = testRows.map((r, idx) => ({ y: r.y, p: probs[idx] })).sort((a, b) => b.p - a.p);
  const totalPos = paired.filter((r) => r.y === 1).length || 1;
  const totalNeg = paired.filter((r) => r.y === 0).length || 1;

  const rocFull: { fpr: number; tpr: number }[] = [{ fpr: 0, tpr: 0 }];
  let cumTp = 0;
  let cumFp = 0;
  for (let i = 0; i < paired.length; i++) {
    if (paired[i].y === 1) cumTp++;
    else cumFp++;
    rocFull.push({ fpr: cumFp / totalNeg, tpr: cumTp / totalPos });
  }

  let rocAuc = 0;
  for (let i = 1; i < rocFull.length; i++) {
    const dx = rocFull[i].fpr - rocFull[i - 1].fpr;
    const avgY = (rocFull[i].tpr + rocFull[i - 1].tpr) / 2;
    rocAuc += dx * avgY;
  }

  const rocCurve: { fpr: number; tpr: number }[] = [];
  const step = Math.max(1, Math.floor(rocFull.length / 24));
  for (let i = 0; i < rocFull.length; i += step) {
    rocCurve.push({
      fpr: Number(rocFull[i].fpr.toFixed(4)),
      tpr: Number(rocFull[i].tpr.toFixed(4)),
    });
  }
  const last = rocFull[rocFull.length - 1];
  if (rocCurve[rocCurve.length - 1].fpr !== 1 || rocCurve[rocCurve.length - 1].tpr !== 1) {
    rocCurve.push({ fpr: Number(last.fpr.toFixed(4)), tpr: Number(last.tpr.toFixed(4)) });
  }

  return {
    accuracy: Number(accuracy.toFixed(4)),
    precision: Number(precision.toFixed(4)),
    recall: Number(recall.toFixed(4)),
    f1Score: Number(f1Score.toFixed(4)),
    rocAuc: Number(rocAuc.toFixed(4)),
    confusionMatrix: { tn, fp, fn, tp },
    rocCurve,
    trainSamples: trainCount,
    testSamples: testRows.length,
    fraudRate: Number((totalPos / total).toFixed(4)),
  };
}

let cachedModel: SerializedRandomForest | null = null;

export function trainRandomForestModel(options?: {
  nEstimators?: number;
  maxDepth?: number;
  seed?: number;
}): SerializedRandomForest {
  const nEstimators = Math.min(60, Math.max(15, options?.nEstimators ?? 35));
  const maxDepth = Math.min(10, Math.max(4, options?.maxDepth ?? 7));
  const minSamplesSplit = 8;
  const seed = options?.seed ?? Math.floor(91000 + (Date.now() % 1000));
  const rng = createRng(seed);

  const allRows = buildIndianLabeledDataset(1800, seed);

  const posRows = allRows.filter((r) => r.y === 1);
  const negRows = allRows.filter((r) => r.y === 0);

  const shuffle = <T,>(arr: T[]) => {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
  };
  shuffle(posRows);
  shuffle(negRows);

  const posSplit = Math.floor(posRows.length * 0.8);
  const negSplit = Math.floor(negRows.length * 0.8);

  const trainRows = [...posRows.slice(0, posSplit), ...negRows.slice(0, negSplit)];
  const testRows = [...posRows.slice(posSplit), ...negRows.slice(negSplit)];
  shuffle(trainRows);
  shuffle(testRows);

  const trainPos = posSplit || 1;
  const trainNeg = negSplit || 1;
  const posClassWeight = Math.min(4.0, (trainNeg / trainPos) * 0.72);

  const mTry = Math.max(3, Math.floor(Math.sqrt(FEATURE_NAMES.length)));
  const importanceAccum = new Array<number>(FEATURE_NAMES.length).fill(0);
  const trees: TreeNode[] = [];

  for (let t = 0; t < nEstimators; t++) {
    const bootstrap: DatasetRow[] = [];
    for (let i = 0; i < trainRows.length; i++) {
      bootstrap.push(trainRows[Math.floor(rng() * trainRows.length)]);
    }
    trees.push(
      buildDecisionTree(
        bootstrap,
        0,
        maxDepth,
        minSamplesSplit,
        mTry,
        posClassWeight,
        rng,
        importanceAccum
      )
    );
  }

  const totalImp = importanceAccum.reduce((a, b) => a + b, 0) || 1;
  const featureImportances = FEATURE_NAMES.map((name, idx) => ({
    feature: name,
    label: FEATURE_LABELS[name],
    importance: Number((importanceAccum[idx] / totalImp).toFixed(4)),
  })).sort((a, b) => b.importance - a.importance);

  const metrics = evaluateForest(trees, testRows, trainRows.length);

  const model: SerializedRandomForest = {
    schemaVersion: MODEL_SCHEMA_VERSION,
    version: `rf-in-${new Date().toISOString().slice(0, 10)}-${nEstimators}t`,
    algorithm: 'RandomForestClassifier (CART Gini Ensemble · 12 Indian Banking Features)',
    trainedAt: new Date().toISOString(),
    nEstimators,
    maxDepth,
    minSamplesSplit,
    featureNames: FEATURE_NAMES,
    featureImportances,
    metrics,
    trees,
  };

  if (!fs.existsSync(MODEL_DIR)) {
    fs.mkdirSync(MODEL_DIR, { recursive: true });
  }
  fs.writeFileSync(MODEL_PATH, JSON.stringify(model), 'utf-8');
  cachedModel = model;
  return model;
}

export function loadOrTrainModel(): SerializedRandomForest {
  if (cachedModel) return cachedModel;
  if (fs.existsSync(MODEL_PATH)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(MODEL_PATH, 'utf-8')) as SerializedRandomForest;
      if (
        parsed &&
        parsed.schemaVersion === MODEL_SCHEMA_VERSION &&
        Array.isArray(parsed.trees) &&
        parsed.trees.length > 0 &&
        parsed.metrics
      ) {
        cachedModel = parsed;
        return cachedModel;
      }
    } catch {
      // Retrain cleanly if serialized model is corrupted
    }
  }
  return trainRandomForestModel({ seed: 912026 });
}

export function predictFraudRisk(
  input: TransactionFeatureInput,
  thresholds: { medium: number; high: number }
): PredictionResult {
  const started = performance.now();
  const model = loadOrTrainModel();
  const ef = engineerFeatures(input);
  const vec = featureVector(ef);

  let probSum = 0;
  let fraudTrees = 0;
  for (let i = 0; i < model.trees.length; i++) {
    const p = predictTree(model.trees[i], vec);
    probSum += p;
    if (p >= 0.5) fraudTrees++;
  }

  const rawProb = probSum / model.trees.length;
  const fraudProbability = Number(Math.min(0.999, Math.max(0.001, rawProb)).toFixed(4));
  const riskScore = Number((fraudProbability * 100).toFixed(1));

  let riskCategory: 'LOW' | 'MEDIUM' | 'HIGH' = 'LOW';
  if (riskScore >= thresholds.high) {
    riskCategory = 'HIGH';
  } else if (riskScore >= thresholds.medium) {
    riskCategory = 'MEDIUM';
  }

  // Secondary OTP is enforced on ANY high-risk outbound Indian payment/withdrawal
  const requiresSecondaryAuth = riskCategory === 'HIGH' && input.txType !== 'BANK_DEPOSIT';

  const topRiskFactors: RiskFactorSignal[] = [];
  if (ef.location_deviation_km >= 300) {
    topRiskFactors.push({
      feature: 'Geo-Location Deviation',
      value: `${Math.round(ef.location_deviation_km).toLocaleString('en-IN')} km from home branch`,
      impact: ef.location_deviation_km >= 900 ? 'HIGH' : 'MEDIUM',
      contributionPoints: ef.location_deviation_km >= 900 ? 24 : 13,
    });
  }
  if (ef.is_new_device === 1) {
    topRiskFactors.push({
      feature: 'Unrecognized Device Fingerprint',
      value: 'New handset / unverified session device',
      impact: 'HIGH',
      contributionPoints: 18,
    });
  }
  if (ef.behavior_anomaly_score >= 0.4) {
    topRiskFactors.push({
      feature: 'Behavioural Anomaly Index',
      value: `${(ef.behavior_anomaly_score * 100).toFixed(0)}/100 session deviation`,
      impact: ef.behavior_anomaly_score >= 0.65 ? 'HIGH' : 'MEDIUM',
      contributionPoints: ef.behavior_anomaly_score >= 0.65 ? 20 : 11,
    });
  }
  if (ef.amount_to_balance_ratio >= 0.4) {
    topRiskFactors.push({
      feature: 'Balance Drain Ratio',
      value: `${(ef.amount_to_balance_ratio * 100).toFixed(1)}% of available balance`,
      impact: ef.amount_to_balance_ratio >= 0.65 ? 'HIGH' : 'MEDIUM',
      contributionPoints: ef.amount_to_balance_ratio >= 0.65 ? 21 : 12,
    });
  }
  if (ef.amount_to_avg_ratio >= 2.5) {
    topRiskFactors.push({
      feature: 'Unusual Amount vs History',
      value: `${ef.amount_to_avg_ratio.toFixed(1)}x customer baseline`,
      impact: ef.amount_to_avg_ratio >= 4.5 ? 'HIGH' : 'MEDIUM',
      contributionPoints: ef.amount_to_avg_ratio >= 4.5 ? 16 : 9,
    });
  }
  if (ef.tx_frequency_24h >= 5) {
    topRiskFactors.push({
      feature: '24h Velocity Burst',
      value: `${ef.tx_frequency_24h} transactions in 24h`,
      impact: ef.tx_frequency_24h >= 7 ? 'HIGH' : 'MEDIUM',
      contributionPoints: ef.tx_frequency_24h >= 7 ? 17 : 10,
    });
  }
  if (ef.is_night_hour === 1) {
    topRiskFactors.push({
      feature: 'Off-Hours IST Window',
      value: `${String(ef.tx_hour).padStart(2, '0')}:00 IST`,
      impact: 'MEDIUM',
      contributionPoints: 9,
    });
  }
  if (topRiskFactors.length === 0) {
    topRiskFactors.push({
      feature: 'Verified Behavioral Baseline',
      value: 'Matches trusted device, city, and INR spending velocity',
      impact: 'LOW',
      contributionPoints: 0,
    });
  }

  const decisionAdvisory =
    riskCategory === 'HIGH'
      ? requiresSecondaryAuth
        ? `High-risk ${input.txType.replace('_', ' ')} intercepted. Funds held without debiting balance pending 6-digit OTP verification.`
        : 'High-risk anomaly flagged on deposit. Escalated to Fraud Operations review queue.'
      : riskCategory === 'MEDIUM'
        ? 'Moderate anomaly signals detected. Settled with elevated fraud monitoring alert.'
        : 'Low risk score. Transaction matches trusted Indian banking behavioral baseline and settled cleanly.';

  const latencyMs = Number(Math.max(0.4, performance.now() - started).toFixed(2));

  return {
    fraudProbability,
    riskScore,
    riskCategory,
    requiresSecondaryAuth,
    decisionAdvisory,
    topRiskFactors,
    modelVersion: model.version,
    treeVotes: { fraudTrees, totalTrees: model.trees.length },
    latencyMs,
    engineeredFeatures: ef,
  };
}
