export type HazardKey = "flood" | "heat" | "drought";

export type RiskClass = "Low" | "Moderate" | "High" | "Very High";

export interface HazardScores {
  flood: number;
  heat: number;
  drought: number;
}

export interface ShapFactor {
  feature: string;
  contribution: number;
  direction: "increases" | "reduces";
}

export interface DecisionSupport {
  cropPlanning: string[];
  irrigationPlanning: string[];
  sowingWindow: string[];
  floodPreparedness: string[];
  heatStress: string[];
  riskMonitoring: string[];
}

export interface RiskRegion {
  id: string;
  name: string;
  taluk: string;
  centroid: [number, number];
  dominantCrops: string[];
  hazards: HazardScores;
  exposure: number;
  vulnerability: number;
  shapFactors: ShapFactor[];
  advice: string;
  decisionSupport: DecisionSupport;
  notes: string;
}

export interface ClimateProfile {
  elevationM?: number;
  annualRainfallMm: number;
  monsoonRainfallMm: number;
  avgTempC: number;
  maxTempC: number;
  minTempC: number;
  heatStressDays: number;
  drySpellDays: number;
  avgHumidityPct: number;
  avgWindMs: number;
  frostDays?: number;
  winterChillHours?: number;
  seasonal?: Partial<Record<"kharif" | "rabi" | "summer", SeasonalClimateProfile>>;
}

export interface SeasonalClimateProfile {
  rainfallMm: number;
  avgTempC: number;
  minTempC: number;
  maxTempC: number;
  avgHumidityPct: number;
  heatStressDays: number;
  drySpellDays: number;
  frostDays: number;
}

export interface SoilProfile {
  ph: number;
  organicCarbonGkg: number;
  nitrogenGkg: number;
  cecCmolKg: number;
  clayPct: number;
  sandPct: number;
  siltPct: number;
  texture: string;
  fertility: "Low" | "Medium" | "High";
  drainage: "Poor" | "Moderate" | "Good";
}

export interface CropRecommendation {
  crop: string;
  score: number;
  fit: RiskClass;
  season: string;
  waterNeed: "Low" | "Medium" | "High" | "Unknown";
  expectedEfficiency: string;
  reasons: string[];
  warnings: string[];
  coveragePct?: number;
  matchType?: "requirements-screen" | "district-association";
}

export interface AreaAnalysis {
  areaId: string;
  generatedAt: string;
  dataMode: "real-api" | "mixed-real-estimated" | "estimated-fallback" | "partial-real";
  sources: string[];
  climate: ClimateProfile | null;
  soil: SoilProfile | null;
  currentWeather?: { temperatureC: number; apparentTemperatureC: number; relativeHumidityPct: number; precipitationMm: number; windKmh: number; observedAt: string };
  cropSuitability: CropRecommendation[];
  cropRecommendationMode?: "rule-based-screen" | "district-association-model";
  districtCropEvidence?: {
    state: string;
    district: string;
    knownMajorCrops: string[];
    verifiedCrops: Array<{ crop: string; elevationContext: string; source: string }>;
    predictions: Array<{ crop: string; associationScore: number; season: string; droughtTolerance: string; sourceLabelCount: number }>;
    matchType?: "exact-district" | "nearest-district";
    distanceKm?: number;
    modelEvaluation?: { trainingRows: number; testRows: number; pairMicroF1: number; top3DistrictLabelRecall: number };
    note: string;
  };
  surroundings: {
    bufferKm: number;
    notes: string[];
  };
  recommendationSummary: string;
}

export interface GeoJsonFeatureCollection {
  type: "FeatureCollection";
  features: Array<{
    type: "Feature";
    properties: {
      id: string;
      name: string;
      taluk: string;
    };
    geometry: {
      type: "Polygon";
      coordinates: number[][][];
    };
  }>;
}

export interface RiskComputation {
  score: number;
  riskClass: RiskClass;
  hazardComposite: number;
  adjustedHazards: HazardScores;
}

export interface ScenarioState {
  rainfallDeltaPct: number;
  temperatureDeltaC: number;
}

export type HazardWeights = Record<HazardKey, number>;
export type HazardToggles = Record<HazardKey, boolean>;
