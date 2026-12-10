"""Train the exploratory district–crop association model from the supplied workbook.

Each training example is a district/crop pair. District climate/soil attributes
and the crop's numeric requirement ranges are features; the target is whether the
workbook lists that crop as a major crop for that district. It is not a yield or
field-suitability model.
"""
import json
import re
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import f1_score, hamming_loss, precision_score, recall_score
from sklearn.model_selection import GroupShuffleSplit
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder

ROOT = Path(__file__).resolve().parents[1]
DISTRICT_INPUT = ROOT / "ml/data/districts.json"
CROP_INPUT = ROOT / "public/data/crop-requirements.json"
VERIFIED_EVIDENCE = ROOT / "ml/data/verified-crop-evidence.json"
OUTPUT = ROOT / "public/data/india-district-crop-model.json"

ALIASES = {
    "Rice (Paddy)": [r"\brice\b", r"\bpaddy\b"], "Wheat": [r"\bwheat\b"],
    "Maize (Corn)": [r"\bmaize\b", r"\bcorn\b"], "Ragi (Finger Millet)": [r"\bragi\b", r"finger millet"],
    "Bajra (Pearl Millet)": [r"\bbajra\b", r"pearl millet"], "Jowar (Sorghum)": [r"\bjowar\b", r"\bsorghum\b"],
    "Barley": [r"\bbarley\b"], "Chickpea (Bengal Gram)": [r"chickpea", r"bengal gram", r"\bgram\b"],
    "Pigeonpea (Tur / Arhar)": [r"pigeon.?pea", r"\btur\b", r"arhar"], "Green Gram (Moong)": [r"green gram", r"\bmoong\b"],
    "Black Gram (Urad)": [r"black gram", r"\burad\b"], "Lentil (Masoor)": [r"lentil", r"masoor"],
    "Groundnut (Peanut)": [r"groundnut", r"peanut"], "Soybean": [r"soybean"], "Rapeseed & Mustard": [r"rapeseed", r"mustard"],
    "Sunflower": [r"sunflower"], "Castor": [r"\bcastor\b"], "Cotton": [r"\bcotton\b"], "Jute": [r"\bjute\b"],
    "Sugarcane": [r"sugarcane"], "Potato": [r"\bpotato\b"], "Onion": [r"\bonion\b"], "Tomato": [r"\btomato\b"],
    "Chilli (Red & Green)": [r"chilli", r"chili"], "Turmeric": [r"turmeric"], "Ginger": [r"\bginger\b"],
    "Black Pepper": [r"black pepper"], "Small Cardamom": [r"small cardamom"], "Large Cardamom": [r"large cardamom", r"\bcardamom\b"],
    "Cumin (Jeera)": [r"cumin", r"jeera"], "Tea": [r"\btea\b"], "Coffee (Arabica & Robusta)": [r"\bcoffee\b"],
    "Coconut": [r"\bcoconut\b"], "Arecanut": [r"areca.?nut"], "Natural Rubber": [r"rubber"], "Mango": [r"\bmango\b"],
    "Banana": [r"\bbanana\b"], "Apple": [r"\bapple\b"], "Grapes": [r"\bgrapes?\b"],
    "Citrus (Orange / Kinnow)": [r"citrus", r"orange", r"kinnow"],
}

DISTRICT_NUMERIC = ["latitude", "longitude", "elevation_m", "annual_rainfall_mm", "tmin_c", "tmax_c", "tmean_c", "humidity_pct", "soil_ph", "organic_carbon_pct"]
REQUIREMENT_NUMERIC = ["duration_min", "duration_max", "temp_min", "temp_opt_min", "temp_opt_max", "temp_max", "rain_min", "rain_opt_min", "rain_opt_max", "rain_max", "humidity_min", "humidity_max", "ph_min", "ph_max", "elevation_min", "elevation_max", "chill_min", "chill_max"]
CATEGORICAL = ["admin_type", "agro_climatic_zone", "climate_type", "dominant_soil_type", "crop_category", "crop_season", "soil_preference", "frost_tolerance", "drought_tolerance", "waterlogging_tolerance"]


def crop_record_features(crop):
    temp, rain, duration = crop["temperatureC"], crop["rainfallMm"], crop["durationDays"]
    return {
        "duration_min": duration.get("min"), "duration_max": duration.get("max"),
        "temp_min": temp.get("minimum"), "temp_opt_min": temp["optimum"].get("min"), "temp_opt_max": temp["optimum"].get("max"), "temp_max": temp.get("maximum"),
        "rain_min": rain.get("minimum"), "rain_opt_min": rain["optimum"].get("min"), "rain_opt_max": rain["optimum"].get("max"), "rain_max": rain.get("maximum"),
        "humidity_min": crop["humidityPct"].get("min"), "humidity_max": crop["humidityPct"].get("max"),
        "ph_min": crop["soilPh"].get("min"), "ph_max": crop["soilPh"].get("max"),
        "elevation_min": crop["elevationM"].get("min"), "elevation_max": crop["elevationM"].get("max"),
        "chill_min": crop["chillHours"].get("min"), "chill_max": crop["chillHours"].get("max"),
        "crop_category": crop.get("category") or "unknown", "crop_season": crop.get("season") or "unknown",
        "soil_preference": crop.get("preferredSoilTexture") or "unknown", "frost_tolerance": crop.get("frostTolerance") or "unknown",
        "drought_tolerance": crop.get("droughtTolerance") or "unknown", "waterlogging_tolerance": crop.get("waterloggingTolerance") or "unknown",
    }


def matched_crops(text, crops):
    return [crop for crop in crops if any(re.search(pattern, str(text), re.I) for pattern in ALIASES.get(crop, [re.escape(crop)]))]


def main():
    if not DISTRICT_INPUT.exists() or not CROP_INPUT.exists():
        raise FileNotFoundError("Run `npm run export:crop-requirements` first to extract the supplied workbook.")
    districts = pd.DataFrame(json.loads(DISTRICT_INPUT.read_text(encoding="utf-8")))
    crop_payload = json.loads(CROP_INPUT.read_text(encoding="utf-8"))
    crop_records = crop_payload["crops"]
    crop_names = [crop["crop"] for crop in crop_records]
    for col in DISTRICT_NUMERIC:
        districts[col] = pd.to_numeric(districts[col], errors="coerce")
    districts = districts.dropna(subset=DISTRICT_NUMERIC + ["state_ut", "district", "major_crops_grown"]).copy().reset_index(drop=True)
    districts["_labels"] = districts["major_crops_grown"].map(lambda v: matched_crops(v, crop_names))

    evidence = json.loads(VERIFIED_EVIDENCE.read_text(encoding="utf-8")) if VERIFIED_EVIDENCE.exists() else []
    evidence_by_area = {}
    for item in evidence:
        evidence_by_area.setdefault((item["state"].casefold(), item["district"].casefold()), []).append(item)
    verified_by_row = [evidence_by_area.get((row.state_ut.casefold(), row.district.casefold()), []) for row in districts.itertuples()]
    for i, entries in enumerate(verified_by_row):
        districts.at[i, "_labels"] = sorted(set(districts.at[i, "_labels"]) | {item["crop"] for item in entries})

    pair_rows, pair_labels, pair_keys = [], [], []
    for ix, district in districts.iterrows():
        for crop in crop_records:
            f = {col: district[col] for col in DISTRICT_NUMERIC}
            f.update({col: district[col] for col in CATEGORICAL[:4]})
            f.update(crop_record_features(crop))
            # Explicit compatibility gaps make the numeric crop requirements actionable inputs.
            f["temp_to_optimum_gap"] = abs(float(district.tmean_c) - (float(f["temp_opt_min"]) + float(f["temp_opt_max"])) / 2)
            f["rain_to_optimum_gap"] = max(float(f["rain_opt_min"]) - float(district.annual_rainfall_mm), 0, float(district.annual_rainfall_mm) - float(f["rain_opt_max"]))
            f["elevation_to_range_gap"] = max(float(f["elevation_min"]) - float(district.elevation_m), 0, float(district.elevation_m) - float(f["elevation_max"]))
            pair_rows.append(f)
            pair_labels.append(int(crop["crop"] in districts.at[ix, "_labels"]))
            pair_keys.append((ix, crop["crop"]))

    pairs = pd.DataFrame(pair_rows)
    print(f"Prepared {len(pairs):,} district–crop rows; supported crop candidates: {len(crop_names)}", flush=True)
    labels = np.asarray(pair_labels, dtype=np.uint8)
    group_values = np.repeat(districts["state_ut"].to_numpy(), len(crop_records))
    train_idx, test_idx = next(GroupShuffleSplit(n_splits=1, test_size=0.22, random_state=508).split(pairs, labels, group_values))
    keep_crops = [crop for crop in crop_names if labels[[j for j, key in enumerate(pair_keys) if key[1] == crop]].sum() >= 8]
    eligible = np.array([key[1] in keep_crops for key in pair_keys])
    # Hold out whole states; retain only sufficiently represented crop labels.
    train_idx, test_idx = train_idx[eligible[train_idx]], test_idx[eligible[test_idx]]
    y_train, y_test = labels[train_idx], labels[test_idx]
    x_numeric = DISTRICT_NUMERIC + REQUIREMENT_NUMERIC + ["temp_to_optimum_gap", "rain_to_optimum_gap", "elevation_to_range_gap"]
    preprocess = ColumnTransformer([
        ("numeric", "passthrough", x_numeric),
        ("categorical", OneHotEncoder(handle_unknown="ignore", sparse_output=False), CATEGORICAL),
    ])
    pipeline = Pipeline([("preprocess", preprocess), ("classifier", RandomForestClassifier(
        n_estimators=180, max_depth=14, min_samples_leaf=3, class_weight="balanced_subsample",
        max_features=0.8, random_state=508, n_jobs=1,
    ))])
    print(f"Fitting Random Forest on {len(train_idx):,} training pairs", flush=True)
    pipeline.fit(pairs.iloc[train_idx], y_train)
    print("Training complete; scoring held-out states and preparing district rankings", flush=True)
    test_prob = pipeline.predict_proba(pairs.iloc[test_idx])[:, 1]
    test_pred = (test_prob >= 0.5).astype(np.uint8)
    # Evaluate top-three crop recovery per held-out district, using only supported labels.
    test_frame = pd.DataFrame({"district_ix": [pair_keys[i][0] for i in test_idx], "label": y_test, "prob": test_prob, "crop": [pair_keys[i][1] for i in test_idx]})
    recalls = []
    for _, rows in test_frame.groupby("district_ix"):
        actual_count = int(rows.label.sum())
        if actual_count:
            recalls.append(float(rows.nlargest(3, "prob").label.sum() / actual_count))

    all_supported = np.array([key[1] in keep_crops for key in pair_keys])
    pair_probs = pipeline.predict_proba(pairs.loc[all_supported])[:, 1]
    pair_indices = np.where(all_supported)[0]
    predictions = {}
    for pair_ix, probability in zip(pair_indices, pair_probs):
        district_ix, crop_name = pair_keys[pair_ix]
        predictions.setdefault(district_ix, []).append((crop_name, float(probability)))
    crop_by_name = {item["crop"]: item for item in crop_records}
    records = []
    for ix, row in districts.iterrows():
        ranking = sorted(predictions.get(ix, []), key=lambda item: item[1], reverse=True)[:8]
        records.append({
            "state": row.state_ut, "district": row.district, "adminType": row.admin_type,
            "districtCode": str(row.get("lgd_district_code", "")), "centroid": [round(float(row.latitude), 5), round(float(row.longitude), 5)],
            "knownMajorCrops": row._labels,
            "verifiedCrops": [{"crop": item["crop"], "elevationContext": item["elevationContext"], "source": item["source"]} for item in verified_by_row[ix]],
            "predictions": [{"crop": name, "associationScore": round(score, 4), "season": crop_by_name[name].get("season", "unknown"), "droughtTolerance": crop_by_name[name].get("droughtTolerance", "unknown"), "sourceLabelCount": int(labels[[j for j, key in enumerate(pair_keys) if key[1] == name]].sum())} for name, score in ranking],
        })

    held_states = sorted(set(group_values[test_idx]))
    train_states = sorted(set(group_values[train_idx]))
    report = {
        "modelId": "india-district-crop-requirement-association-v2",
        "algorithm": "RandomForest binary classifier over district–crop pairs",
        "trainedAt": datetime.now(timezone.utc).isoformat(),
        "dataStatus": "user-supplied workbook; provenance and observation years not documented",
        "targetMeaning": "uncalibrated vote fraction for whether the workbook lists the crop as a district major crop; not suitability, yield, or profitability",
        "trainingRows": int(len({pair_keys[i][0] for i in train_idx})), "testRows": int(len({pair_keys[i][0] for i in test_idx})),
        "trainingPairRows": int(len(train_idx)), "testPairRows": int(len(test_idx)), "trainingStates": train_states, "heldOutStates": held_states,
        "cropLabels": keep_crops,
        "metrics": {"split": "group holdout by state; no state occurs in both train and test", "threshold": 0.5,
            "pairMicroF1": round(float(f1_score(y_test, test_pred, average="binary", zero_division=0)), 4),
            "precision": round(float(precision_score(y_test, test_pred, zero_division=0)), 4),
            "recall": round(float(recall_score(y_test, test_pred, zero_division=0)), 4),
            "hammingLoss": round(float(hamming_loss(y_test, test_pred)), 4),
            "top3DistrictLabelRecall": round(float(np.mean(recalls)) if recalls else 0, 4)},
        "features": x_numeric + CATEGORICAL,
        "requirementFeaturesUsed": ["temperature minimum/optimum/maximum", "rainfall minimum/optimum/maximum", "humidity range", "soil pH range", "elevation range", "chill-hours range", "crop duration", "frost/drought/waterlogging tolerance", "climate-to-optimum mismatch features"],
        "verifiedEvidenceSources": sorted({item["source"] for item in evidence}),
        "limitations": [
            "Crop requirement numbers are used as model features, but the target labels are only district major-crop list membership.",
            "Workbook source, date and methods for district values, crop requirements and crop-list labels are not documented.",
            "Absence from the major-crop list is treated as a negative label; it does not prove a crop cannot grow there.",
            "District averages do not resolve field microclimates, terrain, irrigation, chill accumulation quality, soil depth, nutrients or farm management.",
            "Association scores are not calibrated suitability probabilities, SHAP values, yield forecasts, or certified advice.",
        ],
        "districts": records,
    }
    OUTPUT.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({"rows": len(districts), "trainPairRows": len(train_idx), "testPairRows": len(test_idx), "crops": keep_crops, "metrics": report["metrics"], "output": str(OUTPUT)}, indent=2))


if __name__ == "__main__":
    main()
