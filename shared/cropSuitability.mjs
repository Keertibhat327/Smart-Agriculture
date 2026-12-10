import requirementSet from "../public/data/crop-requirements.json" with { type: "json" };

const requirements = requirementSet.crops;

export function recommendationSummary(crops) {
  return crops.length
    ? `${crops[0].crop} ranks highest in the crop-requirement screen (${crops[0].score}/100; ${crops[0].coveragePct}% of listed factors available). This is a transparent environmental match, not a yield forecast.`
    : "No crop cleared the available requirement screen. Check local crop records, growing-season conditions, and missing soil or terrain inputs.";
}

/**
 * Compare observed area data with every crop row in the supplied workbook.
 * This is an explainable rules/requirements matcher; it is not a trained ML model.
 */
export function rankCrops(climate, soil, region) {
  const requiredInputs = [climate?.avgTempC, climate?.annualRainfallMm, soil?.ph];
  if (!requiredInputs.every(Number.isFinite) || climate.avgTempC < -10 || climate.annualRainfallMm < 0 || soil.ph <= 0) return [];

  return requirements.flatMap(crop => {
    const candidateSeasons = seasonsFor(crop.season);
    const ranked = candidateSeasons.map(season => rankCropForSeason(crop, season, climate, soil, region));
    const best = ranked.sort((a, b) => b.score - a.score)[0];
    return best && best.score >= 35 ? [best] : [];
  }).sort((a, b) => b.score - a.score).slice(0, 10);
}

function rankCropForSeason(crop, season, climate, soil, region) {
  const weather = season.key && climate.seasonal?.[season.key]
    ? climate.seasonal[season.key]
    : {
        avgTempC: climate.avgTempC,
        rainfallMm: climate.annualRainfallMm,
        avgHumidityPct: climate.avgHumidityPct,
        frostDays: climate.frostDays,
        heatStressDays: climate.heatStressDays,
      };
  const annualProxy = !(season.key && climate.seasonal?.[season.key]);
  const measures = [];
  const reasons = [];
  const warnings = [];

  addMeasure(measures, "temperature", 25, weather.avgTempC,
    crop.temperatureC.minimum, crop.temperatureC.optimum.min, crop.temperatureC.optimum.max, crop.temperatureC.maximum);
  addMeasure(measures, "rainfall", 22, weather.rainfallMm,
    crop.rainfallMm.minimum, crop.rainfallMm.optimum.min, crop.rainfallMm.optimum.max, crop.rainfallMm.maximum);
  addMeasure(measures, "soil pH", 14, soil.ph,
    crop.soilPh.min, crop.soilPh.min + (crop.soilPh.max - crop.soilPh.min) * 0.2,
    crop.soilPh.max - (crop.soilPh.max - crop.soilPh.min) * 0.2, crop.soilPh.max);

  if (Number.isFinite(weather.avgHumidityPct) && Number.isFinite(crop.humidityPct.min) && Number.isFinite(crop.humidityPct.max)) {
    addMeasure(measures, "humidity", 8, weather.avgHumidityPct,
      crop.humidityPct.min - 10, crop.humidityPct.min, crop.humidityPct.max, crop.humidityPct.max + 10);
  }

  const textureMatch = scoreTexture(crop.preferredSoilTexture, soil.texture);
  if (textureMatch.score != null) {
    measures.push({ name: "soil texture", weight: 10, score: textureMatch.score });
    reasons.push(textureMatch.reason);
    if (textureMatch.warning) warnings.push(textureMatch.warning);
  } else {
    warnings.push("The preferred soil type includes properties the available soil grid cannot check (such as soil depth or alluvial/black soil class).");
  }

  if (Number.isFinite(climate.elevationM)) {
    addMeasure(measures, "elevation", 10, climate.elevationM,
      crop.elevationM.min, crop.elevationM.min, crop.elevationM.max, crop.elevationM.max);
  } else {
    warnings.push("Elevation is unavailable, so the workbook's elevation range is not checked.");
  }

  if (crop.chillHours.max != null && Number.isFinite(climate.winterChillHours)) {
    addMeasure(measures, "winter chill hours", 14, climate.winterChillHours,
      Math.max(0, crop.chillHours.min - 300), crop.chillHours.min, crop.chillHours.max, crop.chillHours.max + 300);
  } else if (crop.chillHours.max != null) {
    warnings.push(`This crop has a chilling requirement (${crop.chillHours.min}–${crop.chillHours.max} hours), but chilling hours are unavailable.`);
  }

  if (Number.isFinite(weather.frostDays)) {
    const frostTolerance = lower(crop.frostTolerance);
    let frostScore = 100;
    if (weather.frostDays > 0 && (frostTolerance === "no" || frostTolerance === "very low")) frostScore = 35;
    else if (weather.frostDays > 10 && frostTolerance === "moderate") frostScore = 65;
    measures.push({ name: "frost response", weight: 5, score: frostScore });
  }

  if (annualProxy) warnings.push("Season-specific weather was unavailable; this comparison uses annual averages/totals as a coarse proxy.");
  if (Number.isFinite(weather.avgTempC)) reasons.push(`Temperature ${weather.avgTempC} °C compared with the workbook's ${crop.temperatureC.optimum.min}–${crop.temperatureC.optimum.max} °C optimum.`);
  if (Number.isFinite(weather.rainfallMm)) reasons.push(`Rainfall ${weather.rainfallMm} mm compared with the workbook's ${crop.rainfallMm.optimum.min}–${crop.rainfallMm.optimum.max} mm optimum.`);
  reasons.push(`Evaluated for ${season.label}.`);

  let score = weightedScore(measures);
  if (lower(crop.droughtTolerance) === "very low" && region?.hazards?.drought > 60) {
    score -= 12;
    warnings.push("High area water-stress risk conflicts with this crop's very low drought tolerance.");
  }
  if ((lower(crop.waterloggingTolerance) === "very low" || lower(crop.waterloggingTolerance) === "low") &&
      (soil.drainage === "Poor" || region?.hazards?.flood > 70)) {
    score -= 12;
    warnings.push("Poor drainage or high flood risk conflicts with this crop's low waterlogging tolerance.");
  }

  score = Math.max(0, Math.min(100, Math.round(score * 10) / 10));
  const coveragePct = Math.round(100 * measures.reduce((sum, item) => sum + item.weight, 0) / possibleWeight(crop, weather, soil, climate));
  return {
    crop: crop.crop,
    score,
    fit: score >= 75 ? "Very High" : score >= 55 ? "High" : score >= 35 ? "Moderate" : "Low",
    season: season.label,
    waterNeed: "Unknown",
    expectedEfficiency: "Crop-requirement match from the supplied workbook; not a yield prediction",
    reasons,
    warnings: [...new Set(warnings)],
    coveragePct: Math.min(100, coveragePct),
    matchType: "requirements-screen",
  };
}

function possibleWeight(crop, weather, soil, climate) {
  return 25 + 22 + 14 + 8 + 10 + 10 + (crop.chillHours.max == null ? 0 : 14) + (Number.isFinite(weather.frostDays) ? 5 : 0);
}

function addMeasure(measures, name, weight, value, hardMin, optimumMin, optimumMax, hardMax) {
  if (!Number.isFinite(value) || ![hardMin, optimumMin, optimumMax, hardMax].every(Number.isFinite)) return;
  measures.push({ name, weight, score: rangeScore(value, hardMin, optimumMin, optimumMax, hardMax) });
}

function rangeScore(value, hardMin, optimumMin, optimumMax, hardMax) {
  if (value < hardMin || value > hardMax) return 0;
  if (value >= optimumMin && value <= optimumMax) return 100;
  if (value < optimumMin) {
    const span = Math.max(optimumMin - hardMin, 0.001);
    return 60 + 40 * Math.max(0, (value - hardMin) / span);
  }
  const span = Math.max(hardMax - optimumMax, 0.001);
  return 100 - 40 * Math.max(0, (value - optimumMax) / span);
}

function weightedScore(measures) {
  const totalWeight = measures.reduce((sum, item) => sum + item.weight, 0);
  return totalWeight ? measures.reduce((sum, item) => sum + item.score * item.weight, 0) / totalWeight : 0;
}

function scoreTexture(requiredText = "", observedText = "") {
  const required = lower(requiredText);
  const observed = lower(observedText);
  const terms = ["sandy loam", "clay loam", "loam", "clay", "sandy"];
  const matches = terms.filter(term => required.includes(term));
  if (!matches.length || !observed) return { score: null, reason: "Soil texture match unavailable.", warning: null };
  const exact = matches.find(term => observed.includes(term));
  if (exact) {
    const extra = /deep|well.drained|well drained/.test(required);
    return { score: 100, reason: `Observed texture (${observedText}) is consistent with the workbook's ${exact} preference.`, warning: extra ? "Soil depth/drainage wording in the crop requirement is only partly checked by the mapped soil texture." : null };
  }
  if (matches.some(term => term === "loam") && observed.includes("loam")) {
    return { score: 70, reason: `Observed texture (${observedText}) is broadly loamy, but differs from the more specific workbook preference.`, warning: null };
  }
  return { score: 35, reason: `Observed texture (${observedText}) differs from the workbook's listed texture preference.`, warning: null };
}

function seasonsFor(label = "") {
  const normalized = lower(label);
  const choices = [];
  if (/kharif|monsoon/.test(normalized)) choices.push({ key: "kharif", label: "Kharif" });
  if (/rabi|winter/.test(normalized)) choices.push({ key: "rabi", label: "Rabi" });
  if (/summer|zaid/.test(normalized)) choices.push({ key: "summer", label: "Summer" });
  if (/perennial|annual|fruit|plantation/.test(normalized) || !choices.length) choices.push({ key: null, label: label || "Annual" });
  return choices;
}

function lower(value = "") {
  return String(value).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}
