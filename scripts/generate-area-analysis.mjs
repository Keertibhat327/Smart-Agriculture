import { rankCrops, recommendationSummary } from "../shared/cropSuitability.mjs";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const dataDir = path.join(root, "public", "data");
const CLIMATE_YEAR = new Date().getUTCFullYear() - 1;
const START_DATE = process.env.AGRI_DATA_START ?? `${CLIMATE_YEAR}-01-01`;
const END_DATE = process.env.AGRI_DATA_END ?? `${CLIMATE_YEAR}-12-31`;

async function main() {
  await mkdir(dataDir, { recursive: true });
  const regions = JSON.parse(await readFile(path.join(dataDir, "risk-scores.json"), "utf8"));
  if (process.argv.includes("--rerank")) {
    const file = path.join(dataDir, "area-analysis.json");
    const saved = JSON.parse(await readFile(file, "utf8"));
    for (const analysis of saved) {
      const region = regions.find(item => item.id === analysis.areaId);
      if (!region) continue;
      analysis.cropSuitability = rankCrops(analysis.climate, analysis.soil, region);
      analysis.recommendationSummary = recommendationSummary(analysis.cropSuitability);
    }
    await writeFile(file, `${JSON.stringify(saved, null, 2)}\n`);
    console.log(`Re-ranked ${saved.length} saved areas without refetching observations.`);
    return;
  }

  const analyses = [];
  for (const region of regions) {
    const [lat, lon] = region.centroid;
    console.log(`Preparing ${region.name} (${lat}, ${lon})`);

    const [climateResult, soilResult] = await Promise.allSettled([
      fetchClimate(lat, lon),
      fetchSoil(lat, lon),
    ]);

    const climate = climateResult.status === "fulfilled" ? climateResult.value : null;
    const soil = soilResult.status === "fulfilled" ? soilResult.value : null;
    const complete = climate !== null && soil !== null;

    analyses.push({
      areaId: region.id,
      generatedAt: new Date().toISOString(),
      dataMode: complete ? "real-api" : "partial-real",
      sources: [
        climateResult.status === "fulfilled"
          ? `Open-Meteo Historical Weather API reanalysis (${START_DATE} to ${END_DATE})`
          : `Open-Meteo historical weather unavailable: ${climateResult.reason instanceof Error ? climateResult.reason.message : "request failed"}`,
        soilResult.status === "fulfilled"
          ? "ISRIC SoilGrids v2.0 point query"
          : `ISRIC SoilGrids unavailable: ${soilResult.reason instanceof Error ? soilResult.reason.message : "request failed"}`,
        "Crop suitability rules adapted from FAO ECOCROP-style climate/soil constraints",
      ],
      climate,
      soil,
      cropSuitability: complete ? rankCrops(climate, soil, region) : [],
      surroundings: { bufferKm: 5, notes: ["Prepared from public point datasets at the saved area centroid.", "No estimated climate or soil values are substituted when a data provider fails."] },
      recommendationSummary: complete ? recommendationSummary(rankCrops(climate, soil, region)) : "Incomplete public observations; crop screening is withheld.",
    });
  }

  await writeFile(
    path.join(dataDir, "area-analysis.json"),
    `${JSON.stringify(analyses, null, 2)}\n`,
    "utf8",
  );
}

async function fetchClimate(lat, lon) {
  const params = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lon),
    start_date: START_DATE,
    end_date: END_DATE,
    daily: "temperature_2m_mean,temperature_2m_max,temperature_2m_min,precipitation_sum,relative_humidity_2m_mean,wind_speed_10m_mean",
    timezone: "auto",
    wind_speed_unit: "ms",
  });
  const response = await fetch(`https://archive-api.open-meteo.com/v1/archive?${params}`);
  if (!response.ok) throw new Error(`Open-Meteo historical weather ${response.status}`);

  const json = await response.json();
  const data = json.daily;
  if (!data?.time || data.time.length < 330) throw new Error("Historical weather coverage is incomplete");
  const values = key => (data[key] ?? []).filter(value => value != null).map(Number).filter(validNumber);
  const rainfall = values("precipitation_sum");
  const temp = values("temperature_2m_mean");
  const tempMax = values("temperature_2m_max");
  const tempMin = values("temperature_2m_min");
  const humidity = values("relative_humidity_2m_mean");
  const wind = values("wind_speed_10m_mean");
  const monsoonRain = data.time.reduce((sum, date, index) => {
    const month = Number(date.slice(5, 7));
    const value = Number(data.precipitation_sum[index]);
    return month >= 6 && month <= 9 && validNumber(value) ? sum + value : sum;
  }, 0);
  if ([temp.length, tempMax.length, tempMin.length, rainfall.length, humidity.length, wind.length].some(count => count < 330)) {
    throw new Error("One or more historical climate variables have insufficient coverage");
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

async function fetchSoil(lat, lon) {
  const params = new URLSearchParams({
    lon: String(lon),
    lat: String(lat),
    depth: "0-5cm",
    value: "mean",
  });
  for (const property of ["phh2o", "soc", "nitrogen", "clay", "sand", "silt", "cec"]) {
    params.append("property", property);
  }

  const response = await fetch(`https://rest.isric.org/soilgrids/v2.0/properties/query?${params}`);
  if (!response.ok) throw new Error(`SoilGrids ${response.status}`);

  const json = await response.json();
  const layers = json.properties.layers;
  const raw = Object.fromEntries(layers.map((layer) => [layer.name, layer.depths[0].values.mean]));
  const soil = {
    ph: round(raw.phh2o / 10, 1),
    organicCarbonGkg: round(raw.soc / 10, 1),
    nitrogenGkg: round(raw.nitrogen / 100, 2),
    cecCmolKg: round(raw.cec / 10, 1),
    clayPct: round(raw.clay / 10, 1),
    sandPct: round(raw.sand / 10, 1),
    siltPct: round(raw.silt / 10, 1),
  };
  return {
    ...soil,
    texture: classifyTexture(soil.sandPct, soil.clayPct),
    fertility: classifyFertility(soil.organicCarbonGkg, soil.nitrogenGkg, soil.cecCmolKg),
    drainage: classifyDrainage(soil.sandPct, soil.clayPct),
  };
}

function buildSurroundings(region, climate, soil) {
  const notes = [
    `A 5 km planning buffer is represented by the polygon centroid and surrounding taluk context.`,
    `Annual rainfall signal is ${climate.annualRainfallMm} mm with ${climate.heatStressDays} heat-stress days.`,
    `Surface soil is classified as ${soil.texture} with ${soil.fertility.toLowerCase()} fertility.`,
  ];
  if (region.hazards.flood >= 65) notes.push("Surrounding low-lying and drainage-adjacent parcels should be inspected before monsoon sowing.");
  if (region.hazards.drought >= 65) notes.push("Nearby rainfed parcels need contingency crops and soil-moisture conservation.");
  return { bufferKm: 5, notes };
}

function estimateClimate(region) {
  const latFactor = (region.centroid[0] - 12.6) * 40;
  const dry = region.hazards.drought;
  const heat = region.hazards.heat;
  const flood = region.hazards.flood;
  return {
    annualRainfallMm: round(900 + flood * 2 - dry * 2 + latFactor, 1),
    monsoonRainfallMm: round(610 + flood * 1.5 - dry, 1),
    avgTempC: round(23.5 + heat * 0.035, 1),
    maxTempC: round(31 + heat * 0.09, 1),
    minTempC: round(16 + heat * 0.025, 1),
    heatStressDays: Math.round(Math.max(5, heat * 0.55)),
    drySpellDays: Math.round(110 + dry * 0.8),
    avgHumidityPct: round(58 + flood * 0.18 - dry * 0.08, 1),
    avgWindMs: 2.2,
  };
}

function estimateSoil(region) {
  const dry = region.hazards.drought;
  const flood = region.hazards.flood;
  const sand = clamp(42 + dry * 0.25 - flood * 0.08, 30, 65);
  const clay = clamp(25 + flood * 0.18 - dry * 0.1, 18, 42);
  const silt = clamp(100 - sand - clay, 12, 38);
  const organicCarbonGkg = round(clamp(8 - dry * 0.035 + flood * 0.018, 4.2, 10.5), 1);
  const nitrogenGkg = round(clamp(0.65 - dry * 0.003 + flood * 0.001, 0.35, 0.85), 2);
  const cecCmolKg = round(clamp(12 + clay * 0.18, 9, 20), 1);
  const ph = round(clamp(6.4 + (dry - 55) * 0.004, 5.9, 7.3), 1);
  return {
    ph,
    organicCarbonGkg,
    nitrogenGkg,
    cecCmolKg,
    clayPct: round(clay, 1),
    sandPct: round(sand, 1),
    siltPct: round(silt, 1),
    texture: classifyTexture(sand, clay),
    fertility: classifyFertility(organicCarbonGkg, nitrogenGkg, cecCmolKg),
    drainage: classifyDrainage(sand, clay),
  };
}

function classifyTexture(sand, clay) {
  if (sand >= 55 && clay < 25) return "sandy loam";
  if (clay >= 35) return "clay loam";
  return "loam";
}

function classifyFertility(organicCarbon, nitrogen, cec) {
  const score = organicCarbon * 4 + nitrogen * 35 + cec * 1.5;
  if (score >= 58) return "High";
  if (score >= 42) return "Medium";
  return "Low";
}

function classifyDrainage(sand, clay) {
  if (clay >= 38) return "Poor";
  if (sand >= 48) return "Good";
  return "Moderate";
}

function sum(values) {
  return values.reduce((total, value) => total + value, 0);
}

function mean(values) {
  return values.length ? sum(values) / values.length : 0;
}

function max(values) {
  return values.length ? Math.max(...values) : 0;
}

function min(values) {
  return values.length ? Math.min(...values) : 0;
}

function validNumber(value) {
  return Number.isFinite(value) && value > -900;
}

function round(value, digits = 0) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function clamp(value, minValue, maxValue) {
  return Math.max(minValue, Math.min(maxValue, value));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
