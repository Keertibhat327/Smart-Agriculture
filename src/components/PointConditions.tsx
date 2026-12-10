import { CloudRain, RotateCcw, Sprout, Thermometer } from "lucide-react";
import { CLIMATE_YEAR, type PointResult } from "../cropModel";
import { recommendationsFromDistrictRecord, type DistrictCropModelMetrics, type DistrictCropRecord } from "../districtCropModel";

export default function PointConditions({ result, name, location, districtRecord, contextDistanceKm, modelMetrics, onRetry }: {
  result: Extract<PointResult, { status: "partial" }>;
  name: string;
  location: [number, number];
  districtRecord?: DistrictCropRecord;
  contextDistanceKm?: number;
  modelMetrics?: DistrictCropModelMetrics;
  onRetry: () => void;
}) {
  const { climate, soil, currentWeather } = result;
  const modelCrops = districtRecord ? recommendationsFromDistrictRecord(districtRecord) : [];
  return <aside className="detail-panel" aria-label="Selected area conditions">
    <section className="area-heading">
      <div className="area-title"><h2>{name}</h2></div>
      <p className="coordinate-note">{location.map(value => value.toFixed(4)).join(", ")}</p>
    </section>
    <section className="condition-summary">
      <span className="eyebrow">{climate || soil ? "Partial area observations" : "Area data unavailable"}</span>
      <p>{climate || soil ? "Available observations for this selected point are shown below." : "The public data services did not return observations for this selected point."}</p>
      {result.issues.map(issue => <p className="sidebar-status" key={issue}>{issue}</p>)}
      <button className="ghost-button" onClick={onRetry}><RotateCcw size={15} /> Retry location</button>
    </section>
    <div className="indicator-stack">
      <div className="area-indicator"><span className="indicator-icon"><Thermometer size={19} /></span><div><strong>{climate ? `${climate.avgTempC} °C` : "Unavailable"}</strong><small>{CLIMATE_YEAR} annual mean temperature</small></div></div>
      <div className="area-indicator"><span className="indicator-icon"><CloudRain size={19} /></span><div><strong>{climate ? `${climate.annualRainfallMm} mm` : "Unavailable"}</strong><small>{CLIMATE_YEAR} annual rainfall</small></div></div>
      <div className="area-indicator"><span className="indicator-icon"><Sprout size={19} /></span><div><strong>{soil ? `${soil.ph} pH / ${soil.texture}` : "Unavailable"}</strong><small>Surface soil conditions</small></div></div>
    </div>
    {currentWeather && <section className="condition-summary"><span className="eyebrow">Current weather</span><div className="action-row"><span>Temperature / feels like</span><strong>{currentWeather.temperatureC} °C / {currentWeather.apparentTemperatureC} °C</strong></div><div className="action-row"><span>Rain / humidity / wind</span><strong>{currentWeather.precipitationMm} mm · {currentWeather.relativeHumidityPct}% · {currentWeather.windKmh} km/h</strong></div><p className="muted">Open-Meteo, observed {currentWeather.observedAt} local time.</p></section>}
    {climate && <section className="condition-summary"><span className="eyebrow">Climate observations</span>
      <div className="action-row"><span>Monsoon rainfall</span><strong>{climate.monsoonRainfallMm} mm</strong></div>
      <div className="action-row"><span>Heat-stress days</span><strong>{climate.heatStressDays} / year</strong></div>
      <div className="action-row"><span>Humidity</span><strong>{climate.avgHumidityPct}%</strong></div>
      <p className="muted">Source: Open-Meteo historical reanalysis, January-December {CLIMATE_YEAR}. Modelled past climate, not current weather or a local station reading.</p>
    </section>}
    {soil && <section className="condition-summary"><span className="eyebrow">Soil observations</span>
      <div className="action-row"><span>Nitrogen</span><strong>{soil.nitrogenGkg} g/kg</strong></div>
      <div className="action-row"><span>Organic carbon</span><strong>{soil.organicCarbonGkg} g/kg</strong></div>
      <p className="muted">Source: ISRIC SoilGrids global soil-property maps. Values are gridded estimates, not a field soil test.</p>
    </section>}
    {districtRecord && <section className="crop-ranking"><div className="section-title-row"><h3>{contextDistanceKm == null ? "District crop evidence · experimental" : "Nearby district context · experimental"}</h3><Sprout size={16} /></div>
      <p className="muted">{districtRecord.district}, {districtRecord.state}{contextDistanceKm == null ? " (matched district)" : ` (${contextDistanceKm} km from this point)`}. Workbook crop-list associations provide regional context only; they do not replace this point’s missing soil observations or predict local suitability/yield.</p>
      {districtRecord.verifiedCrops.length > 0 && <><strong>Verified regional crop records</strong>{districtRecord.verifiedCrops.map(item => <div className="action-row" key={item.crop}><span>{item.crop}<small>{item.elevationContext}</small></span><a href={item.source} target="_blank" rel="noreferrer">Source</a></div>)}</>}
      {districtRecord.knownMajorCrops.length > 0 && <div className="workbook-crop-list"><strong>Workbook lists</strong><p>{districtRecord.knownMajorCrops.join(" · ")}</p></div>}
      <strong className="association-heading">ML association candidates</strong><div className="association-list">{modelCrops.slice(0, 6).map(crop => <div className="association-row" key={crop.crop}><span>{crop.crop}</span><small>{crop.season}</small><strong>{crop.score}/100</strong></div>)}</div>
      {modelMetrics && <p className="muted">Held-out states: {modelMetrics.testRows} districts · district–crop pair F1 {modelMetrics.pairMicroF1.toFixed(2)} · top-three crop-list recall {modelMetrics.top3DistrictLabelRecall.toFixed(2)}. These measure workbook-label matching, not crop success; source labels are unverified.</p>}
      <p className="muted">Crop water need is not given by this model. Field soil, terrain, variety, water access and farm practice must be checked.</p>
    </section>}
    <p className="screening-note">Field-level crop suitability and combined climate risk need complete climate and soil inputs. If those inputs are missing, the district crop evidence above remains regional context only.</p>
  </aside>;
}
