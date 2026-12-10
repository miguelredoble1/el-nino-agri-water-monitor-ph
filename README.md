# El Niño Agri-Water Stress Monitor (Philippines)

An interactive choropleth web app showing which Philippine provinces face the highest agricultural water stress during El Niño by combining **recent rainfall deficits** and **satellite vegetation greenness (NDVI anomaly)** into a 0–100 stress score, alongside provincial **staple crop damage assessments**, **seasonal planting tips**, **past El Niño comparisons (2015–16 & 2023–24)**, and an interactive **What-If calculator**.

> **Disclaimer:** Independent student project using public data. Not an official PAGASA/DOST product.

## Features

- **Zero build step:** Plain HTML, CSS, and JavaScript using **Leaflet 1.9.4** and **Chart.js 4.4.3** via CDN.
- **Fair provincial scoring (no dam bias):** Dam water levels are excluded from the stress score so provinces without major dams are scored on the exact same basis as provinces with reservoirs. Major dams are still shown as water-supply context.
- **Plain-language crop health:** Explains satellite vegetation greenness (NDVI anomaly) in everyday terms (e.g., *"Much browner than normal"* vs. *"Healthy green cover"*).
- **Updated precipitation data:** Uses Open-Meteo ERA5 historical precipitation up through **November 2026** (latest completed month) compared against each province's 2011–2020 baseline, including **2015–16** and **2023–24** El Niño dry-season comparisons.
- **Staple crops & damage outlook:** Lists 3 key staple crops per province with estimated yield impact vs. the recent 5-year baseline and season-specific (**Dry Dec–May** / **Wet Jun–Nov**) crop management tips.
- **"Use my location" & What-If calculator:** Uses browser geolocation to jump to your province, and includes a **"Show the math & What-If calculator"** panel with labelled number inputs for rainfall % and vegetation greenness.
- **Works both online and via `file://`:** Fetches `data/provinces.json` and `data/provinces.geojson` over HTTP, and automatically falls back to `data/offline-fallback.js` when opened directly as a local file.

## Project Structure

```text
├── index.html                   # App shell, pinned CDN imports, and PAGASA footer
├── styles.css                   # Responsive desktop side-panel & mobile bottom-sheet styles
├── config.js                    # Banner text, weights (0.6 rain / 0.4 greenness), thresholds, colors
├── app.js                       # Stress score calculation, map, geolocation, What-If & Chart.js logic
├── data/
│   ├── provinces.geojson        # Simplified geoBoundaries PHL ADM2 boundaries (87 units)
│   ├── provinces.json           # Rainfall (Open-Meteo ERA5), greenness, crops & El Niño history
│   └── offline-fallback.js      # Auto-generated global variables for file:// usage
└── tools/
    ├── check-provinces.js       # Verifies 1-to-1 key matching and schema validity
    └── make-offline-fallback.js # Regenerates data/offline-fallback.js from the JSON files
```

## How to Run

### Option 1: Open directly in your browser (`file://`)
Double-click `index.html` (or open it from your browser). Because browsers block `fetch()` on `file://` URLs, the app automatically loads the bundled `data/offline-fallback.js` data. Internet access is still needed to load Leaflet, Chart.js, and map tiles from CDN.

### Option 2: Run with a local web server (recommended)
From the project root, start any static HTTP server:

```bash
# Python 3
python -m http.server 8000

# or Node.js
npx serve .
```

Then open `http://localhost:8000` in your browser.

## Stress Score Formula

Defined in `calculateStressScore()` in `app.js` using weights from `config.js`:

- `rain_stress = clamp((100 - rainfall_pct_normal) / 60, 0, 1)`
- `crop_stress = clamp(-ndvi_anomaly / 0.1, 0, 1)`
- `score = 100 * (0.60 * rain_stress + 0.40 * crop_stress)`

### What "Normal" Means
- **Normal Rain (`100%`):** Each province's 10-year monthly mean precipitation (`2011–2020` from Open-Meteo ERA5) for that specific calendar month. Comparing November to historical Novembers ensures dry-season and wet-season months are evaluated against their own seasonal expectations. *(Official meteorological agencies such as DOST-PAGASA typically use 30-year climatological normals like `1991–2020`.)*
- **Normal Plant Greenness (`NDVI = 0.00`):** Typical multi-year vegetation greenness for that province and season; negative anomalies indicate drier/stressed foliage.
- **Normal Harvest (`5-year baseline`):** Typical crop output over the past 5 years (`2021–2025`).

Dam levels are intentionally omitted from the calculation so provinces without monitored reservoirs are evaluated fairly.

## Updating Data with Real PAGASA & Google Earth Engine Values

1. **Rainfall (`rainfall_pct_normal`, `rainfall_12mo`, `elnino_comparison`):** Update from [DOST-PAGASA](https://www.pagasa.dost.gov.ph/) monthly rainfall assessments or CHIRPS/Open-Meteo ERA5 province centroid series.
2. **Vegetation Greenness (`ndvi_anomaly`):** Compute current-month MODIS NDVI (`MODIS/061/MOD13Q1`) minus the 10–20 year historical baseline per province in Google Earth Engine.
3. **Staple Crops & Yield Outlook:** Update `staple_crops` and `crop_performance` from Philippine Statistics Authority (PSA) / Department of Agriculture (DA) regional crop bulletins.
4. **Validate & Rebuild Fallback:**
   ```bash
   node tools/check-provinces.js
   node tools/make-offline-fallback.js
   ```
