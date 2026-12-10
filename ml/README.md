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

The live screen uses all 40 requirement rows from the supplied workbook's `Crops_Requirements` sheet, exported to `public/data/crop-requirements.json` by `scripts/export-crop-requirements.py`. The matcher compares seasonal temperature/rainfall and available humidity, pH, texture, elevation, frost and basic winter chill-hour estimates. It reports factor coverage and missing inputs. This is a separate transparent requirements matcher, not ML or a yield predictor. The requirements have undocumented provenance/year and are not independently validated species-response curves.

The 3,500 m cutoff is a conservative application coverage guard, not a scientific claim that cultivation is impossible above that elevation. Some mountain crops and varieties grow above it; this prototype lacks sufficient evidence to recommend them. Crop names describe types/species, not named cultivars.

Next research step: obtain recent verified district/taluk crop-yield and sowing/harvest records, add irrigation and seasonal soil information, verify administrative changes, and evaluate on new untouched years before replacing the rule-based crop screen.

## India District Crop Association Model

`train_district_crop_model.py` trains an actual binary Random Forest classifier over district–crop pairs. Features include district climate/soil and each crop's numeric requirements: min/optimal/max temperature and rainfall, humidity and pH ranges, elevation, chilling hours, duration and tolerance attributes. It also derives the distance from district conditions to crop optima/ranges. The target remains whether a crop is listed under that district's `major_crops_grown`; workbook source/year are undocumented, and absence is treated as a negative label. This learns recorded associations, not crop success or suitability.

The state-held-out evaluation has 20,720 training and 6,510 held-out district–crop examples, covering 592 train and 186 test districts. Pair F1 is 0.502, precision 0.399, recall 0.679 and top-three district crop-list recall 0.416. These metrics measure agreement with workbook labels, not agronomic validity.

The app reverse-geocodes a clicked point, looks up an exact or nearby district/state match, and loads precomputed results from `public/data/india-district-crop-model.json`. Its association panel is separate from the climate/soil requirements matcher, so crop requirement scores should be read as screening results while RF scores are learned crop-list associations. Verified Tea/Coffee notes for The Nilgiris are separately sourced and not inferred by this model. It does not currently generate SHAP explanations; dashboard SHAP-style bars remain illustrative.

Reproduce with `python scripts/export-crop-requirements.py` followed by `python ml/train_district_crop_model.py`. Install pandas and scikit-learn from `ml/requirements.txt` first. Deployment uses the generated static JSON only.

## India-wide yield model experiment

The current data inventory, data hashes, detailed evaluation and reproducible command are kept in [`REAL_DATA_TRAINING_STATUS.md`](REAL_DATA_TRAINING_STATUS.md). The production CSV has 345,407 records (1997–98 to 2020–21); the 2010–2020 NASA POWER weather extract has 104,412 district-month rows; the SoilGrids file has 790 district rows. Raw source files stay local under `ml/data/` and are ignored by Git.

The script joins yield outcomes to district-season weather using the master LGD crosswalk, records unmatched districts, and preserves missing soil values. The current master match rate is 90.68%; unmatched historic district names are not guessed into successor districts. Weather is aggregated over Kharif (June–October), Rabi (November–March across years), and Whole Year (January–December).

The experimental target is log yield relative to the training median for the same crop, season and production unit. Features include crop, season, production unit, seasonal weather and district-season weather anomalies computed using earlier years only. Soil is excluded because pH coverage is about 33%. Whole years are held out; the evaluation selects among Random Forest, Extra Trees and HistGradientBoosting only when pooled rolling validation improves RMSE by at least 5% and every validation fold beats the baseline.

Because 2020 has only 192 joined records from 12 districts, the primary holdout is 2019: 15,443 records from 640 districts, 54 crops and three seasons. The current selected Extra Trees model scores log-ratio R² **0.1616**, RMSE **0.6112**, and MAE **0.4508**; the median baseline scores R² **-0.0041**, RMSE **0.6689**, and MAE **0.4929**. Rolling validation across 2016–2018 gives 9.07% lower RMSE than baseline. This is a research prototype with one test year, not a validated yield forecast or crop-suitability/recommendation model. It is not integrated into the website.

To reproduce without rebuilding an unchanged join:

```powershell
python -u ml/train_india_yield.py --reuse-joined-audit --cv-max-train-rows 15000 --max-fit-rows 40000 --trees 80 --min-test-rows 1000 --min-test-districts 100
```

The saved join is reused only if its source hashes still match. Before website use, validate outcome provenance and units, resolve legacy district matches from an authoritative crosswalk, obtain a broader later-year test set, evaluate unseen-district performance, and inspect errors by crop and season. SoilGrids are mapped estimates, not field tests; weather is gridded API data, not station readings. Yield association does not establish climate causality, field suitability, or crop recommendations.
