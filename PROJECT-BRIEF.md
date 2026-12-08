# Smart Agricultural Climate Risk Visualization

Project and portfolio brief, audited 10 November 2026. BAIP508 college project.

## Positioning

A map-based agricultural screening dashboard that combines public historical climate and estimated soil data with transparent crop rules, experimental hazard scores, scenario controls and downloadable reports. A separate offline machine-learning experiment estimates historical crop yield indices for Bengaluru Rural.

The current product demonstrates geospatial frontend engineering, external-data integration, failure handling and a reproducible ML pipeline. Validated crop recommendations, operational climate forecasting and actual SHAP explanations remain future work. Geographic map access across India does not mean validated model coverage across India.

Intended users are students, agricultural extension workers and eventually farmers comparing crop and climate constraints. No farmer adoption, yield improvement or water savings have been measured.

## Implemented experience

| Capability | Current implementation |
| --- | --- |
| Map | Leaflet satellite/street layers, zoom, scale, selected-point marker and risk-colored sample polygons |
| Saved coverage | Eight prepared areas: Yelahanka, Devanahalli, Hoskote, Anekal, Kanakapura, Nelamangala, Ramanagara and Sarjapura |
| Box selection | Loads a saved snapshot without external climate/soil calls |
| Other map clicks | Requests observations for the clicked coordinates; resolves nearby place names with Photon |
| Data failures | Independent climate/soil results, partial observations, retry, request cancellation and stale-response guards |
| Area panel | Rainfall, temperature, humidity, wind, soil properties and derived fertility/drainage labels |
| Crop catalogue | 25 crop types, with up to 10 qualifying candidates per location |
| Crop screening | Temperature, rainfall, pH and texture rules; drainage, heat and water-demand penalties |
| Unsupported conditions | Can return no recommendation for incomplete, cold, very dry or high-altitude inputs |
| Hazards | Flood, heat and drought/water-stress estimates; four risk classes |
| Scenarios | Hazard toggles/weights, rainfall and temperature adjustments, reset/default mode |
| Decision support | Crop planning, irrigation, sowing window, flood preparedness, heat stress and monitoring tabs |
| Reporting | Client-side CSV/PDF export |
| Model evaluation | Regional pilot panel with observed/predicted yield indices and baseline comparison |
| Presentation | Responsive dark/light themes, saved-area search and agricultural visual design |
| SDGs | SDG 2 and 13 emphasized, with 6, 9 and 12 also mapped |
| Local operation | Windows startup shortcut and documented build/deploy commands |

The boxes are sample boundaries, not verified administrative polygons. The displayed satellite imagery is a basemap; the app does not currently extract satellite vegetation indices or detect crop disease from it. A point query is not an analysis of all fields within a surrounding buffer.

The catalogue includes cereals, pulses, vegetables, oilseeds, forage and horticultural crops. These are crop types rather than cultivar-specific recommendations. The 25-type screen and 14-crop training dataset are separate collections.

## Technology and architecture

| Layer | Technology |
| --- | --- |
| UI | React 19, TypeScript 5.9, custom CSS and Lucide icons |
| Build | Vite 7, TypeScript checking, npm |
| Map | Leaflet 1.9, GeoJSON, Esri World Imagery and OpenStreetMap tiles |
| Charts | Recharts 3 |
| Export | jsPDF 3 and browser Blob-based CSV downloads |
| Data | Static JSON/GeoJSON, typed interfaces, browser fetch, AbortController |
| Offline ML | Python, pandas, NumPy, scikit-learn, joblib |
| Model | RandomForestRegressor with categorical preprocessing |
| Checks | Node test runner and Playwright browser scripts |
| Hosting architecture | Static Vercel build; also designed for Netlify, Cloudflare Pages and GitHub Pages |

Audit-installed versions: React 19.3.0, Vite 7.3.7, TypeScript 5.9.3, Leaflet 1.9.4, Recharts 3.10.1 and jsPDF 3.0.4. Python requirements pin scikit-learn 1.9.1 and pandas 3.0.6. The lockfile and requirements files control reproduction; these versions are observations of this workspace, not recommendations to upgrade.

```text
Prepared JSON/GeoJSON -> typed frontend loader -> saved-area map and panels
Map point -> NASA + SoilGrids + Photon -> complete or partial area observations
Complete climate/soil -> shared crop rules -> candidate crop list
Hazard inputs + scenario -> risk formula -> risk colors/charts
Historical production + seasonal climate -> offline Python training
  -> local fitted model + static evaluation JSON -> pilot evaluation panel
```

There is no application database, authentication system or always-on backend. Saved snapshots work without fetching fresh environmental data, but the application is not a fully offline PWA: map tiles and new point queries need internet. The map and pilot panel are lazy-loaded, and PDF code loads on demand. Saved GeoJSON is small and currently loaded with initial data; large-region geometry streaming remains future work.

## Data provenance

| Source | Use | Limit |
| --- | --- | --- |
| NASA POWER | Map climate for January-December 2025; historical 1997-2014 training climate | Gridded historical estimates, not live farm weather |
| ISRIC SoilGrids | Surface pH, organic carbon, nitrogen, CEC and texture fractions | Estimated 0-5 cm soil properties; service availability varies |
| Photon/OpenStreetMap | Nearest mapped locality within a 5 km search radius | Not certified administrative boundary lookup |
| Public crop-production CSV mirror | Bengaluru Rural crop area/production labels | Original provenance and units still require independent verification |
| FAO ECOCROP reference material | Informs simplified crop constraints | Catalogue ranges and scoring are application assumptions |
| Sample JSON and formulas | Boundaries, risk/exposure assumptions and derived advice | Not measured disaster probabilities or verified farm outcomes |

All eight saved analysis records are marked `real-api` in their stored metadata, with NASA/SoilGrids sources. This is stored provenance, not a fresh revalidation of every value. The offline preparation script can also generate estimated fallbacks if services fail; retain and surface its data-mode labels.

Sources: [NASA POWER](https://power.larc.nasa.gov/), [SoilGrids](https://isric.org/explore/soilgrids), [Photon](https://github.com/komoot/photon), [crop CSV mirror](https://github.com/dibyendubiswas1998/Crop-Production-Analysis), [FAO ECOCROP](https://www.fao.org/geospatial/data-and-tools/data-portals/ecocrop/en).

## What the scores mean

Crop fit weights are manually set: temperature 35%, rainfall 30%, pH 20% and texture 15%, followed by penalties. Continuous range scoring distinguishes values within acceptable bands; range midpoints are screening proxies, not validated biological optima. A 98/100 score is not a 98% success probability.

Risk uses normalized active hazard weights, initially flood 34%, heat 33% and drought 33%. With all components on 0-100 scales:

`Risk = weighted_hazard * exposure * vulnerability / 10000`

Classes are Low below 25, Moderate from 25 to below 50, High from 50 to below 75 and Very High at 75 or above. Clicked-point exposure is currently fixed at 60. Vulnerability and hazards use prototype formulas. They have not been calibrated against actual losses.

Scenario rainfall change R is in percentage points and temperature change T is in degrees Celsius. Current hazard adjustments are flood +0.28R, heat +5.5T and drought +4.5T -0.18R, clamped to 0-100. These coefficients are assumptions. Scenarios change risk estimates, not observed records or crop rankings. Hazard weights are not trained feature importance.

The risk factor chart contains illustrative contributions. The pilot exports Random Forest impurity importance. Neither is genuine SHAP. SHAP integration must explain a trained, specified prediction target and should not be presented as proof of causation.

## ML experiment and measured benchmarks

Target: production divided by area, normalized by the training-only median for each crop/season. Index 1.0 represents that historical median. It is neither tonnes per hectare nor crop suitability.

The dataset joins district production outcomes with a single Hoskote climate point. Inputs are crop, season, rainfall, mean temperature, maximum temperature, humidity, heat days and days below 1 mm rain. Soil, irrigation, variety, pests and market conditions are absent. The number of low-rain days does not measure consecutive dry-spell length.

Pipeline: categorical one-hot encoding, Random Forest with 300 trees, depth 8, minimum leaf size 5 and seed 42. Crop-season groups need at least five training records. Normalization uses training data only; whole later years are held out.

| Benchmark | Recorded result | Interpretation |
| --- | --- | --- |
| Training | 292 records, 1997-2010 | Multiple crop/season records share climate conditions |
| Test | 80 records, 2011-2014 | Temporal holdout, not a random row split |
| Crop coverage | 14 types | Regional experiment only |
| Model MAE | 0.2171 yield-index units | Average absolute prediction error |
| Historical crop-season median MAE | 0.2222 | Baseline predicts index 1 |
| Relative MAE improvement | Approximately 2.3% | Small improvement, without a confidence interval |
| Test R-squared | -0.1096 | Worse squared error than predicting the test-set mean; weak generalization |
| Crop-rule tests | 8/8 passed on 10 November 2026 | Software guards, not agronomic accuracy |
| Production build | Passed on 10 November 2026 | Compilation and bundling verified |
| Main application JS chunk | 255.96 kB raw / 79.93 kB gzip | One emitted chunk, not total initial transfer |
| Charts chunk | 401.27 kB raw / 116.11 kB gzip | Additional bundle cost |
| Map chunk | 151.80 kB raw / 44.44 kB gzip | Lazy-loaded map code |

ML metrics are from the stored October 12 experiment; this audit did not retrain it. Earlier browser checks covered desktop/mobile, saved polygon recovery, partial API results, retry, rapid clicks, exports and cold-location abstention. They were not rerun during this November audit. Previous live checks retrieved NASA climate but encountered SoilGrids timeouts; current service availability was not retested.

No measured Lighthouse score, p95 response time, uptime, farmer usage, economic benefit, irrigation saving or head-to-head competitor accuracy is available. Build time on one machine is not a user-performance benchmark.

## Competitor and reference landscape

These are adjacent commercial products for feature comparison, not systems we have independently benchmarked. Statements below come from their own product documentation reviewed on 10 November 2026.

| Reference | Documented emphasis | Our current gap / useful project direction |
| --- | --- | --- |
| [Cropin Intelligence](https://www.cropin.com/intelligent-agriculture-cloud-cropin-intelligence/) | Crop progression, yield/harvest forecasting, disease/water stress and regional risk intelligence | Our single-region experiment needs stronger labels and validation before comparable predictive claims |
| [EOSDA Crop Monitoring](https://eos.com/user-guide/crop-monitoring/) | Vegetation and water-stress layers, crop classification and weather monitoring | Our satellite map is a visual basemap; adding crop masks and vegetation time series would add analytical value |
| [CropX](https://cropx.com/cropx-platform/) | Soil/satellite/machinery data integration, irrigation planning, evapotranspiration and disease management | We have no sensors or operational irrigation model; a narrow water-budget module is a feasible future study |

There is no evidence that this project outperforms these products, or that features absent from a cited page are absent from their platform. Do not compare vendor accuracy percentages with this project's regression metrics unless targets, datasets and evaluation methods match.

## Differentiators for a portfolio

Current strengths relative to a simple crop-classification demo are the connected map workflow, multiple real data services, explicit partial-data handling, cancellation of stale requests, reusable typed data contracts, static deployment architecture, report export and a reproducible temporal ML evaluation. These are demonstrable engineering strengths, not claims of market uniqueness.

The strongest potential positioning is an explainable, uncertainty-aware regional crop-planning tool for Karnataka. Build this distinction with evidence:

- Validated local growing-season predictions with data sources and coverage visible.
- SHAP explanations tied to each crop prediction, plus uncertainty and unsupported-input warnings.
- Water availability and climate scenario comparisons that change crop-level predictions.
- Kannada/English farmer workflows tested with representative users.
- Reproducible public benchmark datasets where licensing allows, model cards and held-out evaluation.

The defensible innovation would be the regional evidence and evaluation, not simply adding a map, chatbot or SHAP chart.

## Future scope in build order

1. Verify recent official yield records, units, boundary history and season/harvest alignment. Begin with one region and a few adequately represented crops. Government DES area/production/yield reports are a candidate source: https://data.desagri.gov.in/website/crops-apy-report-web.
2. Define the decision and prediction date. A sowing-time prediction must use only information available then. The present model uses observed end-of-season weather and is retrospective.
3. Improve features: seasonal anomalies, consecutive dry spells, growth-stage extremes, irrigation and comparable soil records. Do not fabricate nutrient histories or train soil effects from a constant regional soil value.
4. Evaluate historical-median, regularized linear and tree models using rolling temporal validation plus an untouched final test. Add spatial holdouts when expanding to multiple regions. Account for shared climate years when estimating uncertainty.
5. Add genuine SHAP, prediction intervals, coverage checks and crop-specific error reports. Export results and explanation metadata to static JSON.
6. Connect validated crop outputs to map selections. Ranking crops by normalized yield alone does not establish profit or resource efficiency; those require costs, water use and appropriate outcomes.
7. Improve geographical coverage with verified boundaries, crop/land-cover masks, offline regional soil extracts and cached static datasets. Avoid dependence on one unstable public API for demonstrations.
8. Extend scenarios to model-supported crop predictions using precomputed tables. Treat out-of-range scenarios as unsupported. Keep analyst hazard weights under advanced controls.
9. Validate decision-support advice against local agronomic guidance, then add Kannada, accessibility improvements and tested farmer workflows.
10. Add CI, deployment verification, data/model versioning, a model card and a reproducible benchmark report. Expand from the pilot to Karnataka before promising India-wide model coverage.

Optional later studies: satellite vegetation anomalies, irrigation water balance, field soil-report upload, farm feedback, sowing-window forecasts and crop economics. Each needs additional data and evaluation. An LLM explanation layer is optional and should cite structured results; it cannot repair weak predictions.

## Benchmark plan for future work

The following are proposed acceptance goals, not achieved results or universal standards.

| Area | Evaluation protocol | Proposed goal |
| --- | --- | --- |
| Yield regression | Same held-out years for every model; MAE/RMSE/R2 and per-crop results | Aim for at least 10% lower MAE than the historical baseline with uncertainty reported |
| Generalization | Rolling-year evaluation and later district holdouts | Improvements persist across splits rather than one lucky test |
| Crop ranking | Expert-reviewed feasible crops; top-k precision and ranking agreement | Establish expert labels before claiming recommendation accuracy |
| Uncertainty | Prediction-interval coverage and width | Nominal 90% intervals should have roughly 90% held-out coverage, without impractically broad ranges |
| Robustness | Missing data, API timeout, rapid selections and unsupported locations | No stale location data, fabricated soil values or unsupported recommendations |
| Responsiveness | Saved-area click-to-panel p50/p95 on a fixed device and dataset | Candidate target: p95 below 300 ms after initial load |
| External services | Record per-provider success, p50/p95 and timeout rates | Report observed reliability; do not hide failures in an aggregate speed score |
| Page experience | Repeated mobile audits under documented throttling | Candidate targets: LCP <=2.5 s, INP <=200 ms, CLS <=0.1; not measured here |
| Usability | Users select an area, compare crops and explain a result | Track completion rate, time and interpretation errors before setting improvement claims |

## Resume framing

Suggested title: **Smart AgriClimate - Geospatial Agricultural Screening and ML Evaluation**.

Current defensible bullets:

- Built a React/TypeScript geospatial dashboard integrating NASA POWER and SoilGrids, supporting eight saved agricultural areas, a 25-crop screening catalogue and client-side CSV/PDF reports.
- Implemented independent API failure handling, request cancellation and stale-response protection for map-driven analysis, with browser regression checks for mobile layouts and location switching.
- Developed an offline Random Forest yield-index pipeline for 14 crops using 292 training and 80 temporally held-out records; compared performance against a crop-season historical baseline.

For an ML-focused resume, prioritize strengthening the experiment before describing prediction performance as a project achievement. If reporting the small MAE gain, also provide the task, baseline, holdout and negative R2 in the linked evaluation report. Do not write "97% accuracy", "SHAP-powered recommendations", "real-time India-wide crop prediction", "verified field soil analysis" or measured farmer benefits with the present evidence.

Possible focused portfolio extensions: (a) explainable crop-yield forecasting, emphasizing temporal validation and uncertainty; (b) resilient geospatial data delivery, emphasizing static regional datasets and measured reliability; (c) irrigation planning, emphasizing water-balance validation and water/yield tradeoffs. Choose one based on the role being targeted rather than spreading effort over all three.

## Code guide

- `src/App.tsx`: selection state, scenarios, exports and dashboard composition.
- `src/components/RiskMap.tsx`: map layers, saved polygons and point selection.
- `src/cropModel.ts`: public API requests, parsing, partial results and estimated hazards.
- `shared/cropSuitability.mjs`: shared rule-based crop ranking.
- `src/risk.ts`: scenario formulas and risk classes.
- `src/types.ts` and `src/data.ts`: frontend data contracts and static loading.
- `src/components/PointConditions.tsx`: partial-data results and retry.
- `src/components/PilotModelPanel.tsx`: model evaluation presentation.
- `ml/train_pilot.py`: offline training, temporal holdout, artifact and report generation.
- `public/data/`: deployed snapshots, crop catalogue, geometry and pilot evaluation.
- `tests/` and `scripts/check-*.cjs`: crop tests and browser checks.
- `legacy/aquavision-water/`: preserved original water-domain implementation.

The scope is best tracked through these completed and missing capabilities rather than an overall percentage: the frontend is substantially ahead of predictive validation.
