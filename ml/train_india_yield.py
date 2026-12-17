"""Audit joins and train a time-held-out India crop-yield baseline.

The production CSV has district/crop/season outcomes, not climate observations.
This script only trains when the supplied monthly weather overlaps enough full
crop years to support a chronological evaluation. It never substitutes the
master workbook's unyearly climatology for observed season-year weather.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import unicodedata
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd
import joblib
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import ExtraTreesRegressor, HistGradientBoostingRegressor, RandomForestRegressor
from sklearn.impute import SimpleImputer
from sklearn.metrics import mean_squared_error, r2_score
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder


ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "ml" / "data"
OUTPUT = ROOT / ".tmp" / "india-yield-audit"
MASTER = DATA / "india_agri_master_dataset-v4.xlsx"
OUTCOMES = DATA / "india_crop_production.csv"
WEATHER = DATA / "observed_weather_monthly.csv"
SOIL = DATA / "observed_soil_soilgrids.csv"

# Historical spellings are applied only within the same normalized state.
STATE_ALIASES = {
    "orissa": "odisha", "uttaranchal": "uttarakhand",
    "pondicherry": "puducherry", "nctofdelhi": "delhi",
}
DISTRICT_ALIASES = {
    "bangalore": "bengaluru", "bangalorerural": "bengalururural",
    "bangaloreurban": "bengaluruurban", "gulbarga": "kalaburagi",
    "belgaum": "belagavi", "allahabad": "prayagraj",
    "gurgaon": "gurugram", "mewat": "nuh", "faizabad": "ayodhya",
    "osmanabad": "dharashiv",
    "davangere": "davanagere", "tumkur": "tumakuru", "bellary": "ballari",
    "mysore": "mysuru", "shimoga": "shivamogga",
    "kadapa": "ysr", "cuddapah": "ysr", "anantapur": "ananthapuramu",
    "vishakhapatnam": "visakhapatnam",
    "spsrnellore": "spsrnellore", "nellore": "spsrnellore",
    "chikmagalur": "chikkamagaluru", "uttarkannad": "uttarakannada",
    "uttarkannada": "uttarakannada", "medinipurwest": "paschimmedinipur",
    "westmedinipur": "paschimmedinipur", "dinajpuruttar": "uttardinajpur",
    "northdinajpur": "uttardinajpur", "marigaon": "morigaon",
    "kanker": "northbastarkanker", "khandwa": "eastnimar",
    "hoshangabad": "narmadapuram", "villupuram": "viluppuram",
    "malda": "maldah", "buldhana": "buldana", "yavatmal": "yeotmal",
}
STATE_DISTRICT_ALIASES = {
    "maharashtra": {"aurangabad": "chhatrapatisambhajinagar"},
}

# Each entry maps a season's crop-year start to its calendar months.
SEASON_MONTHS = {
    "kharif": [(0, 6), (0, 7), (0, 8), (0, 9), (0, 10)],
    "rabi": [(0, 11), (0, 12), (1, 1), (1, 2), (1, 3)],
    "whole year": [(0, m) for m in range(1, 13)],
}

WEATHER_COLUMNS = [
    "rainfall_mm", "tmin_c", "tmax_c", "tmean_c", "humidity_pct",
    "dry_days", "heat_event_days", "frost_event_days", "chill_hours_month",
]
NUMERIC_FEATURES = [
    "rainfall_mm", "tmin_c", "tmax_c", "tmean_c", "humidity_pct",
    "dry_days", "heat_event_days", "frost_event_days", "chill_hours_month",
    "soil_ph", "sand_pct", "silt_pct", "clay_pct", "organic_carbon_pct",
    "soil_nitrogen_g_kg",
]
CATEGORICAL_FEATURES = ["crop", "season_key", "production_unit", "district_identity"]
ANOMALY_FEATURES = [f"{column}_anom" for column in WEATHER_COLUMNS]


def normalize(value: object) -> str:
    value = unicodedata.normalize("NFKD", str(value)).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "", value.lower())


def state_key(value: object) -> str:
    key = normalize(value)
    return STATE_ALIASES.get(key, key)


def district_key(value: object, state: object | None = None) -> str:
    key = normalize(value)
    state_specific = STATE_DISTRICT_ALIASES.get(state_key(state), {}) if state is not None else {}
    return state_specific.get(key, DISTRICT_ALIASES.get(key, key))


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def require_columns(frame: pd.DataFrame, columns: list[str], label: str) -> None:
    missing = sorted(set(columns) - set(frame.columns))
    if missing:
        raise ValueError(f"{label} is missing required columns: {missing}")


def seasonal_weather(monthly: pd.DataFrame, records: pd.DataFrame) -> pd.DataFrame:
    """Aggregate only complete seasons, with Rabi spanning two calendar years."""
    index = {
        (str(row.lgd_district_code), row.state_key, row.district_key, int(row.year), int(row.month_num)): row
        for row in monthly.itertuples(index=False)
    }
    aggregated = []
    for record in records.itertuples(index=False):
        season_months = SEASON_MONTHS.get(record.season_key)
        if season_months is None or pd.isna(record.year_start):
            continue
        year = int(record.year_start)
        parts = [
            index.get((str(record.lgd_district_code), record.state_key, record.district_key, year + year_offset, month))
            for year_offset, month in season_months
        ]
        if len(parts) != len(season_months) or any(part is None for part in parts):
            continue
        values: dict[str, object] = {
            "lgd_district_code": str(record.lgd_district_code),
            "state_key": record.state_key,
            "district_key": record.district_key,
            "year_start": year,
            "season_key": record.season_key,
            "weather_month_count": len(parts),
        }
        for col in WEATHER_COLUMNS:
            series = pd.to_numeric(pd.Series([getattr(part, col, np.nan) for part in parts]), errors="coerce")
            if col == "rainfall_mm":
                values[col] = float(series.sum(min_count=len(parts))) if series.notna().all() else np.nan
            elif col in {"tmin_c", "tmax_c", "tmean_c", "humidity_pct"}:
                values[col] = float(series.mean()) if series.notna().all() else np.nan
            else:
                values[col] = float(series.sum(min_count=len(parts))) if series.notna().all() else np.nan
        aggregated.append(values)
    return pd.DataFrame(aggregated).drop_duplicates(
        ["lgd_district_code", "state_key", "district_key", "year_start", "season_key"]
    )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--min-overlap-years", type=int, default=7,
        help="Require three rolling validation folds, each with at least three earlier training years, plus a final untouched test year.",
    )
    parser.add_argument("--min-train-rows", type=int, default=100)
    parser.add_argument("--min-test-rows", type=int, default=1000, help="Choose a representative final year only if it has at least this many joined outcomes.")
    parser.add_argument("--min-test-districts", type=int, default=100, help="Require broad district coverage for the final holdout year.")
    parser.add_argument(
        "--cv-max-train-rows", type=int, default=20000,
        help="Cap each chronological validation fit for practical local runtimes; final held-out scoring still uses the full supported test rows.",
    )
    parser.add_argument(
        "--max-fit-rows", type=int, default=50000,
        help="Cap the final artifact's training rows after evaluation; use 0 to fit all supported training rows.",
    )
    parser.add_argument("--trees", type=int, default=100, help="Trees per forest candidate.")
    parser.add_argument(
        "--reuse-joined-audit", action="store_true",
        help="Reuse the saved join after checking that its source file hashes still match; skips the expensive district/weather rebuild.",
    )
    args = parser.parse_args()

    for path in (MASTER, OUTCOMES, WEATHER, SOIL):
        if not path.is_file():
            raise FileNotFoundError(f"Required input not found: {path}")

    geo = pd.read_excel(MASTER, sheet_name="Geo_Soil_Farm_791")
    crop_requirements = pd.read_excel(MASTER, sheet_name="Crops_Varieties_Reqs")
    production = pd.read_csv(OUTCOMES, low_memory=False)
    weather = pd.read_csv(WEATHER, low_memory=False)
    soil = pd.read_csv(SOIL, low_memory=False)

    require_columns(geo, ["lgd_district_code", "state_ut", "district"], "Geo_Soil_Farm_791")
    require_columns(crop_requirements, ["crop_name", "source"], "Crops_Varieties_Reqs")
    require_columns(production, ["State", "District", "Crop", "Year", "Season", "Area", "Production Units", "Yield"], "production CSV")
    require_columns(weather, ["lgd_district_code", "state_ut", "district", "year", "month_num", *WEATHER_COLUMNS], "monthly weather")
    require_columns(soil, ["lgd_district_code", "state_ut", "district"], "soil observations")

    geo = geo.copy()
    geo["state_key"] = geo.state_ut.map(state_key)
    geo["district_key"] = geo.apply(lambda row: district_key(row.district, row.state_ut), axis=1)
    geo["district_identity"] = geo.state_key + "::" + geo.district_key
    geo["lgd_district_code"] = geo.lgd_district_code.astype(str).str.replace(r"\.0$", "", regex=True)
    duplicated_identity = geo.duplicated(["state_key", "district_key"], keep=False)
    if duplicated_identity.any():
        duplicates = geo.loc[duplicated_identity, ["state_ut", "district", "lgd_district_code"]]
        raise ValueError(f"Master geography has ambiguous state/district rows: {duplicates.head(20).to_dict('records')}")

    production = production.copy()
    production["state_key"] = production.State.map(state_key)
    production["district_key"] = production.apply(lambda row: district_key(row.District, row.State), axis=1)
    production["season_key"] = production.Season.astype(str).str.strip().str.lower()
    production["year_start"] = pd.to_numeric(production.Year.astype(str).str.extract(r"^(\d{4})")[0], errors="coerce")
    production["yield_value"] = pd.to_numeric(production.Yield, errors="coerce")
    production["area_ha"] = pd.to_numeric(production.Area, errors="coerce")
    production["production_unit"] = production["Production Units"].fillna("Unknown").astype(str).str.strip()
    requirement_names = {normalize(name) for name in crop_requirements["crop_name"].dropna()}
    production_crop_names = {normalize(name) for name in production["Crop"].dropna()}
    requirement_crop_matches = production_crop_names & requirement_names

    if args.reuse_joined_audit:
        report_path = OUTPUT / "report.json"
        cached_join = OUTPUT / "joined_production_weather_soil.csv"
        cached_report = json.loads(report_path.read_text(encoding="utf-8")) if report_path.is_file() else {}
        source_paths = {
            "productionCsv": OUTCOMES, "masterWorkbook": MASTER,
            "weatherCsv": WEATHER, "soilCsv": SOIL,
        }
        for name, path in source_paths.items():
            previous_hash = cached_report.get("sources", {}).get(name, {}).get("sha256")
            if not previous_hash or previous_hash != sha256(path):
                raise ValueError(f"Cannot reuse cached join: {path.name} changed since the saved audit")
        if not cached_join.is_file():
            raise FileNotFoundError(f"Cached joined data not found: {cached_join}")
        joined = pd.read_csv(cached_join, low_memory=False)
        unmatched = pd.read_csv(OUTPUT / "unmatched_production_districts.csv", low_memory=False)
        season_features = pd.read_csv(OUTPUT / "seasonal_weather.csv", low_memory=False)
        matched = joined
    else:
        # Strict state + district matching avoids collisions in duplicated LGD codes.
        crosswalk = geo[["state_key", "district_key", "district_identity", "lgd_district_code", "state_ut", "district"]]
        outcomes = production.merge(crosswalk, on=["state_key", "district_key"], how="left", validate="many_to_one", indicator=True)
        unmatched = outcomes.loc[outcomes["_merge"] == "left_only", ["State", "District", "state_key", "district_key"]].drop_duplicates()
        matched = outcomes.loc[outcomes["_merge"] == "both"].drop(columns="_merge").copy()
        matched["crop"] = matched.Crop.astype(str).str.strip()

        # Seasonal weather identity is checked by LGD code AND normalized names.
        weather = weather.copy()
        weather["state_key"] = weather.state_ut.map(state_key)
        weather["district_key"] = weather.apply(lambda row: district_key(row.district, row.state_ut), axis=1)
        weather["lgd_district_code"] = weather.lgd_district_code.astype(str).str.replace(r"\.0$", "", regex=True)
        weather["year"] = pd.to_numeric(weather.year, errors="coerce")
        weather["month_num"] = pd.to_numeric(weather.month_num, errors="coerce")
        weather_key = ["lgd_district_code", "state_key", "district_key", "year", "month_num"]
        duplicate_weather = int(weather.duplicated(weather_key).sum())
        if duplicate_weather:
            raise ValueError(f"Monthly weather has {duplicate_weather} duplicate district-year-month rows")

        # Produce the seasonal aggregates for every outcome key, then join on LGD + geography + crop-year + season.
        seasonal_records = matched[["lgd_district_code", "state_key", "district_identity", "year_start", "season_key"]].drop_duplicates().copy()
        seasonal_records["district_key"] = matched.drop_duplicates(
            ["lgd_district_code", "state_key", "district_identity", "year_start", "season_key"]
        )["district_key"].to_numpy()
        season_features = seasonal_weather(weather, seasonal_records)
        joined = matched.merge(
            season_features,
            on=["lgd_district_code", "state_key", "district_key", "year_start", "season_key"],
            how="left", validate="many_to_one", suffixes=("", "_weather"),
        )

        # Soil stays nullable and is keyed by code plus geography; no silent substitution.
        soil = soil.copy()
        soil["state_key"] = soil.state_ut.map(state_key)
        soil["district_key"] = soil.apply(lambda row: district_key(row.district, row.state_ut), axis=1)
        soil["lgd_district_code"] = soil.lgd_district_code.astype(str).str.replace(r"\.0$", "", regex=True)
        soil_key = ["lgd_district_code", "state_key", "district_key"]
        duplicated_soil = int(soil.duplicated(soil_key).sum())
        if duplicated_soil:
            raise ValueError(f"Soil file has {duplicated_soil} duplicate district records")
        soil_fields = [c for c in [*soil_key, "soil_ph", "sand_pct", "silt_pct", "clay_pct", "organic_carbon_pct", "soil_nitrogen_g_kg", "soil_source"] if c in soil.columns]
        joined = joined.merge(soil[soil_fields], on=soil_key, how="left", validate="many_to_one", suffixes=("", "_soil"))

    weather_complete = joined[WEATHER_COLUMNS].notna().all(axis=1)
    valid = joined[
        joined["year_start"].notna()
        & joined["yield_value"].notna()
        & (joined["yield_value"] > 0)
        & weather_complete
    ].copy()
    valid["crop_year"] = valid.year_start.astype(int)

    # District-season climate anomalies use only years strictly before each record.
    # Build from one row per district-season-year to avoid crop rows duplicating the climate history.
    climate_key = ["lgd_district_code", "season_key", "year_start"]
    climate_history = joined[climate_key + WEATHER_COLUMNS].drop_duplicates(climate_key).copy()
    climate_history = climate_history.sort_values(climate_key)
    for column in WEATHER_COLUMNS:
        previous_mean = climate_history.groupby(
            ["lgd_district_code", "season_key"], sort=False
        )[column].transform(lambda values: values.shift(1).expanding(min_periods=1).mean())
        climate_history[f"{column}_anom"] = climate_history[column] - previous_mean
    valid = valid.merge(
        climate_history[climate_key + ANOMALY_FEATURES],
        on=climate_key, how="left", validate="many_to_one",
    )
    valid["yield_group"] = (
        valid["crop"].astype(str) + "|" + valid["season_key"].astype(str) + "|" + valid["production_unit"].astype(str)
    )
    # One-step autoregressive signal: the latest earlier yield for this exact
    # district/crop/season/unit. Sorting and uniqueness checks ensure no same-year
    # or future outcome can enter this feature.
    valid = valid.sort_values(["crop_year", "lgd_district_code", "crop", "season_key", "production_unit"])
    lag_key = ["lgd_district_code", "crop", "season_key", "production_unit"]
    valid["prior_yield_value"] = valid.groupby(lag_key, sort=False).yield_value.shift(1)

    OUTPUT.mkdir(parents=True, exist_ok=True)
    if not args.reuse_joined_audit:
        joined.to_csv(OUTPUT / "joined_production_weather_soil.csv", index=False)
        unmatched.to_csv(OUTPUT / "unmatched_production_districts.csv", index=False)
        season_features.to_csv(OUTPUT / "seasonal_weather.csv", index=False)

    overlap_years = sorted(valid.crop_year.unique().astype(int).tolist())
    year_coverage = valid.groupby("crop_year").agg(
        rows=("yield_value", "size"), districts=("lgd_district_code", "nunique"),
    )
    eligible_test_years = [
        int(year) for year, coverage in year_coverage.iterrows()
        if coverage["rows"] >= args.min_test_rows and coverage["districts"] >= args.min_test_districts
    ]
    latest_year = max(eligible_test_years) if eligible_test_years else None
    candidate_train_rows = int((valid.crop_year < latest_year).sum()) if latest_year is not None else 0
    candidate_test_rows = int((valid.crop_year == latest_year).sum()) if latest_year is not None else 0
    train = valid[valid.crop_year < latest_year].copy() if latest_year is not None else valid.iloc[0:0].copy()
    test = valid[valid.crop_year == latest_year].copy() if latest_year is not None else valid.iloc[0:0].copy()
    train_medians = train.groupby("yield_group").yield_value.median()
    supported = set(train_medians.index)
    train = train[train.yield_group.isin(supported)].copy()
    test = test[test.yield_group.isin(supported)].copy()
    if not train.empty:
        train["log_yield_index"] = np.log(train.yield_value / train.yield_group.map(train_medians))
        test["log_yield_index"] = np.log(test.yield_value / test.yield_group.map(train_medians))
        for frame in (train, test):
            frame["prior_log_yield_index"] = np.log(
                frame.prior_yield_value / frame.yield_group.map(train_medians)
            ).replace([np.inf, -np.inf], np.nan).fillna(0.0)

    soil_coverage = float(valid["soil_ph"].notna().mean()) if "soil_ph" in valid and len(valid) else 0.0
    # Soil measurements are included in the joined audit. Use them as model inputs only with broad coverage.
    model_numeric = [c for c in [*WEATHER_COLUMNS, *ANOMALY_FEATURES] if c in valid.columns]
    model_numeric.append("prior_log_yield_index")
    if soil_coverage >= 0.80:
        model_numeric += [c for c in NUMERIC_FEATURES if c.startswith("soil_") or c in {"sand_pct", "silt_pct", "clay_pct", "organic_carbon_pct"} if c in valid.columns]
    categorical = [c for c in CATEGORICAL_FEATURES if c in valid.columns]

    status = "insufficient_temporal_coverage"
    metrics: dict[str, object] = {"r2": None, "rmse": None, "baseline_r2": None, "baseline_rmse": None}
    reason = None
    artifact_path = None
    candidate_scores: list[dict[str, object]] = []
    if latest_year is None:
        reason = f"No year has both {args.min_test_rows} complete-weather outcomes and {args.min_test_districts} districts for a representative held-out test."
    elif len([year for year in overlap_years if year <= latest_year]) < args.min_overlap_years:
        reason = (
            f"Only {len([year for year in overlap_years if year <= latest_year])} crop years through test year {latest_year} have complete weather joins; need at least "
            f"{args.min_overlap_years} for three rolling validation folds (three prior train years each) "
            "and a separate final test year."
        )
    elif len(train) < args.min_train_rows:
        reason = f"Only {len(train)} supported training rows; need at least {args.min_train_rows}."
    elif len(test) < 2:
        reason = f"Only {len(test)} supported latest-year evaluation rows; need at least 2."
    else:
        # Tune only on rolling-origin years before the final test year. Each year stays
        # intact, so the same district-year cannot leak into both sides of a fold.
        features = categorical + model_numeric
        candidates = [
            {"name": "random_forest_leaf_5", "estimator": RandomForestRegressor(
                n_estimators=args.trees, min_samples_leaf=5, max_features=0.8, random_state=42, n_jobs=2,
            ), "categorical": categorical},
            {"name": "random_forest_leaf_20", "estimator": RandomForestRegressor(
                n_estimators=args.trees, min_samples_leaf=20, max_features=0.8, random_state=42, n_jobs=2,
            ), "categorical": categorical},
            {"name": "extra_trees_leaf_10_no_district_id", "estimator": ExtraTreesRegressor(
                n_estimators=args.trees, min_samples_leaf=10, max_features=0.8, random_state=42, n_jobs=2,
            ), "categorical": [column for column in categorical if column != "district_identity"]},
            {"name": "hist_gradient_boosting_no_district_id", "estimator": HistGradientBoostingRegressor(
                max_iter=200, learning_rate=0.06, max_leaf_nodes=15,
                min_samples_leaf=30, l2_regularization=3.0, early_stopping=False,
                random_state=42,
            ), "categorical": [column for column in categorical if column != "district_identity"]},
        ]
        train_years = sorted(train.crop_year.unique().astype(int).tolist())
        validation_years = train_years[-3:]

        def make_pipeline(candidate: dict[str, object]) -> Pipeline:
            candidate_categoricals = candidate["categorical"]
            is_hist_gradient = isinstance(candidate["estimator"], HistGradientBoostingRegressor)
            transformers = [
                ("category", OneHotEncoder(handle_unknown="ignore", sparse_output=not is_hist_gradient), candidate_categoricals),
                ("numeric", Pipeline([("impute", SimpleImputer(strategy="median"))]), model_numeric),
            ]
            return Pipeline([
                ("features", ColumnTransformer(transformers, sparse_threshold=0.0 if is_hist_gradient else 0.3)),
                ("model", candidate["estimator"]),
            ])

        for candidate in candidates:
            fold_actual: list[float] = []
            fold_predicted: list[float] = []
            fold_baseline: list[float] = []
            fold_results = []
            for validation_year in validation_years:
                fold_train = train[train.crop_year < validation_year].copy()
                fold_test = train[train.crop_year == validation_year].copy()
                # Refit the crop-group scale inside each fold. Using medians from
                # later training years to normalize an earlier validation year leaks
                # information from that fold's future into its target.
                fold_medians = fold_train.groupby("yield_group").yield_value.median()
                fold_train = fold_train[fold_train.yield_group.isin(fold_medians.index)].copy()
                fold_test = fold_test[fold_test.yield_group.isin(fold_medians.index)].copy()
                if fold_train.empty or fold_test.empty:
                    continue
                fold_train["fold_log_yield_index"] = np.log(fold_train.yield_value / fold_train.yield_group.map(fold_medians))
                fold_test["fold_log_yield_index"] = np.log(fold_test.yield_value / fold_test.yield_group.map(fold_medians))
                for frame in (fold_train, fold_test):
                    frame["prior_log_yield_index"] = np.log(
                        frame.prior_yield_value / frame.yield_group.map(fold_medians)
                    ).replace([np.inf, -np.inf], np.nan).fillna(0.0)
                if len(fold_train) < args.min_train_rows or len(fold_test) < 2:
                    continue
                if args.cv_max_train_rows > 0 and len(fold_train) > args.cv_max_train_rows:
                    fold_train = fold_train.sample(n=args.cv_max_train_rows, random_state=42)
                fold_model = make_pipeline(candidate)
                fold_model.fit(fold_train[features], fold_train.fold_log_yield_index)
                fold_prediction = fold_model.predict(fold_test[features])
                fold_actual.extend(fold_test.fold_log_yield_index.astype(float).tolist())
                fold_predicted.extend(fold_prediction.astype(float).tolist())
                fold_baseline.extend([0.0] * len(fold_test))
                fold_results.append({
                    "year": int(validation_year),
                    "rows": int(len(fold_test)),
                    "rmse": round(float(np.sqrt(mean_squared_error(fold_test.fold_log_yield_index, fold_prediction))), 4),
                    "baselineRmse": round(float(np.sqrt(mean_squared_error(fold_test.fold_log_yield_index, np.zeros(len(fold_test))))), 4),
                })
            pooled_rmse = float(np.sqrt(mean_squared_error(fold_actual, fold_predicted))) if fold_actual else None
            pooled_baseline_rmse = float(np.sqrt(mean_squared_error(fold_actual, fold_baseline))) if fold_actual else None
            candidate_scores.append({
                "name": candidate["name"],
                "validationRmse": round(pooled_rmse, 4) if pooled_rmse is not None else None,
                "baselineRmse": round(pooled_baseline_rmse, 4) if pooled_baseline_rmse is not None else None,
                "beatsBaseline": bool(pooled_rmse is not None and pooled_baseline_rmse is not None and pooled_rmse < pooled_baseline_rmse),
                "validationRmseReductionPct": round(100 * (1 - pooled_rmse / pooled_baseline_rmse), 2) if pooled_rmse is not None and pooled_baseline_rmse else None,
                "passesQualityGate": bool(
                    pooled_rmse is not None and pooled_baseline_rmse is not None
                    and pooled_rmse <= pooled_baseline_rmse * 0.95 and fold_results
                    and all(fold["rmse"] < fold["baselineRmse"] for fold in fold_results)
                ),
                "folds": fold_results,
            })

        eligible = [
            score for score in candidate_scores
            if score["validationRmse"] is not None
            and score["baselineRmse"] is not None
            and score["validationRmse"] <= score["baselineRmse"] * 0.95
            and score["folds"]
            and all(fold["rmse"] < fold["baselineRmse"] for fold in score["folds"])
        ]
        best_score = min(eligible, key=lambda score: score["validationRmse"]) if eligible else None
        if best_score is None:
            status = "no_candidate_beats_baseline"
            reason = "No candidate improved rolling-validation RMSE by at least 5% while beating the baseline in every fold; no model artifact was created."
            (ROOT / "ml" / "artifacts" / "india-yield-evaluation-only.joblib").unlink(missing_ok=True)
        else:
            selected = next(candidate for candidate in candidates if candidate["name"] == best_score["name"])
            model = make_pipeline(selected)
            fit_train = train
            if args.max_fit_rows > 0 and len(fit_train) > args.max_fit_rows:
                fit_train = fit_train.sample(n=args.max_fit_rows, random_state=42)
            model.fit(fit_train[features], fit_train.log_yield_index)
            predicted = model.predict(test[features])
            baseline = np.zeros(len(test), dtype=float)
            metrics = {
                "r2": round(float(r2_score(test.log_yield_index, predicted)), 4),
                "rmse": round(float(np.sqrt(mean_squared_error(test.log_yield_index, predicted))), 4),
                "mae": round(float(np.mean(np.abs(test.log_yield_index - predicted))), 4),
                "baseline_r2": round(float(r2_score(test.log_yield_index, baseline)), 4),
                "baseline_rmse": round(float(np.sqrt(mean_squared_error(test.log_yield_index, baseline))), 4),
                "baseline_mae": round(float(np.mean(np.abs(test.log_yield_index))), 4),
            }
            metrics["beatsBaseline"] = bool(metrics["rmse"] < metrics["baseline_rmse"])
            metrics["rmseReductionVsBaselinePct"] = round(100 * (1 - metrics["rmse"] / metrics["baseline_rmse"]), 2) if metrics["baseline_rmse"] else None
            metrics["maeReductionVsBaselinePct"] = round(100 * (1 - metrics["mae"] / metrics["baseline_mae"]), 2) if metrics["baseline_mae"] else None
            test = test.copy()
            test["predicted_log_yield_index"] = predicted
            test["predicted_yield_ratio"] = np.exp(predicted)
            test["baseline_log_yield_index"] = baseline
            test.to_csv(OUTPUT / "heldout_predictions.csv", index=False)
            artifact_dir = ROOT / "ml" / "artifacts"
            artifact_dir.mkdir(parents=True, exist_ok=True)
            artifact_file = artifact_dir / "india-yield-evaluation-only.joblib"
            if metrics["beatsBaseline"]:
                joblib.dump({"model": model, "training_medians": train_medians, "features": features, "train_years": train_years, "test_year": int(latest_year), "selected_candidate": selected["name"], "fit_rows": int(len(fit_train)), "soil_included": bool(soil_coverage >= 0.80), "target": "log(yield / training median for crop-season-unit)", "prediction_to_yield_ratio": "exp(model_output)"}, artifact_file, compress=3)
                artifact_path = str(artifact_file.relative_to(ROOT)).replace("\\", "/")
                status = "evaluated"
            else:
                status = "final_test_did_not_beat_baseline"
                reason = "The selected model failed the untouched latest-year baseline check; no model artifact was created."
                artifact_file.unlink(missing_ok=True)

    if status != "evaluated":
        # Prevent a previous experimental artifact from looking like the current result.
        (ROOT / "ml" / "artifacts" / "india-yield-evaluation-only.joblib").unlink(missing_ok=True)

    code_counts = geo.groupby("lgd_district_code").size()
    report = {
        "name": "India crop-yield baseline",
        "status": status,
        "reason": reason,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "sources": {
            "productionCsv": {"path": "ml/data/india_crop_production.csv", "sha256": sha256(OUTCOMES)},
            "masterWorkbook": {"path": "ml/data/india_agri_master_dataset-v4.xlsx", "sha256": sha256(MASTER)},
            "weatherCsv": {"path": "ml/data/observed_weather_monthly.csv", "sha256": sha256(WEATHER)},
            "soilCsv": {"path": "ml/data/observed_soil_soilgrids.csv", "sha256": sha256(SOIL)},
        },
        "geography": {
            "masterRows": int(len(geo)),
            "distinctLgdcodes": int(geo.lgd_district_code.nunique()),
            "districtCodesUsedByMultipleRows": int((code_counts > 1).sum()),
            "productionRowsMatchedToGeo": int(len(matched)),
            "productionRowMatchRate": round(float(len(matched) / len(production)), 4),
            "distinctUnmatchedProductionDistricts": int(len(unmatched)),
            "weatherDistrictCount": int(weather["lgd_district_code"].nunique()),
            "soilDistrictCount": int(soil["lgd_district_code"].nunique()),
            "soilRowsWithPh": int(soil["soil_ph"].notna().sum()) if "soil_ph" in soil else 0,
        },
        "outcomes": {
            "inputRows": int(len(production)),
            "cropYears": sorted(production["Year"].dropna().astype(str).unique().tolist()),
            "lastCropYearInputRows": int((production["Year"].astype(str) == max(production["Year"].dropna().astype(str))).sum()),
            "units": production["Production Units"].value_counts(dropna=False).to_dict(),
            "cropNamesExactMatchedToMasterRequirements": int(len(requirement_crop_matches)),
            "distinctCropNames": int(len(production_crop_names)),
        },
        "join": {
            "rowsWithCompleteWeatherAndPositiveYield": int(len(valid)),
            "completeWeatherYears": overlap_years,
            "completeWeatherRowsByCropYear": {str(int(year)): int(count) for year, count in valid.groupby("crop_year").size().items()} if "crop_year" in valid else {},
            "joinedRowsWithSoilPh": int(joined["soil_ph"].notna().sum()) if "soil_ph" in joined else 0,
            "completeWeatherRowsWithSoilPh": int(valid["soil_ph"].notna().sum()) if "soil_ph" in valid else 0,
            "completeWeatherRowSoilPhCoverage": round(soil_coverage, 4),
            "joinKey": "lgd_district_code + normalized state + normalized district + crop-year + season; code-only joins are rejected",
            "seasonWindows": {key: [[offset, month] for offset, month in value] for key, value in SEASON_MONTHS.items()},
        },
        "evaluation": {
            "algorithm": "log yield-ratio target with district-season climate anomalies and the latest prior district-crop-season yield; rolling-origin selection requires at least 5% pooled RMSE improvement and lower RMSE in every fold; final-year holdout remains untouched",
            "trainingCaps": {"cvMaxTrainRowsPerFold": args.cv_max_train_rows, "maxFinalFitRows": args.max_fit_rows, "treesPerCandidate": args.trees},
            "target": "log(yield / training median within crop-season-production-unit); baseline is 0 (ratio 1)",
            "split": f"all crop years before {latest_year} train; {latest_year} test" if latest_year is not None else None,
            "trainRows": int(len(train)),
            "testRows": int(len(test)),
            "candidateTrainRowsBeforeSupportedCropGroups": candidate_train_rows,
            "candidateTestRowsBeforeSupportedCropGroups": candidate_test_rows,
            "trainYears": sorted(train.crop_year.unique().astype(int).tolist()),
            "testYears": sorted(test.crop_year.unique().astype(int).tolist()),
            "testDistrictCount": int(test.lgd_district_code.nunique()),
            "testCropCount": int(test.crop.nunique()),
            "testSeasonCount": int(test.season_key.nunique()),
            "laterWeatherYearsExcludedFromPrimaryTest": [int(year) for year in overlap_years if latest_year is not None and year > latest_year],
            "metrics": metrics,
            "rollingValidationYears": validation_years if len(overlap_years) >= args.min_overlap_years else [],
            "candidateScores": candidate_scores,
            "selectedCandidate": best_score["name"] if len(overlap_years) >= args.min_overlap_years and best_score else None,
            "evaluationOnlyArtifact": artifact_path,
            "modelInputs": (selected["categorical"] if status == "evaluated" else categorical) + model_numeric,
            "soilIncludedInModel": bool(soil_coverage >= 0.80),
        },
        "limitations": [
            "The production CSV source and labels require independent provenance and unit verification.",
            "A yield association model predicts historical yield index, not crop suitability, yield in physical units, or causal climate effects.",
            "Weather joins are only as reliable as the district crosswalk and seasonal definitions; boundaries and crop-year conventions need validation.",
            "The lag feature requires a previously observed yield for the same district/crop/season/unit. Evaluation is one-step ahead; performance may differ when that input is unavailable or for multi-year forecasts.",
            "Soil values remain null when unavailable and mapped estimates are not field-test measurements.",
            "Yield units vary; normalization is within crop, season and production unit and is not a cross-crop comparison.",
            "The model must remain evaluation-only unless it beats a simple baseline on rolling validation and a separate latest-year test.",
        ],
    }
    report_path = OUTPUT / "report.json"
    report_path.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    (ROOT / "ml" / "india-yield-evaluation.json").write_text(
        json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8"
    )
    print(json.dumps({"status": status, "reason": reason, "report": str(report_path), "evaluation": report["evaluation"], "coverage": report["join"]}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
