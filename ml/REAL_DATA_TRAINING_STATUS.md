# Real climate and crop-yield training checkpoint

Last completed: 10 December 2026

## Current data in this project

- `ml/data/india_crop_production.csv`: 345,407 crop outcome rows across 1997–98 through 2020–21. Its provenance and units still need independent validation.
- `ml/data/observed_weather_monthly.csv`: 104,412 district-month rows for 2010–2020, 784 district IDs. Source column identifies NASA POWER Agroclimatology API.
- `ml/data/observed_soil_soilgrids.csv`: 790 district rows, 783 district IDs. Source column identifies ISRIC SoilGrids v2.0 (0–15 cm); the six numeric soil properties are missing for 489 rows.
- `ml/data/india_agri_master_dataset-v4.xlsx`: geography crosswalk and crop requirement tables.

The two weather/soil CSVs supplied on 10 December were copied into `ml/data/`. SHA-256: weather `e626df898c8b5e9663470037a3fc0380b03b9070560c3d75957f4506b32f54d0`; soil `db79e719135d7c57d035cb8870c7a3fc54ddeeb54c8602b25b563e235608b9fc`.

## Latest join and model evaluation

Run command:

```powershell
python -u ml/train_india_yield.py --cv-max-train-rows 15000 --max-fit-rows 40000 --trees 80
```

The script creates `.tmp/india-yield-audit/report.json` and supporting audit CSVs. The model now predicts a **log yield ratio** relative to the prior training median for the same crop/season/unit; this limits domination by extreme ratios. It also uses rainfall and temperature/dryness/heat anomalies from each district-season's own strictly prior weather history. A candidate must improve pooled rolling-validation RMSE by at least 5% and beat the baseline in every fold before it can be refit.

Latest run command (uses the hash-verified saved join to avoid rebuilding it):

```powershell
python -u ml/train_india_yield.py --reuse-joined-audit --cv-max-train-rows 15000 --max-fit-rows 40000 --trees 80 --min-test-rows 1000 --min-test-districts 100
```

In the latest run:

- 313,227 production rows matched the master geography crosswalk (90.68%); 133 distinct production district names did not match and are excluded from the model join.
- 132,474 records had positive yield and complete seasonal weather joins across 2010–2020. The usable count in 2020 was only 192 because the weather file ends in 2020 and cannot complete seasons extending into 2021.
- 2020 initially appeared to be the latest test year but contained just 192 records from 12 districts, so it is now excluded from the primary score. The 2019 holdout is much broader: 15,443 outcomes across 640 districts, 54 crops, and all three seasons.
- On the 2019 holdout, selected Extra Trees model: log-ratio R² `0.1616`, RMSE `0.6112`, MAE `0.4508`; constant log-ratio median baseline: R² `-0.0041`, RMSE `0.6689`, MAE `0.4929`. RMSE fell by 8.63% and MAE by 8.54%.
- Pooled rolling-validation RMSE (2016–2018) was `0.6850` versus `0.7533` baseline (9.07% lower). The model beat the baseline in all three validation folds. A HistGradientBoosting candidate was also compared; Extra Trees remained the top candidate.
- This is a stronger and broader time-held-out result than the earlier raw-ratio/2020 evaluation, but it is still only one holdout year. Keep the model evaluation-only, not as a validated predictor.
- Soil was **not used as a model feature**: only 33.22% of complete-weather rows had soil pH, below the script's 80% coverage threshold. No soil values were invented or imputed into the source data.
- The fitted artifact is `ml/artifacts/india-yield-evaluation-only.joblib`. It predicts log relative yield; exponentiate the model output to get a ratio against the stored training median. It is not connected to the website and does not predict crop suitability, absolute yield, or causal climate effects.

Full diagnostics, candidate comparisons, fold results, data hashes, and join counts are in `.tmp/india-yield-audit/report.json`. The joined rows and unmatched districts are in the other files under `.tmp/india-yield-audit/`.

## What remains before website use

1. Validate the production CSV publisher, units, district-year labels, and crop-year/season conventions.
2. Resolve the 133 unmatched legacy district names using an authoritative district-boundary/LGD crosswalk. Do not assign split or neighboring districts by guess.
3. Extend weather through at least 2021 so 2020–21 Rabi and whole-year records can be evaluated, and preferably add more years and independent weather validation.
4. Increase soil coverage or keep soil out of the yield model. SoilGrids values are mapped estimates, not field tests.
5. Use a clearly defined suitability target and agronomic validation for crop recommendations. This yield model must not be reused as the crop-requirements scorer.
6. Re-evaluate using stronger time and district holdouts, compare multiple simple baselines, inspect per-crop errors, and require a meaningful margin before deployment. Add SHAP only after the model and feature definitions are stable; explanations will be associations, not proof of cause.
7. Integrate into the app only after those checks pass and a typed interface has been agreed. Keep current crop suitability and risk screens clearly labeled according to their actual data source.

## Resuming later

Continue from this file and `ml/train_india_yield.py`. The training/evaluation workflow is offline and does not consume Gemini API credits. The in-app Gemini chat does require a valid key and available provider quota in the local ignored `.env.local`; never commit that file. To reproduce this evaluation, run the command above from the project root. New data should replace/add files in `ml/data/`, then rerun the audit before changing the UI.
