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
import sklearn
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import RandomForestRegressor
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder

SOURCE = "https://raw.githubusercontent.com/dibyendubiswas1998/Crop-Production-Analysis/main/DATA/crop_production.csv"
CACHE = ROOT / "ml/cache"
LAT, LON = 13.07, 77.80
NUMERIC = ["rain_mm", "mean_temp_c", "max_temp_c", "humidity_pct", "heat_days", "dry_days", "prior_yield_index"]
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
    parser.add_argument("--prepared-csv", help="Reuse an already joined ml/pilot-training.csv to refit without network access")
    args = parser.parse_args()
    prepared = None
    if args.prepared_csv:
        df = pd.read_csv(args.prepared_csv)
        required = ["Crop_Year", "Crop", "Season", "yield_raw", *NUMERIC[:-1]]
        missing = sorted(set(required) - set(df.columns))
        if missing:
            raise ValueError(f"Prepared CSV is missing columns: {missing}")
        prepared = Path(args.prepared_csv).resolve()
        url = "Previously joined NASA POWER seasonal climate; see the saved pilot report for original source details."
        raw = climate_raw = b""
    else:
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
    # One-step, rolling evaluation: each row can only use the most recent prior
    # observed yield for that crop-season; no current or future outcome is used.
    history = pd.concat([train, test]).sort_values(["Crop_Year", "Crop", "Season"], kind="stable")
    history["prior_yield_raw"] = history.groupby(["Crop", "Season"]).yield_raw.shift(1)
    history["prior_yield_index"] = [
        (value / medians[(crop, season)]) if pd.notna(value) else 1.0
        for value, crop, season in zip(history.prior_yield_raw, history.Crop, history.Season)
    ]
    train = history[history.Crop_Year <= 2010].copy()
    test = history[history.Crop_Year >= 2011].copy()
    if len(train) < 50 or len(test) < 20:
        raise ValueError("Not enough real observations for a temporal evaluation")
    columns = ["Crop", "Season"] + NUMERIC

    # Choose tree leaf size only on rolling years inside the training period.
    # Each fold refits its own crop-season medians and lag normalization.
    cv_years = [year for year in range(2006, 2011) if year in set(df.Crop_Year.astype(int))]
    candidate_cv = []
    for leaf_size in (2, 5):
        actual, predicted, baseline = [], [], []
        folds = []
        for validation_year in cv_years:
            fold_train = df[df.Crop_Year < validation_year].copy()
            fold_test = df[df.Crop_Year == validation_year].copy()
            fold_medians = fold_train.groupby(["Crop", "Season"]).yield_raw.median()
            fold_counts = fold_train.groupby(["Crop", "Season"]).size()
            fold_support = fold_counts[fold_counts >= 5].index
            fold_train = fold_train.set_index(["Crop", "Season"]).loc[lambda x: x.index.isin(fold_support)].reset_index()
            fold_test = fold_test.set_index(["Crop", "Season"]).loc[lambda x: x.index.isin(fold_support)].reset_index()
            if len(fold_train) < 50 or not len(fold_test):
                continue
            fold_history = pd.concat([fold_train, fold_test]).sort_values(["Crop_Year", "Crop", "Season"], kind="stable")
            fold_history["prior_yield_raw"] = fold_history.groupby(["Crop", "Season"]).yield_raw.shift(1)
            fold_history["prior_yield_index"] = [
                (value / fold_medians[(crop, season)]) if pd.notna(value) else 1.0
                for value, crop, season in zip(fold_history.prior_yield_raw, fold_history.Crop, fold_history.Season)
            ]
            fold_history["yield_index"] = [
                row.yield_raw / fold_medians[(row.Crop, row.Season)]
                for row in fold_history.itertuples()
            ]
            fit = fold_history[fold_history.Crop_Year < validation_year]
            valid = fold_history[fold_history.Crop_Year == validation_year]
            fold_model = Pipeline([
                ("features", ColumnTransformer([
                    ("categories", OneHotEncoder(handle_unknown="ignore", sparse_output=False), ["Crop", "Season"]),
                    ("climate", "passthrough", NUMERIC),
                ])),
                ("model", RandomForestRegressor(n_estimators=300, min_samples_leaf=leaf_size, max_depth=8, random_state=42, n_jobs=2)),
            ])
            fold_model.fit(fit[columns], fit.yield_index)
            fold_prediction = fold_model.predict(valid[columns])
            fold_actual = valid.yield_index.to_numpy()
            actual.extend(fold_actual.tolist())
            predicted.extend(fold_prediction.tolist())
            baseline.extend([1.0] * len(valid))
            folds.append({
                "year": int(validation_year), "rows": int(len(valid)),
                "rmse": round(float(np.sqrt(mean_squared_error(fold_actual, fold_prediction))), 4),
                "baselineRmse": round(float(np.sqrt(mean_squared_error(fold_actual, np.ones(len(valid))))), 4),
            })
        candidate_cv.append({
            "minSamplesLeaf": leaf_size,
            "rows": len(actual),
            "mae": round(float(mean_absolute_error(actual, predicted)), 4),
            "rmse": round(float(np.sqrt(mean_squared_error(actual, predicted))), 4),
            "r2": round(float(r2_score(actual, predicted)), 4),
            "baselineMae": round(float(mean_absolute_error(actual, baseline)), 4),
            "baselineRmse": round(float(np.sqrt(mean_squared_error(actual, baseline))), 4),
            "folds": folds,
        })
    if not candidate_cv or not all(item["rows"] for item in candidate_cv):
        raise ValueError("Insufficient rolling validation rows to choose the forest leaf size")
    selected_cv = min(candidate_cv, key=lambda item: item["rmse"])
    selected_leaf_size = selected_cv["minSamplesLeaf"]
    preprocess = ColumnTransformer([("categories", OneHotEncoder(handle_unknown="ignore", sparse_output=False), ["Crop", "Season"]), ("climate", "passthrough", NUMERIC)])
    model = Pipeline([("features", preprocess), ("model", RandomForestRegressor(n_estimators=300, min_samples_leaf=selected_leaf_size, max_depth=8, random_state=42, n_jobs=2))])
    model.fit(train[columns], train.yield_index)
    prediction = model.predict(test[columns])
    baseline = np.ones(len(test))
    mae = mean_absolute_error(test.yield_index, prediction)
    baseline_mae = mean_absolute_error(test.yield_index, baseline)
    artifact_dir = ROOT / "ml/artifacts"
    artifact_dir.mkdir(parents=True, exist_ok=True)
    joblib.dump({"model": model, "medians": medians, "support": list(support), "features": columns, "sklearn_version": sklearn.__version__}, artifact_dir / "bengaluru-rural-yield.joblib")
    rows = [{"year": int(row.Crop_Year), "crop": row.Crop, "season": row.Season, "observed": round(row.yield_index, 3), "predicted": round(float(pred), 3), "baseline": 1, "priorYieldIndex": round(float(row.prior_yield_index), 3)} for row, pred in zip(test.itertuples(), prediction)]
    baseline_rmse = float(np.sqrt(np.mean((test.yield_index.to_numpy() - baseline) ** 2)))
    model_rmse = float(np.sqrt(np.mean((test.yield_index.to_numpy() - prediction) ** 2)))
    if prepared:
        previous = json.loads((ROOT / "public/data/pilot-model.json").read_text(encoding="utf-8"))
        sources = previous.get("sources", [])
    else:
        sources = [{"name": "Public historical crop-production CSV mirror (not independently certified)", "url": SOURCE, "sha256": hashlib.sha256(raw).hexdigest()}, {"name": "NASA POWER daily climate", "url": url, "sha256": hashlib.sha256(climate_raw).hexdigest()}]
    report = {
        "name": "Bengaluru Rural / Hoskote pilot", "areaId": "hos-03", "scope": "Historical district-level crop yield; Hoskote climate grid is a regional proxy", "algorithm": "Random Forest regression with prior-yield feature", "task": "One-step retrospective yield-index estimate using seasonal climate and the most recent earlier crop-season yield", "evaluationProtocol": "Chronological training through 2010; rolling one-step predictions for 2011-2014. A later held-out prediction may use an earlier observed held-out yield, but never its own or a future yield.",
        "generatedAt": datetime.now(timezone.utc).isoformat(), "trainYears": "1997-2010", "testYears": "2011-2014", "trainRows": len(train), "testRows": len(test), "crops": sorted(train.Crop.unique().tolist()), "mae": round(float(mae), 4), "baselineMae": round(float(baseline_mae), 4), "rmse": round(model_rmse, 4), "baselineRmse": round(baseline_rmse, 4), "r2": round(float(r2_score(test.yield_index, prediction)), 4), "beatsBaseline": bool(mae < baseline_mae), "sklearnVersion": sklearn.__version__, "rollingValidation": {"years": cv_years, "selectionMetric": "pooled chronological validation RMSE", "selectedMinSamplesLeaf": selected_leaf_size, "candidates": candidate_cv}, "predictions": rows,
        "features": columns, "featureImportance": [{"name": name, "value": round(float(value), 4)} for name, value in zip(model.named_steps["features"].get_feature_names_out(), model.named_steps["model"].feature_importances_)],
        "sources": sources,
        "limitations": ["Yield index 1.0 is the training-period median for the same crop and season; not tonnes/ha or a suitability probability.", "Public CSV provenance/units need verification against original government records; no fabricated crop labels.", "Historical district boundary changes and the coarse climate grid can affect results.", "Uses end-of-season observed weather and prior observed yield: a retrospective one-step estimate, not a sowing-time forecast.", "Later holdout predictions use the immediately preceding observed crop-season outcome, as in rolling evaluation; this would require that prior outcome to be available operationally.", "No soil, irrigation, variety, pest or market labels. Do not apply this model to other regions or claim it recommends the best crop.", "The model remains experimental; it is reported against the historical median baseline and has not been independently field-validated."]
    }
    (ROOT / "public/data/pilot-model.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    pd.concat([train.assign(split="train"), test.assign(split="test")]).to_csv(ROOT / "ml/pilot-training.csv", index=False)
    test.to_csv(ROOT / "ml/pilot-test-observations.csv", index=False)
    print(json.dumps({key: report[key] for key in ["trainRows", "testRows", "crops", "mae", "baselineMae", "r2", "beatsBaseline"]}), flush=True)


if __name__ == "__main__":
    main()
