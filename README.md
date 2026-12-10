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

## Crop Library and Agriculture Assistant

Use the book icon in the left rail to open the searchable crop learning library. It lists the 40 crop requirement profiles from `public/data/crop-requirements.json`. Those requirements come from the supplied workbook; source and reference year are undocumented, so the library labels them as learning context rather than verified growing instructions.

Use the chat icon to ask the location-aware agriculture assistant about the selected area. It receives the area’s available climate, soil, risk, source, and crop-screen summary, and is instructed to distinguish missing and estimated information. It is advisory and not certified agronomic guidance. Messages and selected-area context are sent to Google Gemini through the server-side route; the browser never receives the API key.

To enable chat locally, copy `.env.example` to `.env.local`, set `GEMINI_API_KEY` and `GEMINI_MODEL=gemini-3.8-flash`, then restart `START-SMART-AGRI.bat`. The Vite development server handles `/api/agri-chat` locally. For Vercel, add the same variables in Project Settings → Environment Variables and redeploy; Vercel deploys the route in `api/agri-chat.js` as a function. The crop library works without an AI key. Static hosts without serverless-function support can show the library, but the AI chat needs a compatible function endpoint.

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

The map crop screen now compares point/area observations with all 40 rows in the supplied `Crops_Requirements` workbook sheet. It uses the numeric temperature, rainfall, humidity, pH, elevation and chill-hour ranges plus soil texture, frost, drought and waterlogging tolerances when those inputs exist. Missing inputs are called out and factor coverage is displayed. The screen is a transparent requirements matcher, not ML and not a yield forecast. The separate district Random Forest provides crop-list associations only. Failed point requests hide the previous location's recommendations. `npm run export:crop-requirements` rebuilds the static crop-rules JSON from the workbook.

## India District Crop Association Model

`ml/train_district_crop_model.py` trains a Random Forest on district–crop pairs from the supplied `ml/data/india_districts_crops_suitability.xlsx` and writes static predictions to `public/data/india-district-crop-model.json`. Each pair uses district climate/soil inputs **and** the crop's numeric requirement ranges (temperature, rainfall, humidity, soil pH, elevation, chill hours, duration and tolerance categories), plus calculated climate-to-requirement gaps. It uses 778 districts and 40 crop requirement rows. The target is still only whether the workbook lists that crop as a district's major crop; it does **not** include yield or suitability labels. The workbook's `top_matched_crops_auto` output is not used as a target.

Training/evaluation holds out entire states. Current run uses 20,720 training and 6,510 held-out district–crop pairs, representing 592 training and 186 test districts. Pair F1 is 0.502, precision 0.399, recall 0.679; top-three district crop-list recall is 0.416. These measure agreement with the workbook labels, whose provenance is not documented; they are not agronomic accuracy. The UI displays this association model separately from the requirements-based crop screen.

When a user clicks an arbitrary map point, Photon/OpenStreetMap reverse geocoding identifies its district/state. The app lazily loads the precomputed district model JSON and returns the matching district's learned crop associations; no Python backend runs in production. If the district cannot be matched, the district model is not applied. A small verified evidence file supplements the workbook for The Nilgiris: the district horticulture department documents tea at higher elevations and coffee at mid-elevations, and the Coffee Board publishes Nilgiris coffee production. Those source links appear in the UI.

To retrain locally:

```powershell
python scripts/export-crop-requirements.py
python -m pip install -r ml/requirements.txt
python ml/train_district_crop_model.py
```

The exporter uses Python's standard library to extract both workbook sheets to JSON. Model training uses pandas and scikit-learn locally; deployment serves only the precomputed JSON and requires no Python server.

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
- Workbook-based crop-requirement matching, separate from the trained ML outputs and inspired by FAO ECOCROP-style screening.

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
