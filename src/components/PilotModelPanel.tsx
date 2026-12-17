import { useEffect, useState } from "react";
import { FlaskConical, MapPin } from "lucide-react";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

interface PilotReport {
  name: string; areaId: string; scope: string; algorithm: string; task: string;
  trainYears: string; testYears: string; trainRows: number; testRows: number; crops: string[];
  mae: number; baselineMae: number; rmse: number; baselineRmse: number; r2: number; beatsBaseline: boolean;
  predictions: Array<{ year: number; crop: string; season: string; observed: number; predicted: number; baseline: number }>;
  limitations: string[]; sources: Array<{ name: string; url: string }>;
}

export default function PilotModelPanel({ onSelect }: { onSelect: (id: string) => void }) {
  const [report, setReport] = useState<PilotReport | null>(null);
  const [crop, setCrop] = useState("Ragi");
  const [season, setSeason] = useState("Kharif");
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    fetch(`${import.meta.env.BASE_URL}data/pilot-model.json`).then(response => {
      if (!response.ok) throw new Error("Missing pilot model");
      return response.json();
    }).then(data => { if (active) setReport(data); }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, []);
  if (!report) return <section className="pilot-panel"><p>{error ? "Trained pilot results unavailable." : "Loading trained pilot results..."}</p></section>;
  const seasons = [...new Set(report.predictions.filter(row => row.crop === crop).map(row => row.season))];
  const activeSeason = seasons.includes(season) ? season : seasons[0];
  const rows = report.predictions.filter(row => row.crop === crop && row.season === activeSeason);
  return <section className="pilot-panel" id="trained-pilot">
    <div className="section-title-row"><h2><FlaskConical size={20} /> Trained regional pilot</h2><button className="ghost-button" onClick={() => { onSelect(report.areaId); document.getElementById("map-section")?.scrollIntoView({ behavior: "smooth" }); }}><MapPin size={15} /> View Hoskote</button></div>
    <h3>{report.name}</h3><p>{report.scope}. {report.task}.</p>
    <div className="pilot-metrics"><div><small>Algorithm</small><strong>{report.algorithm}</strong></div><div><small>Train: {report.trainYears}</small><strong>{report.trainRows} records</strong></div><div><small>Test: {report.testYears}</small><strong>{report.testRows} records</strong></div><div><small>Crop coverage</small><strong>{report.crops.length} crops</strong></div><div><small>Model MAE / median baseline</small><strong>{report.mae} / {report.baselineMae}</strong></div><div><small>Model RMSE / median baseline</small><strong>{report.rmse} / {report.baselineRmse}</strong></div><div><small>Held-out R²</small><strong>{report.r2}</strong></div></div>
    <p className="pilot-verdict">{report.beatsBaseline ? `Held-out MAE is ${Math.round((1 - report.mae / report.baselineMae) * 100)}% lower than the crop-season median baseline.` : "The model does not beat the crop-season historical median."} {report.r2 < 0 ? "Negative R² indicates weak generalization; more data and validation are needed." : "R² is still modest; more regional validation is needed."} These are historical one-step estimates, not present-day crop recommendations.</p>
    <div className="pilot-filters"><label>Crop <select value={crop} onChange={event => setCrop(event.target.value)}>{report.crops.map(name => <option key={name}>{name}</option>)}</select></label><label>Season <select value={activeSeason} onChange={event => setSeason(event.target.value)}>{seasons.map(name => <option key={name}>{name}</option>)}</select></label><a className="ghost-button" href={`${import.meta.env.BASE_URL}data/pilot-model.json`} download>Evaluation JSON</a></div>
    <ResponsiveContainer width="100%" height={260}><LineChart data={rows} margin={{ right: 15, top: 15 }}><CartesianGrid stroke="var(--line)" strokeDasharray="3 3" /><XAxis dataKey="year" /><YAxis /><Tooltip /><Legend /><Line dataKey="observed" name="Observed yield index" stroke="var(--chart-score)" strokeWidth={2} /><Line dataKey="predicted" name="Model estimate" stroke="var(--chart-heat)" strokeWidth={2} /><Line dataKey="baseline" name="Historical median" stroke="var(--chart-flood)" strokeDasharray="5 5" /></LineChart></ResponsiveContainer>
    <p>Index 1.0 is the training-period median yield of the same crop and season. Scores are not directly comparable as tonnes/ha or profits across crops.</p>
    <details className="more-analysis"><summary>Training evidence & limitations</summary>{report.limitations.map(note => <p key={note}>{note}</p>)}{report.sources.map(source => <p key={source.url}><a href={source.url} target="_blank" rel="noreferrer">{source.name}</a></p>)}</details>
  </section>;
}
