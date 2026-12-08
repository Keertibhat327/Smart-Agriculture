from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_CELL_VERTICAL_ALIGNMENT, WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor
from docx.enum.style import WD_STYLE_TYPE
from pathlib import Path

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "Smart_Agricultural_Climate_Risk_Project_Document.docx"

GREEN = "0F5F4D"
PALE_GREEN = "EAF4EF"
LIGHT_GRAY = "F3F5F4"
BORDER = "D9D9D9"
BLACK = RGBColor(0, 0, 0)


def set_cell_shading(cell, fill):
    tc_pr = cell._tc.get_or_add_tcPr()
    shd = tc_pr.find(qn("w:shd"))
    if shd is None:
        shd = OxmlElement("w:shd")
        tc_pr.append(shd)
    shd.set(qn("w:fill"), fill)


def set_cell_border(cell, color=BORDER, size="6"):
    tc = cell._tc
    tc_pr = tc.get_or_add_tcPr()
    borders = tc_pr.first_child_found_in("w:tcBorders")
    if borders is None:
        borders = OxmlElement("w:tcBorders")
        tc_pr.append(borders)
    for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
        tag = "w:" + edge
        element = borders.find(qn(tag))
        if element is None:
            element = OxmlElement(tag)
            borders.append(element)
        element.set(qn("w:val"), "single")
        element.set(qn("w:sz"), size)
        element.set(qn("w:space"), "0")
        element.set(qn("w:color"), color)


def set_cell_margins(cell, top=100, start=120, bottom=100, end=120):
    tc = cell._tc
    tc_pr = tc.get_or_add_tcPr()
    tc_mar = tc_pr.first_child_found_in("w:tcMar")
    if tc_mar is None:
        tc_mar = OxmlElement("w:tcMar")
        tc_pr.append(tc_mar)
    for margin, value in (("top", top), ("start", start), ("bottom", bottom), ("end", end)):
        node = tc_mar.find(qn("w:" + margin))
        if node is None:
            node = OxmlElement("w:" + margin)
            tc_mar.append(node)
        node.set(qn("w:w"), str(value))
        node.set(qn("w:type"), "dxa")


def set_repeat_table_header(row):
    tr_pr = row._tr.get_or_add_trPr()
    tbl_header = OxmlElement("w:tblHeader")
    tbl_header.set(qn("w:val"), "true")
    tr_pr.append(tbl_header)


def set_font(run, name="Aptos", size=10.2, bold=False, color=None, italic=False):
    run.font.name = name
    run._element.get_or_add_rPr().get_or_add_rFonts().set(qn("w:ascii"), name)
    run._element.get_or_add_rPr().get_or_add_rFonts().set(qn("w:hAnsi"), name)
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.italic = italic
    if color:
        run.font.color.rgb = RGBColor.from_string(color)


def set_para_spacing(paragraph, before=0, after=6, line=1.12):
    fmt = paragraph.paragraph_format
    fmt.space_before = Pt(before)
    fmt.space_after = Pt(after)
    fmt.line_spacing = line


def add_hyperlink(paragraph, text, url):
    part = paragraph.part
    rel_id = part.relate_to(url, "http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink", is_external=True)
    hyperlink = OxmlElement("w:hyperlink")
    hyperlink.set(qn("r:id"), rel_id)
    new_run = OxmlElement("w:r")
    r_pr = OxmlElement("w:rPr")
    color = OxmlElement("w:color")
    color.set(qn("w:val"), "0563C1")
    r_pr.append(color)
    underline = OxmlElement("w:u")
    underline.set(qn("w:val"), "single")
    r_pr.append(underline)
    new_run.append(r_pr)
    text_node = OxmlElement("w:t")
    text_node.text = text
    new_run.append(text_node)
    hyperlink.append(new_run)
    paragraph._p.append(hyperlink)
    return hyperlink


def add_para(doc, text="", style=None, bold_lead=None, italic=False):
    p = doc.add_paragraph(style=style)
    if bold_lead and text.startswith(bold_lead):
        r = p.add_run(bold_lead)
        set_font(r, bold=True)
        r2 = p.add_run(text[len(bold_lead):])
        set_font(r2, italic=italic)
    else:
        r = p.add_run(text)
        set_font(r, italic=italic)
    set_para_spacing(p)
    return p


def add_bullets(doc, items):
    for item in items:
        p = doc.add_paragraph(style="List Bullet")
        r = p.add_run(item)
        set_font(r, size=10)
        set_para_spacing(p, after=3)


def add_numbered(doc, items):
    for item in items:
        p = doc.add_paragraph(style="List Number")
        r = p.add_run(item)
        set_font(r, size=10)
        set_para_spacing(p, after=3)


def add_table(doc, headers, rows, widths=None):
    table = doc.add_table(rows=1, cols=len(headers))
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = False
    header = table.rows[0]
    set_repeat_table_header(header)
    for i, title in enumerate(headers):
        cell = header.cells[i]
        set_cell_shading(cell, GREEN)
        set_cell_border(cell)
        set_cell_margins(cell)
        cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
        p = cell.paragraphs[0]
        p.alignment = WD_ALIGN_PARAGRAPH.LEFT
        r = p.add_run(title)
        set_font(r, size=9, bold=True, color="FFFFFF")
    for row_index, values in enumerate(rows):
        cells = table.add_row().cells
        for i, value in enumerate(values):
            cell = cells[i]
            set_cell_shading(cell, "FFFFFF" if row_index % 2 == 0 else LIGHT_GRAY)
            set_cell_border(cell)
            set_cell_margins(cell)
            cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
            p = cell.paragraphs[0]
            r = p.add_run(str(value))
            set_font(r, size=8.8)
            set_para_spacing(p, after=0, line=1.05)
    if widths:
        for row in table.rows:
            for i, width in enumerate(widths):
                row.cells[i].width = Inches(width)
    doc.add_paragraph().paragraph_format.space_after = Pt(2)
    return table


def add_heading(doc, text, level=1):
    p = doc.add_paragraph(style=f"Heading {level}")
    r = p.add_run(text)
    set_font(r, size={1: 17, 2: 12.5, 3: 10.5}[level], bold=True, color="000000")
    set_para_spacing(p, before=12 if level == 1 else 8, after=5, line=1.0)
    return p


doc = Document()
section = doc.sections[0]
section.top_margin = Inches(0.7)
section.bottom_margin = Inches(0.65)
section.left_margin = Inches(0.75)
section.right_margin = Inches(0.75)

styles = doc.styles
styles["Normal"].font.name = "Aptos"
styles["Normal"]._element.rPr.rFonts.set(qn("w:ascii"), "Aptos")
styles["Normal"]._element.rPr.rFonts.set(qn("w:hAnsi"), "Aptos")
styles["Normal"].font.size = Pt(10.2)
for style_name in ["Heading 1", "Heading 2", "Heading 3", "Title"]:
    styles[style_name].font.name = "Aptos Display"
    styles[style_name]._element.rPr.rFonts.set(qn("w:ascii"), "Aptos Display")
    styles[style_name]._element.rPr.rFonts.set(qn("w:hAnsi"), "Aptos Display")
    styles[style_name].font.color.rgb = BLACK

footer = section.footer.paragraphs[0]
footer.alignment = WD_ALIGN_PARAGRAPH.CENTER
fr = footer.add_run("Smart Agricultural Climate Risk Visualization | BAIP508")
set_font(fr, size=8, color="666666")

# Title page
p = doc.add_paragraph(style="Title")
p.alignment = WD_ALIGN_PARAGRAPH.LEFT
r = p.add_run("Smart Agricultural Climate Risk Visualization")
set_font(r, name="Aptos Display", size=25, bold=True, color="000000")
set_para_spacing(p, after=8, line=1.0)
p2 = doc.add_paragraph()
r = p2.add_run("Project document for BAIP508")
set_font(r, size=13, color=GREEN, bold=True)
set_para_spacing(p2, after=18)
add_para(doc, "A complete project record covering the implemented product, current evidence, future scope, data strategy, technology choices, research material and evaluation plan.")
add_para(doc, "Prepared 7 December 2026")
add_para(doc, "Project status: working frontend prototype with public-data integration and an experimental regional ML pipeline")
add_para(doc, "The document distinguishes implemented software, prototype assumptions and future validated capabilities so that the project can be presented accurately in academic reviews and job applications.")

add_heading(doc, "Project overview", 1)
add_para(doc, "Smart Agricultural Climate Risk Visualization is a map-based agricultural screening system for Karnataka and, eventually, broader Indian coverage. A user selects a saved area or clicks a point on the map. The system displays climate and estimated soil indicators, hazard estimates, candidate crops, decision-support advice and downloadable reports.")
add_para(doc, "The current system demonstrates the product workflow and the engineering architecture. It combines real public environmental estimates with transparent rules and sample regional risk inputs. A separate offline Random Forest experiment estimates historical crop-yield indices for Bengaluru Rural. The experiment is useful evidence that the training and evaluation pipeline works, but it is not yet a validated crop recommendation model.")
add_para(doc, "The finished project should become an evidence-based regional decision-support system. Its recommendations should be tied to verified seasonal outcomes, uncertainty, local agronomy, data coverage and genuine model explanations. It should communicate clearly when the available evidence is insufficient.")

add_heading(doc, "What is built now", 1)
add_table(doc, ["Area", "Implemented capability", "Current evidence"], [
    ("Interactive map", "Leaflet satellite and street layers, zoom, scale, selected-point marker and risk-colored saved polygons", "Working in the Vite dashboard"),
    ("Saved coverage", "Eight prepared areas covering Yelahanka, Devanahalli, Hoskote, Anekal, Kanakapura, Nelamangala, Ramanagara and Sarjapura", "Static GeoJSON and JSON snapshots"),
    ("Point selection", "Clicks outside saved boxes query climate and soil services; Photon resolves a nearby locality name", "Live point workflow with partial results and retry"),
    ("Saved-area selection", "Box clicks and search results load prepared snapshots without waiting for external services", "Implemented after API reliability feedback"),
    ("Conditions panel", "Rainfall, temperature, humidity, wind, soil pH, organic carbon, nitrogen, CEC and texture fractions", "Real public inputs where stored or retrieved"),
    ("Crop screening", "Twenty-five crop types scored using temperature, rainfall, pH, texture and penalties", "Rule-based environmental fit"),
    ("Risk assessment", "Flood, heat and drought estimates combined with exposure and vulnerability", "Prototype formulas and sample risk inputs"),
    ("Scenario controls", "Hazard toggles and weights plus rainfall and temperature what-if sliders", "Manual assumptions affect risk display only"),
    ("Decision support", "Crop planning, irrigation, sowing window, flood preparation, heat stress and monitoring tabs", "Location-specific text generated from current risk estimates"),
    ("Reports", "Client-side CSV and PDF export", "Implemented with browser downloads and jsPDF"),
    ("Interface", "Responsive dark and light themes, agricultural styling, saved-area search and lazy-loaded map and pilot panel", "Browser checks cover desktop and mobile states"),
    ("Local setup", "Windows startup shortcut and documented npm commands", "Project can be opened locally with the provided launcher"),
])

add_heading(doc, "What is currently experimental", 1)
add_bullets(doc, [
    "Saved polygons are sample boundaries rather than verified ward, taluk, district or field boundaries.",
    "The satellite imagery is a basemap. The system does not yet calculate NDVI, crop masks, vegetation anomalies or disease detection from satellite imagery.",
    "Crop recommendations are a shared rule-based screen. A high score is not a probability of a successful harvest, a yield prediction or an economic efficiency estimate.",
    "Flood, heat and drought scores use prototype formulas. Exposure for a clicked point is currently fixed at 60, and vulnerability is derived from prototype thresholds.",
    "The factor chart in the current area panel contains illustrative contributions. It is not genuine SHAP.",
    "All India map reach does not mean all India model validity. Validated model coverage currently exists nowhere beyond the regional experiment described below.",
])

add_heading(doc, "Current machine learning pilot", 1)
add_para(doc, "The offline pilot uses historical crop-production records filtered to Karnataka and Bengaluru Rural, joined with seasonal NASA POWER climate data sampled at a Hoskote coordinate. The target is a normalized yield index: production divided by area and then divided by the training-period median for the same crop and season. Index 1.0 represents the crop-season training median. It is not tonnes per hectare and is not a suitability probability.")
add_para(doc, "The model uses crop, season, seasonal rainfall, mean temperature, maximum temperature, humidity, heat days and days below 1 mm rain. It has no soil, irrigation, cultivar, pest, disease, market or management variables. It uses observed end-of-season weather, so it is retrospective rather than a sowing-time forecast.")
add_table(doc, ["Measure", "Recorded result", "Meaning"], [
    ("Training period", "1997 to 2010", "Earlier complete years used for fitting"),
    ("Test period", "2011 to 2014", "Later complete years held out chronologically"),
    ("Training records", "292", "Supported crop and season records"),
    ("Test records", "80", "Temporally held-out records"),
    ("Crop coverage", "14 crop types", "Regional pilot coverage"),
    ("Algorithm", "Random Forest regression, 300 trees", "Categorical one-hot encoding plus numeric climate features"),
    ("Model MAE", "0.2171", "Average absolute error in normalized yield-index units"),
    ("Baseline MAE", "0.2222", "Historical crop-season median baseline"),
    ("Approximate MAE improvement", "2.3 percent", "Small improvement over the baseline"),
    ("Test R squared", "-0.1096", "Weak generalization; worse squared error than a simple mean reference"),
])
add_para(doc, "The pilot is a transparent and reproducible experiment, not evidence of production-ready agricultural prediction. The negative R squared and small baseline improvement are important results to report honestly. The next model should be judged against stronger data, rolling temporal validation and spatial holdouts.")

add_heading(doc, "Data sources and how they are used", 1)
add_table(doc, ["Source", "Current or planned use", "Limitations and handling"], [
    ("NASA POWER daily API", "Rainfall, temperature, humidity and wind for saved records, map point analysis and historical climate features", "Gridded estimates; annual values are not current weather; retain date range and coordinate metadata"),
    ("ISRIC SoilGrids v2.0", "Surface pH, organic carbon, nitrogen, CEC and texture fractions", "Estimated soil properties at mapped resolution; does not replace a field soil test; service can time out"),
    ("Photon and OpenStreetMap", "Nearest locality name for clicked map locations", "A nearby place name is not a certified administrative boundary"),
    ("Public crop-production CSV mirror", "Historical Bengaluru Rural area and production labels for the ML pilot", "Mirror provenance and units need verification against original government records"),
    ("FAO ECOCROP material", "Reference for crop climate and soil constraints used to form the educational catalogue", "Current catalogue is simplified and not a faithful species model"),
    ("Government DES crop statistics", "Priority future source for verified area, production and yield records by district and year", "Reports may require extraction and reconciliation of units and boundary changes"),
    ("IMD agromet services", "Future forecasts, advisories, district bulletins and crop-weather calendars", "Forecast and bulletin data must be time-aligned with decisions"),
    ("Soil Health Card programme", "Future measured N, P, K, micronutrient, pH, EC and organic-carbon records where access and consent allow", "Field sampling date and location must be matched to training records"),
    ("UAS Bengaluru and state agricultural guidance", "Future validation of varieties, sowing windows, package of practices and recommendations", "Agronomic guidance should be tied to crop, variety, season and region"),
    ("Local field and farmer records", "Future ground truth for yield, irrigation, variety, sowing, harvest, pests and management", "Requires permissions, privacy handling, consistent collection and quality checks"),
])
add_para(doc, "The data strategy is to collect and clean data offline with Python, export typed JSON or GeoJSON to public/data, and keep the deployed frontend static. The real model outputs can replace the current static files without changing the UI data contract.")

add_heading(doc, "Research papers and technical material", 1)
add_para(doc, "The current implementation is informed by the following material. These sources are references for methods or data products; they do not certify the current application outputs.")
refs = [
    ("Lundberg and Lee 2017", "A Unified Approach to Interpreting Model Predictions", "NeurIPS 2017; foundation for SHAP feature attribution", "https://proceedings.neurips.cc/paper_files/paper/2017/hash/8a20a8621978632d76c43dfd28b67767-Abstract.html"),
    ("Lundberg et al 2020", "From Local Explanations to Global Understanding with Explainable AI for Trees", "Nature Machine Intelligence 2, 56 to 67; tree explanations and feature interactions", "https://www.nature.com/articles/s42256-019-0138-9"),
    ("Poggio et al and ISRIC team 2021", "SoilGrids 2.0 Producing Soil Information for the Globe with Quantified Spatial Uncertainty", "SOIL 7, 217 to 240; global digital soil maps and uncertainty", "https://soil.copernicus.org/articles/7/217/2021/"),
    ("NASA POWER documentation", "NASA Prediction Of Worldwide Energy Resources", "Daily point API used for climate indicators and historical features", "https://power.larc.nasa.gov/docs/services/api/temporal/daily/"),
    ("FAO ECOCROP", "Crop environmental requirements database", "Reference material for crop climate and soil ranges", "https://www.fao.org/geospatial/data-and-tools/data-portals/ecocrop/en/"),
    ("Government DES", "Area Production and Yield Reports", "Candidate official source for future Indian crop outcome data", "https://data.desagri.gov.in/website/crops-apy-report-web"),
    ("India Meteorological Department", "Agromet Advisory Services", "Candidate source for agricultural forecasts, bulletins and calendars", "https://mausam.imd.gov.in/responsive/agromet_adv_ser_block_current_en.php"),
    ("Soil Health Card programme", "Soil Health Card parameters and support material", "Candidate source for measured nutrient data", "https://support.soilhealth.dac.gov.in/kb/faq.php?id=38%3Fid%3D38&lang=en-US"),
    ("University of Agricultural Sciences Bengaluru", "Package of Practices and crop technologies", "Candidate local agronomic validation source", "https://www.uasbangalore.edu.in/"),
]
for label, title, use, url in refs:
    p = doc.add_paragraph()
    r = p.add_run(label + ": " + title + ". ")
    set_font(r, size=9.2, bold=True)
    r2 = p.add_run(use + ". ")
    set_font(r2, size=9.2)
    add_hyperlink(p, url, url)
    set_para_spacing(p, after=4, line=1.05)

add_heading(doc, "Technology stack and reasons", 1)
add_table(doc, ["Technology", "Role", "Why it fits this project"], [
    ("React", "Dashboard UI and stateful interaction", "Good fit for map selection, panels, scenario controls and reusable components"),
    ("TypeScript", "Typed frontend data contracts", "Reduces mismatch between model outputs, static JSON, map regions and crop analyses"),
    ("Vite", "Development server and production bundler", "Fast local iteration and small static deployment output"),
    ("Leaflet", "Interactive map and GeoJSON polygons", "Lightweight, open-source and well suited to point selection and regional layers"),
    ("Recharts", "Risk comparison and factor charts", "React-friendly charts without introducing a larger visualization platform"),
    ("Lucide React", "Interface icons", "Consistent accessible icons for navigation and actions"),
    ("jsPDF and browser Blob APIs", "PDF and CSV export", "Client-side export keeps the app compatible with static hosting"),
    ("NASA POWER and SoilGrids", "Environmental data services", "Open public sources that provide broad climate and soil coverage without a custom sensor network"),
    ("Python pandas and NumPy", "Offline data preparation", "Convenient tabular cleaning, joining, aggregation and feature preparation"),
    ("scikit-learn", "Offline model training", "Reliable classical ML for small tabular data and interpretable baselines"),
    ("Random Forest", "Pilot regression model", "Can capture nonlinear relationships and feature interactions without requiring a deep-learning dataset"),
    ("Static JSON and GeoJSON", "Deployment data interface", "Allows real Python outputs to plug into Vercel, Netlify, Cloudflare Pages or GitHub Pages"),
    ("Node tests and Playwright", "Regression and browser checks", "Verifies scoring guards, map flows, mobile layouts, failures, exports and stale-request handling"),
])
add_para(doc, "A Python web server was intentionally avoided because the deployment requirement is frontend-only and the model runs offline. A future serverless route is only appropriate for optional services such as an LLM explanation layer; core environmental results should remain reproducible from static model outputs.")

add_heading(doc, "System architecture", 1)
add_table(doc, ["Flow", "Current behaviour", "Finished-state behaviour"], [
    ("Saved data", "Static sample GeoJSON and prepared area JSON are loaded by the frontend", "Verified Karnataka or India boundaries and versioned model outputs are loaded lazily by region"),
    ("Point analysis", "NASA POWER, SoilGrids and Photon are called in the browser", "Cached or precomputed regional data is preferred, with robust provider fallbacks and clear coverage state"),
    ("Crop fit", "Shared rules rank crop candidates", "Validated crop-specific model predictions rank crops by expected outcome, water use and uncertainty"),
    ("Risk index", "Prototype formulas combine hazard, exposure and vulnerability", "Calibrated indices use official hazard layers, exposure data, vulnerability indicators and documented weights"),
    ("Explanation", "Illustrative factor bars and model impurity importance are shown in separate places", "Genuine SHAP values explain the selected crop prediction, with interaction and uncertainty context"),
    ("Reports", "CSV and PDF are generated in the browser", "Reports include model version, data dates, coverage, uncertainty, SHAP values and source provenance"),
])
add_para(doc, "A completed query should follow this chain: selected location to verified boundary or point record to climate, soil and management features to crop-specific prediction to SHAP and uncertainty to plain-language advice to report export. Each output should carry a data mode and model version so that users can tell measured, estimated, rule-based and predicted values apart.")

add_heading(doc, "Pending work", 1)
add_numbered(doc, [
    "Verify official crop area, production and yield records, units, crop names, season definitions and historical administrative boundaries.",
    "Replace sample polygons with verified Karnataka districts, taluks or wards and attach a clear geography level to every result.",
    "Build a matching seasonal dataset with rainfall anomalies, temperature anomalies, consecutive dry spells, heat extremes and crop phenology.",
    "Add measured soil and irrigation data where records match the same geography and time period. Do not fill missing historical soil or nutrient values with invented values.",
    "Train simple baselines, linear models and tree models with rolling temporal validation, spatial holdouts and an untouched final test period.",
    "Improve model performance and report per-crop errors, uncertainty and coverage rather than a single headline score.",
    "Implement genuine SHAP for the specified trained prediction target and explain individual map selections.",
    "Connect validated model outputs to crop ranking and make what-if scenarios affect model-supported crop predictions.",
    "Calibrate flood, heat and drought hazards against historical events or official layers and replace fixed clicked-point exposure.",
    "Add satellite vegetation indices, land-cover or crop masks and a time-series monitoring view if the project scope supports it.",
    "Validate farmer-facing advice with UAS Bengaluru or agricultural extension guidance and add Kannada support where appropriate.",
    "Add data and model versioning, a model card, automated deployment checks and a reproducible benchmark report.",
])

add_heading(doc, "What the finished project will look like", 1)
add_para(doc, "The final interface will open on a Karnataka map with verified district, taluk or ward layers. A user can search for a place, select a region or click a location. The selected-area panel will show the area name, data coverage, current or historical climate period, soil and nutrient indicators, irrigation context and risk status.")
add_para(doc, "The crop section will rank crops for the selected region and season using validated outcome models. Each crop will show an expected performance estimate, water requirement, confidence or uncertainty range, growing-season suitability and the factors that moved the result. The system will show a clear unsupported state when the selected climate, soil or geography falls outside the evidence used to train the model.")
add_para(doc, "The risk view will combine flood, heat and drought layers with exposure and vulnerability indicators. Scenario controls will let a user compare plausible rainfall and temperature changes. The model will update crop-level predictions only where precomputed scenario support exists. Analysts may inspect weights under advanced settings, while the default farmer workflow will show evidence-backed results without requiring the user to choose technical weights.")
add_para(doc, "A final report will contain the selected area, data dates, sources, model version, risk class, hazard breakdown, crop ranking, uncertainty, SHAP contributions, advice and limitations. The application will remain a screening and decision-support aid rather than a certified agronomic, insurance or disaster-management system.")

add_heading(doc, "Benchmarks and success criteria", 1)
add_table(doc, ["Area", "How it will be evaluated", "Target for future work"], [
    ("Yield prediction", "Compare historical median, linear and tree baselines on the same untouched years", "At least 10 percent lower MAE than the baseline, with uncertainty and per-crop results"),
    ("Generalization", "Rolling temporal evaluation and later district holdouts", "Improvement persists across years and regions"),
    ("Crop ranking", "Expert-reviewed feasible crops and held-out outcomes", "Report top-k precision and ranking agreement after labels are defined"),
    ("Uncertainty", "Prediction interval coverage and width", "A nominal 90 percent interval covers close to 90 percent of held-out outcomes"),
    ("Reliability", "API timeout, missing data, rapid selection and unsupported location tests", "No stale data, fabricated values or unsupported recommendations"),
    ("Performance", "Measure saved-area and point-selection latency on a fixed device", "Target p95 below 300 ms for saved areas after initial load"),
    ("Usability", "Test users selecting areas, comparing crops and interpreting explanations", "Track completion, time and interpretation errors before claiming improvement"),
])
add_para(doc, "These are proposed acceptance goals, not current achievements. Current evidence includes a passed production build, eight crop screening tests and browser checks for map selection, mobile layout, retries, exports, rapid clicks and stale-data protection. No Lighthouse score, production uptime, farmer adoption, yield improvement, water saving or competitor accuracy comparison has been measured.")

add_heading(doc, "Project differentiators", 1)
add_para(doc, "The strongest current engineering differentiators are the connected map workflow, separate handling of saved data and live point analysis, partial-data states, cancellation of stale requests, typed static data contracts, client-side reports and a reproducible temporal ML evaluation. These are defensible portfolio strengths because they are visible in the implementation and can be demonstrated.")
add_para(doc, "The strongest future differentiator is an explainable and uncertainty-aware regional crop-planning system for Karnataka. Its value would come from verified local outcomes, visible data provenance, crop-specific predictions, SHAP explanations, unsupported-input handling and validation with local agronomic expertise. A map, chatbot or SHAP chart by itself would not establish that distinction.")

add_heading(doc, "Resume positioning", 1)
add_para(doc, "Suggested project title: Smart AgriClimate Geospatial Agricultural Screening and ML Evaluation")
add_bullets(doc, [
    "Built a React and TypeScript geospatial agricultural dashboard integrating NASA POWER and SoilGrids, with eight saved areas, a 25-crop screening catalogue and client-side CSV and PDF reporting.",
    "Implemented resilient map-driven analysis with independent climate and soil failures, retries, request cancellation and stale-response protection across saved and arbitrary locations.",
    "Developed an offline Random Forest yield-index pipeline for 14 crops using 292 training and 80 temporally held-out records, with comparison against a historical crop-season baseline.",
])
add_para(doc, "Avoid claiming India-wide prediction, SHAP-powered recommendations, certified field soil analysis, real-time climate forecasting, 98 percent crop accuracy or measured farmer benefit until those claims are supported by new data and evaluation.")

add_heading(doc, "Code and resource map", 1)
add_table(doc, ["Path", "Purpose"], [
    ("src/App.tsx", "Dashboard composition, selection state, scenarios and exports"),
    ("src/components/RiskMap.tsx", "Leaflet map, layers, saved polygons and point selection"),
    ("src/cropModel.ts", "NASA POWER and SoilGrids requests, parsing, partial results and derived indicators"),
    ("shared/cropSuitability.mjs", "Shared rule-based crop ranking"),
    ("src/risk.ts", "Scenario formulas, weighted risk calculation and risk classes"),
    ("src/types.ts and src/data.ts", "Typed frontend contracts and static data loading"),
    ("ml/train_pilot.py", "Offline training, temporal holdout, artifact and evaluation export"),
    ("public/data", "Deployed JSON, GeoJSON, crop catalogue and pilot evaluation"),
    ("tests and scripts/check-*.cjs", "Crop tests and browser regression checks"),
    ("legacy/aquavision-water", "Preserved original water-domain implementation"),
])

add_heading(doc, "Current limitations", 1)
add_bullets(doc, [
    "The system is a screening aid, not a certified agricultural, insurance or disaster-management model.",
    "Public environmental grids are estimates and may differ from conditions in an individual field.",
    "The pilot training source requires provenance and unit verification against original official records.",
    "The pilot lacks soil, irrigation, variety, pest, disease and market variables.",
    "The pilot uses end-of-season observed weather, so it cannot yet support a pre-sowing forecast claim.",
    "SHAP has not yet been implemented for the trained model, and current factor bars are illustrative.",
    "External services can be unavailable, so a final deployment needs caching or precomputed regional data.",
])

add_heading(doc, "Primary references", 1)
for label, title, use, url in refs:
    p = doc.add_paragraph()
    r = p.add_run(label + " - " + title + " - ")
    set_font(r, size=9.1, bold=True)
    add_hyperlink(p, url, url)
    set_para_spacing(p, after=3, line=1.05)

doc.core_properties.title = "Smart Agricultural Climate Risk Visualization Project Document"
doc.core_properties.subject = "Project status, architecture, data strategy, research material and future scope"
doc.core_properties.author = "BAIP508 Project Team"
doc.core_properties.keywords = "agriculture, climate risk, machine learning, geospatial, Karnataka, SHAP"
doc.save(OUT)
print(OUT)
