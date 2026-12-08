import type { AreaAnalysis, ClimateProfile, RiskRegion, SoilProfile } from "./types";
import { rankCrops, recommendationSummary } from "../shared/cropSuitability.mjs";

export const CLIMATE_YEAR = new Date().getUTCFullYear() - 1;
const START_DATE = `${CLIMATE_YEAR}-01-01`;
const END_DATE = `${CLIMATE_YEAR}-12-31`;

export type PointResult = { status: "complete"; region: RiskRegion; analysis: AreaAnalysis }
  | { status: "partial"; climate?: ClimateProfile; soil?: SoilProfile; currentWeather?: CurrentWeather; issues: string[] };

export interface CurrentWeather { temperatureC: number; apparentTemperatureC: number; relativeHumidityPct: number; precipitationMm: number; windKmh: number; observedAt: string; }

export async function analyzePoint(lat: number, lon: number, label = "Clicked map location", signal?: AbortSignal): Promise<PointResult> {
  const [climateResult, soilResult, weatherResult] = await Promise.allSettled([fetchClimate(lat, lon, signal), fetchSoil(lat, lon, signal), fetchCurrentWeather(lat, lon, signal)]);
  if (signal?.aborted) throw new DOMException("Selection cancelled", "AbortError");
  if (climateResult.status === "rejected" || soilResult.status === "rejected") {
    return {
      status: "partial",
      climate: climateResult.status === "fulfilled" ? climateResult.value : undefined,
      soil: soilResult.status === "fulfilled" ? soilResult.value : undefined,
      currentWeather: weatherResult.status === "fulfilled" ? weatherResult.value : undefined,
      issues: [climateResult, soilResult, weatherResult].flatMap((result, index) => result.status === "rejected"
        ? [`${["Climate", "Soil", "Current weather"][index]}: ${result.reason instanceof Error && result.reason.name === "TimeoutError"
          ? index === 1 ? "SoilGrids is temporarily unavailable; its public API has been paused by the provider. No soil values are being substituted. Retry later or use a soil test."
            : `${["Open-Meteo Historical Weather", "SoilGrids", "Open-Meteo Current Weather"][index]} did not respond in time. Retry this location.`
          : result.reason instanceof Error ? result.reason.message : "Data service unavailable"}`] : []),
    };
  }
  const climate = climateResult.value;
  const soil = soilResult.value;
  const currentWeather = weatherResult.status === "fulfilled" ? weatherResult.value : undefined;
  const hazards = hazardsFromProfiles(climate, soil);
  const region: RiskRegion = {
    id: `custom-${lat.toFixed(4)}-${lon.toFixed(4)}`,
    name: label,
    taluk: "Custom location",
    centroid: [lat, lon],
    dominantCrops: [],
    hazards,
    exposure: 60,
    vulnerability: vulnerabilityFromProfiles(climate, soil),
    shapFactors: [
      { feature: "Rainfall intensity", contribution: Math.round(hazards.flood * 0.28), direction: "increases" },
      { feature: "Heat stress days", contribution: Math.round(hazards.heat * 0.25), direction: "increases" },
      { feature: "Soil drainage", contribution: soil.drainage === "Good" ? 8 : 16, direction: soil.drainage === "Good" ? "reduces" : "increases" },
      { feature: "Dry spell pressure", contribution: Math.round(hazards.drought * 0.22), direction: "increases" },
    ],
    advice: "Generated from live public climate and soil APIs for the clicked point.",
    decisionSupport: buildDecisionSupport(hazards),
    notes: "Live point analysis from public APIs. Boundary-level exposure should be replaced with official district/ward data for production.",
  };

  const cropSuitability = rankCrops(climate, soil, region);
  const analysis: AreaAnalysis = {
    areaId: region.id,
    generatedAt: new Date().toISOString(),
    dataMode: "real-api",
    sources: [
      `Open-Meteo Historical Weather API reanalysis (${START_DATE} to ${END_DATE})`,
      "ISRIC SoilGrids v2.0 point query",
      "Client-side crop suitability rules adapted from FAO ECOCROP-style constraints",
    ],
    climate,
    soil,
    currentWeather,
    cropSuitability,
    surroundings: {
      bufferKm: 5,
      notes: [
        `Point analysis centered at ${lat.toFixed(4)}, ${lon.toFixed(4)}.`,
        `Annual rainfall signal is ${climate.annualRainfallMm} mm with ${climate.heatStressDays} heat-stress days.`,
        `Surface soil is ${soil.texture} with ${soil.fertility.toLowerCase()} fertility and ${soil.drainage.toLowerCase()} drainage.`,
      ],
    },
    recommendationSummary: recommendationSummary(cropSuitability),
  };

  return { status: "complete", region, analysis };
}

export async function fetchCurrentWeather(lat: number, lon: number, signal?: AbortSignal): Promise<CurrentWeather> {
  const params = new URLSearchParams({ latitude: String(lat), longitude: String(lon), current: "temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,wind_speed_10m", timezone: "auto" });
  const response = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`, { signal: AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(12000)]) });
  if (!response.ok) throw new Error(`Open-Meteo request failed (${response.status}).`);
  const { current } = await response.json();
  if (!current || !Number.isFinite(Number(current.temperature_2m))) throw new Error("Current weather is unavailable for this point.");
  return { temperatureC: Number(current.temperature_2m), apparentTemperatureC: Number(current.apparent_temperature), relativeHumidityPct: Number(current.relative_humidity_2m), precipitationMm: Number(current.precipitation), windKmh: Number(current.wind_speed_10m), observedAt: String(current.time) };
}

async function fetchClimate(lat: number, lon: number, signal?: AbortSignal): Promise<ClimateProfile> {
  const params = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lon),
    start_date: START_DATE,
    end_date: END_DATE,
    daily: "temperature_2m_mean,temperature_2m_max,temperature_2m_min,precipitation_sum,relative_humidity_2m_mean,wind_speed_10m_mean",
    timezone: "auto",
    wind_speed_unit: "ms",
  });
  const response = await fetch(`https://archive-api.open-meteo.com/v1/archive?${params}`, { signal: AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(20000)]) });
  if (!response.ok) throw new Error(`Open-Meteo historical weather request failed (${response.status}).`);

  const json = await response.json();
  const data = json.daily;
  if (!data?.time || data.time.length < 330) throw new Error("A sufficiently complete year of historical climate data is unavailable for this location.");
  const values = (key: string) => (data[key] as Array<number | null> ?? []).filter(value => value != null).map(Number).filter(validNumber);
  const rainfall = values("precipitation_sum");
  const temp = values("temperature_2m_mean");
  const tempMax = values("temperature_2m_max");
  const tempMin = values("temperature_2m_min");
  const humidity = values("relative_humidity_2m_mean");
  const wind = values("wind_speed_10m_mean");
  const monsoonRain = (data.time as string[]).reduce((total, date, index) => {
    const month = Number(date.slice(5, 7));
    const value = Number((data.precipitation_sum as Array<number | null>)[index]);
    return month >= 6 && month <= 9 && validNumber(value) ? total + value : total;
  }, 0);
  if ([temp.length, tempMax.length, tempMin.length, rainfall.length, humidity.length, wind.length].some(count => count < 330)) {
    throw new Error("Historical weather coverage is incomplete for one or more climate measures at this location.");
  }

  return {
    annualRainfallMm: round(sum(rainfall), 1),
    monsoonRainfallMm: round(monsoonRain, 1),
    avgTempC: round(mean(temp), 1),
    maxTempC: round(max(tempMax), 1),
    minTempC: round(min(tempMin), 1),
    heatStressDays: tempMax.filter((value) => value >= 35).length,
    drySpellDays: rainfall.filter((value) => value < 1).length,
    avgHumidityPct: round(mean(humidity), 1),
    avgWindMs: round(mean(wind), 1),
  };
}

async function fetchSoil(lat: number, lon: number, signal?: AbortSignal): Promise<SoilProfile> {
  const params = new URLSearchParams({ lon: String(lon), lat: String(lat), depth: "0-5cm", value: "mean" });
  for (const property of ["phh2o", "soc", "nitrogen", "clay", "sand", "silt", "cec"]) {
    params.append("property", property);
  }
  const response = await fetch(`https://rest.isric.org/soilgrids/v2.0/properties/query?${params}`, { signal: AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(12000)]) });
  if (!response.ok) throw new Error(`SoilGrids request failed (${response.status}).`);

  const json = await response.json();
  const layers = json.properties.layers;
  const raw = Object.fromEntries(layers.map((layer: { name: string; depths: Array<{ values: { mean: number } }> }) => [layer.name, layer.depths[0].values.mean]));
  // Missing soil cells must not become zeros and produce misleading crop rankings.
  if (["phh2o", "soc", "nitrogen", "clay", "sand", "silt", "cec"].some(key => raw[key] == null || !validNumber(Number(raw[key])))) {
    throw new Error("Soil observations are unavailable for this location. Select a nearby agricultural area.");
  }
  const soil = {
    ph: round(Number(raw.phh2o) / 10, 1),
    organicCarbonGkg: round(Number(raw.soc) / 10, 1),
    nitrogenGkg: round(Number(raw.nitrogen) / 100, 2),
    cecCmolKg: round(Number(raw.cec) / 10, 1),
    clayPct: round(Number(raw.clay) / 10, 1),
    sandPct: round(Number(raw.sand) / 10, 1),
    siltPct: round(Number(raw.silt) / 10, 1),
  };

  return {
    ...soil,
    texture: classifyTexture(soil.sandPct, soil.clayPct),
    fertility: classifyFertility(soil.organicCarbonGkg, soil.nitrogenGkg, soil.cecCmolKg),
    drainage: classifyDrainage(soil.sandPct, soil.clayPct),
  };
}

function hazardsFromProfiles(climate: ClimateProfile, soil: SoilProfile) {
  return {
    flood: clamp((climate.monsoonRainfallMm - 350) * 0.12 + (soil.drainage === "Poor" ? 35 : soil.drainage === "Moderate" ? 20 : 8), 10, 95),
    heat: clamp(climate.heatStressDays * 1.1 + Math.max(0, climate.maxTempC - 34) * 4, 10, 95),
    drought: clamp((climate.drySpellDays - 130) * 0.42 + Math.max(0, 850 - climate.annualRainfallMm) * 0.05, 10, 95),
  };
}

function vulnerabilityFromProfiles(climate: ClimateProfile, soil: SoilProfile) {
  const fertilityPenalty = soil.fertility === "Low" ? 18 : soil.fertility === "Medium" ? 9 : 0;
  return clamp(42 + fertilityPenalty + climate.heatStressDays * 0.18 + climate.drySpellDays * 0.05, 25, 90);
}

function buildDecisionSupport(hazards: { flood: number; heat: number; drought: number }) {
  return {
    cropPlanning: ["Use the crop ranking as a first screen, then confirm local seed availability and market demand.", "Prefer resilient crops when heat or drought scores are high."],
    irrigationPlanning: hazards.drought > 60 ? ["Prioritize drip irrigation or protective irrigation.", "Avoid high-water crops unless assured irrigation is available."] : ["Use soil-moisture-based irrigation scheduling.", "Avoid irrigation before expected rainfall."],
    sowingWindow: ["Align sowing with reliable rainfall onset.", "Avoid sowing just before high-intensity rainfall alerts."],
    floodPreparedness: hazards.flood > 60 ? ["Use raised beds in low-lying plots.", "Clear drainage paths before monsoon rainfall."] : ["Maintain basic drainage and field bunds.", "Monitor intense rainfall events."],
    heatStress: hazards.heat > 60 ? ["Use mulching and shade protection for nurseries.", "Avoid pesticide sprays during peak afternoon heat."] : ["Monitor heat stress during flowering and transplanting.", "Use morning/evening irrigation where needed."],
    riskMonitoring: ["Refresh data before each season.", "Use this result as screening support, not certified agronomic advice."],
  };
}

function classifyTexture(sand: number, clay: number) {
  if (sand >= 55 && clay < 25) return "sandy loam";
  if (clay >= 35) return "clay loam";
  return "loam";
}

function classifyFertility(organicCarbon: number, nitrogen: number, cec: number) {
  const score = organicCarbon * 4 + nitrogen * 35 + cec * 1.5;
  if (score >= 58) return "High";
  if (score >= 42) return "Medium";
  return "Low";
}

function classifyDrainage(sand: number, clay: number) {
  if (clay >= 38) return "Poor";
  if (sand >= 48) return "Good";
  return "Moderate";
}

function sum(values: number[]) {
  return values.reduce((total, value) => total + value, 0);
}

function mean(values: number[]) {
  return values.length ? sum(values) / values.length : 0;
}

function max(values: number[]) {
  return values.length ? Math.max(...values) : 0;
}

function min(values: number[]) {
  return values.length ? Math.min(...values) : 0;
}

function validNumber(value: number) {
  return Number.isFinite(value) && value > -900;
}

function round(value: number, digits = 0) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function clamp(value: number, minValue: number, maxValue: number) {
  return Math.max(minValue, Math.min(maxValue, value));
}
