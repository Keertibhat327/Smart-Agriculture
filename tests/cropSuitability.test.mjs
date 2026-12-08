import test from "node:test";
import assert from "node:assert/strict";
import { rankCrops, recommendationSummary } from "../shared/cropSuitability.mjs";

const soil = { ph: 6.5, sandPct: 55, clayPct: 20, texture: "sandy loam", drainage: "Good", fertility: "Medium" };
const climate = { avgTempC: 24, annualRainfallMm: 800, heatStressDays: 20 };
const region = { hazards: { flood: 30, heat: 30, drought: 30 } };

test("Himalayan cold conditions cannot return a warm-season crop", () => {
  const crops = rankCrops({ ...climate, avgTempC: 3, elevationM: 4200 }, soil, region);
  assert.deepEqual(crops, []);
  assert.match(recommendationSummary(crops), /No supported crop/);
});
test("High elevation blocks recommendations even if a coarse climate grid appears warm", () => {
  assert.deepEqual(rankCrops({ ...climate, elevationM: 4000 }, soil, region), []);
});
test("Cool conditions offer cool-season candidates rather than ragi", () => {
  const crops = rankCrops({ ...climate, avgTempC: 12 }, soil, region);
  assert.ok(crops.some(crop => crop.crop === "Barley"));
  assert.ok(!crops.some(crop => crop.crop === "Ragi"));
});
test("Warm agricultural climate offers diverse qualified candidates", () => {
  const crops = rankCrops(climate, soil, region);
  assert.ok(crops.length >= 6);
  assert.ok(crops.every(crop => crop.score >= 55 && crop.score <= 100));
});
test("Acceptable conditions still distinguish crop fits instead of saturating at 100", () => {
  const crops = rankCrops(climate, soil, region);
  assert.ok(new Set(crops.map(crop => crop.score)).size > 4);
  assert.ok(crops.filter(crop => crop.score === 100).length < 2);
  const changed = rankCrops({ ...climate, avgTempC: 29, annualRainfallMm: 650 }, soil, region);
  assert.notDeepEqual(changed.map(crop => [crop.crop, crop.score]), crops.map(crop => [crop.crop, crop.score]));
});
test("Fit declines within a crop's acceptable temperature range", () => {
  const center = rankCrops(climate, soil, region).find(crop => crop.crop === "Ragi");
  const edge = rankCrops({ ...climate, avgTempC: 30 }, soil, region).find(crop => crop.crop === "Ragi");
  assert.ok(center.score > edge.score);
});
test("Missing data and near-desert rainfall cannot force a top crop", () => {
  assert.deepEqual(rankCrops({ ...climate, avgTempC: NaN }, soil, region), []);
  assert.deepEqual(rankCrops({ ...climate, annualRainfallMm: 40 }, soil, region), []);
});
test("Rainfall fit changes smoothly in millimetres rather than collapsing after a few millimetres", () => {
  const crops = rankCrops({ ...climate, annualRainfallMm: 1120 }, soil, region);
  assert.ok(crops.find(crop => crop.crop === "Ragi")?.score >= 80);
});
