# Smart Agricultural Climate Risk Visualization - BAIP508

Frontend-only climate-risk dashboard for Karnataka/India agricultural screening. The app reads static JSON/GeoJSON from `public/data`, and it can also analyze a clicked point anywhere on the map using public climate and soil APIs from the browser.

## Run Locally

Double-click:

```text
START-SMART-AGRI.bat
```

It installs dependencies if needed, starts the local frontend server, and opens the website.

Manual option:

```bash
npm install
npm run dev
```

Then open `http://127.0.0.1:5173/`.

This version does not require a local Python backend. It reads static files from `public/data` and requests public weather and soil APIs in the browser for clicked-point analysis.

## Map Dashboard

The dashboard opens in deep-brown dark mode. The sun/moon control switches to light mode and remembers the choice on this browser. Satellite imagery is the default; the map layer control also offers OpenStreetMap.

Select a saved area or click a point to update the area-condition sidebar and crop suitability card. Choose a crop in the sidebar to see its conditions, suitability and constraints on the map. Search covers saved areas. The default risk assessment uses fixed hazard weights. Enable Scenario mode to explore alternate importance and rainfall/temperature assumptions; switching it off restores the defaults. Scenario controls affect risk estimates, not climate observations or crop rankings.

Clicking a boxed area or choosing a saved-area search result loads its prepared snapshot immediately, without calling the external data services. Clicks outside the boxes request observations at the clicked coordinates. Climate and soil services are checked independently: when one fails, the selected point still shows available observations and a retry action. Crop rankings and combined risk/advice are withheld until both inputs are available; data from a previous selection are never substituted. SoilGrids availability can vary.

Crop fit is a rule-based index out of 100, not a probability of successful harvest. Temperature, rainfall and pH scores vary within each catalogue range using its midpoint as a simplified proxy; being anywhere inside a broad range no longer automatically gives full marks. These assumptions need growing-season calibration.

Clicked-place names use [Photon](https://github.com/komoot/photon) reverse geocoding with OpenStreetMap data. Names describe the nearest mapped locality within 5 km, not certified boundaries. Repeated lookups are cached in the browser session; failures retain coordinates and do not block agronomic analysis. The public demo is suitable for modest academic traffic and has no availability guarantee. Use a dedicated Photon endpoint for larger deployments.

Satellite imagery: [Esri World Imagery](https://doc.arcgis.com/en/data-appliance/latest/imagery-elevation/world-imagery.htm), with attribution displayed on the map. Tile loading and arbitrary point analysis require internet access. Annual climate values are not current weather; soil moisture, measured pests, phosphorus and potassium are not currently provided. Sample polygons are not official administrative or field boundaries. Point results use coarse climate/soil grids, not a measured surrounding-field survey.

Optional browser smoke check (requires Playwright with Chromium installed): `node scripts/check-dashboard.cjs`. Set `APP_URL` for a different local port and `PLAYWRIGHT_MODULE` if using a bundled Playwright installation. API success/error and rapid-click checks use test fixtures.

Live service and point-selection check: `node scripts/check-point-network.cjs` against the Vite development server. This requires internet and public service availability.

## Trained Regional Pilot

An offline Random Forest yield-index experiment for Bengaluru Rural is included, with Hoskote as the regional climate proxy. The dashboard's **Trained regional pilot** section displays the actual temporal hold-out evaluation and observed-versus-predicted chart. Current results show weak generalization, not a production-ready recommendation model. See [training methodology and demo steps](ml/README.md).

The map crop screen now uses a shared 25-crop catalogue, excludes unsupported cold/high-altitude conditions, and permits no recommendation rather than always returning a top crop. Failed point requests hide the previous location's recommendations. `npm run test:crops` checks these guards; `npm run rerank:data` updates saved crop lists without new API calls.

## India District Crop Association Model

`ml/train_district_crop_model.py` trains a multi-label Random Forest on the supplied `ml/data/india_districts_crops_suitability.xlsx` and writes static predictions to `public/data/india-district-crop-model.json`. The input workbook has 778 district rows and a `major_crops_grown` label list. It does **not** include yield observations, observation years or source citations, so this model estimates association with the workbook's crop lists. It is not a crop-suitability, yield, profitability or harvest-success model. The workbook's `top_matched_crops_auto` output is not used as a target.

Training/evaluation uses 592 train and 186 held-out districts, with entire states held out from training. Current label metrics are micro-F1 0.567, macro-F1 0.297, and top-3 label recall 0.421. These are matches against the workbook labels, whose provenance is not documented; they are not validated agronomic accuracy. The UI displays this limitation and the crop-model scores separately from the rule-based suitability screen.

When a user clicks an arbitrary map point, Photon/OpenStreetMap reverse geocoding identifies its district/state. The app lazily loads the precomputed district model JSON and returns the matching district's learned crop associations; no Python backend runs in production. If the district cannot be matched, the district model is not applied. A small verified evidence file supplements the workbook for The Nilgiris: the district horticulture department documents tea at higher elevations and coffee at mid-elevations, and the Coffee Board publishes Nilgiris coffee production. Those source links appear in the UI.

To retrain locally:

```powershell
python -m pip install --target .ml-packages -r ml/requirements.txt
python ml/train_district_crop_model.py
```

The file must be replaced with a properly sourced version to improve the model. For a defensible yield model, add district/taluk × crop × season × year production and area outcomes, then join weather and soil for the same crop period. Genuine local SHAP values and calibration remain future model work; the current dashboard's existing risk-factor bars are still illustrative, not SHAP.

## Build

```bash
npm run build
```

## Refresh Real Area Data

```bash
npm run prepare:data
```

This runs `scripts/generate-area-analysis.mjs` and writes `public/data/area-analysis.json`. It retrieves the last complete calendar year of gridded historical weather; it also queries SoilGrids where its point API is available.

Current live/real inputs:

- [Open-Meteo Historical Weather API](https://open-meteo.com/en/docs/historical-weather-api) for daily temperature, precipitation, humidity and wind. This is gridded reanalysis, not a nearby station's direct measurements; the app uses the last complete calendar year.
- [Open-Meteo Forecast API](https://open-meteo.com/en/docs) for current modelled weather at a selected point.
- [ISRIC SoilGrids](https://docs.isric.org/globaldata/soilgrids/) for gridded pH, organic carbon, nitrogen, CEC and texture fractions. SoilGrids currently reports its point REST API paused; the app does not invent replacement soil values, and crop screening is withheld if required soil inputs are missing. SoilGrids raster downloads/WCS remain the planned resilient route.
- Rule-based crop suitability scoring inspired by FAO ECOCROP-style crop climate/soil constraints.

The script keeps the deployed app static: collect data offline, commit the generated JSON, then deploy. Live current-weather requests still need internet access in the browser.

**Data-integrity status:** climate and current weather are real public gridded API data. SoilGrids values are modelled global-grid estimates and its point REST API is currently paused according to [ISRIC's service notice](https://docs.isric.org/globaldata/soilgrids/). Saved-area risk, exposure, vulnerability and SHAP-style factors still include illustrative project values; they are not a real trained risk model or SHAP output. The UI labels the score as a prototype index. Replace those fields only after loading verified administrative boundaries and validated hazard/exposure inputs.

## Static Data Contract

Replace the placeholder files in `public/data` with precomputed ML outputs using the same IDs and field names:

- `bengaluru-regions.geojson` - currently loaded sample polygons; replace or expand with Karnataka districts, taluks, wards, or India-wide polygons using the same `id`, `name`, `taluk` properties.
- `risk-scores.json` - hazard, exposure, vulnerability, SHAP-style factor values, advice, decision tabs.
- `area-analysis.json` - per-area climate, soil/mineral indicators, crop suitability ranking, surroundings notes.

No Python server is required for deployment. Offline Python/ML can write JSON/GeoJSON into `public/data`.

## Deploy

- Vercel: import the repo, framework `Vite`, build command `npm run build`, output `dist`.
- Netlify: build command `npm run build`, publish directory `dist`.
- Cloudflare Pages: build command `npm run build`, output directory `dist`.
- GitHub Pages: run `npm run build` and publish `dist`.

## Limitation

This is a screening aid for academic planning and visualization, not a certified agricultural, insurance, or disaster-management model.
