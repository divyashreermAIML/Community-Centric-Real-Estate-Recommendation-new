/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from 'node:fs';
import { resolveSafeWorkspacePath } from '../bengaluruDataset.ts';
import {
  predictRentFromArtifact,
  type RentPredictionInput,
  type RentPredictionResult,
  type TrainedRentModelArtifact,
} from '../../utils/mlRentModel.ts';
import { DEFAULT_MODEL_ARTIFACT_RELATIVE, trainAndEvaluateRentModels } from './trainRentModel.ts';
import { extractPropertyBhk } from '../../utils/recommendationEngine.ts';
import { getLatestCurrentMarketBenchmarksSync } from '../currentMarketDataset.ts';
import type { CurrentMarketBenchmarkRecord } from '../../utils/currentMarketBenchmark.ts';
import type { Property } from '../../types/property.ts';

let cachedArtifact: TrainedRentModelArtifact | null = null;

export function getTrainedRentModelArtifact(forceReload = false): TrainedRentModelArtifact {
  if (cachedArtifact && !forceReload) {
    return cachedArtifact;
  }

  const artifactPath = resolveSafeWorkspacePath(DEFAULT_MODEL_ARTIFACT_RELATIVE);
  if (!fs.existsSync(artifactPath)) {
    cachedArtifact = trainAndEvaluateRentModels({ seed: 42, writeArtifact: true });
    return cachedArtifact;
  }

  const raw = fs.readFileSync(artifactPath, 'utf8');
  const parsed = JSON.parse(raw) as TrainedRentModelArtifact;
  if (!parsed || !parsed.randomForest || !Array.isArray(parsed.randomForest.trees)) {
    throw new Error('Serialized ML model artifact is corrupted or invalid.');
  }

  cachedArtifact = parsed;
  return parsed;
}

export function getMlModelSummary() {
  const model = getTrainedRentModelArtifact();
  return {
    modelName: model.evaluationMetrics.primary.modelName,
    primaryModelId: model.primaryModelId,
    trainedAt: model.trainedAt,
    randomSeed: model.randomSeed,
    split: model.split,
    datasetMetadata: model.datasetMetadata,
    evaluationMetrics: model.evaluationMetrics,
    featureImportances: model.featureImportances,
    disclaimer: model.disclaimer,
  };
}

export interface ValidatedPredictPayload {
  input?: RentPredictionInput;
  error?: string;
}

const ALLOWED_CATEGORIES = new Set(['Student PG', 'Residential', 'Commercial']);

export function validateRentPredictionPayload(body: unknown): ValidatedPredictPayload {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { error: 'Request body must be a JSON object of property features.' };
  }

  const raw = body as Record<string, unknown>;
  const input: RentPredictionInput = {};

  if (raw.bhk !== undefined && raw.bhk !== null && raw.bhk !== '') {
    const val = Number(raw.bhk);
    if (!Number.isFinite(val) || val < 1 || val > 10) {
      return { error: 'BHK must be a finite number between 1 and 10.' };
    }
    input.bhk = Math.round(val);
  }

  if (raw.sizeSqFt !== undefined && raw.sizeSqFt !== null && raw.sizeSqFt !== '') {
    const val = Number(raw.sizeSqFt);
    if (!Number.isFinite(val) || val < 100 || val > 25000) {
      return { error: 'Area size (sizeSqFt) must be between 100 and 25,000 sq.ft.' };
    }
    input.sizeSqFt = val;
  }

  if (raw.bathrooms !== undefined && raw.bathrooms !== null && raw.bathrooms !== '') {
    const val = Number(raw.bathrooms);
    if (!Number.isFinite(val) || val < 1 || val > 15) {
      return { error: 'Bathrooms must be a finite number between 1 and 15.' };
    }
    input.bathrooms = Math.round(val);
  }

  if (raw.floor !== undefined && raw.floor !== null && raw.floor !== '') {
    if (typeof raw.floor === 'number') {
      if (!Number.isFinite(raw.floor) || raw.floor < -2 || raw.floor > 80) {
        return { error: 'Floor number must be between -2 and 80.' };
      }
      input.floor = raw.floor;
    } else if (typeof raw.floor === 'string') {
      if (raw.floor.length > 60) {
        return { error: 'Floor description exceeds 60 characters.' };
      }
      input.floor = raw.floor.trim();
    } else {
      return { error: 'Floor must be a number or string description.' };
    }
  }

  if (raw.totalFloors !== undefined && raw.totalFloors !== null && raw.totalFloors !== '') {
    const val = Number(raw.totalFloors);
    if (!Number.isFinite(val) || val < 1 || val > 80) {
      return { error: 'Total floors must be between 1 and 80.' };
    }
    input.totalFloors = Math.round(val);
  }

  if (raw.areaType !== undefined && raw.areaType !== null && raw.areaType !== '') {
    if (typeof raw.areaType !== 'string' || raw.areaType.length > 40) {
      return { error: 'Invalid areaType string.' };
    }
    input.areaType = raw.areaType.trim();
  }

  if (
    raw.furnishingStatus !== undefined &&
    raw.furnishingStatus !== null &&
    raw.furnishingStatus !== ''
  ) {
    if (typeof raw.furnishingStatus !== 'string' || raw.furnishingStatus.length > 40) {
      return { error: 'Invalid furnishingStatus string.' };
    }
    input.furnishingStatus = raw.furnishingStatus.trim();
  }

  if (raw.locality !== undefined && raw.locality !== null && raw.locality !== '') {
    if (typeof raw.locality !== 'string' || raw.locality.length > 120) {
      return { error: 'Locality must be a string up to 120 characters.' };
    }
    input.locality = raw.locality.trim();
  }

  if (
    raw.tenantPreferred !== undefined &&
    raw.tenantPreferred !== null &&
    raw.tenantPreferred !== ''
  ) {
    if (typeof raw.tenantPreferred !== 'string' || raw.tenantPreferred.length > 40) {
      return { error: 'Invalid tenantPreferred string.' };
    }
    input.tenantPreferred = raw.tenantPreferred.trim();
  }

  if (raw.pointOfContact !== undefined && raw.pointOfContact !== null && raw.pointOfContact !== '') {
    if (typeof raw.pointOfContact !== 'string' || raw.pointOfContact.length > 40) {
      return { error: 'Invalid pointOfContact string.' };
    }
    input.pointOfContact = raw.pointOfContact.trim();
  }

  if (raw.actualRent !== undefined && raw.actualRent !== null && raw.actualRent !== '') {
    const val = Number(raw.actualRent);
    if (!Number.isFinite(val) || val < 500 || val > 1_000_000) {
      return { error: 'actualRent must be a finite number between ₹500 and ₹10,00,000.' };
    }
    input.actualRent = val;
  }

  if (raw.category !== undefined && raw.category !== null && raw.category !== '') {
    if (typeof raw.category !== 'string' || !ALLOWED_CATEGORIES.has(raw.category)) {
      return { error: 'category must be Student PG, Residential, or Commercial.' };
    }
    input.category = raw.category;
  }

  return { input };
}

export function predictRentWithLoadedModel(
  input: RentPredictionInput,
  currentMarketBenchmarks?: CurrentMarketBenchmarkRecord[] | null
): RentPredictionResult {
  const artifact = getTrainedRentModelArtifact();
  const benchmarks =
    currentMarketBenchmarks !== undefined
      ? currentMarketBenchmarks
      : getLatestCurrentMarketBenchmarksSync();
  return predictRentFromArtifact(artifact, input, benchmarks);
}

export function predictRentForProperty(property: Property): RentPredictionResult {
  const hist = property.specs?.historicalDataset;
  const extractedBhk = extractPropertyBhk(property);
  const sizeSqFt = Number.isFinite(property.specs?.areaSqFt) && property.specs.areaSqFt > 0
    ? property.specs.areaSqFt
    : undefined;

  const estimatedBathrooms =
    hist?.bathrooms ||
    (extractedBhk !== null ? Math.max(1, Math.min(extractedBhk, extractedBhk >= 3 ? 3 : extractedBhk)) : undefined);

  return predictRentWithLoadedModel({
    bhk: extractedBhk ?? 1,
    sizeSqFt,
    bathrooms: estimatedBathrooms,
    floor: hist?.floor,
    areaType: hist?.areaType || 'Super Area',
    furnishingStatus: hist?.furnishingStatus || property.specs?.furnishing,
    locality: property.locality,
    tenantPreferred: hist?.tenantPreferred,
    pointOfContact: hist?.pointOfContact,
    actualRent: Number.isFinite(property.rent) && property.rent > 0 ? property.rent : undefined,
    category: property.category,
  });
}
