"""Export the supplied workbook's structured crop requirements to static JSON.

Uses only the Python standard library, so it can run offline without a Python
service at deployment time. Source tab: Crops_Requirements.
"""
from __future__ import annotations

import json
import re
import sys
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
WORKBOOK = ROOT / "ml/data/india_districts_crops_suitability.xlsx"
OUTPUT = ROOT / "public/data/crop-requirements.json"
DISTRICT_OUTPUT = ROOT / "ml/data/districts.json"
NS = {"x": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}


def column_number(cell_ref: str) -> int:
    letters = re.match(r"[A-Z]+", cell_ref).group(0)
    number = 0
    for char in letters:
        number = number * 26 + ord(char) - 64
    return number - 1


def value(cell: ET.Element) -> str:
    inline = cell.find("x:is", NS)
    if inline is not None:
        return "".join(node.text or "" for node in inline.iter(f"{{{NS['x']}}}t"))
    raw = cell.findtext("x:v", default="", namespaces=NS)
    return raw.strip()


def number(row: dict[str, str], key: str) -> float | None:
    raw = row.get(key, "").strip()
    try:
        return float(raw) if raw else None
    except ValueError:
        return None


def duration(row: dict[str, str]) -> tuple[int | None, int | None]:
    values = [int(x) for x in re.findall(r"\d+", row.get("duration_days", ""))]
    if not values:
        return None, None
    return values[0], values[-1]


def chill_range(text: str) -> tuple[int | None, int | None]:
    match = re.search(r"(\d+)\s*[-–]\s*(\d+)\s*chill", text, flags=re.I)
    if not match:
        match = re.search(r"(\d+)\s*chill\s*(?:hours|hrs)?", text, flags=re.I)
    if not match:
        return None, None
    values = [int(x) for x in match.groups() if x]
    return (values[0], values[-1]) if len(values) > 1 else (values[0], values[0])


def sheet_rows(archive: zipfile.ZipFile, path: str) -> list[dict[str, str]]:
    root = ET.fromstring(archive.read(path))
    rows = root.findall("x:sheetData/x:row", NS)
    headers: list[str] = []
    records = []
    for row_element in rows:
        cells = row_element.findall("x:c", NS)
        values = {column_number(cell.attrib["r"]): value(cell) for cell in cells}
        if not headers:
            headers = [values.get(i, "").strip() for i in range(max(values) + 1)]
            continue
        source = {header: values.get(i, "").strip() for i, header in enumerate(headers) if header}
        if any(source.values()):
            records.append(source)
    return records


def export() -> list[dict]:
    with zipfile.ZipFile(WORKBOOK) as archive:
        source_crops = sheet_rows(archive, "xl/worksheets/sheet2.xml")
        districts = sheet_rows(archive, "xl/worksheets/sheet1.xml")
    records = []
    for source in source_crops:
        if not source.get("crop_name"):
            continue
        min_duration, max_duration = duration(source)
        chill_min, chill_max = chill_range(source.get("preferred_soil_texture", ""))
        records.append({
            "cropId": source.get("crop_id"),
            "crop": source["crop_name"],
            "category": source.get("category"),
            "season": source.get("primary_season"),
            "durationDays": {"min": min_duration, "max": max_duration},
            "temperatureC": {
                "minimum": number(source, "min_temp_c"),
                "optimum": {"min": number(source, "opt_temp_min_c"), "max": number(source, "opt_temp_max_c")},
                "maximum": number(source, "max_temp_c"),
            },
            "rainfallMm": {
                "minimum": number(source, "min_rain_mm"),
                "optimum": {"min": number(source, "opt_rain_min_mm"), "max": number(source, "opt_rain_max_mm")},
                "maximum": number(source, "max_rain_mm"),
            },
            "humidityPct": {"min": number(source, "opt_humidity_min_pct"), "max": number(source, "opt_humidity_max_pct")},
            "soilPh": {"min": number(source, "soil_ph_min"), "max": number(source, "soil_ph_max")},
            "preferredSoilTexture": source.get("preferred_soil_texture"),
            "elevationM": {"min": number(source, "elevation_min_m"), "max": number(source, "elevation_max_m")},
            "frostTolerance": source.get("frost_tolerant"),
            "droughtTolerance": source.get("drought_tolerance"),
            "waterloggingTolerance": source.get("waterlogging_tolerance"),
            "chillHours": {"min": chill_min, "max": chill_max},
            "majorProducingStates": [x.strip() for x in source.get("major_producing_states", "").split(",") if x.strip()],
        })
    if len(records) != 40:
        raise ValueError(f"Expected 40 crop requirements from the workbook; got {len(records)}")
    OUTPUT.write_text(json.dumps({
        "source": "ml/data/india_districts_crops_suitability.xlsx · Crops_Requirements",
        "status": "User-supplied crop requirement table; agronomic source/year not documented.",
        "cropCount": len(records),
        "crops": records,
    }, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    DISTRICT_OUTPUT.write_text(json.dumps(districts, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return records


if __name__ == "__main__":
    result = export()
    print(f"Exported {len(result)} crops and district input rows to {OUTPUT.relative_to(ROOT)} and {DISTRICT_OUTPUT.relative_to(ROOT)}")
