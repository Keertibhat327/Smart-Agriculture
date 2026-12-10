import { Droplets, FileDown, Sprout, Thermometer, X } from "lucide-react";
import type { AreaAnalysis, CropRecommendation, RiskComputation } from "../types";

export default function CropFocus({ crop, analysis, computation, onClose, onExport }: {
  crop: CropRecommendation; analysis: AreaAnalysis; computation: RiskComputation;
  onClose: () => void; onExport: () => void;
}) {
  if (!analysis.climate || !analysis.soil) return null;
  const districtModel = analysis.cropRecommendationMode === "district-association-model";
  return <article className="crop-focus">
    <header><div><span className="eyebrow">{districtModel ? "Exploratory district crop model" : "Crop requirement matcher · rules"}</span><h2><Sprout size={19} /> {crop.crop}</h2></div>
      <button className="icon-button" title="Close crop recommendation" onClick={onClose}><X size={17} /></button></header>
    <p className="crop-season">{crop.season} / {crop.waterNeed.toLowerCase()} water need</p>
    <div className="focus-score"><span>{districtModel ? "District association index" : "Requirement match score"}</span><strong>{crop.score}<small> / 100</small></strong></div>
    <div className="spectrum"><i style={{ left: `${crop.score}%` }} /></div>
    <p className="focus-description">{districtModel ? `This model score reflects how strongly ${crop.crop} is associated with crop lists in similar districts. It is not field suitability, yield or profitability.` : `${crop.expectedEfficiency}. ${crop.reasons.join(" ")}`}</p>
    {!districtModel && <p className="focus-description">Available crop requirement factors: {crop.coveragePct ?? 0}%. Missing requirements are shown below.</p>}
    <div className="focus-metrics">
      <div><Thermometer size={18} /><span><strong>{analysis.climate.avgTempC} °C</strong><small>Annual mean</small></span></div>
      <div><Droplets size={18} /><span><strong>{analysis.climate.annualRainfallMm} mm</strong><small>Annual rainfall</small></span></div>
      <div><Sprout size={18} /><span><strong>{analysis.soil.ph} pH</strong><small>Surface soil</small></span></div>
      <div><Droplets size={18} /><span><strong>{Math.round(computation.adjustedHazards.drought)} / 100</strong><small>Water stress estimate</small></span></div>
    </div>
    <div className="crop-alert"><Sprout size={24} /><p>{crop.warnings.join(" ") || "Confirm the workbook requirements with local field observations."}</p></div>
    <footer><span>{districtModel ? "District association · experimental" : "Transparent rules · not ML"}</span><button className="ghost-button" onClick={onExport}><FileDown size={15} /> Report</button></footer>
  </article>;
}
