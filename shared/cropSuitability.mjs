import catalog from "../public/data/crop-catalog.json" with { type: "json" };

export function recommendationSummary(crops) {
  return crops.length
    ? `${crops[0].crop} is a candidate for growing-season assessment (${crops[0].score}/100 rule-based fit). Confirm season, irrigation and local agronomy before planting.`
    : "No supported crop recommendation for these conditions. Cold/high-altitude or incomplete data require growing-season and local agricultural evidence.";
}

export function rankCrops(climate, soil, region) {
  const values = [climate.avgTempC, climate.annualRainfallMm, soil.ph, soil.sandPct, soil.clayPct];
  if (!values.every(Number.isFinite) || climate.avgTempC < 8 || climate.annualRainfallMm < 100 || soil.ph <= 0 || (climate.elevationM ?? 0) >= 3500) return [];
  return catalog.filter(crop => climate.avgTempC >= crop.temp[0] - 3 && climate.avgTempC <= crop.temp[1] + 3 && soil.ph >= crop.ph[0] - .5 && soil.ph <= crop.ph[1] + .5)
    .map(crop => {
      // The range midpoint is a screening proxy, not a measured crop optimum.
      const temperature = band(climate.avgTempC, crop.temp);
      const rainfall = band(climate.annualRainfallMm, crop.rain);
      const ph = band(soil.ph, crop.ph);
      let penalty = 0;
      const warnings = ["Annual climate is a coarse screen; growing-season and field validation are required."];
      if (crop.waterNeed === "High" && region.hazards.drought > 60) { penalty += 20; warnings.unshift("Assured irrigation required; unsuitable as an unverified rainfed recommendation."); }
      if (soil.drainage === "Poor" && crop.crop !== "Rice") { penalty += 15; warnings.unshift("Poor drainage may prevent cultivation without field remediation."); }
      if (climate.heatStressDays > 45 && crop.temp[1] <= 30) { penalty += 10; warnings.unshift("Growing-season heat protection is required."); }
      const score = Math.max(0, Math.round((temperature * .35 + rainfall * .3 + ph * .2 + (crop.texture.includes(soil.texture) ? 100 : 60) * .15 - penalty) * 10) / 10);
      return { crop: crop.crop, score, fit: score >= 75 ? "Very High" : score >= 55 ? "High" : "Moderate", season: crop.season, waterNeed: crop.waterNeed,
        expectedEfficiency: "Preliminary environmental fit, not a yield prediction", reasons: [...crop.notes, `Temperature fit ${Math.round(temperature)}/100; rainfall fit ${Math.round(rainfall)}/100`], warnings };
    }).filter(crop => crop.score >= 55).sort((a, b) => b.score - a.score).slice(0, 10);
}

function band(value, [low, high]) {
  const width = Math.max(high - low, 1);
  const relativeDistance = Math.abs(value - (low + high) / 2) / (width / 2);
  // Fit varies inside acceptable ranges instead of giving every in-range value 100.
  return relativeDistance <= 1
    ? 100 - 25 * relativeDistance ** 2
    : Math.max(0, 75 - (relativeDistance - 1) * 50);
}
