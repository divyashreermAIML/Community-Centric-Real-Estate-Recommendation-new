/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  processBengaluruDataset,
  resolveSafeWorkspacePath,
  type BengaluruRentRow,
} from '../bengaluruDataset.ts';
import {
  buildFeatureVectorForInput,
  extractPrimaryLocalityToken,
  HISTORICAL_ML_DISCLAIMER,
  logPredToInr,
  lookupLocalityPriorFromMaps,
  ML_FEATURE_DEFS,
  normalizeLocalityKey,
  parseFloorMetadata,
  predictGradientBoostingLog,
  predictLinearLog,
  predictRandomForestLog,
  type CompactDecisionNode,
  type CompactTree,
  type GlobalFeatureImportance,
  type LocalityPriorStats,
  type ModelEvaluationMetrics,
  type TrainedRentModelArtifact,
} from '../../utils/mlRentModel.ts';

export const DEFAULT_MODEL_ARTIFACT_RELATIVE = 'data/bengaluru_rent_model.json';

/** Deterministic PRNG (Mulberry32) */
export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function deterministicShuffle<T>(items: T[], rng: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

function medianNumber(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

function quantileSorted(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.max(0, Math.min(sorted.length - 1, Math.floor(sorted.length * q)));
  return sorted[idx];
}

function modeString(values: string[], fallback: string): string {
  if (values.length === 0) return fallback;
  const counts = new Map<string, number>();
  for (const v of values) {
    counts.set(v, (counts.get(v) || 0) + 1);
  }
  let best = fallback;
  let bestCount = -1;
  for (const [k, c] of counts.entries()) {
    if (c > bestCount) {
      best = k;
      bestCount = c;
    }
  }
  return best;
}

/**
 * Stratified-by-rent-decile 80/20 train/test split with fixed random seed.
 * Ensures balanced coverage across affordable, mid-tier, and luxury rentals.
 */
function stratifiedTrainTestSplit(
  rows: BengaluruRentRow[],
  trainRatio: number,
  seed: number
): { trainRows: BengaluruRentRow[]; testRows: BengaluruRentRow[] } {
  const rng = createSeededRng(seed);
  const sortedByRent = [...rows].sort((a, b) => a.rent - b.rent || a.size - b.size);
  const numStrata = 10;
  const strataSize = Math.ceil(sortedByRent.length / numStrata);

  const trainRows: BengaluruRentRow[] = [];
  const testRows: BengaluruRentRow[] = [];

  for (let s = 0; s < numStrata; s++) {
    const slice = sortedByRent.slice(s * strataSize, (s + 1) * strataSize);
    if (slice.length === 0) continue;
    const shuffled = deterministicShuffle(slice, rng);
    const nTrain = Math.max(1, Math.round(shuffled.length * trainRatio));
    for (let i = 0; i < shuffled.length; i++) {
      if (i < nTrain) trainRows.push(shuffled[i]);
      else testRows.push(shuffled[i]);
    }
  }

  return {
    trainRows: deterministicShuffle(trainRows, rng),
    testRows: deterministicShuffle(testRows, rng),
  };
}

function buildLocalityStatsMaps(rows: BengaluruRentRow[]): {
  localityStats: Record<string, LocalityPriorStats>;
  tokenLocalityStats: Record<string, LocalityPriorStats>;
  globalMeanLogRent: number;
} {
  let totalLog = 0;
  const localityStats: Record<string, LocalityPriorStats> = {};
  const tokenLocalityStats: Record<string, LocalityPriorStats> = {};

  for (const r of rows) {
    const logRent = Math.log1p(r.rent);
    totalLog += logRent;

    const norm = normalizeLocalityKey(r.areaLocality);
    if (norm) {
      const prev = localityStats[norm] || { count: 0, sumLogRent: 0, meanLogRent: 0 };
      prev.count += 1;
      prev.sumLogRent += logRent;
      prev.meanLogRent = prev.sumLogRent / prev.count;
      localityStats[norm] = prev;
    }

    const token = extractPrimaryLocalityToken(r.areaLocality);
    if (token) {
      const prevT = tokenLocalityStats[token] || { count: 0, sumLogRent: 0, meanLogRent: 0 };
      prevT.count += 1;
      prevT.sumLogRent += logRent;
      prevT.meanLogRent = prevT.sumLogRent / prevT.count;
      tokenLocalityStats[token] = prevT;
    }
  }

  return {
    localityStats,
    tokenLocalityStats,
    globalMeanLogRent: totalLog / Math.max(1, rows.length),
  };
}

interface TreeTrainConfig {
  maxDepth: number;
  minSamplesSplit: number;
  minSamplesLeaf: number;
  maxFeaturesRatio: number;
}

/** Exact CART Regression Tree trained via MSE variance reduction */
function trainCartRegressionTree(
  X: number[][],
  y: number[],
  sampleIndices: number[],
  config: TreeTrainConfig,
  rng: () => number
): CompactTree {
  const numFeatures = X[0]?.length || 0;
  const mtry = Math.max(1, Math.min(numFeatures, Math.ceil(numFeatures * config.maxFeaturesRatio)));
  const nodes: CompactDecisionNode[] = [];

  const featurePool = Array.from({ length: numFeatures }, (_, i) => i);

  function buildNode(indices: number[], depth: number): number {
    const nodeIndex = nodes.length;
    nodes.push({ f: -1, v: 0, l: -1, r: -1 });

    let sumY = 0;
    for (let i = 0; i < indices.length; i++) {
      sumY += y[indices[i]];
    }
    const meanY = sumY / Math.max(1, indices.length);

    if (
      depth >= config.maxDepth ||
      indices.length < config.minSamplesSplit ||
      indices.length < 2 * config.minSamplesLeaf
    ) {
      nodes[nodeIndex].v = Number(meanY.toFixed(6));
      return nodeIndex;
    }

    // Check target variance
    let sumSqDiff = 0;
    for (let i = 0; i < indices.length; i++) {
      const d = y[indices[i]] - meanY;
      sumSqDiff += d * d;
    }
    if (sumSqDiff <= 1e-9) {
      nodes[nodeIndex].v = Number(meanY.toFixed(6));
      return nodeIndex;
    }

    // Random feature subsampling (Fisher-Yates partial shuffle)
    const candidateFeatures = [...featurePool];
    if (mtry < numFeatures) {
      for (let i = 0; i < mtry; i++) {
        const swapIdx = i + Math.floor(rng() * (numFeatures - i));
        const tmp = candidateFeatures[i];
        candidateFeatures[i] = candidateFeatures[swapIdx];
        candidateFeatures[swapIdx] = tmp;
      }
    }

    let bestGain = 1e-8;
    let bestFeature = -1;
    let bestThreshold = 0;

    // Total sum criterion: maximize (sumL^2 / nL + sumR^2 / nR) - (sumY^2 / n)
    const totalScore = (sumY * sumY) / indices.length;

    for (let fi = 0; fi < mtry; fi++) {
      const feat = candidateFeatures[fi];
      const pairs: Array<{ xVal: number; yVal: number }> = new Array(indices.length);
      for (let i = 0; i < indices.length; i++) {
        const rowIdx = indices[i];
        pairs[i] = { xVal: X[rowIdx][feat], yVal: y[rowIdx] };
      }
      pairs.sort((a, b) => a.xVal - b.xVal);

      if (pairs[pairs.length - 1].xVal - pairs[0].xVal <= 1e-9) {
        continue;
      }

      let leftSum = 0;
      let leftCount = 0;

      for (let i = 0; i < pairs.length - 1; i++) {
        leftSum += pairs[i].yVal;
        leftCount += 1;
        const rightCount = pairs.length - leftCount;

        // Only evaluate split between strictly distinct feature values
        if (pairs[i].xVal === pairs[i + 1].xVal) continue;
        if (leftCount < config.minSamplesLeaf || rightCount < config.minSamplesLeaf) continue;

        const rightSum = sumY - leftSum;
        const gain =
          (leftSum * leftSum) / leftCount +
          (rightSum * rightSum) / rightCount -
          totalScore;

        if (gain > bestGain) {
          bestGain = gain;
          bestFeature = feat;
          bestThreshold = (pairs[i].xVal + pairs[i + 1].xVal) / 2;
        }
      }
    }

    if (bestFeature === -1) {
      nodes[nodeIndex].v = Number(meanY.toFixed(6));
      return nodeIndex;
    }

    const leftIndices: number[] = [];
    const rightIndices: number[] = [];
    for (let i = 0; i < indices.length; i++) {
      const rowIdx = indices[i];
      if (X[rowIdx][bestFeature] <= bestThreshold) {
        leftIndices.push(rowIdx);
      } else {
        rightIndices.push(rowIdx);
      }
    }

    if (
      leftIndices.length < config.minSamplesLeaf ||
      rightIndices.length < config.minSamplesLeaf
    ) {
      nodes[nodeIndex].v = Number(meanY.toFixed(6));
      return nodeIndex;
    }

    const leftChildIdx = buildNode(leftIndices, depth + 1);
    const rightChildIdx = buildNode(rightIndices, depth + 1);

    nodes[nodeIndex] = {
      f: bestFeature,
      v: Number(bestThreshold.toFixed(6)),
      l: leftChildIdx,
      r: rightChildIdx,
    };
    return nodeIndex;
  }

  buildNode(sampleIndices, 0);
  return nodes;
}

/** Solve A * w = b via Gaussian elimination with partial pivoting */
function solveLinearSystem(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, idx) => [...row, b[idx]]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxAbs = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r++) {
      const absVal = Math.abs(M[r][col]);
      if (absVal > maxAbs) {
        maxAbs = absVal;
        pivotRow = r;
      }
    }
    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }
    const diag = M[col][col];
    if (Math.abs(diag) < 1e-12) continue;

    for (let c = col; c <= n; c++) {
      M[col][c] /= diag;
    }
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      if (Math.abs(factor) < 1e-15) continue;
      for (let c = col; c <= n; c++) {
        M[r][c] -= factor * M[col][c];
      }
    }
  }

  return M.map((row) => row[n]);
}

function fitRidgeRegression(
  X: number[][],
  y: number[],
  means: number[],
  stds: number[],
  alpha: number
): { intercept: number; weights: number[] } {
  const n = X.length;
  const p = X[0].length;
  const meanY = y.reduce((acc, v) => acc + v, 0) / Math.max(1, n);

  const XtX: number[][] = Array.from({ length: p }, () => new Array(p).fill(0));
  const Xty: number[] = new Array(p).fill(0);

  for (let i = 0; i < n; i++) {
    const zRow = new Array(p);
    for (let j = 0; j < p; j++) {
      const s = stds[j] > 1e-8 ? stds[j] : 1;
      zRow[j] = (X[i][j] - means[j]) / s;
    }
    const yCentered = y[i] - meanY;
    for (let j = 0; j < p; j++) {
      Xty[j] += zRow[j] * yCentered;
      for (let k = j; k < p; k++) {
        XtX[j][k] += zRow[j] * zRow[k];
      }
    }
  }

  for (let j = 0; j < p; j++) {
    for (let k = 0; k < j; k++) {
      XtX[j][k] = XtX[k][j];
    }
    XtX[j][j] += alpha;
  }

  const weights = solveLinearSystem(XtX, Xty).map((w) => Number(w.toFixed(6)));
  return {
    intercept: Number(meanY.toFixed(6)),
    weights,
  };
}

function computeRegressionMetrics(
  modelId: ModelEvaluationMetrics['modelId'],
  modelName: string,
  actualInr: number[],
  predInr: number[],
  actualLog: number[],
  predLog: number[],
  isPrimaryProduction: boolean
): ModelEvaluationMetrics {
  const n = actualInr.length;
  let sumAbs = 0;
  let sumSq = 0;
  let sumActual = 0;
  const absErrors: number[] = new Array(n);

  let sumSqLog = 0;
  let sumActualLog = 0;

  for (let i = 0; i < n; i++) {
    const err = predInr[i] - actualInr[i];
    const absErr = Math.abs(err);
    absErrors[i] = absErr;
    sumAbs += absErr;
    sumSq += err * err;
    sumActual += actualInr[i];

    const logErr = predLog[i] - actualLog[i];
    sumSqLog += logErr * logErr;
    sumActualLog += actualLog[i];
  }

  const meanActual = sumActual / Math.max(1, n);
  const meanActualLog = sumActualLog / Math.max(1, n);
  let ssTot = 0;
  let ssTotLog = 0;
  for (let i = 0; i < n; i++) {
    const d = actualInr[i] - meanActual;
    ssTot += d * d;
    const dl = actualLog[i] - meanActualLog;
    ssTotLog += dl * dl;
  }

  const maeInr = Math.round(sumAbs / Math.max(1, n));
  const rmseInr = Math.round(Math.sqrt(sumSq / Math.max(1, n)));
  const r2Score = Number((1 - sumSq / Math.max(1e-9, ssTot)).toFixed(4));
  const logRmse = Number(Math.sqrt(sumSqLog / Math.max(1, n)).toFixed(4));
  const logR2Score = Number((1 - sumSqLog / Math.max(1e-9, ssTotLog)).toFixed(4));
  const medianAeInr = Math.round(medianNumber(absErrors));

  return {
    modelId,
    modelName,
    maeInr,
    rmseInr,
    r2Score,
    logRmse,
    logR2Score,
    medianAeInr,
    isPrimaryProduction,
  };
}

export function trainAndEvaluateRentModels(options?: {
  seed?: number;
  writeArtifact?: boolean;
  artifactPath?: string;
}): TrainedRentModelArtifact {
  const seed = options?.seed ?? 42;
  const { cleanedRows, summary } = processBengaluruDataset({ writeCleanedCsv: false });

  if (cleanedRows.length < 100) {
    throw new Error(`Insufficient Bengaluru rows for training (${cleanedRows.length}).`);
  }

  const { trainRows, testRows } = stratifiedTrainTestSplit(cleanedRows, 0.8, seed);

  // Fit imputation medians and categorical modes STRICTLY on trainRows
  const trainFloorNumbers: number[] = [];
  const trainTotalFloors: number[] = [];
  for (const r of trainRows) {
    const parsed = parseFloorMetadata(r.floor, undefined, 1, 4);
    if (!parsed.usedFallback) {
      trainFloorNumbers.push(parsed.floorNumber);
      trainTotalFloors.push(parsed.totalFloors);
    }
  }

  const numericMedians = {
    bhk: Math.round(medianNumber(trainRows.map((r) => r.bhk))),
    sizeSqFt: Math.round(medianNumber(trainRows.map((r) => r.size))),
    bathroom: Math.round(medianNumber(trainRows.map((r) => r.bathroom))),
    floorNumber: Math.round(medianNumber(trainFloorNumbers)),
    totalFloors: Math.round(medianNumber(trainTotalFloors)),
  };

  const defaultCategorical = {
    areaType: modeString(trainRows.map((r) => r.areaType), 'Super Area'),
    furnishingStatus: modeString(trainRows.map((r) => r.furnishingStatus), 'Semi-Furnished'),
    tenantPreferred: modeString(trainRows.map((r) => r.tenantPreferred), 'Bachelors/Family'),
    pointOfContact: modeString(trainRows.map((r) => r.pointOfContact), 'Contact Owner'),
  };

  // Fit full-train locality map for test & inference
  const fullTrainLoc = buildLocalityStatsMaps(trainRows);
  const smoothingM = 6;

  // Placeholder preprocessing structure for feature vector assembly
  const basePrep: TrainedRentModelArtifact['preprocessing'] = {
    featureKeys: ML_FEATURE_DEFS.map((f) => f.key),
    featureLabels: ML_FEATURE_DEFS.map((f) => f.label),
    numericMedians,
    defaultCategorical,
    scalerMeans: new Array(ML_FEATURE_DEFS.length).fill(0),
    scalerStds: new Array(ML_FEATURE_DEFS.length).fill(1),
    globalTrainMeanLogRent: Number(fullTrainLoc.globalMeanLogRent.toFixed(6)),
    localitySmoothingM: smoothingM,
    localityStats: fullTrainLoc.localityStats,
    tokenLocalityStats: fullTrainLoc.tokenLocalityStats,
    duanSmearingFactorRf: 1,
    duanSmearingFactorLinear: 1,
    duanSmearingFactorGb: 1,
  };

  // Build X_train using 5-fold cross-fitted out-of-fold locality stats (strict zero leakage inside train!)
  const numFolds = 5;
  const foldAssignments = trainRows.map((_, idx) => idx % numFolds);
  const X_train: number[][] = new Array(trainRows.length);
  const y_train_log: number[] = trainRows.map((r) => Math.log1p(r.rent));
  const y_train_inr: number[] = trainRows.map((r) => r.rent);

  for (let fold = 0; fold < numFolds; fold++) {
    const otherFoldRows = trainRows.filter((_, idx) => foldAssignments[idx] !== fold);
    const foldLocMaps = buildLocalityStatsMaps(otherFoldRows);
    for (let idx = 0; idx < trainRows.length; idx++) {
      if (foldAssignments[idx] !== fold) continue;
      const r = trainRows[idx];
      const locLookup = lookupLocalityPriorFromMaps(
        r.areaLocality,
        foldLocMaps.localityStats,
        foldLocMaps.tokenLocalityStats,
        foldLocMaps.globalMeanLogRent,
        smoothingM
      );
      X_train[idx] = buildFeatureVectorForInput(
        {
          bhk: r.bhk,
          sizeSqFt: r.size,
          bathrooms: r.bathroom,
          floor: r.floor,
          areaType: r.areaType,
          furnishingStatus: r.furnishingStatus,
          locality: r.areaLocality,
          tenantPreferred: r.tenantPreferred,
          pointOfContact: r.pointOfContact,
        },
        basePrep,
        locLookup
      ).vector;
    }
  }

  // Fit standardization means & stds ONLY on X_train
  const numFeatures = ML_FEATURE_DEFS.length;
  const scalerMeans = new Array(numFeatures).fill(0);
  const scalerStds = new Array(numFeatures).fill(1);
  for (let j = 0; j < numFeatures; j++) {
    let sum = 0;
    for (let i = 0; i < X_train.length; i++) sum += X_train[i][j];
    const mean = sum / X_train.length;
    let sq = 0;
    for (let i = 0; i < X_train.length; i++) {
      const d = X_train[i][j] - mean;
      sq += d * d;
    }
    const std = Math.sqrt(sq / Math.max(1, X_train.length));
    scalerMeans[j] = Number(mean.toFixed(6));
    scalerStds[j] = Number((std > 1e-8 ? std : 1).toFixed(6));
  }
  basePrep.scalerMeans = scalerMeans;
  basePrep.scalerStds = scalerStds;

  // Build X_test using train-only preprocessors (basePrep)
  const X_test: number[][] = testRows.map(
    (r) =>
      buildFeatureVectorForInput(
        {
          bhk: r.bhk,
          sizeSqFt: r.size,
          bathrooms: r.bathroom,
          floor: r.floor,
          areaType: r.areaType,
          furnishingStatus: r.furnishingStatus,
          locality: r.areaLocality,
          tenantPreferred: r.tenantPreferred,
          pointOfContact: r.pointOfContact,
        },
        basePrep
      ).vector
  );
  const y_test_log: number[] = testRows.map((r) => Math.log1p(r.rent));
  const y_test_inr: number[] = testRows.map((r) => r.rent);

  // 1) Train Ridge Linear Regression
  const l2Alpha = 18.0;
  const linearModel = {
    l2Alpha,
    ...fitRidgeRegression(X_train, y_train_log, scalerMeans, scalerStds, l2Alpha),
  };
  const trainLinearLogPreds = X_train.map((x) => predictLinearLog(linearModel, basePrep, x));
  const smearingLinear = Number(
    Math.min(
      1.25,
      Math.max(
        0.95,
        trainLinearLogPreds.reduce(
          (acc, lp, i) => acc + Math.exp(Math.max(-2, Math.min(2, y_train_log[i] - lp))),
          0
        ) / trainLinearLogPreds.length
      )
    ).toFixed(6)
  );
  basePrep.duanSmearingFactorLinear = smearingLinear;

  // 2) Train Random Forest Regressor (Primary Model)
  const rfConfig = {
    numTrees: 120,
    maxDepth: 9,
    minSamplesSplit: 5,
    minSamplesLeaf: 2,
    maxFeaturesRatio: 0.55,
  };
  const rfRng = createSeededRng(seed + 101);
  const rfTrees: CompactTree[] = [];
  for (let t = 0; t < rfConfig.numTrees; t++) {
    const bootIndices: number[] = new Array(X_train.length);
    for (let i = 0; i < X_train.length; i++) {
      bootIndices[i] = Math.floor(rfRng() * X_train.length);
    }
    rfTrees.push(trainCartRegressionTree(X_train, y_train_log, bootIndices, rfConfig, rfRng));
  }
  const trainRfLogPreds = X_train.map((x) => predictRandomForestLog(rfTrees, x).meanLog);
  const smearingRf = Number(
    Math.min(
      1.25,
      Math.max(
        0.95,
        trainRfLogPreds.reduce(
          (acc, lp, i) => acc + Math.exp(Math.max(-2, Math.min(2, y_train_log[i] - lp))),
          0
        ) / trainRfLogPreds.length
      )
    ).toFixed(6)
  );
  basePrep.duanSmearingFactorRf = smearingRf;

  // 3) Train Gradient Boosting Regressor
  const gbConfig = {
    numTrees: 120,
    learningRate: 0.06,
    maxDepth: 3,
    minSamplesSplit: 6,
    minSamplesLeaf: 4,
    maxFeaturesRatio: 0.85,
    subsampleRatio: 0.8,
  };
  const gbRng = createSeededRng(seed + 202);
  const gbBaseLog = Number(fullTrainLoc.globalMeanLogRent.toFixed(6));
  const gbCurrentPreds = new Array(X_train.length).fill(gbBaseLog);
  const gbTrees: CompactTree[] = [];
  const allTrainIndices = Array.from({ length: X_train.length }, (_, i) => i);

  for (let t = 0; t < gbConfig.numTrees; t++) {
    const residuals = y_train_log.map((yt, i) => yt - gbCurrentPreds[i]);
    const subCount = Math.max(10, Math.round(X_train.length * gbConfig.subsampleRatio));
    const subIndices = deterministicShuffle(allTrainIndices, gbRng).slice(0, subCount);
    const tree = trainCartRegressionTree(X_train, residuals, subIndices, gbConfig, gbRng);
    gbTrees.push(tree);
    for (let i = 0; i < X_train.length; i++) {
      // Predict increment using compact tree
      let idx = 0;
      while (tree[idx].f !== -1) {
        idx = X_train[i][tree[idx].f] <= tree[idx].v ? tree[idx].l : tree[idx].r;
      }
      gbCurrentPreds[i] += gbConfig.learningRate * tree[idx].v;
    }
  }
  const smearingGb = Number(
    Math.min(
      1.25,
      Math.max(
        0.95,
        gbCurrentPreds.reduce(
          (acc, lp, i) => acc + Math.exp(Math.max(-2, Math.min(2, y_train_log[i] - lp))),
          0
        ) / gbCurrentPreds.length
      )
    ).toFixed(6)
  );
  basePrep.duanSmearingFactorGb = smearingGb;

  // Evaluate all 3 models strictly on held-out test set
  const testRfStats = X_test.map((x) => predictRandomForestLog(rfTrees, x));
  const testRfLogPreds = testRfStats.map((s) => s.meanLog);
  const testRfInrPreds = testRfLogPreds.map((lp) => logPredToInr(lp, smearingRf));

  const testLinearLogPreds = X_test.map((x) => predictLinearLog(linearModel, basePrep, x));
  const testLinearInrPreds = testLinearLogPreds.map((lp) => logPredToInr(lp, smearingLinear));

  const gbModelObj = {
    numTrees: gbConfig.numTrees,
    learningRate: gbConfig.learningRate,
    maxDepth: gbConfig.maxDepth,
    minSamplesLeaf: gbConfig.minSamplesLeaf,
    subsampleRatio: gbConfig.subsampleRatio,
    baseLogPrediction: gbBaseLog,
    trees: gbTrees,
  };
  const testGbLogPreds = X_test.map((x) => predictGradientBoostingLog(gbModelObj, x));
  const testGbInrPreds = testGbLogPreds.map((lp) => logPredToInr(lp, smearingGb));

  const rfMetrics = computeRegressionMetrics(
    'random_forest',
    'Random Forest Regressor (120 CART Trees)',
    y_test_inr,
    testRfInrPreds,
    y_test_log,
    testRfLogPreds,
    true
  );
  const lrMetrics = computeRegressionMetrics(
    'linear_regression',
    'Ridge Linear Regression (Baseline)',
    y_test_inr,
    testLinearInrPreds,
    y_test_log,
    testLinearLogPreds,
    false
  );
  const gbMetrics = computeRegressionMetrics(
    'gradient_boosting',
    'Gradient Boosting Regressor (120 Trees)',
    y_test_inr,
    testGbInrPreds,
    y_test_log,
    testGbLogPreds,
    false
  );

  // Measure empirical coverage of Random Forest P10–P90 tree-ensemble spread on held-out test set
  let coveredCount = 0;
  for (let i = 0; i < testRows.length; i++) {
    const low = logPredToInr(testRfStats[i].p10Log, smearingRf);
    const high = logPredToInr(testRfStats[i].p90Log, smearingRf);
    if (y_test_inr[i] >= low && y_test_inr[i] <= high) {
      coveredCount += 1;
    }
  }
  const treeIntervalCoverage = Number(((coveredCount / Math.max(1, testRows.length)) * 100).toFixed(1));

  // Compute genuine permutation feature importances on held-out test set (Random Forest)
  const permRng = createSeededRng(seed + 303);
  const baselineRmse = rfMetrics.rmseInr;
  const featureImportanceGroups: Array<{
    key: string;
    label: string;
    indices: number[];
  }> = [
    { key: 'sizeSqFt', label: 'Property Area (sq.ft & Area/BHK)', indices: [1, 2, 4, 18] },
    { key: 'bhk_bath', label: 'BHK & Bathrooms Configuration', indices: [0, 3, 5, 18] },
    { key: 'locality', label: 'Locality Historical Rent Index', indices: [9, 10] },
    { key: 'furnishing', label: 'Furnishing Status', indices: [12, 13, 14] },
    { key: 'floor', label: 'Floor & Building Height', indices: [6, 7, 8] },
    { key: 'area_contact', label: 'Area Type & Contact Channel', indices: [11, 15, 16, 17] },
  ];

  const rawGroupIncreases: Array<{ key: string; label: string; increase: number }> = [];
  const numPermRepeats = 5;

  for (const grp of featureImportanceGroups) {
    let totalRmseDelta = 0;
    for (let rep = 0; rep < numPermRepeats; rep++) {
      const permOrder = deterministicShuffle(
        Array.from({ length: X_test.length }, (_, i) => i),
        permRng
      );
      let sqErrSum = 0;
      for (let i = 0; i < X_test.length; i++) {
        const cloned = [...X_test[i]];
        const srcIdx = permOrder[i];
        for (const colIdx of grp.indices) {
          cloned[colIdx] = X_test[srcIdx][colIdx];
        }
        const predInr = logPredToInr(predictRandomForestLog(rfTrees, cloned).meanLog, smearingRf);
        const diff = predInr - y_test_inr[i];
        sqErrSum += diff * diff;
      }
      const permRmse = Math.sqrt(sqErrSum / Math.max(1, X_test.length));
      totalRmseDelta += Math.max(0, permRmse - baselineRmse);
    }
    rawGroupIncreases.push({
      key: grp.key,
      label: grp.label,
      increase: Math.round(totalRmseDelta / numPermRepeats),
    });
  }

  const totalIncrease = rawGroupIncreases.reduce((acc, item) => acc + item.increase, 0);
  const featureImportances: GlobalFeatureImportance[] = rawGroupIncreases
    .map((item) => ({
      featureKey: item.key,
      label: item.label,
      rmseIncreaseInr: item.increase,
      importancePercent: Number(
        (totalIncrease > 0 ? (item.increase / totalIncrease) * 100 : 100 / rawGroupIncreases.length).toFixed(1)
      ),
    }))
    .sort((a, b) => b.importancePercent - a.importancePercent);

  const sortedAllRents = cleanedRows.map((r) => r.rent).sort((a, b) => a - b);

  const artifact: TrainedRentModelArtifact = {
    schemaVersion: 1,
    trainedAt: new Date().toISOString(),
    randomSeed: seed,
    primaryModelId: 'random_forest',
    split: {
      strategy: 'Stratified-by-rent-decile 80/20 train/test split (fixed seed=42)',
      trainRatio: 0.8,
      trainCount: trainRows.length,
      testCount: testRows.length,
    },
    datasetMetadata: {
      datasetName: 'House Rent Prediction Dataset (Bengaluru Subset)',
      sourceCsvPath: summary.sourceCsvPath,
      cleanedCsvPath: summary.cleanedCsvPath,
      cityScope: 'Bengaluru (Bangalore)',
      dateRange: summary.postedOnRange,
      totalOriginalRows: summary.totalOriginalRecords,
      bengaluruRawRows: summary.totalBengaluruRecordsFound,
      removedRowsCount: summary.removalBreakdown.totalRemoved,
      totalCleanedRows: summary.finalBengaluruRecords,
      uniqueLocalitiesCount: summary.uniqueLocalitiesCount,
      targetVariable: 'Rent (Monthly INR)',
      rentDistribution: {
        min: sortedAllRents[0],
        p25: quantileSorted(sortedAllRents, 0.25),
        median: Math.round(medianNumber(sortedAllRents)),
        mean: Math.round(sortedAllRents.reduce((a, b) => a + b, 0) / sortedAllRents.length),
        p75: quantileSorted(sortedAllRents, 0.75),
        max: sortedAllRents[sortedAllRents.length - 1],
      },
      inputColumns: summary.availableColumns,
      modelFeatures: ML_FEATURE_DEFS,
    },
    preprocessing: basePrep,
    randomForest: {
      numTrees: rfConfig.numTrees,
      maxDepth: rfConfig.maxDepth,
      minSamplesSplit: rfConfig.minSamplesSplit,
      minSamplesLeaf: rfConfig.minSamplesLeaf,
      maxFeaturesRatio: rfConfig.maxFeaturesRatio,
      trees: rfTrees,
    },
    linearRegression: {
      l2Alpha,
      intercept: linearModel.intercept,
      weights: linearModel.weights,
    },
    gradientBoosting: gbModelObj,
    evaluationMetrics: {
      primary: rfMetrics,
      comparison: [rfMetrics, gbMetrics, lrMetrics],
      testResidualCoverage: {
        treeIntervalEmpiricalCoveragePercent: treeIntervalCoverage,
        testMeanAbsoluteErrorInr: rfMetrics.maeInr,
        testRmseInr: rfMetrics.rmseInr,
      },
    },
    featureImportances,
    disclaimer: HISTORICAL_ML_DISCLAIMER,
  };

  if (options?.writeArtifact !== false) {
    const outPath = resolveSafeWorkspacePath(
      options?.artifactPath || DEFAULT_MODEL_ARTIFACT_RELATIVE
    );
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    const tmpPath = `${outPath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(artifact), 'utf8');
    fs.renameSync(tmpPath, outPath);
  }

  return artifact;
}

function isExecutedDirectly(): boolean {
  if (typeof process.argv[1] !== 'string' || !process.argv[1]) return false;
  try {
    return import.meta.url === pathToFileURL(fs.realpathSync(path.resolve(process.argv[1]))).href;
  } catch {
    return import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
  }
}

if (isExecutedDirectly()) {
  const start = Date.now();
  const artifact = trainAndEvaluateRentModels({ seed: 42, writeArtifact: true });
  const elapsedMs = Date.now() - start;
  const outPath = resolveSafeWorkspacePath(DEFAULT_MODEL_ARTIFACT_RELATIVE);
  const fileSizeKb = (fs.statSync(outPath).size / 1024).toFixed(1);

  console.log('\n=== BENGALURU RENTAL ML MODEL TRAINING REPORT ===');
  console.log(`Trained in ${elapsedMs} ms | Artifact: ${DEFAULT_MODEL_ARTIFACT_RELATIVE} (${fileSizeKb} KB)`);
  console.log(`Dataset: ${artifact.datasetMetadata.totalCleanedRows} records (${artifact.datasetMetadata.dateRange.earliest} to ${artifact.datasetMetadata.dateRange.latest})`);
  console.log(`Split: ${artifact.split.trainCount} train / ${artifact.split.testCount} test (${artifact.split.strategy})`);
  console.log('\nHeld-Out Test Metrics:');
  for (const m of artifact.evaluationMetrics.comparison) {
    console.log(
      `  - ${m.modelName}: MAE=₹${m.maeInr.toLocaleString('en-IN')}, MedAE=₹${m.medianAeInr.toLocaleString('en-IN')}, RMSE=₹${m.rmseInr.toLocaleString('en-IN')}, R²=${m.r2Score} (log R²=${m.logR2Score})`
    );
  }
  console.log(`\nTree P10–P90 Interval Empirical Coverage on Test Set: ${artifact.evaluationMetrics.testResidualCoverage.treeIntervalEmpiricalCoveragePercent}%`);
  console.log('\nPermutation Feature Importances (Test Set RMSE Impact):');
  for (const imp of artifact.featureImportances) {
    console.log(`  - ${imp.label}: ${imp.importancePercent}% (+₹${imp.rmseIncreaseInr.toLocaleString('en-IN')} RMSE)`);
  }
}
