# Bengaluru Rural / Hoskote Training Pilot

This is a trained **retrospective crop-yield index regressor**, not a validated crop recommendation classifier or a future forecast. Hoskote is the climate sampling point; production labels cover historical Bengaluru Rural district, not measured Hoskote fields. The live map's crop candidates remain a separate rule-based screen.

## Evidence

- Crop-production records: [public CSV mirror](https://github.com/dibyendubiswas1998/Crop-Production-Analysis). The mirror's provenance and units have not been independently certified. Do not describe these as locally collected or verified government observations.
- Climate: [NASA POWER daily API](https://power.larc.nasa.gov/docs/services/api/temporal/daily/), Hoskote proxy at 13.07 N, 77.80 E, 1997-2014. Climate grids are coarse.
- Target: production / area, divided by the **training-only** median for the same crop and season. This dimensionless index avoids claiming uncertain absolute yield units or comparing tonnes across different crops.
- Inputs: crop, season, seasonal rainfall, mean/max temperature, humidity, heat days and days below 1 mm rain. Production and area are not model features.
- Seasons: Kharif June-September, Rabi October-December, Summer March-May of the recorded calendar year. These are approximate windows, not crop-specific phenology. Rabi harvest-year alignment must be verified for stronger work.
- Training: 1997-2010, 292 records, 14 crops. Hold-out: complete later years 2011-2014, 80 records. No random row split that mixes the same climate-year across training and testing.
- Algorithm: scikit-learn RandomForestRegressor, 300 trees, fixed random seed. Crop/season categories, normalization and support thresholds are fitted on training data only.
- Test MAE: **0.2171** index units. Crop-season median baseline MAE: **0.2222**. Test R-squared: **-0.1096**. About 2.3% MAE improvement is small; negative R-squared indicates weak generalization. No accuracy percentage is claimed.

Low performance is an experimental finding, not a reason to hide the result. This proves the offline training/evaluation/export pipeline works; it does not establish a useful agronomic model. District boundary changes, short seasonal windows, old records, the regional climate proxy, and absent irrigation/soil/variety labels are material limitations.

## Files

- `pilot-production.csv`: cleaned district subset before training support filtering.
- `pilot-training.csv`: actual joined training/test records with features and split labels.
- `train_pilot.py`: reproducible download, preprocessing, fitting and evaluation pipeline.
- `artifacts/bengaluru-rural-yield.joblib`: fitted pipeline and crop-season medians (local only; ignored by Git).
- `../public/data/pilot-model.json`: deployed evaluation report, held-out predictions, feature importances, source URLs and SHA-256 hashes. No Python server runs on Vercel.
- `cache/`: downloaded raw crop CSV and NASA response (local only; ignored by Git).

## Reproduce

From the project root, with Python 3.12:

```powershell
python -m pip install --target .ml-packages -r ml/requirements.txt
python ml/train_pilot.py
```

For a downloaded source file: `python ml/train_pilot.py --csv "C:/path/crop_production.csv"`. Network access is needed on the first run; subsequent runs reuse the climate cache. Replacing the source requires deleting only the relevant cached source file or supplying `--csv`.

## Review Demo

Open the dashboard and scroll to **Trained regional pilot**. Show the training/test counts, dates, MAE comparison and R-squared. Select Ragi/Kharif (or another crop/season) to compare held-out observed and predicted indices. Use **View Hoskote** to return to the pilot location on the map. Distinguish the historical trained-model results from the current rule-based crop list.

For the geography regression, click a cold high-altitude location. Insufficient climate/soil observations show an unavailable state; complete cold/high-altitude observations show no supported crop recommendation. A failed request never displays the previous location's crop list.

## Crop Screen

The shared 25-crop catalogue is a simplified educational screen, informed by [FAO ECOCROP](https://www.fao.org/geospatial/data-and-tools/data-portals/ecocrop/en). Ragi constraints are informed by [the finger-millet data sheet](https://ecocrop.apps.fao.org/ecocrop/srv/en/dataSheet?id=5657); cool-season distinctions by [potato](https://ecocrop.apps.fao.org/ecocrop/srv/en/dataSheet?id=1971) and [wheat](https://ecocrop.apps.fao.org/ecocrop/srv/en/cropView?id=2114). Catalogue ranges are simplified assumptions, not faithfully reproduced species models. Annual climate is insufficient for precise planting advice; crop variety, growing-season weather, irrigation, terrain and land cover require further data.

The 3,500 m cutoff is a conservative application coverage guard, not a scientific claim that cultivation is impossible above that elevation. Some mountain crops and varieties grow above it; this prototype lacks sufficient evidence to recommend them. Crop names describe types/species, not named cultivars.

Next research step: obtain recent verified district/taluk crop-yield and sowing/harvest records, add irrigation and seasonal soil information, verify administrative changes, and evaluate on new untouched years before replacing the rule-based crop screen.

## India District Crop Association Model

`train_district_crop_model.py` trains a multi-label Random Forest using the supplied workbook stored under `ml/data`. It treats the workbook's `major_crops_grown` list as its target and evaluates by holding entire states out. Current evaluation is 592 training districts and 186 held-out districts: micro-F1 0.567, macro-F1 0.297, top-3 label recall 0.421. Source/years for the workbook's climate, soil and crop-list fields are not documented, and scores measure workbook-label agreement only.

The app reverse-geocodes a clicked point, looks up an exact district/state match, and loads precomputed model results from `public/data/india-district-crop-model.json`. This model estimates district crop-list association only. It cannot estimate expected yield or determine the best crop for a field. Verified Tea/Coffee notes for The Nilgiris are separately sourced in `data/verified-crop-evidence.json` and are not inferred by the model. No actual SHAP explanation is generated for this classifier; existing dashboard SHAP-style bars remain labeled illustrative.

Reproduce with `python ml/train_district_crop_model.py`. The training script requires the Python packages in `ml/requirements.txt`.
