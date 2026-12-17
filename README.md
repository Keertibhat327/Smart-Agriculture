# Smart Agricultural Climate Risk Visualization

**BAIP508 college project · Karnataka and India · Updated 10 December 2026**

An interactive agricultural climate-screening dashboard. Users select a saved area or search/click a location, inspect available climate and soil information, compare crop requirements, explore simplified risk scenarios, and download a report. The project also contains offline machine-learning experiments; only precomputed model outputs needed by the dashboard are shipped to the browser.

> **Scope:** This is an academic screening aid, not certified agronomic, yield, insurance, or disaster-management advice. Geographic access across India does not mean that every model is trained or validated across India.

## Contents

- [Project status](#project-status)
- [What the application does](#what-the-application-does)
- [Technology and architecture](#technology-and-architecture)
- [Repository map](#repository-map)
- [Data sources and data quality](#data-sources-and-data-quality)
- [Models and score interpretation](#models-and-score-interpretation)
- [Run locally](#run-locally)
- [Configuration](#configuration)
- [Build and data commands](#build-and-data-commands)
- [Deployment](#deployment)
- [Known limitations and next work](#known-limitations-and-next-work)
- [References](#references)

## Project status

| Area | Current status |
| --- | --- |
| Web application | React and Vite single-page app; deployed to Vercel |
| Live URL | [smart-agriclimate-live.vercel.app](https://smart-agriclimate-live.vercel.app) |
| Area analysis | Saved-area snapshots plus point-specific public climate/soil requests where services respond |
| Crop screening | Transparent, rule-based comparison against 40 supplied crop-requirement rows |
| District crop model | Offline Random Forest association model; static predictions are used by the UI when a district match exists |
| Regional yield pilot | Offline Random Forest experiment for Bengaluru Rural using Hoskote as a climate proxy; evaluation is shown in the UI |
| India-wide yield experiment | Evaluated offline; **not connected to the website** |
| AI assistant | Gemini API through `api/agri-chat.js`; server-side key required |
| Risk score / SHAP | Prototype risk formula and illustrative factor bars; no validated risk model or genuine SHAP explanations yet |

Vercel project deployments currently have Vercel SSO protection enabled. The live URL may require an authorized Vercel session. The latest production deployment uses the GitHub `main` branch.

## What the application does

### Map and area selection

- Leaflet map with satellite and street basemaps, zoom controls, selected-point marker, saved sample areas, and rainfall/radar overlays where available.
- Search for places in India; map point selection reverse-geocodes a nearby locality using Photon/OpenStreetMap.
- Saved areas load prepared snapshots. Other map selections request point-specific climate and soil information independently, show partial results when one source fails, and offer retry controls.
- A selected point is a grid-cell estimate. It does **not** survey every field in a surrounding buffer. Sample polygons are not official administrative boundaries.

### Crop and agricultural information

- Searchable crop-learning library with the 40 requirement profiles in the supplied workbook.
- Location crop screen compares climate and available soil observations with crop requirement ranges. It reports input coverage and identifies missing factors.
- District crop associations from the separate Random Forest are shown as learned associations with workbook labels, not as local suitability or yield predictions.
- Location-aware agriculture assistant can use the selected area's available data and is instructed to call out missing inputs. It is advisory and may be wrong.

### Climate risk and decisions

- Flood, heat-stress, and drought/water-stress controls; Low, Moderate, High, and Very High classes.
- Rainfall and temperature what-if controls, saved-area comparison, decision-support tabs for crop planning, irrigation, sowing window, flood preparation, heat stress, and monitoring.
- Plain-language area advice, CSV/PDF export, and SDG mapping for SDGs 2 and 13, with 6, 9, and 12 also shown.
- Responsive light and dark themes.

### Risk calculation

The prototype calculates a normalized weighted hazard estimate, then combines it with exposure and vulnerability:

```text
weighted hazard = sum(enabled hazard score × normalized user weight)
Agricultural Climate Risk Index = weighted hazard × exposure × vulnerability / 10,000
```

Each input is represented on a 0–100 scale. The default hazard weights are Flood 34%, Heat 33%, and Water stress 33%. Risk classes are Low (under 25), Moderate (25–under 50), High (50–under 75), and Very High (75–100). Weights and several hazard/exposure/vulnerability values are prototype assumptions, not trained feature importance or observed probabilities of loss.

## Technology and architecture

| Layer | Technology | Why it is used |
| --- | --- | --- |
| User interface | React 19, TypeScript 5.9, CSS | Component-based UI with typed data contracts |
| Build and development | Vite 7, npm | Fast local development and static production bundles |
| Map | Leaflet 1.9, GeoJSON | Lightweight interactive map and point selection |
| Charts | Recharts 3 | Risk, comparison, and model-evaluation charts |
| Reports | jsPDF 3 and browser CSV download | Client-side exports without a report server |
| Static data | JSON and GeoJSON under `public/data/` | Precomputed results can be replaced without changing UI interfaces |
| AI endpoint | Vercel serverless function, Google Gemini API | Keeps the Gemini key out of the browser bundle |
| Offline modeling | Python, pandas, NumPy, scikit-learn, joblib | Data joins, training, evaluation, and artifact generation outside production |
| Hosting | Vercel; compatible static build for Netlify and Cloudflare Pages | Serves the UI and static model outputs; Vercel also runs the chat function |

```text
Saved JSON / GeoJSON ──> typed data loaders ──> map, area panels, crop screens
Map click ──> Photon place lookup + Open-Meteo climate + SoilGrids soil (independent requests)
Area climate/soil ──> transparent crop-requirement rules
District match ──> precomputed Random Forest crop associations
Hazard assumptions + scenario controls ──> prototype risk formula and charts
Browser chat ──> /api/agri-chat (Vercel function) ──> Gemini API
Offline Python jobs ──> model evaluation / static JSON exports ──> production frontend
```

There is no production Python server or application database. The frontend, map, and large chart/report code are split into chunks; some data and map tiles load over the network. The application is not a fully offline PWA.

## Repository map

```text
api/agri-chat.js                 Gemini-backed serverless chat handler
legacy/                          Archived water-domain implementation
ml/README.md                     Detailed training notes, inputs, and evaluations
ml/data/                         Local raw/joined training data (ignored by Git)
ml/train_pilot.py                Bengaluru Rural retrospective yield pilot
ml/train_district_crop_model.py  District crop-list association classifier
ml/train_india_yield.py          India-wide yield experiment; not in the website
public/data/                     Static JSON/GeoJSON loaded by the application
scripts/                         Data preparation, crop export, local launcher, checks
shared/                          Shared types and analysis logic
src/                             React application, components, services, and styles
tests/                           Crop-screen unit-test fixtures and checks
START-SMART-AGRI.bat             Windows double-click local launcher
.env.example                     Names and default for local server-side settings
```

Important browser data files:

| File | Purpose |
| --- | --- |
| `public/data/area-analysis.json` | Prepared saved-area climate, soil, and analysis snapshots |
| `public/data/bengaluru-regions.geojson` | Sample map-area geometry; not official boundaries |
| `public/data/crop-requirements.json` | Exported crop requirement profiles used by the rules screen and crop library |
| `public/data/crop-catalog.json` | Crop labels and metadata |
| `public/data/india-district-crop-model.json` | Precomputed district crop-association predictions |
| `public/data/pilot-model.json` | Regional pilot evaluation and held-out predictions for display |
| `public/data/risk-scores.json` | Prototype risk, hazard, exposure, vulnerability, and advice inputs |

## Data sources and data quality

| Source | Application use | Important limitation |
| --- | --- | --- |
| [Open-Meteo Historical Weather API](https://open-meteo.com/en/docs/historical-weather-api) | Gridded historical weather for saved areas and point selections | Reanalysis/model grid, not direct local-station measurement; annual values are not current weather |
| [Open-Meteo Forecast API](https://open-meteo.com/en/docs) | Current modelled weather display | Forecast/model output; not an on-farm sensor reading |
| [NASA POWER](https://power.larc.nasa.gov/) | Historical climate series for the regional yield pilot | Coarse gridded climate proxy; pilot uses Hoskote for Bengaluru Rural labels |
| [ISRIC SoilGrids](https://docs.isric.org/globaldata/soilgrids/) | Mapped soil pH, organic carbon, nitrogen, CEC, and texture fractions where available | Modelled soil-map estimates, not field tests; public point-service availability can vary |
| [Photon / OpenStreetMap](https://github.com/komoot/photon) | Search and nearest-locality reverse geocoding | Nearest mapped name is not an official administrative boundary |
| Supplied crop suitability workbook | Numeric crop requirements and district crop-list labels | Provenance and observation year are undocumented; not independently validated |
| Public crop-production CSV mirror | Historical production/area labels for the regional yield pilot | Mirror provenance and units require independent verification |
| Esri World Imagery and OpenStreetMap tiles | Map backgrounds | Imagery is a basemap; the app does not derive crop health from these pixels |
| Project formulas and sample inputs | Risk scores, exposure, vulnerability, advice, and sample boundaries | Illustrative prototype values, not verified farm or disaster observations |

Service failures are surfaced as missing/partial information rather than fabricated soil measurements. Soil moisture, direct field tests, complete nutrient profiles (including phosphorus and potassium), official cyclone warnings, verified parcel boundaries, and measured field outcomes are not currently provided.

## Models and score interpretation

The project has several distinct calculations. Their scores must not be treated as interchangeable.

### 1. Crop-requirement screen — used for map crop rankings

Compares climate and available soil values with all 40 numeric requirement rows from the supplied workbook. The transparent rule score is **not machine learning**, not a probability, and not a yield forecast. Requirements include temperature, rainfall, humidity, soil pH, elevation, chilling hours, duration, texture, and tolerance categories where those inputs exist. Missing inputs reduce reported coverage or prevent a supported ranking. Midpoint/range scoring is a simplified screening assumption requiring agronomic calibration.

### 2. India district crop-association model — used when a district matches

`ml/train_district_crop_model.py` fits a Random Forest classifier to district–crop pairs. Features combine district climate/soil with the crop's numeric requirements and derived climate-to-requirement gaps. The label is whether the supplied workbook lists that crop among the district's major crops. The model learns **workbook crop-list associations**, not successful harvests or field-level suitability.

The recorded state-held-out evaluation has 20,720 training pairs and 6,510 held-out pairs (592 train districts and 186 test districts): pair F1 0.502, precision 0.399, recall 0.679, and top-three district crop-list recall 0.416. These figures measure agreement with workbook labels, whose source/year are unknown. They are not agronomic accuracy. Precomputed output is in `public/data/india-district-crop-model.json`.

### 3. Bengaluru Rural yield pilot — experimental, shown in the dashboard

`ml/train_pilot.py` trains a retrospective Random Forest regressor on 292 training records (1997–2010) and tests on 80 later records (2011–2014), covering 14 crops. Hoskote is the climate proxy; production labels represent Bengaluru Rural, not measured Hoskote fields. The target is a dimensionless crop/season-relative yield index, not tonnes per hectare. The updated rolling one-step model has MAE 0.1879 (median baseline 0.2222) and R² 0.0859. It remains a weak local pilot.

| Metric | Model | Historical crop/season median baseline |
| --- | ---: | ---: |
| Test MAE | 0.1879 index units | 0.2222 index units |
| Test RMSE | 0.2614 index units | 0.2815 index units |
| Test R² | 0.0859 | — |

The one-step holdout uses the previous observed crop-season yield for later predictions. R² remains modest, so this is not a dependable crop forecast. Details and commands are in [`ml/README.md`](ml/README.md).

### 4. India-wide yield experiment — not integrated into the website

`ml/train_india_yield.py` joins production outcomes to seasonal weather via district reconciliation. The updated one-step model includes the most recent earlier yield for the same district, crop, season, and production unit. On a 2019 temporal holdout of 15,443 records across 640 districts, 54 crops, and three seasons, Extra Trees achieved log-ratio R² **0.5647**, RMSE **0.4404**, and MAE **0.2841**; the median baseline achieved R² -0.0041, RMSE 0.6689, and MAE 0.4929. All 2016–2018 validation folds beat baseline RMSE. This is a broader India-wide model and a different target from the Bengaluru pilot; scores are not directly comparable. Prior observed yield must be available, so this is not a multi-year forecast. It remains evaluation-only, is not connected to the website, and does not make crop recommendations. Detailed metrics and sources are in [`ml/india-yield-evaluation.json`](ml/india-yield-evaluation.json).

### SHAP and explanations

The risk factor bars in the dashboard are illustrative. They are **not SHAP** and do not establish causality. The pilot report may include tree impurity feature importances, which also are not SHAP. Genuine local SHAP explanations require a selected trained model, prediction target, compatible inputs, and validation before being presented as explanations of an outcome.

## Run locally

### Windows shortcut

Double-click:

```text
START-SMART-AGRI.bat
```

The launcher checks/prepares the local environment, starts the Vite app, and opens the browser. Visit `http://127.0.0.1:5173/` if it does not open automatically. Map tiles and live point analysis require internet access.

### Manual start

Install Node.js (LTS), then from the project root:

```powershell
npm install
npm run dev
```

Open `http://127.0.0.1:5173/`.

## Configuration

The agriculture assistant needs a Gemini API key on the **server side**. The key must never use a `VITE_` prefix or be embedded in frontend source.

For local development:

1. Copy `.env.example` to `.env.local`.
2. Set `GEMINI_API_KEY` to your key. `GEMINI_MODEL` is optional; the code default is `gemini-3.8-flash`.
3. Restart the local launcher or Vite server.

For Vercel, set `GEMINI_API_KEY` as a **Secret** for Production in Project Settings → Environment Variables. `GEMINI_MODEL` is non-secret configuration. Redeploy after changing either value so the new deployment receives it. The API route is `api/agri-chat.js`. Do not commit `.env.local` or share the key in chat.

The crop library and non-AI dashboard features work without a Gemini key. On Netlify or Cloudflare Pages, static pages can be hosted as described below, but the chat route must be adapted to that host's serverless-functions format.

## Build and data commands

| Command | Purpose |
| --- | --- |
| `npm run build` | Type-check and create the production frontend in `dist/` |
| `npm run preview` | Serve the built frontend locally |
| `npm run prepare:data` | Regenerate saved-area analysis JSON from public data services |
| `npm run export:crop-requirements` | Export crop requirement rows from the supplied workbook |
| `npm run rerank:data` | Regenerate saved-area crop rankings |
| `npm run test:crops` | Run crop-screen unit tests |
| `node scripts/check-dashboard.cjs` | Optional browser smoke check (requires Playwright/Chromium) |
| `node scripts/check-point-network.cjs` | Optional point/network check against local Vite and public APIs |

Offline model reproduction steps and their data requirements are documented in [`ml/README.md`](ml/README.md). Raw source data and fitted `.joblib` artifacts under `ml/data/` and `ml/artifacts/` are local-only/ignored; Vercel serves static model JSON, not Python inference.

## Deployment

### Vercel (current deployment)

- Project: `smart-agriclimate-live`
- Repository: `Keertibhat327/Smart-Agriculture`, branch `main`
- Framework: Vite
- Build command: `npm run build`
- Output directory: `dist`
- Production URL: [https://smart-agriclimate-live.vercel.app](https://smart-agriclimate-live.vercel.app)
- Chat function: `api/agri-chat.js`; configure `GEMINI_API_KEY` as a Production Secret and redeploy after changes.

### Other static hosts

| Host | Build command | Publish/output directory | Chat support |
| --- | --- | --- | --- |
| Netlify | `npm run build` | `dist` | Adapt `api/agri-chat.js` to a Netlify Function |
| Cloudflare Pages | `npm run build` | `dist` | Adapt the chat endpoint to a Pages Function/Worker |
| GitHub Pages | `npm run build` | `dist` | Static UI only unless the API is hosted separately |

All hosts need internet access for external map tiles and live public-data requests. Keep any server key in the host's server-side environment settings.

## Known limitations and next work

1. Validate climate, soil, crop, and production data provenance, units, years, and administrative crosswalks.
2. Improve reliable Karnataka coverage first: verified district/taluk/ward boundaries and seasonal observations, with clear spatial and temporal resolution.
3. Build a yield dataset with matching district × crop × season × year outcomes and train/evaluate against temporal and spatial holdouts before product use.
4. Improve soil coverage through documented SoilGrids rasters or suitable alternatives; keep mapped estimates distinct from field tests.
5. Calibrate crop requirement rules with local agronomists and cultivar-specific evidence; abstain when required inputs are unavailable.
6. Replace prototype risk, exposure, vulnerability, and what-if assumptions with sourced hazards and validated impact labels.
7. Add validated local SHAP explanations, uncertainty, and error breakdowns by crop/season/region; never imply causality from correlation.
8. Validate farmer advice, decision-support content, accessibility, and Kannada-language workflows with intended users.
9. Add automated build/deployment checks, dataset/model version metadata, and model cards.

No farmer adoption, yield improvement, financial benefit, water savings, uptime SLA, or head-to-head competitor superiority has been measured.

## References

- NASA POWER: <https://power.larc.nasa.gov/>
- Open-Meteo APIs: <https://open-meteo.com/en/docs>
- ISRIC SoilGrids: <https://isric.org/explore/soilgrids>
- Photon geocoder: <https://github.com/komoot/photon>
- FAO ECOCROP: <https://www.fao.org/geospatial/data-and-tools/data-portals/ecocrop/en>
- Public crop-production CSV mirror: <https://github.com/dibyendubiswas1998/Crop-Production-Analysis>
- Detailed ML procedures, scores, and limitations: [`ml/README.md`](ml/README.md)
