import type { ClimateProfile, SoilProfile, RiskRegion, CropRecommendation } from "../src/types";
export function rankCrops(climate: ClimateProfile, soil: SoilProfile, region: RiskRegion): CropRecommendation[];
export function recommendationSummary(crops: CropRecommendation[]): string;
