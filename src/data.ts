import type { AreaAnalysis, GeoJsonFeatureCollection, RiskRegion } from "./types";
import { rankCrops, recommendationSummary } from "../shared/cropSuitability.mjs";
import type { DistrictCropModel } from "./districtCropModel";

export interface ClimateRiskData {
  regions: RiskRegion[];
  geojson: GeoJsonFeatureCollection;
  areaAnalysis: Record<string, AreaAnalysis>;
}

let districtCropModelPromise: Promise<DistrictCropModel> | undefined;

export function loadDistrictCropModel() {
  districtCropModelPromise ??= fetch("./data/india-district-crop-model.json").then(async response => {
    if (!response.ok) throw new Error("District crop model data could not be loaded.");
    return await response.json() as DistrictCropModel;
  });
  return districtCropModelPromise;
}

export async function loadClimateRiskData(): Promise<ClimateRiskData> {
  const [regionsResponse, geojsonResponse, areaAnalysisResponse] = await Promise.all([
    fetch("./data/risk-scores.json"),
    fetch("./data/bengaluru-regions.geojson"),
    fetch("./data/area-analysis.json"),
  ]);

  if (!regionsResponse.ok || !geojsonResponse.ok || !areaAnalysisResponse.ok) {
    throw new Error("Unable to load climate-risk data from /public/data.");
  }

  const areaAnalysis = (await areaAnalysisResponse.json()) as AreaAnalysis[];
  const regions = (await regionsResponse.json()) as RiskRegion[];
  for (const analysis of areaAnalysis) {
    const region = regions.find(item => item.id === analysis.areaId);
    if (!region) continue;
    analysis.cropSuitability = analysis.climate && analysis.soil ? rankCrops(analysis.climate, analysis.soil, region) : [];
    analysis.recommendationSummary = recommendationSummary(analysis.cropSuitability);
  }

  return {
    regions,
    geojson: (await geojsonResponse.json()) as GeoJsonFeatureCollection,
    areaAnalysis: Object.fromEntries(areaAnalysis.map((analysis) => [analysis.areaId, analysis])),
  };
}
