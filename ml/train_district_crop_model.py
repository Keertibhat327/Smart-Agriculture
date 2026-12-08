"""Train and export an exploratory India district crop-association model.

The supplied workbook has district environmental profiles and a comma-separated
"major_crops_grown" field, but no yield labels, data years or source citations.
This model predicts which crops the workbook lists as major in similar districts;
it does not predict yield or prove agronomic suitability.
"""
import argparse
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / ".ml-packages"))
import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import f1_score, hamming_loss, precision_score, recall_score
from sklearn.model_selection import GroupShuffleSplit
from sklearn.multioutput import MultiOutputClassifier
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder

DEFAULT_BOOK = ROOT / "ml/data/india_districts_crops_suitability.xlsx"
VERIFIED_EVIDENCE = ROOT / "ml/data/verified-crop-evidence.json"
OUTPUT = ROOT / "public/data/india-district-crop-model.json"

# Match source spellings to the 40 canonical labels in Crops_Requirements.
ALIASES = {
    "Rice (Paddy)": [r"\brice\b", r"\bpaddy\b"],
    "Wheat": [r"\bwheat\b"], "Maize (Corn)": [r"\bmaize\b", r"\bcorn\b"],
    "Ragi (Finger Millet)": [r"\bragi\b", r"finger millet"],
    "Bajra (Pearl Millet)": [r"\bbajra\b", r"pearl millet"],
    "Jowar (Sorghum)": [r"\bjowar\b", r"\bsorghum\b"], "Barley": [r"\bbarley\b"],
    "Chickpea (Bengal Gram)": [r"chickpea", r"bengal gram", r"\bgram\b"],
    "Pigeonpea (Tur / Arhar)": [r"pigeon.?pea", r"\btur\b", r"arhar"],
    "Green Gram (Moong)": [r"green gram", r"\bmoong\b"],
    "Black Gram (Urad)": [r"black gram", r"\burad\b"], "Lentil (Masoor)": [r"lentil", r"masoor"],
    "Groundnut (Peanut)": [r"groundnut", r"peanut"], "Soybean": [r"soybean"],
    "Rapeseed & Mustard": [r"rapeseed", r"mustard"], "Sunflower": [r"sunflower"],
    "Castor": [r"\bcastor\b"], "Cotton": [r"\bcotton\b"], "Jute": [r"\bjute\b"],
    "Sugarcane": [r"sugarcane"], "Potato": [r"\bpotato\b"], "Onion": [r"\bonion\b"],
    "Tomato": [r"\btomato\b"], "Chilli (Red & Green)": [r"chilli", r"chili"],
    "Turmeric": [r"turmeric"], "Ginger": [r"\bginger\b"], "Black Pepper": [r"black pepper"],
    "Small Cardamom": [r"small cardamom"], "Large Cardamom": [r"large cardamom", r"\bcardamom\b"],
    "Cumin (Jeera)": [r"cumin", r"jeera"], "Tea": [r"\btea\b"],
    "Coffee (Arabica & Robusta)": [r"\bcoffee\b"], "Coconut": [r"\bcoconut\b"],
    "Arecanut": [r"areca.?nut"], "Natural Rubber": [r"rubber"], "Mango": [r"\bmango\b"],
    "Banana": [r"\bbanana\b"], "Apple": [r"\bapple\b"], "Grapes": [r"\bgrapes?\b"],
    "Citrus (Orange / Kinnow)": [r"citrus", r"orange", r"kinnow"],
}

NUMERIC = ["latitude", "longitude", "elevation_m", "annual_rainfall_mm", "tmin_c", "tmax_c", "tmean_c", "humidity_pct", "soil_ph", "organic_carbon_pct"]
CATEGORICAL = ["admin_type", "agro_climatic_zone", "climate_type", "dominant_soil_type"]


def matched_crops(text, crops):
    value = str(text).casefold()
    found = []
    for crop in crops:
        if any(re.search(alias, value, re.I) for alias in ALIASES.get(crop, [re.escape(crop)])):
            found.append(crop)
    return found


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--workbook", type=Path, default=DEFAULT_BOOK)
    args = parser.parse_args()
    districts = pd.read_excel(args.workbook, sheet_name="Districts_India")
    crops = pd.read_excel(args.workbook, sheet_name="Crops_Requirements")
    crop_names = crops["crop_name"].astype(str).tolist()

    missing = [col for col in NUMERIC + CATEGORICAL + ["state_ut", "district", "major_crops_grown"] if col not in districts]
    if missing:
        raise ValueError(f"Workbook is missing required columns: {missing}")
    districts = districts.dropna(subset=NUMERIC + CATEGORICAL + ["state_ut", "district", "major_crops_grown"]).copy()
    districts["state_ut"] = districts["state_ut"].astype(str).str.strip()
    districts["district"] = districts["district"].astype(str).str.strip()
    districts["_labels"] = districts["major_crops_grown"].map(lambda value: matched_crops(value, crop_names))
    districts = districts[districts._labels.map(bool)].reset_index(drop=True)
    evidence = json.loads(VERIFIED_EVIDENCE.read_text(encoding="utf-8")) if VERIFIED_EVIDENCE.exists() else []
    evidence_by_area = {}
    for item in evidence:
        evidence_by_area.setdefault((item["state"].casefold(), item["district"].casefold()), []).append(item)
    verified_by_row = [evidence_by_area.get((row.state_ut.casefold(), row.district.casefold()), []) for row in districts.itertuples()]
    training_labels = [sorted(set(row_labels) | {item["crop"] for item in verified}) for row_labels, verified in zip(districts._labels, verified_by_row)]
    labels = np.array([[crop in row for crop in crop_names] for row in training_labels], dtype=np.uint8)

    groups = districts["state_ut"]
    train_idx, test_idx = next(GroupShuffleSplit(n_splits=1, test_size=0.22, random_state=508).split(districts, labels, groups))
    X = districts[NUMERIC + CATEGORICAL]
    y_train, y_test = labels[train_idx], labels[test_idx]
    # Keep only crops with both classes represented in training and at least 8 labels overall.
    keep = [i for i in range(len(crop_names)) if labels[:, i].sum() >= 8 and len(np.unique(y_train[:, i])) == 2]
    crops = crops.iloc[keep].reset_index(drop=True)
    crop_names = [crop_names[i] for i in keep]
    y_train, y_test = y_train[:, keep], y_test[:, keep]

    preprocess = ColumnTransformer([
        ("numeric", "passthrough", NUMERIC),
        ("categorical", OneHotEncoder(handle_unknown="ignore", sparse_output=False), CATEGORICAL),
    ])
    estimator = MultiOutputClassifier(RandomForestClassifier(
        n_estimators=180, max_depth=12, min_samples_leaf=3,
        class_weight="balanced", max_features=0.8, random_state=508, n_jobs=1,
    ), n_jobs=1)
    pipeline = Pipeline([("preprocess", preprocess), ("classifier", estimator)])
    pipeline.fit(X.iloc[train_idx], y_train)
    test_prob = pipeline.predict_proba(X.iloc[test_idx])
    probabilities = np.column_stack([
        probs[:, list(model.classes_).index(1)] if 1 in model.classes_ else np.zeros(len(test_idx))
        for probs, model in zip(test_prob, pipeline.named_steps["classifier"].estimators_)
    ])
    test_pred = (probabilities >= 0.5).astype(np.uint8)
    top_k = np.argsort(-probabilities, axis=1)[:, :3]
    top3_recall = float(np.mean([y_test[i, top_k[i]].sum() / max(1, y_test[i].sum()) for i in range(len(test_idx))]))

    all_prob = pipeline.predict_proba(X)
    all_prob = np.column_stack([
        probs[:, list(model.classes_).index(1)] if 1 in model.classes_ else np.zeros(len(districts))
        for probs, model in zip(all_prob, pipeline.named_steps["classifier"].estimators_)
    ])
    records = []
    for row_idx, row in districts.iterrows():
        ranking = np.argsort(-all_prob[row_idx])[:8]
        record = {
            "state": row.state_ut,
            "district": row.district,
            "adminType": row.admin_type,
            "districtCode": str(row.get("lgd_district_code", "")),
            "centroid": [round(float(row.latitude), 5), round(float(row.longitude), 5)],
            "knownMajorCrops": row._labels,
            "verifiedCrops": [{"crop": item["crop"], "elevationContext": item["elevationContext"], "source": item["source"]} for item in verified_by_row[row_idx]],
            "predictions": [{
                "crop": crop_names[i],
                "associationScore": round(float(all_prob[row_idx, i]), 4),
                "season": str(crops.iloc[i].primary_season),
                "droughtTolerance": str(crops.iloc[i].drought_tolerance),
                "sourceLabelCount": int(labels[:, i].sum()),
            } for i in ranking],
        }
        records.append(record)

    report = {
        "modelId": "india-district-major-crop-association-v1",
        "algorithm": "Multi-output Random Forest binary classifier (one output per supported crop)",
        "trainedAt": datetime.now(timezone.utc).isoformat(),
        "dataStatus": "user-supplied workbook; provenance and observation years not documented",
        "targetMeaning": "uncalibrated Random Forest vote fraction for whether a crop appears in a district major-crop list; not crop suitability, yield, or profitability",
        "trainingRows": int(len(train_idx)), "testRows": int(len(test_idx)),
        "trainingStates": sorted(districts.iloc[train_idx].state_ut.unique().tolist()),
        "heldOutStates": sorted(districts.iloc[test_idx].state_ut.unique().tolist()),
        "cropLabels": crop_names,
        "metrics": {
            "split": "group holdout by state; no state occurs in both train and test",
            "threshold": 0.5,
            "microF1": round(float(f1_score(y_test, test_pred, average="micro", zero_division=0)), 4),
            "macroF1": round(float(f1_score(y_test, test_pred, average="macro", zero_division=0)), 4),
            "precision": round(float(precision_score(y_test, test_pred, average="micro", zero_division=0)), 4),
            "recall": round(float(recall_score(y_test, test_pred, average="micro", zero_division=0)), 4),
            "hammingLoss": round(float(hamming_loss(y_test, test_pred)), 4),
            "top3LabelRecall": round(top3_recall, 4),
        },
        "features": NUMERIC + CATEGORICAL,
        "verifiedEvidenceSources": sorted({item["source"] for item in evidence}),
        "limitations": [
            "The workbook does not identify the sources, dates, methods or uncertainty for district climate and soil values or major-crop labels.",
            "This model learns workbook crop-list associations. It is not evidence that a crop is the best choice or will yield well at a clicked field.",
            "District averages cannot resolve microclimates, terrain aspects, cultivar, irrigation, chilling hours, frost, pests, soil nutrients or field management.",
            "Crops with fewer than eight district labels are withheld from the trained ranking because there is not enough workbook support.",
            "Scores must not be presented as actual SHAP values, yield, probability of harvest success, or certified agronomic advice.",
        ],
        "districts": records,
    }
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({"rows": len(districts), "train": len(train_idx), "test": len(test_idx), "crops": crop_names, "metrics": report["metrics"], "output": str(OUTPUT)}, indent=2))


if __name__ == "__main__":
    main()
