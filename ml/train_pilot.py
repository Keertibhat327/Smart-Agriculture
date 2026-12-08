"""Offline Bengaluru Rural retrospective crop-yield demo; no Python web server."""
import argparse
import hashlib
import io
import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / ".ml-packages"))
import joblib
import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import RandomForestRegressor
from sklearn.metrics import mean_absolute_error, r2_score
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder

SOURCE = "https://raw.githubusercontent.com/dibyendubiswas1998/Crop-Production-Analysis/main/DATA/crop_production.csv"
CACHE = ROOT / "ml/cache"
LAT, LON = 13.07, 77.80
NUMERIC = ["rain_mm", "mean_temp_c", "max_temp_c", "humidity_pct", "heat_days", "dry_days"]
MONTHS = {"Kharif": [6, 7, 8, 9], "Rabi": [10, 11, 12], "Summer": [3, 4, 5]}
CROPS = ["Ragi", "Maize", "Rice", "Groundnut", "Sunflower", "Horse-gram", "Onion", "Potato", "Dry chillies", "Moong(Green Gram)", "Urad", "Gram", "Arhar/Tur", "Sesamum", "Rapeseed &Mustard"]


def cached_download(url, filename):
    file = CACHE / filename
    if not file.exists():
        print(f"Downloading {filename}", flush=True)
        with urlopen(url, timeout=180) as response:
            file.write_bytes(response.read())
    return file.read_bytes()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--csv", help="Optional local copy with the original seven crop-production columns")
    args = parser.parse_args()
    CACHE.mkdir(parents=True, exist_ok=True)
    raw = Path(args.csv).read_bytes() if args.csv else cached_download(SOURCE, "crop_production.csv")
    df = pd.read_csv(io.BytesIO(raw))
    for key in ["State_Name", "District_Name", "Season", "Crop"]:
        df[key] = df[key].str.strip()
    df = df[(df.State_Name == "Karnataka") & (df.District_Name == "BANGALORE RURAL") & df.Crop.isin(CROPS) & df.Season.isin(MONTHS)].copy()
    for key in ["Crop_Year", "Area", "Production"]:
        df[key] = pd.to_numeric(df[key], errors="coerce")
    df = df.dropna(subset=["Crop_Year", "Area", "Production"])
    df = df[(df.Area >= 10) & (df.Production > 0)]
    df = df.groupby(["Crop_Year", "Crop", "Season"], as_index=False)[["Area", "Production"]].sum()
    df["yield_raw"] = df.Production / df.Area
    df.to_csv(ROOT / "ml/pilot-production.csv", index=False)

    url = f"https://power.larc.nasa.gov/api/temporal/daily/point?parameters=T2M,T2M_MAX,PRECTOTCORR,RH2M&community=AG&latitude={LAT}&longitude={LON}&start=19970101&end=20141231&format=JSON"
    climate_raw = cached_download(url, "hoskote-climate-1997-2014.json")
    climate = json.loads(climate_raw)["properties"]["parameter"]
    daily = pd.DataFrame(climate)
    daily.index = pd.to_datetime(daily.index, format="%Y%m%d")
    daily = daily.apply(pd.to_numeric, errors="coerce").mask(lambda x: x < -900)
    features = []
    for year, season in df[["Crop_Year", "Season"]].drop_duplicates().itertuples(index=False):
        period = daily[(daily.index.year == year) & daily.index.month.isin(MONTHS[season])]
        if period.empty or period.isna().any().any():
            raise ValueError(f"Incomplete climate data for {year}/{season}")
        features.append({"Crop_Year": year, "Season": season, "rain_mm": period.PRECTOTCORR.sum(), "mean_temp_c": period.T2M.mean(), "max_temp_c": period.T2M_MAX.max(), "humidity_pct": period.RH2M.mean(), "heat_days": int((period.T2M_MAX >= 35).sum()), "dry_days": int((period.PRECTOTCORR < 1).sum())})
    df = df.merge(pd.DataFrame(features), on=["Crop_Year", "Season"], validate="many_to_one")
    # Hold out entire years; fit crop/season normalization on training records only.
    train = df[df.Crop_Year <= 2010].copy()
    test = df[df.Crop_Year >= 2011].copy()
    medians = train.groupby(["Crop", "Season"]).yield_raw.median()
    counts = train.groupby(["Crop", "Season"]).size()
    support = counts[counts >= 5].index
    train = train.set_index(["Crop", "Season"]).loc[lambda x: x.index.isin(support)].reset_index()
    test = test.set_index(["Crop", "Season"]).loc[lambda x: x.index.isin(support)].reset_index()
    for frame in [train, test]:
        frame["yield_index"] = [row.yield_raw / medians[(row.Crop, row.Season)] for row in frame.itertuples()]
    if len(train) < 50 or len(test) < 20:
        raise ValueError("Not enough real observations for a temporal evaluation")
    preprocess = ColumnTransformer([("categories", OneHotEncoder(handle_unknown="ignore", sparse_output=False), ["Crop", "Season"]), ("climate", "passthrough", NUMERIC)])
    model = Pipeline([("features", preprocess), ("model", RandomForestRegressor(n_estimators=300, min_samples_leaf=5, max_depth=8, random_state=42, n_jobs=2))])
    columns = ["Crop", "Season"] + NUMERIC
    model.fit(train[columns], train.yield_index)
    prediction = model.predict(test[columns])
    baseline = np.ones(len(test))
    mae = mean_absolute_error(test.yield_index, prediction)
    baseline_mae = mean_absolute_error(test.yield_index, baseline)
    artifact_dir = ROOT / "ml/artifacts"
    artifact_dir.mkdir(parents=True, exist_ok=True)
    joblib.dump({"model": model, "medians": medians, "support": list(support)}, artifact_dir / "bengaluru-rural-yield.joblib")
    rows = [{"year": int(row.Crop_Year), "crop": row.Crop, "season": row.Season, "observed": round(row.yield_index, 3), "predicted": round(float(pred), 3), "baseline": 1} for row, pred in zip(test.itertuples(), prediction)]
    report = {
        "name": "Bengaluru Rural / Hoskote pilot", "areaId": "hos-03", "scope": "Historical district-level crop yield; Hoskote climate grid is a regional proxy", "algorithm": "Random Forest regression", "task": "Retrospective yield index estimation from crop, season and observed seasonal climate",
        "generatedAt": datetime.now(timezone.utc).isoformat(), "trainYears": "1997-2010", "testYears": "2011-2014", "trainRows": len(train), "testRows": len(test), "crops": sorted(train.Crop.unique().tolist()), "mae": round(float(mae), 4), "baselineMae": round(float(baseline_mae), 4), "r2": round(float(r2_score(test.yield_index, prediction)), 4), "beatsBaseline": bool(mae < baseline_mae), "predictions": rows,
        "features": columns, "featureImportance": [{"name": name, "value": round(float(value), 4)} for name, value in zip(model.named_steps["features"].get_feature_names_out(), model.named_steps["model"].feature_importances_)],
        "sources": [{"name": "Public historical crop-production CSV mirror (not independently certified)", "url": SOURCE, "sha256": hashlib.sha256(raw).hexdigest()}, {"name": "NASA POWER daily climate", "url": url, "sha256": hashlib.sha256(climate_raw).hexdigest()}],
        "limitations": ["Yield index 1.0 is the training-period median for the same crop and season; not tonnes/ha or a suitability probability.", "Public CSV provenance/units need verification against original government records; no fabricated crop labels.", "Historical district boundary changes and the coarse climate grid can affect results.", "Uses end-of-season observed weather: a retrospective experiment, not a sowing-time forecast.", "No soil, irrigation, variety, pest or market labels. Do not apply this model to other regions or claim it recommends the best crop.", "Hold-out results are reported even when the model fails to improve on the crop-season median baseline."]
    }
    (ROOT / "public/data/pilot-model.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    pd.concat([train.assign(split="train"), test.assign(split="test")]).to_csv(ROOT / "ml/pilot-training.csv", index=False)
    print(json.dumps({key: report[key] for key in ["trainRows", "testRows", "crops", "mae", "baselineMae", "r2", "beatsBaseline"]}), flush=True)


if __name__ == "__main__":
    main()
