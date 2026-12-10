#!/usr/bin/env node
/**
 * Verifies 1-to-1 name matching between data/provinces.geojson (properties.shapeName)
 * and data/provinces.json keys. Also validates required fields per province.
 *
 * Usage:
 *   node tools/check-provinces.js
 */

const fs = require("fs");
const path = require("path");

const rootDir = path.resolve(__dirname, "..");
const provincesData = JSON.parse(
  fs.readFileSync(path.join(rootDir, "data", "provinces.json"), "utf8")
);
const geoJsonData = JSON.parse(
  fs.readFileSync(path.join(rootDir, "data", "provinces.geojson"), "utf8")
);

const features = geoJsonData.features || [];
const geoNames = features.map((f) => f && f.properties && f.properties.shapeName);
const geoSet = new Set(geoNames);
const dataSet = new Set(Object.keys(provincesData));

const duplicateGeo = geoNames.filter((n, idx) => geoNames.indexOf(n) !== idx);
const missingInData = [...geoSet].filter((n) => !dataSet.has(n));
const unusedInData = [...dataSet].filter((n) => !geoSet.has(n));

const fieldErrors = [];
for (const [name, entry] of Object.entries(provincesData)) {
  if (typeof entry.rainfall_pct_normal !== "number") {
    fieldErrors.push(`${name}: rainfall_pct_normal must be a number`);
  }
  if (typeof entry.ndvi_anomaly !== "number") {
    fieldErrors.push(`${name}: ndvi_anomaly must be a number`);
  }
  if (!Array.isArray(entry.rainfall_12mo) || entry.rainfall_12mo.length !== 12) {
    fieldErrors.push(`${name}: rainfall_12mo must be an array of 12 numbers`);
  }
  if (entry.dam_level_pct !== null && typeof entry.dam_level_pct !== "number") {
    fieldErrors.push(`${name}: dam_level_pct must be a number or null`);
  }
}

console.log(`GeoJSON features: ${features.length} (${geoSet.size} unique shapeNames)`);
console.log(`data/provinces.json entries: ${dataSet.size}`);
console.log(`Duplicate shapeNames: ${duplicateGeo.length}`);
console.log(`Missing in provinces.json: ${missingInData.length}`);
console.log(`Unused in provinces.json: ${unusedInData.length}`);
console.log(`Field validation errors: ${fieldErrors.length}`);

if (duplicateGeo.length || missingInData.length || unusedInData.length || fieldErrors.length) {
  if (duplicateGeo.length) console.error("Duplicates:", duplicateGeo);
  if (missingInData.length) console.error("Missing:", missingInData);
  if (unusedInData.length) console.error("Unused:", unusedInData);
  if (fieldErrors.length) console.error("Errors:", fieldErrors);
  process.exit(1);
}

console.log("PASS: All GeoJSON provinces and data entries match 1-to-1.");
