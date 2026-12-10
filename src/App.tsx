import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  Download,
  Gauge,
  Leaf,
  Loader2,
  MapPinned,
  MessageCircle,
  SlidersHorizontal,
  Moon, Sun, Sprout, LayoutDashboard, BarChart3, Globe, Search, RotateCcw,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { loadClimateRiskData, loadDistrictCropModel } from "./data";
import { analyzePoint, fetchCurrentWeather, type PointResult } from "./cropModel";
import { rankCrops } from "../shared/cropSuitability.mjs";
import { computeRisk, downloadBlob, riskColor } from "./risk";
import type {
  ClimateRiskData,
} from "./data";
import type { AreaAnalysis, HazardKey, HazardToggles, HazardWeights, RiskRegion, ScenarioState } from "./types";
import DetailsPanel from "./components/DetailsPanel";
import DecisionTabs from "./components/DecisionTabs";
import SdgPanel from "./components/SdgPanel";
import CropFocus from "./components/CropFocus";
import PointConditions from "./components/PointConditions";
import CropLearningLibrary from "./components/CropLearningLibrary";
import AgricultureAssistant from "./components/AgricultureAssistant";
import type { AgricultureChatContext } from "./components/AgricultureAssistant";
import { resolvePlaceName, type PlaceName } from "./placeNames";
import { applyDistrictCropModel, attachDistrictCropContext, findDistrictCropRecord, findNearestDistrictCropRecord, type DistrictCropModel, type DistrictCropModelMetrics, type DistrictCropRecord } from "./districtCropModel";

const RiskMap = lazy(() => import("./components/RiskMap"));
const PilotModelPanel = lazy(() => import("./components/PilotModelPanel"));

const initialWeights: HazardWeights = {
  flood: 0.34,
  heat: 0.33,
  drought: 0.33,
};

const initialToggles: HazardToggles = {
  flood: true,
  heat: true,
  drought: true,
};

const hazardLabels: Record<HazardKey, string> = {
  flood: "Flood",
  heat: "Heat stress",
  drought: "Drought / water stress",
};

export default function App() {
  const [theme, setTheme] = useState(() => localStorage.getItem("agri-theme") === "light" ? "light" : "dark");
  const [search, setSearch] = useState("");
  const [activeFeature, setActiveFeature] = useState<"crop-library" | "assistant" | null>(null);
  const [placeResults, setPlaceResults] = useState<Array<{ name: string; detail: string; lat: number; lon: number }>>([]);
  const [placeSearchLoading, setPlaceSearchLoading] = useState(false);
  const [placeSearchError, setPlaceSearchError] = useState("");
  const [focusedCrop, setFocusedCrop] = useState<string | null>(null);
  const [cropOpen, setCropOpen] = useState(true);
  const [pointLocation, setPointLocation] = useState<[number, number] | null>(null);
  const requestId = useRef(0);
  const placeRequest = useRef<AbortController | null>(null);
  const [pointPlace, setPointPlace] = useState<PlaceName | null>(null);
  const [selectedDistrictCropRecord, setSelectedDistrictCropRecord] = useState<DistrictCropRecord | undefined>();
  const [selectedDistrictCropMetrics, setSelectedDistrictCropMetrics] = useState<DistrictCropModelMetrics | undefined>();
  const [districtContextDistance, setDistrictContextDistance] = useState<number | undefined>();
  const [scenarioEnabled, setScenarioEnabled] = useState(true);
  useEffect(() => { document.documentElement.dataset.theme = theme; localStorage.setItem("agri-theme", theme); }, [theme]);
  const [data, setData] = useState<ClimateRiskData | null>(null);
  const [loadError, setLoadError] = useState("");
  const [selectedId, setSelectedId] = useState("hos-03");
  const [weights, setWeights] = useState(initialWeights);
  const [toggles, setToggles] = useState(initialToggles);
  const [customRegion, setCustomRegion] = useState<RiskRegion | null>(null);
  const [customAnalysis, setCustomAnalysis] = useState<AreaAnalysis | null>(null);
  const [pointLoading, setPointLoading] = useState(false);
  const [pointError, setPointError] = useState("");
  const [partialPoint, setPartialPoint] = useState<Extract<PointResult, { status: "partial" }> | null>(null);
  const [scenario, setScenario] = useState<ScenarioState>({
    rainfallDeltaPct: 0,
    temperatureDeltaC: 0,
  });

  useEffect(() => {
    const query = search.trim();
    setPlaceResults([]);
    setPlaceSearchError("");
    if (query.length < 3) { setPlaceSearchLoading(false); return; }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setPlaceSearchLoading(true);
      try {
        let results: Array<{ name: string; detail: string; lat: number; lon: number }> = [];
        try {
          const params = new URLSearchParams({ q: query, countrycode: "in", limit: "6", lang: "en" });
          const response = await fetch(`https://photon.komoot.io/api/?${params}`, {
            signal: AbortSignal.any([controller.signal, AbortSignal.timeout(4500)]),
          });
          if (!response.ok) throw new Error("Photon place search failed.");
          const json = await response.json();
          results = (json.features ?? []).flatMap((feature: any) => {
            const [lon, lat] = feature.geometry?.coordinates ?? [];
            if (!Number.isFinite(lat) || !Number.isFinite(lon)) return [];
            const p = feature.properties ?? {};
            const name = p.name ?? p.district ?? p.city ?? p.county;
            return name ? [{ name, detail: [p.district, p.state, p.country].filter(Boolean).filter((v: string, i: number, a: string[]) => a.indexOf(v) === i).join(", "), lat, lon }] : [];
          });
          if (!results.length) throw new Error("No Photon matches.");
        } catch (error) {
          if (controller.signal.aborted) return;
          // Photon can be slow or temporarily unavailable; retry this search through
          // Open-Meteo's independent GeoNames-backed geocoder instead of showing a raw timeout.
          const params = new URLSearchParams({ name: query, countryCode: "IN", count: "6", language: "en" });
          const response = await fetch(`https://geocoding-api.open-meteo.com/v1/search?${params}`, {
            signal: AbortSignal.any([controller.signal, AbortSignal.timeout(6000)]),
          });
          if (!response.ok) throw error;
          const json = await response.json();
          results = (json.results ?? []).flatMap((place: any) => {
            if (!Number.isFinite(place.latitude) || !Number.isFinite(place.longitude)) return [];
            return [{
              name: place.name,
              detail: [place.admin2, place.admin1, place.country].filter(Boolean).join(", "),
              lat: place.latitude,
              lon: place.longitude,
            }];
          });
        }
        if (!controller.signal.aborted) setPlaceResults(results);
        if (!results.length && !controller.signal.aborted) {
          setPlaceSearchError("No matching Indian place found. Try a district, town, or a different spelling.");
        }
      } catch (error) {
        if (!controller.signal.aborted) setPlaceSearchError("Place search is temporarily unavailable. Please try again in a moment.");
      } finally { if (!controller.signal.aborted) setPlaceSearchLoading(false); }
    }, 350);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [search]);

  useEffect(() => {
    loadClimateRiskData()
      .then((loaded) => {
        setData(loaded);
        setSelectedId(loaded.regions[0]?.id ?? "hos-03");
      })
      .catch((error: Error) => setLoadError(error.message));
  }, []);

  const computations = useMemo(() => {
    if (!data) return {};
    const allRegions = customRegion ? [...data.regions, customRegion] : data.regions;
    return Object.fromEntries(allRegions.map((region) => [region.id, computeRisk(region,
      scenarioEnabled ? weights : initialWeights, scenarioEnabled ? toggles : initialToggles,
      scenarioEnabled ? scenario : { rainfallDeltaPct: 0, temperatureDeltaC: 0 })]));
  }, [customRegion, data, weights, toggles, scenario, scenarioEnabled]);

  const selectedRegion = useMemo(() => {
    if (customRegion && selectedId === customRegion.id) return customRegion;
    return data?.regions.find((region) => region.id === selectedId) ?? data?.regions[0] ?? null;
  }, [customRegion, data, selectedId]);

  const selectedComputation = selectedRegion ? computations[selectedRegion.id] : null;

  const updateWeight = (key: HazardKey, value: number) => {
    setWeights((current) => ({ ...current, [key]: value }));
  };

  const handlePolygonSelect = (id: string) => {
    requestId.current += 1;
    placeRequest.current?.abort();
    setPointPlace(null);
    setSelectedDistrictCropRecord(undefined);
    setSelectedDistrictCropMetrics(undefined);
    setDistrictContextDistance(undefined);
    setPointLoading(false);
    setPointLocation(null);
    setFocusedCrop(null);
    setCropOpen(true);
    setPointError("");
    setPartialPoint(null);
    setSelectedId(id);
    const region = data?.regions.find(item => item.id === id);
    const snapshot = data?.areaAnalysis[id];
    if (region && snapshot) fetchCurrentWeather(region.centroid[0], region.centroid[1])
      .then(currentWeather => setCustomAnalysis({ ...snapshot, currentWeather }))
      .catch(() => setCustomAnalysis(snapshot));
  };

  const handlePointAnalyze = useCallback(async (lat: number, lng: number) => {
    const currentRequest = ++requestId.current;
    placeRequest.current?.abort();
    const controller = new AbortController();
    placeRequest.current = controller;
    setPointPlace(null);
    setSelectedDistrictCropRecord(undefined);
    setSelectedDistrictCropMetrics(undefined);
    setDistrictContextDistance(undefined);
    setPointLocation([lat, lng]);
    setCropOpen(false);
    setPointLoading(true);
    setPointError("");
    setPartialPoint(null);
    const placePromise = resolvePlaceName(lat, lng, controller.signal).then(place => {
      if (currentRequest === requestId.current) setPointPlace(place);
      return place;
    });
    try {
      const label = `Clicked location (${lat.toFixed(3)}, ${lng.toFixed(3)})`;
      const [result, place] = await Promise.all([analyzePoint(lat, lng, label, controller.signal), placePromise]);
      if (currentRequest !== requestId.current) return;
      let districtCropRecord: DistrictCropRecord | undefined;
      let districtCropModel: DistrictCropModel | undefined;
      let contextDistance: number | undefined;
      if (place.district && place.resolved) {
        try {
          const model = await loadDistrictCropModel();
          if (currentRequest !== requestId.current) return;
          districtCropModel = model;
          districtCropRecord = findDistrictCropRecord(model, place.district, place.state);
        } catch { /* Live point climate/soil analysis can still be displayed. */ }
      }
      if (!districtCropRecord) {
        try {
          districtCropModel ??= await loadDistrictCropModel();
          if (currentRequest !== requestId.current) return;
          const nearby = findNearestDistrictCropRecord(districtCropModel, lat, lng, place.state);
          districtCropRecord = nearby?.record;
          contextDistance = nearby?.distanceKm;
        } catch { /* District context is optional; point observations remain independent. */ }
      }
      setSelectedDistrictCropRecord(districtCropRecord);
      setDistrictContextDistance(contextDistance);
      setSelectedDistrictCropMetrics(districtCropRecord && districtCropModel ? { trainingRows: districtCropModel.trainingRows, testRows: districtCropModel.testRows, ...districtCropModel.metrics } : undefined);
      if (result.status === "partial") {
        setPartialPoint(result);
        return;
      }
      if (districtCropRecord && districtCropModel && !contextDistance) applyDistrictCropModel(result.analysis, districtCropRecord, districtCropModel);
      else if (districtCropRecord && districtCropModel && contextDistance != null) attachDistrictCropContext(result.analysis, districtCropRecord, districtCropModel, "nearest-district", contextDistance);
      result.region.name = place.name;
      result.region.taluk = place.region;
      result.analysis.recommendationSummary = result.analysis.recommendationSummary.replace("this clicked point", place.name);
      if (place.resolved) result.analysis.sources.push("Place name: Photon / OpenStreetMap (nearest mapped locality)");
      setCustomRegion(result.region);
      setCustomAnalysis(result.analysis);
      setSelectedId(result.region.id);
      setFocusedCrop(null);
      setCropOpen(true);
    } catch (error) {
      if (currentRequest !== requestId.current) return;
      setPointError(error instanceof Error ? error.message : "Unable to analyze this point.");
    } finally {
      if (currentRequest === requestId.current) setPointLoading(false);
    }
  }, []);

  const exportCsv = useCallback(() => {
    if (!data) return;

    const header = [
      "region_id",
      "name",
      "taluk",
      "risk_score",
      "risk_class",
      "hazard_composite",
      "flood",
      "heat",
      "drought",
      "exposure",
      "vulnerability",
      "annual_rainfall_mm",
      "soil_ph",
      "soil_texture",
      "best_crop",
      "best_crop_score",
      "data_mode",
      "placeholder_note",
      "calculation_mode",
      "crop_recommendation_method",
      "district_crop_evidence",
    ];
    const rows = (customRegion ? [...data.regions, customRegion] : data.regions).map((region) => {
      const result = computations[region.id];
      const analysis = customAnalysis?.areaId === region.id ? customAnalysis : data.areaAnalysis[region.id];
      const topCrop = analysis?.cropSuitability[0];
      return [
        region.id,
        region.name,
        region.taluk,
        result.score,
        result.riskClass,
        result.hazardComposite,
        Math.round(result.adjustedHazards.flood),
        Math.round(result.adjustedHazards.heat),
        Math.round(result.adjustedHazards.drought),
        region.exposure,
        region.vulnerability,
        analysis?.climate?.annualRainfallMm ?? "",
        analysis?.soil?.ph ?? "",
        analysis?.soil?.texture ?? "",
        topCrop?.crop ?? "",
        topCrop?.score ?? "",
        analysis?.dataMode ?? "",
        region.notes,
        scenarioEnabled ? "Custom scenario" : "Default assessment",
        analysis?.cropRecommendationMode ?? "Rule-based climate/soil screen",
        analysis?.districtCropEvidence ? `${analysis.districtCropEvidence.district}, ${analysis.districtCropEvidence.state}: ${analysis.districtCropEvidence.knownMajorCrops.join("; ")}` : "",
      ].map(csvEscape).join(",");
    });

    downloadBlob("agricultural-climate-risk-analysis.csv", [header.join(","), ...rows].join("\n"), "text/csv");
  }, [computations, data, customRegion, customAnalysis, scenarioEnabled]);

  const exportPdf = useCallback(async () => {
    if (!selectedRegion || !selectedComputation) return;

    const { default: jsPDF } = await import("jspdf");
    const doc = new jsPDF();
    doc.setFontSize(16);
    doc.text("Agricultural Climate Risk Report", 14, 18);
    doc.setFontSize(10);
    doc.text("BAIP508 - Karnataka / India point-ready analysis", 14, 26);
    doc.text("Public climate/soil indicators; exploratory crop associations or rule-based screen; risk limitations apply.", 14, 32);
    doc.text(scenarioEnabled ? "Calculation: Custom scenario assumptions" : "Calculation: Default assessment", 14, 38);

    doc.setFontSize(12);
    doc.text(selectedRegion.name, 14, 44);
    doc.setFontSize(10);
    doc.text(`Taluk/Ward: ${selectedRegion.taluk}`, 14, 52);
    doc.text(`Risk Index: ${selectedComputation.score}/100 (${selectedComputation.riskClass})`, 14, 58);
    doc.text(`Hazard: ${selectedComputation.hazardComposite}/100`, 14, 64);
    doc.text(`Exposure: ${selectedRegion.exposure}/100`, 14, 70);
    doc.text(`Vulnerability: ${selectedRegion.vulnerability}/100`, 14, 76);
    doc.text(`Flood: ${Math.round(selectedComputation.adjustedHazards.flood)}`, 14, 86);
    doc.text(`Heat stress: ${Math.round(selectedComputation.adjustedHazards.heat)}`, 14, 92);
    doc.text(`Drought / water stress: ${Math.round(selectedComputation.adjustedHazards.drought)}`, 14, 98);

    const analysis = customAnalysis && selectedRegion.id === customAnalysis.areaId
      ? customAnalysis
      : data?.areaAnalysis[selectedRegion.id];
    if (analysis) {
      doc.text(analysis.climate ? `Rainfall: ${analysis.climate.annualRainfallMm} mm; Avg temp: ${analysis.climate.avgTempC} C` : "Climate data unavailable", 14, 106);
      doc.text(analysis.soil ? `Soil: pH ${analysis.soil.ph}, ${analysis.soil.texture}, ${analysis.soil.fertility} fertility` : "Soil data unavailable", 14, 112);
      const best = analysis.cropSuitability[0];
      doc.text(best ? `Candidate crop: ${best.crop} (${best.score}/100 ${analysis.cropRecommendationMode === "district-association-model" ? "association" : "screen"})` : "No supported crop recommendation for this location.", 14, 118);
      if (analysis.districtCropEvidence) doc.text("District model: association with listed major crops only; not yield/suitability. Workbook source/year unverified.", 14, 124);
    }

    const adviceY = analysis ? 130 : 110;
    doc.text("Advice:", 14, adviceY);
    doc.text(doc.splitTextToSize(analysis?.recommendationSummary ?? selectedRegion.advice, 180), 14, adviceY + 6);
    doc.text("Limitation: Screening aid only; not a certified agricultural, insurance or disaster model.", 14, 156);
    doc.save(`${selectedRegion.id}-agri-climate-risk-report.pdf`);
  }, [customAnalysis, data?.areaAnalysis, selectedComputation, selectedRegion, scenarioEnabled]);

  if (loadError) {
    return (
      <main className="center-state">
        <AlertTriangle size={34} />
        <h1>Data could not be loaded</h1>
        <p>{loadError}</p>
      </main>
    );
  }

  if (!data || !selectedRegion || !selectedComputation) {
    return (
      <main className="center-state">
        <Loader2 className="spin" size={34} />
        <h1>Loading agricultural climate risk data</h1>
      </main>
    );
  }

  const chartRows = data.regions.map((region) => ({
    name: shortName(region.name),
    score: computations[region.id].score,
    flood: Math.round(computations[region.id].adjustedHazards.flood),
    heat: Math.round(computations[region.id].adjustedHazards.heat),
    drought: Math.round(computations[region.id].adjustedHazards.drought),
  }));
  const selectedAnalysis = customAnalysis && selectedRegion.id === customAnalysis.areaId
    ? customAnalysis
    : data.areaAnalysis[selectedRegion.id];
  const selectedPointId = pointLocation ? `custom-${pointLocation[0].toFixed(4)}-${pointLocation[1].toFixed(4)}` : null;
  const baseScenarioClimate = pointLocation ? partialPoint?.climate ?? (customAnalysis?.areaId === selectedPointId ? customAnalysis.climate : null) : selectedAnalysis?.climate;
  const baseScenarioSoil = pointLocation ? partialPoint?.soil ?? (customAnalysis?.areaId === selectedPointId ? customAnalysis.soil : null) : selectedAnalysis?.soil;
  const scenarioClimate = baseScenarioClimate ? {
    ...baseScenarioClimate,
    annualRainfallMm: Math.max(0, Number((baseScenarioClimate.annualRainfallMm * (1 + scenario.rainfallDeltaPct / 100)).toFixed(1))),
    monsoonRainfallMm: Math.max(0, Number((baseScenarioClimate.monsoonRainfallMm * (1 + scenario.rainfallDeltaPct / 100)).toFixed(1))),
    avgTempC: Number((baseScenarioClimate.avgTempC + scenario.temperatureDeltaC).toFixed(1)),
    maxTempC: Number((baseScenarioClimate.maxTempC + scenario.temperatureDeltaC).toFixed(1)),
    minTempC: Number((baseScenarioClimate.minTempC + scenario.temperatureDeltaC).toFixed(1)),
    heatStressDays: Math.max(0, Math.min(365, Math.round(baseScenarioClimate.heatStressDays + scenario.temperatureDeltaC * 12))),
    drySpellDays: Math.max(0, Math.min(365, Math.round(baseScenarioClimate.drySpellDays * Math.max(.4, Math.min(1.6, 1 - scenario.rainfallDeltaPct / 120))))),
    seasonal: baseScenarioClimate.seasonal ? Object.fromEntries(Object.entries(baseScenarioClimate.seasonal).map(([key, profile]) => [key, {
      ...profile,
      rainfallMm: Math.max(0, Number((profile.rainfallMm * (1 + scenario.rainfallDeltaPct / 100)).toFixed(1))),
      avgTempC: Number((profile.avgTempC + scenario.temperatureDeltaC).toFixed(1)),
      minTempC: Number((profile.minTempC + scenario.temperatureDeltaC).toFixed(1)),
      maxTempC: Number((profile.maxTempC + scenario.temperatureDeltaC).toFixed(1)),
    }])) : undefined,
  } : null;
  const scenarioSoil = baseScenarioSoil;
  const scenarioCrops = scenarioClimate && scenarioSoil ? rankCrops(scenarioClimate, scenarioSoil, { ...selectedRegion, hazards: selectedComputation.adjustedHazards }) : [];
  const scenarioAdvice = [
    scenario.rainfallDeltaPct >= 15 ? "Higher rainfall assumption: strengthen field drainage, protect seed and fertilizer stores, and delay sowing if heavy rain is forecast." : null,
    scenario.rainfallDeltaPct <= -10 ? "Lower rainfall assumption: prioritize moisture conservation and protective irrigation; avoid expanding water-intensive crops without assured water." : null,
    scenario.temperatureDeltaC >= 1 ? "Warmer assumption: prefer heat-tolerant crop choices from the screen, mulch, and avoid field operations during peak heat." : null,
    scenario.temperatureDeltaC <= -1 ? "Cooler assumption: re-check crop season and sowing dates; this simple annual model cannot represent frost or crop-stage effects." : null,
  ].filter(Boolean);
  const selectionReady = !pointLoading && !pointError && !partialPoint;
  const crop = selectedAnalysis?.cropSuitability.find(c => c.crop === focusedCrop) ?? selectedAnalysis?.cropSuitability[0];
  const assistantContext: AgricultureChatContext = {
    area: pointLocation ? pointPlace?.name ?? "Selected map point" : selectedRegion.name,
    talukOrRegion: pointLocation ? pointPlace?.region ?? "Location name pending" : selectedRegion.taluk,
    coordinates: pointLocation ?? selectedRegion.centroid,
    dataMode: selectedAnalysis?.dataMode ?? (partialPoint ? "partial-real" : undefined),
    sources: selectedAnalysis?.sources,
    climate: selectedAnalysis?.climate ?? partialPoint?.climate ?? null,
    soil: selectedAnalysis?.soil ?? partialPoint?.soil ?? null,
    risk: {
      score: partialPoint ? null : selectedComputation.score,
      riskClass: partialPoint ? null : selectedComputation.riskClass,
      hazards: selectedComputation.adjustedHazards,
      exposure: selectedRegion.exposure,
      vulnerability: selectedRegion.vulnerability,
      scenarioEnabled,
      scenario,
      note: partialPoint ? "Incomplete observations; combined area risk score is withheld." : selectedRegion.notes,
    },
    cropScreen: (scenarioCrops.length ? scenarioCrops : selectedAnalysis?.cropSuitability ?? []).slice(0, 6).map(item => ({
      crop: item.crop, score: item.score, fit: item.fit, season: item.season,
      waterNeed: item.waterNeed, reasons: item.reasons, warnings: item.warnings,
      method: item.matchType ?? selectedAnalysis?.cropRecommendationMode ?? "rule-based-screen",
    })),
    districtCropEvidence: selectedAnalysis?.districtCropEvidence ?? null,
  };
  const matchingRegions = data.regions.filter(region => `${region.name} ${region.taluk}`.toLowerCase().includes(search.toLowerCase()));
  const jumpTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  const totalWeight = (Object.keys(weights) as HazardKey[]).reduce((sum, key) => sum + (toggles[key] ? weights[key] : 0), 0);
  const resetScenario = () => { setWeights(initialWeights); setToggles(initialToggles); setScenario({ rainfallDeltaPct: 0, temperatureDeltaC: 0 }); };

  return (
    <div className="app-shell">
      <nav className="nav-rail" aria-label="Dashboard navigation">
        <span className="rail-brand" title="Smart AgriClimate"><Leaf size={26} /></span>
        <button className="icon-button active" title="Area dashboard" onClick={() => jumpTo("map-section")}><LayoutDashboard size={21} /></button>
        <button className="icon-button" title="Crop recommendations" onClick={() => jumpTo("crop-ranking")}><Sprout size={21} /></button>
        <button className={`icon-button ${activeFeature === "crop-library" ? "active" : ""}`} title="Crop learning library" aria-label="Open crop learning library" onClick={() => setActiveFeature("crop-library")}><BookOpen size={21} /></button>
        <button className={`icon-button ${activeFeature === "assistant" ? "active" : ""}`} title="Agriculture assistant" aria-label="Open agriculture assistant" onClick={() => setActiveFeature("assistant")}><MessageCircle size={21} /></button>
        <button className="icon-button" title="Hazards and scenarios" onClick={() => jumpTo("hazard-controls")}><SlidersHorizontal size={21} /></button>
        <button className="icon-button" title="Risk comparison" onClick={() => jumpTo("risk-comparison")}><BarChart3 size={21} /></button>
        <button className="icon-button" title="Trained regional model" onClick={() => jumpTo("trained-pilot")}><Gauge size={21} /></button>
        <button className="icon-button" title="Sustainable development" onClick={() => jumpTo("sdg-content")}><Globe size={21} /></button>
        <button className="icon-button theme-toggle" title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"} onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>{theme === "dark" ? <Sun size={21} /> : <Moon size={21} />}</button>
      </nav>
      <header className="topbar">
        <div className="brand-lockup">
          <span><Leaf size={28} /></span>
          <div>
            <p>Smart AgriClimate / BAIP508</p>
            <h1>Smart Agricultural Climate Risk Visualization</h1>
          </div>
        </div>
        <div className="header-location"><MapPinned size={15} /> Karnataka & India <span className="live-dot" /></div>
      </header>

      <main className="dashboard-grid">
        <section className="map-card" id="map-section">
          <div className="section-title-row">
            <div>
              <span className="eyebrow">Agricultural landscape</span>
              <h2>{pointLocation ? pointPlace?.name ?? "Selected location" : selectedRegion.taluk}</h2>
            </div>
            <button type="button" className="ghost-button" onClick={exportCsv}>
              <Download size={17} />
              Export
            </button>
          </div>
          <Suspense fallback={<div className="map-fallback">Loading map...</div>}>
            <RiskMap
              geojson={data.geojson}
              computations={computations}
              selectedId={pointLocation ? "" : selectedRegion.id}
              onSelect={handlePolygonSelect}
              onPointAnalyze={handlePointAnalyze}
              location={pointLocation ?? selectedRegion.centroid}
            />
          </Suspense>
          <span className="boundary-note">Weather layers: NASA satellite rainfall (about 5–6 hours delayed) · recent radar coverage varies · district boundaries are illustrative</span>
          {cropOpen && crop && selectedAnalysis && selectionReady ? <CropFocus crop={crop} analysis={selectedAnalysis} computation={selectedComputation} onClose={() => setCropOpen(false)} onExport={exportPdf} /> : null}
          <div className="point-status" aria-live="polite">
            {pointLoading ? <><Loader2 size={16} className="spin" /> Analyzing selected area...</> : null}
            {pointError ? `${pointPlace?.name ?? "Selected location"}: ${pointError}` : null}
          </div>
          <div className="legend-row">
            {(["Low", "Moderate", "High", "Very High"] as const).map((riskClass) => (
              <span key={riskClass}>
                <i style={{ background: riskColor(riskClass) }} />
                {riskClass}
              </span>
            ))}
          </div>
        </section>

        <div className={`area-sidebar ${pointLoading ? "is-loading" : ""}`}>
          <div className="area-search"><Search size={17} /><input aria-label="Search any place in India" placeholder="Search any place in India..." value={search} onChange={event => setSearch(event.target.value)} onKeyDown={event => { if (event.key === "Enter" && placeResults[0]) { handlePointAnalyze(placeResults[0].lat, placeResults[0].lon); setSearch(""); } }} /></div>
          {search && <div className="search-results">{matchingRegions.map(region => <button key={region.id} onClick={() => { handlePolygonSelect(region.id); setSearch(""); }}>{region.name}<small>Saved area · {region.taluk}</small></button>)}{placeSearchLoading && <p>Searching Indian places…</p>}{placeResults.map((place, index) => <button key={`${place.lat}-${place.lon}-${index}`} onClick={() => { handlePointAnalyze(place.lat, place.lon); setSearch(""); }}>{place.name}<small>{place.detail || "India"} · Analyze this place</small></button>)}{placeSearchError && <p>{placeSearchError}</p>}{!matchingRegions.length && !placeResults.length && !placeSearchLoading && !placeSearchError && search.length >= 3 && <p>No matching Indian place found. Try a district, town, village, or landmark.</p>}</div>}
          {partialPoint && pointLocation ? <PointConditions result={partialPoint} name={pointPlace?.name ?? "Selected location"} location={pointLocation} districtRecord={selectedDistrictCropRecord} contextDistanceKm={districtContextDistance} modelMetrics={selectedDistrictCropMetrics} onRetry={() => handlePointAnalyze(...pointLocation)} /> :
          (pointLoading || pointError) && pointLocation ? <section className="selection-state"><h2>{pointPlace?.name ?? "Selected location"}</h2><p>{pointLocation.map(n => n.toFixed(4)).join(", ")}</p><p className="sidebar-status" role="status">{pointLoading ? "Fetching this location's climate and soil observations..." : pointError}</p><p>No crop recommendation is shown until this location has valid observations.</p>{!pointLoading && <button className="ghost-button" onClick={() => handlePointAnalyze(...pointLocation)}><RotateCcw size={15} /> Retry location</button>}</section> :
        <DetailsPanel
          region={selectedRegion}
          computation={selectedComputation}
          analysis={selectedAnalysis}
          onExportCsv={exportCsv}
          onExportPdf={exportPdf}
          onCropSelect={name => { setFocusedCrop(name); setCropOpen(true); jumpTo("map-section"); }}
          scenarioEnabled={scenarioEnabled}
        />
          }
        </div>

        <section className="control-card" id="hazard-controls">
          <div className="section-title-row"><h2><SlidersHorizontal size={20} /> Risk assessment settings</h2>
            <label className="scenario-toggle"><input type="checkbox" checked={scenarioEnabled} onChange={event => { setScenarioEnabled(event.target.checked); if (!event.target.checked) resetScenario(); }} /> Scenario mode</label>
          </div>
          <p className="settings-explanation">Default assessment uses Flood 34%, Heat stress 33% and Water stress 33% importance. These are model assumptions, not measured hazard levels.</p>
          <p className="settings-explanation">{scenarioEnabled ? "Scenario is active for the selected area. Risk updates immediately; rainfall and temperature assumptions also recalculate an explicitly rule-based crop screen when climate and soil are available." : "Enable Scenario mode to apply changed assumptions. The baseline remains fixed while this mode is off."}</p>
          <fieldset className="scenario-fields" disabled={!scenarioEnabled}>
          <legend>Hazard importance</legend>
          <div className="control-list">
            {(Object.keys(weights) as HazardKey[]).map((key) => (
              <div className="control-row" key={key}>
                <label>
                  <input
                    type="checkbox"
                    checked={toggles[key]}
                    disabled={toggles[key] && Object.values(toggles).filter(Boolean).length === 1}
                    onChange={(event) => setToggles((current) => ({ ...current, [key]: event.target.checked }))}
                  />
                  {hazardLabels[key]}
                </label>
                <input
                  type="range"
                  aria-label={`${hazardLabels[key]} importance`}
                  min="0.01"
                  max="1"
                  step="0.01"
                  value={weights[key]}
                  onChange={(event) => updateWeight(key, Number(event.target.value))}
                />
                <strong>{toggles[key] ? Math.round(weights[key] / totalWeight * 100) : 0}%</strong>
              </div>
            ))}
          </div>

          <div className="what-if">
            <h3>What-if Scenario</h3>
            <label>
              Rainfall change: <strong>{scenario.rainfallDeltaPct > 0 ? "+" : ""}{scenario.rainfallDeltaPct}%</strong>
              <input
                type="range"
                min="-20"
                max="40"
                step="1"
                value={scenario.rainfallDeltaPct}
                onChange={(event) => setScenario((current) => ({ ...current, rainfallDeltaPct: Number(event.target.value) }))}
              />
            </label>
            <label>
              Temperature change: <strong>{scenario.temperatureDeltaC > 0 ? "+" : ""}{scenario.temperatureDeltaC.toFixed(1)} °C</strong>
              <input
                type="range"
                min="-4"
                max="4"
                step="0.1"
                value={scenario.temperatureDeltaC}
                onChange={(event) => setScenario((current) => ({ ...current, temperatureDeltaC: Number(event.target.value) }))}
              />
            </label>
          </div>
          <button className="ghost-button" onClick={resetScenario} type="button"><RotateCcw size={15} /> Reset assumptions</button>
          </fieldset>
          <section className="scenario-result" aria-live="polite">
            <div className="section-title-row"><h3>Live simulation · {pointPlace?.name ?? selectedRegion.taluk}</h3><span>{scenarioEnabled ? "Scenario applied" : "Baseline"}</span></div>
            <div className="scenario-result-grid">
              <div><small>Risk index</small><strong>{partialPoint ? "Incomplete inputs" : `${selectedComputation.score}/100 · ${selectedComputation.riskClass}`}</strong><span>{partialPoint ? "No combined risk score until this selected area has sufficient soil inputs." : `Flood ${Math.round(selectedComputation.adjustedHazards.flood)} · Heat ${Math.round(selectedComputation.adjustedHazards.heat)} · Water stress ${Math.round(selectedComputation.adjustedHazards.drought)}`}</span></div>
              {scenarioClimate && <div><small>Adjusted climate proxy</small><strong>{scenarioClimate.annualRainfallMm} mm · {scenarioClimate.avgTempC} °C</strong><span>Annual rainfall and mean temperature after slider changes</span></div>}
              <div><small>Crop-screen result</small><strong>{scenarioCrops[0]?.crop ?? "Needs complete climate + soil"}</strong><span>{scenarioCrops.length ? `${scenarioCrops[0].score}/100 rule-based fit · not an ML forecast` : "SoilGrids gaps cannot be filled by the climate-only scenario."}</span></div>
            </div>
            {scenarioCrops.length > 0 && <p className="scenario-crops"><strong>Scenario candidates:</strong> {scenarioCrops.slice(0, 5).map(item => `${item.crop} (${item.score})`).join(" · ")}</p>}
            <p className="scenario-advice"><strong>Suggested response:</strong> {scenarioAdvice.length ? scenarioAdvice.join(" ") : "No large climate shift selected. Follow the area’s baseline monitoring advice and refresh forecasts before field decisions."}</p>
            <p className="muted">Simulation assumptions: rainfall percentage scales annual/monsoon totals; temperature adds uniformly to seasonal statistics; dry-spell and heat-day changes use a simple heuristic. This is a what-if screen, not a weather forecast. Crop reranking needs complete point climate and soil; district association scores are not altered.</p>
          </section>
        </section>

        <section className="chart-card" id="risk-comparison">
          <div className="section-title-row">
            <h2><Gauge size={20} /> Saved Area Risk Comparison</h2>
            <span>{scenarioEnabled ? "Custom scenario" : "Default assessment"} / saved areas</span>
          </div>
          <ResponsiveContainer width="100%" height={320}>
            <BarChart data={chartRows}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
              <XAxis dataKey="name" tick={{ fontSize: 11 }} />
              <YAxis domain={[0, 100]} />
              <Tooltip />
              <Legend />
              <Bar dataKey="score" name="Risk index" fill="var(--chart-score)" radius={[4, 4, 0, 0]} />
              <Bar dataKey="flood" name="Flood" fill="var(--chart-flood)" radius={[4, 4, 0, 0]} />
              <Bar dataKey="heat" name="Heat stress" fill="var(--chart-heat)" radius={[4, 4, 0, 0]} />
              <Bar dataKey="drought" name="Water stress" fill="var(--chart-drought)" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </section>

        {selectionReady && <DecisionTabs support={selectedRegion.decisionSupport} />}
        <Suspense fallback={<div className="pilot-panel">Loading pilot model...</div>}><PilotModelPanel onSelect={handlePolygonSelect} /></Suspense>
        <div id="sdg-content"><SdgPanel /></div>

        <section className="method-card">
          <h2>Analysis Coverage</h2>
          <p>
            Saved areas combine public climate and soil indicators with sample risk and exposure inputs.
            Point selections use Open-Meteo historical climate, Open-Meteo current conditions, and SoilGrids surface-soil estimates when available. The map offers NASA GPM IMERG satellite rainfall (typically several hours delayed) and recent RainViewer radar (coverage varies). Neither layer is a cyclone warning; official IMD cyclone/warning feeds require an authenticated integration. Recommendations
            assess crop suitability, not guaranteed yields. Nearby fields may differ from these coarse data grids.
          </p>
          <p>
            Current formula: hazard scores are adjusted by the what-if sliders, combined by enabled user weights, then
            multiplied by exposure and vulnerability to create a 0-100 Agricultural Climate Risk Index.
          </p>
        </section>
      </main>
      {activeFeature === "crop-library" && <CropLearningLibrary onClose={() => setActiveFeature(null)} />}
      {activeFeature === "assistant" && <AgricultureAssistant context={assistantContext} onClose={() => setActiveFeature(null)} />}
    </div>
  );
}

function csvEscape(value: string | number) {
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function shortName(name: string) {
  return name
    .replace(" Agricultural Belt", "")
    .replace(" Horticulture Zone", "")
    .replace(" Vegetable Cluster", "")
    .replace(" Millet and Floriculture Belt", "")
    .replace(" Rainfed Farms", "")
    .replace(" Mixed Cropping Zone", "")
    .replace(" Dryland Interface", "")
    .replace(" Peri-Urban Farms", "");
}
