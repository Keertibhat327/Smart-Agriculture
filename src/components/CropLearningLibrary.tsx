import { useEffect, useMemo, useState } from "react";
import { BookOpen, Search, Sprout, X } from "lucide-react";
import { loadCropRequirementCatalog, type CropRequirement } from "../cropLibrary";

function range(min: number | null | undefined, max: number | null | undefined, unit = "") {
  if (min == null && max == null) return "Not listed";
  if (min == null) return `Up to ${max}${unit}`;
  if (max == null) return `At least ${min}${unit}`;
  return `${min}–${max}${unit}`;
}

function CropDetail({ crop }: { crop: CropRequirement }) {
  const details = [
    ["Category", crop.category],
    ["Typical season", crop.season || "Not listed"],
    ["Crop duration", range(crop.durationDays.min, crop.durationDays.max, " days")],
    ["Temperature range", range(crop.temperatureC.minimum, crop.temperatureC.maximum, " °C")],
    ["Preferred temperature", range(crop.temperatureC.optimum.min, crop.temperatureC.optimum.max, " °C")],
    ["Rainfall range", range(crop.rainfallMm.minimum, crop.rainfallMm.maximum, " mm")],
    ["Preferred rainfall", range(crop.rainfallMm.optimum.min, crop.rainfallMm.optimum.max, " mm")],
    ["Humidity", range(crop.humidityPct.min, crop.humidityPct.max, "%")],
    ["Soil pH", range(crop.soilPh.min, crop.soilPh.max)],
    ["Elevation", range(crop.elevationM.min, crop.elevationM.max, " m")],
    ["Drought tolerance", crop.droughtTolerance || "Not listed"],
    ["Waterlogging tolerance", crop.waterloggingTolerance || "Not listed"],
    ["Frost tolerance", crop.frostTolerance || "Not listed"],
    ["Chill hours", range(crop.chillHours.min, crop.chillHours.max, " hours")],
  ];

  return <div className="crop-library-detail">
    <div className="crop-library-detail-title"><span><Sprout size={21} /></span><div><p className="eyebrow">{crop.cropId} · {crop.category}</p><h3>{crop.crop}</h3></div></div>
    <p className="crop-library-season">Typical season: <strong>{crop.season || "Not listed"}</strong></p>
    <div className="crop-library-facts">{details.slice(2).map(([label, value]) => <div key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>
    <section className="crop-library-soil"><h4>Preferred soil texture</h4><p>{crop.preferredSoilTexture || "Not listed"}</p></section>
    <section className="crop-library-soil"><h4>Major producing states listed</h4><p>{crop.majorProducingStates.length ? crop.majorProducingStates.join(", ") : "Not listed"}</p></section>
    <p className="crop-library-disclaimer">These are the values in the project’s supplied crop-requirements workbook. Its agronomic sources and reference year are not documented, so treat them as learning context, not verified growing instructions.</p>
  </div>;
}

export default function CropLearningLibrary({ onClose }: { onClose: () => void }) {
  const [catalog, setCatalog] = useState<CropRequirement[] | null>(null);
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    loadCropRequirementCatalog(controller.signal)
      .then(data => { setCatalog(data.crops); setSelectedId(data.crops[0]?.cropId ?? ""); })
      .catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Unable to load crops."); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const filtered = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    if (!catalog || !query) return catalog ?? [];
    return catalog.filter(crop => [crop.crop, crop.category, crop.season, crop.cropId, ...crop.majorProducingStates]
      .join(" ").toLocaleLowerCase().includes(query));
  }, [catalog, search]);
  const selected = filtered.find(crop => crop.cropId === selectedId) ?? filtered[0];

  return <div className="feature-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="feature-window crop-library-window" role="dialog" aria-modal="true" aria-labelledby="crop-library-title">
      <header className="feature-window-header"><div><span className="eyebrow">Learning centre</span><h2 id="crop-library-title"><BookOpen size={21} /> Crop library</h2><p>Browse crop requirements and growing context from the project catalogue.</p></div><button className="feature-close" aria-label="Close crop library" onClick={onClose}><X size={20} /></button></header>
      <label className="crop-library-search"><Search size={18} /><input autoFocus value={search} onChange={event => setSearch(event.target.value)} placeholder="Search crops, season, category, or state…" aria-label="Search crops" /></label>
      <div className="crop-library-layout">
        <div className="crop-library-list" role="listbox" aria-label="Crops">
          {!catalog && !error && <p className="feature-state">Loading the crop catalogue…</p>}
          {error && <p className="feature-state" role="alert">{error}</p>}
          {catalog && filtered.map(crop => <button key={crop.cropId} role="option" aria-selected={selected?.cropId === crop.cropId} className="crop-library-option" onClick={() => setSelectedId(crop.cropId)}><span><Sprout size={16} />{crop.crop}</span><small>{crop.category} · {crop.season}</small></button>)}
          {catalog && !filtered.length && <p className="feature-state">No crops match “{search}”. Try a shorter name or category.</p>}
        </div>
        {selected ? <CropDetail crop={selected} /> : <div className="crop-library-empty"><BookOpen size={30} /><p>Select a crop to see its profile.</p></div>}
      </div>
    </section>
  </div>;
}
