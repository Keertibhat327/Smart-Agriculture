import type { AreaAnalysis, CropRecommendation, RiskClass } from "./types";

export interface DistrictCropEvidence {
  crop: string;
  elevationContext: string;
  source: string;
}

export interface DistrictCropCandidate {
  crop: string;
  associationScore: number;
  season: string;
  droughtTolerance: string;
  sourceLabelCount: number;
}

export interface DistrictCropRecord {
  state: string;
  district: string;
  adminType: string;
  districtCode: string;
  centroid: [number, number];
  knownMajorCrops: string[];
  verifiedCrops: DistrictCropEvidence[];
  predictions: DistrictCropCandidate[];
}

export interface DistrictCropModel {
  modelId: string;
  trainedAt: string;
  dataStatus: string;
  targetMeaning: string;
  trainingRows: number;
  testRows: number;
  heldOutStates: string[];
  metrics: { microF1: number; macroF1: number; precision: number; recall: number; hammingLoss: number; top3LabelRecall: number };
  limitations: string[];
  districts: DistrictCropRecord[];
}

export type DistrictCropModelMetrics = Pick<DistrictCropModel, "trainingRows" | "testRows"> & DistrictCropModel["metrics"];

export function findDistrictCropRecord(model: DistrictCropModel | undefined, district?: string | null, state?: string | null) {
  if (!model || !district) return undefined;
  const districtKey = normalize(district);
  const stateKey = normalize(state ?? "");
  const matches = model.districts.filter(record => normalize(record.district) === districtKey || normalize(record.district).replace(/^the /, "") === districtKey.replace(/^the /, ""));
  if (stateKey) return matches.find(record => normalize(record.state) === stateKey);
  return matches.length === 1 ? matches[0] : undefined;
}

/** Return district crop context near a point when reverse geocoding has no exact workbook row. */
export function findNearestDistrictCropRecord(model: DistrictCropModel | undefined, lat: number, lon: number, state?: string | null, maxDistanceKm = 125) {
  if (!model) return undefined;
  const stateKey = normalize(state ?? "");
  const candidates = model.districts.map(record => ({
    record,
    distanceKm: distanceKm(lat, lon, record.centroid[0], record.centroid[1]),
    sameState: Boolean(stateKey) && normalize(record.state) === stateKey,
  })).filter(item => item.distanceKm <= maxDistanceKm)
    .sort((a, b) => a.distanceKm - b.distanceKm || Number(b.sameState) - Number(a.sameState));
  const nearest = candidates[0];
  return nearest ? { record: nearest.record, distanceKm: Math.round(nearest.distanceKm) } : undefined;
}

function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number) {
  const rad = (value: number) => value * Math.PI / 180;
  const dLat = rad(lat2 - lat1);
  const dLon = rad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function applyDistrictCropModel(analysis: AreaAnalysis, record: DistrictCropRecord, model: DistrictCropModel) {
  analysis.cropSuitability = recommendationsFromDistrictRecord(record);
  analysis.cropRecommendationMode = "district-association-model";
  attachDistrictCropContext(analysis, record, model, "exact-district");
  analysis.sources.push("Offline Random Forest multi-label model trained on the supplied district/crop workbook; per-district output precomputed for static hosting.");
  if (record.verifiedCrops.length) analysis.sources.push("Verified crop evidence: official district and commodity-board sources linked below.");
  analysis.recommendationSummary = `District crop patterns for ${record.district} are shown as exploratory model associations; review verified regional crop notes and confirm field conditions.`;
  analysis.surroundings.notes.push("District-level crop patterns are not a farm-plot recommendation; elevation, aspect, soil test, water access and crop variety can change the result.");
}

/** Attach nearest district associations without replacing the selected point's climate/soil screen. */
export function attachDistrictCropContext(analysis: AreaAnalysis, record: DistrictCropRecord, model: DistrictCropModel, matchType: "exact-district" | "nearest-district", distanceKm?: number) {
  analysis.districtCropEvidence = {
    state: record.state,
    district: record.district,
    knownMajorCrops: record.knownMajorCrops,
    verifiedCrops: record.verifiedCrops,
    predictions: record.predictions,
    matchType,
    ...(distanceKm == null ? {} : { distanceKm }),
    modelEvaluation: { trainingRows: model.trainingRows, testRows: model.testRows, microF1: model.metrics.microF1, macroF1: model.metrics.macroF1, top3LabelRecall: model.metrics.top3LabelRecall },
    note: "The model estimates which crops are associated with districts in the supplied dataset. This is not field-level suitability, yield, or profit prediction.",
  };
  analysis.sources.push(`Regional crop association context from ${record.district}, ${record.state}${distanceKm == null ? "" : ` (${distanceKm} km away)`}; not a field suitability result.`);
}

export function recommendationsFromDistrictRecord(record: DistrictCropRecord): CropRecommendation[] {
  return record.predictions.map(candidate => {
    const score = Math.round(candidate.associationScore * 100);
    return {
      crop: candidate.crop,
      score,
      fit: classFromScore(score),
      season: candidate.season,
      waterNeed: "Unknown",
      expectedEfficiency: "District crop-association score from an exploratory learned model; not a yield estimate.",
      reasons: [`Model score ${score}/100 from district climate, terrain and soil descriptors.`, `${candidate.sourceLabelCount} district labels for this crop are present in training data.`],
      warnings: ["Workbook labels have no documented source or observation year; verify locally before using this crop choice."],
    };
  });
}

export function cropModelDisclosure(analysis?: AreaAnalysis) {
  return analysis?.cropRecommendationMode === "district-association-model"
    ? "Exploratory AI association score · not crop suitability or expected yield"
    : "Rule-based climate/soil screen · not a yield prediction";
}

function classFromScore(score: number): RiskClass {
  if (score >= 75) return "Very High";
  if (score >= 55) return "High";
  if (score >= 35) return "Moderate";
  return "Low";
}

function normalize(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/&/g, " and ").replace(/\b(j\s+and\s+k|j\s+k|jammu\s+kashmir)\b/g, "jammu and kashmir").replace(/\b(district|dist\.?|the)\b/g, " ").replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
}
