(function () {
  "use strict";

  const CONFIG = window.APP_CONFIG || {
    bannerText: "El Niño watch is active",
    isSampleData: true,
    sampleBadgeText: "REAL RAIN DATA · SAMPLE CROP/NDVI",
    weights: { rainfall: 0.6, crop: 0.4 },
    thresholds: { lowMax: 33, moderateMax: 66 },
    colors: { low: "#2a9d5c", moderate: "#eab308", high: "#dc2626", noData: "#94a3b8" },
    monthLabels: ["Dec", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov"],
    latestMonthLabel: "Nov 2026",
    mapCenter: [12.8797, 121.7740],
    mapZoom: 6
  };

  let map = null;
  let geoLayer = null;
  let parLayer = null;
  let rainfallChart = null;
  let selectedLayer = null;
  let userLocationMarker = null;
  let currentProvinceName = null;
  let currentSeason = "dry";
  let currentNewsFilter = "All";
  let provinceDataMap = {};
  let geoJsonData = null;
  const layerByName = new Map();

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  /**
   * Computes the provincial El Niño farm stress score (0-100, higher = worse).
   *
   * Component formulas:
   *   rain_stress = clamp((100 - rainfall_pct_normal) / 60, 0, 1)
   *   crop_stress = clamp(-ndvi_anomaly / 0.1, 0, 1)
   *
   * Composite score:
   *   score = 100 * (w_rain * rain_stress + w_crop * crop_stress)
   *   Weights are read from config.js (APP_CONFIG.weights) and normalized to sum to 1.0.
   *   Dam storage is intentionally excluded so provinces without dams are scored fairly.
   *
   * Returns null if required metrics are missing.
   */
  function calculateStressScore(provinceData, weights) {
    if (
      !provinceData ||
      typeof provinceData.rainfall_pct_normal !== "number" ||
      Number.isNaN(provinceData.rainfall_pct_normal) ||
      typeof provinceData.ndvi_anomaly !== "number" ||
      Number.isNaN(provinceData.ndvi_anomaly)
    ) {
      return null;
    }

    const w = weights || CONFIG.weights;
    const rainStress = clamp((100 - provinceData.rainfall_pct_normal) / 60, 0, 1);
    const cropStress = clamp(-provinceData.ndvi_anomaly / 0.1, 0, 1);

    let rainWeight = typeof w.rainfall === "number" ? w.rainfall : 0.6;
    let cropWeight = typeof w.crop === "number" ? w.crop : 0.4;
    const weightSum = rainWeight + cropWeight;
    if (weightSum <= 0) return null;

    rainWeight /= weightSum;
    cropWeight /= weightSum;

    const rainContribution = 100 * rainWeight * rainStress;
    const cropContribution = 100 * cropWeight * cropStress;
    const score = Math.round(rainContribution + cropContribution);

    return {
      score: clamp(score, 0, 100),
      rainStress,
      cropStress,
      rainWeight,
      cropWeight,
      rainContribution,
      cropContribution
    };
  }

  function getCategory(result) {
    if (!result) {
      return {
        label: "No data",
        color: CONFIG.colors.noData,
        badgeClass: "badge-nodata"
      };
    }
    if (result.score <= CONFIG.thresholds.lowMax) {
      return {
        label: "Low Stress",
        color: CONFIG.colors.low,
        badgeClass: "badge-low"
      };
    }
    if (result.score <= CONFIG.thresholds.moderateMax) {
      return {
        label: "Medium Stress",
        color: CONFIG.colors.moderate,
        badgeClass: "badge-mod"
      };
    }
    return {
      label: "High Stress",
      color: CONFIG.colors.high,
      badgeClass: "badge-high"
    };
  }

  function describeRainfall(data) {
    const pct = data.rainfall_pct_normal;
    let text = "Close to normal rain for this month.";
    if (pct < 40) text = "Very dry — far less rain fell than usual.";
    else if (pct < 65) text = "Dry — much less rain fell than normal.";
    else if (pct < 85) text = "A little drier than usual.";

    if (typeof data.rainfall_mm_latest === "number" && typeof data.normal_mm_latest === "number") {
      return `${text} (${data.rainfall_mm_latest} mm of rain vs. ${data.normal_mm_latest} mm normal).`;
    }
    return text;
  }

  function describeGreenness(ndvi) {
    const formatted = `${ndvi >= 0 ? "+" : ""}${ndvi.toFixed(3)}`;
    if (ndvi <= -0.08) {
      return {
        headline: `Much browner than normal (${formatted})`,
        desc: "Space satellites show dry, stressed plants and browning fields."
      };
    }
    if (ndvi <= -0.04) {
      return {
        headline: `Drier leaves than normal (${formatted})`,
        desc: "Plants look less green than usual, showing early dry-weather stress."
      };
    }
    if (ndvi < 0) {
      return {
        headline: `A little less green than normal (${formatted})`,
        desc: "Crops are slightly less green than in a normal year."
      };
    }
    return {
      headline: `Healthy green plants (${formatted})`,
      desc: "Crops and fields look as green and healthy as a normal year."
    };
  }

  function describeDamContext(damName, damLevel) {
    if (damLevel === null || typeof damLevel !== "number") {
      return {
        value: "No big dam tracked here",
        desc: "This score uses only rain and plant greenness so provinces without dams are treated fairly."
      };
    }
    let status = "Water level is steady";
    if (damLevel < 35) status = "Dam water is low — farms need careful water sharing";
    else if (damLevel < 60) status = "Dam water is below normal";
    else if (damLevel < 75) status = "Dam water is at a medium level";

    return {
      value: `${damName ? damName + " Dam: " : ""}${damLevel}% full`,
      desc: `${status}. Shown for extra info only — it is NOT counted in the province score.`
    };
  }

  function buildDriverSentence(data, result) {
    if (!data || !result) {
      return "We do not have rain or crop health numbers for this province yet.";
    }
    if (result.score <= CONFIG.thresholds.lowMax) {
      return `Rain is close to normal (${data.rainfall_pct_normal}% of normal) and plants look healthy, so farm stress is low.`;
    }

    const rainPhrase = `much less rain than usual (${data.rainfall_pct_normal}% of normal)`;
    const greenPhrase = `drier, less green crops (greenness ${data.ndvi_anomaly >= 0 ? "+" : ""}${data.ndvi_anomaly.toFixed(3)})`;
    const levelWord = result.score > CONFIG.thresholds.moderateMax ? "high" : "medium";

    if (Math.abs(result.rainContribution - result.cropContribution) <= 6) {
      return `Both ${rainPhrase} and ${greenPhrase} are pushing this province into ${levelWord} stress.`;
    }
    const primary = result.rainContribution > result.cropContribution ? rainPhrase : greenPhrase;
    return `The main reason for this ${levelWord} stress score is ${primary}.`;
  }

  function getScoreInterpretation(result) {
    if (!result) return "";
    if (result.score <= CONFIG.thresholds.lowMax) {
      return "What this means: Low stress (0–33). Rain and crop greenness are close to normal, so farms generally have enough water.";
    }
    if (result.score <= CONFIG.thresholds.moderateMax) {
      return "What this means: Medium stress (34–66). Weather is noticeably drier than usual; farms without irrigation should save water.";
    }
    return "What this means: High stress (67–100). Severe dry weather and stressed plants — high risk of lower crop harvests without water saving.";
  }

  function getTipForCrop(cropName, season, isStressed) {
    const c = cropName.toLowerCase();
    const isDry = season === "dry";

    if (c.includes("rice supply hub")) {
      return isDry
        ? "Keep buffer rice stocks dry and cool, and source early from nearby irrigated provinces if dry spells tighten supply."
        : "Check warehouse roofs and moisture barriers ahead of monsoon rains so stored rice stays dry.";
    }
    if (c.includes("heirloom rice")) {
      return isDry
        ? (isStressed
          ? "Check mountain spring channels for leaks and keep terrace water shallow to stretch dry-season flow."
          : "Keep terrace bunds sealed so mountain spring water stays even across rice paddies.")
        : "Inspect terrace walls and spillways before heavy rains so runoff does not wash out soil.";
    }
    if (c.includes("rice") || c.includes("palay")) {
      return isDry
        ? (isStressed
          ? "Water fields only when the top soil starts to dry (saves up to 30% water) and pick fast-growing, heat-hardy rice seeds."
          : "Use controlled watering (let water drop slightly before refilling) to save irrigation water through May.")
        : "Wait for steady monsoon rain before planting and keep field drains clear so sudden storms do not flood seedlings.";
    }
    if (c.includes("corn")) {
      return isDry
        ? (isStressed
          ? "Pick drought-tolerant corn seeds, or plant hardy munggo alongside corn to shade the soil."
          : "Mulch between rows with dried stalks to keep soil cooler during dry afternoons.")
        : "Add fertilizer right after light rain so roots absorb it well, and check leaves for pests after dry-to-wet shifts.";
    }
    if (c.includes("coconut")) {
      return isDry
        ? "Place coconut husks and dried fronds around tree bases as a mulch ring to hold moisture in the soil."
        : "Clear weeds around trunks and open shallow drainage paths before heavy monsoon rains.";
    }
    if (c.includes("banana")) {
      return isDry
        ? "Cover soil around banana mats with dried leaves and remove extra suckers so the main stem gets enough water."
        : "Dig shallow drainage ditches between rows so standing rainwater does not rot banana roots.";
    }
    if (c.includes("abaca")) {
      return isDry
        ? "Keep shade trees intact above abaca plants and mulch around stalks to protect young shoots from heat."
        : "Trim overgrown shade canopies slightly so airflow stays good and fungal wilt does not spread in damp weather.";
    }
    if (c.includes("sugarcane")) {
      return isDry
        ? "Leave cut cane leaves on the field as a mulch blanket instead of burning them so soil holds more water."
        : "Pull early weeds and clear low-field drains before peak rainy months.";
    }
    if (c.includes("pineapple")) {
      return isDry
        ? "Mulch beds with dried grass or plastic mulch to stop midday soil baking, and schedule flowering sprays for cooler hours."
        : "Ensure sloped beds have clean runoff channels so roots do not sit in waterlogged soil.";
    }
    if (c.includes("rubber")) {
      return isDry
        ? (isStressed
          ? "Tap trees earlier before sunrise and reduce tapping frequency during severe dry leaf-fall to protect bark health."
          : "Tap early in the morning when humidity is higher and keep dried leaf litter around roots.")
        : "Use rain guards on tapping cuts and keep weeds trimmed so trunks dry quickly after storms.";
    }
    if (c.includes("oil palm")) {
      return isDry
        ? "Stack pruned fronds along rows to shade roots and conserve soil moisture during dry months."
        : "Keep harvest paths and hillside drains clear so heavy rain does not wash away topsoil.";
    }
    if (c.includes("onion") || c.includes("garlic")) {
      return isDry
        ? "Water early morning near the roots and cover beds with rice straw mulch to keep bulbs cool and cut water use."
        : "Use raised beds and good drainage to prevent bulb rot if late-season rains arrive.";
    }
    if (c.includes("highland vegetables") || c.includes("vegetables") || c.includes("urban leafy greens") || c.includes("potato")) {
      return isDry
        ? "Water at dawn or dusk near the soil line, use rice-straw mulch, and add light shade nets during peak afternoon heat."
        : "Plant on raised beds and use rain shelters where possible to protect leaves from heavy rain and blight.";
    }
    if (c.includes("strawberry")) {
      return isDry
        ? "Use drip watering with clean plastic or pine-needle mulch so berries stay off hot, dry soil."
        : "Use raised tunnels or rain covers and clear walkways so damp weather does not cause fruit mold.";
    }
    if (c.includes("mango") || c.includes("cashew") || c.includes("lanzones") || c.includes("pili") || c.includes("citrus") || c.includes("calamansi")) {
      return isDry
        ? (isStressed
          ? "Dry weather helps mature trees flower, but mulch and water young trees and fruiting branches so fruit does not drop early."
          : "Keep grass mowed and mulch young trees so roots hold steady moisture through the dry season.")
        : "Prune crowded inner branches so air moves freely and wet-season mold does not spoil fruit.";
    }
    if (c.includes("coffee") || c.includes("cacao")) {
      return isDry
        ? "Keep shade trees overhead and spread dried leaves or husks around tree bases to protect shallow feeder roots."
        : "Prune dead branches and clear drainage channels so excess moisture does not trigger pod or berry disease.";
    }
    if (c.includes("cassava") || c.includes("root crops")) {
      return isDry
        ? "Cassava and root crops handle dry spells well — ridge soil around stems and weed early so crops keep all available moisture."
        : "Plant on raised ridges so heavy monsoon rains drain away and tubers do not rot.";
    }
    if (c.includes("tobacco")) {
      return isDry
        ? "Water lightly after transplanting and mulch rows so leaves stay healthy without wasting irrigation water."
        : "Prepare field ridges and drains before wet-season cover crops are planted.";
    }
    if (c.includes("mungbean") || c.includes("peanut")) {
      return isDry
        ? "Great dry-season relay crop! Plant right after rice harvest using leftover soil moisture, and mulch lightly."
        : "Plant on well-drained beds so standing rainwater does not rot pods.";
    }
    if (c.includes("seaweed")) {
      return isDry
        ? "Watch shallow farm lines for warm surface water — move lines slightly deeper if midday water temperatures spike."
        : "Check anchor lines and clean off freshwater runoff debris after heavy storms.";
    }

    return isDry
      ? "Cover soil with straw or dried leaves and water early in the morning so midday heat does not dry it out."
      : "Keep field drains open and spread out planting dates in case rains arrive late.";
  }

  function getCropTips(stapleCrops, season, score) {
    const crops = Array.isArray(stapleCrops) && stapleCrops.length > 0 ? stapleCrops : ["Local Crops"];
    const isDry = season === "dry";
    const isStressed = typeof score === "number" && score >= 34;

    const tips = crops.map((cropName) => ({
      crop: cropName,
      text: getTipForCrop(cropName, season, isStressed)
    }));

    if (isStressed && isDry) {
      tips.push({
        crop: "Drought Support",
        text: `Score is ${score}/100 — ask your Municipal Agriculture Office (MAO) about shared water pumps, hardy seed packs, and crop insurance.`
      });
    }
    return tips;
  }

  function renderSeasonTips(data, result) {
    const list = document.getElementById("crop-tips-list");
    const sub = document.getElementById("tips-subtitle");
    list.innerHTML = "";
    if (!data) {
      if (sub) sub.textContent = "Pick a province with data to see tips for its staple crops.";
      const li = document.createElement("li");
      li.textContent = "Pick a province with data to see seasonal farming tips.";
      list.appendChild(li);
      return;
    }

    const score = result ? result.score : 0;
    const seasonLabel = currentSeason === "dry" ? "Dry Season (Dec–May)" : "Wet Season (Jun–Nov)";
    if (sub) {
      sub.textContent = `Showing ${seasonLabel} tips for ${data.staple_crops.join(", ")} (Score: ${score}/100).`;
    }

    const tips = getCropTips(data.staple_crops, currentSeason, score);
    tips.forEach((item) => {
      const li = document.createElement("li");
      const strong = document.createElement("strong");
      strong.textContent = `${item.crop}: `;
      li.appendChild(strong);
      li.appendChild(document.createTextNode(item.text));
      list.appendChild(li);
    });
  }

  function renderElNinoComparison(data) {
    const container = document.getElementById("elnino-compare");
    const verdictEl = document.getElementById("elnino-verdict");
    container.innerHTML = "";

    const cmp = data && data.elnino_comparison;
    if (!data || !cmp) {
      verdictEl.textContent = "Past El Niño rain records are not available for this province yet.";
      return;
    }

    const rows = [
      {
        label: `Now (${CONFIG.latestMonthLabel || "Nov 2026"})`,
        pct: data.rainfall_pct_normal,
        sub: "Latest month"
      },
      {
        label: "2023–24 El Niño (Oct–May)",
        pct: cmp.y2023_24_pct,
        sub: `Driest mo: ${cmp.y2023_24_driest_pct}%`
      },
      {
        label: "2015–16 El Niño (Oct–May)",
        pct: cmp.y2015_16_pct,
        sub: `Driest mo: ${cmp.y2015_16_driest_pct}%`
      }
    ];

    rows.forEach((row) => {
      const wrap = document.createElement("div");
      wrap.className = "compare-row";

      const head = document.createElement("div");
      head.className = "compare-row-head";
      head.innerHTML = `<span>${row.label}</span><span><strong>${row.pct}%</strong> of normal (${row.sub})</span>`;

      const track = document.createElement("div");
      track.className = "compare-track";

      const fill = document.createElement("div");
      fill.className = "compare-fill";
      fill.style.width = `${clamp(row.pct, 4, 150) / 1.5}%`;
      fill.style.background =
        row.pct < 50 ? CONFIG.colors.high : row.pct < 85 ? CONFIG.colors.moderate : CONFIG.colors.low;

      track.appendChild(fill);
      wrap.appendChild(head);
      wrap.appendChild(track);
      container.appendChild(wrap);
    });

    const cur = data.rainfall_pct_normal;
    const prevMin = Math.min(cmp.y2015_16_pct, cmp.y2023_24_pct);
    if (cur < prevMin) {
      verdictEl.textContent = `Right now (${cur}%), it is even drier than the 2015–16 (${cmp.y2015_16_pct}%) and 2023–24 (${cmp.y2023_24_pct}%) El Niño dry seasons.`;
    } else if (cur < 85) {
      verdictEl.textContent = `Today's dry spell (${cur}%) looks similar to the 2015–16 (${cmp.y2015_16_pct}%) and 2023–24 (${cmp.y2023_24_pct}%) El Niño seasons.`;
    } else {
      verdictEl.textContent = `This month (${cur}%) is wetter than the 2015–16 (${cmp.y2015_16_pct}%) and 2023–24 (${cmp.y2023_24_pct}%) El Niño dry seasons.`;
    }
  }

  function updateWhatIfResult() {
    const rainVal = parseFloat(document.getElementById("whatif-rain").value);
    const ndviVal = parseFloat(document.getElementById("whatif-ndvi").value);
    const scoreEl = document.getElementById("whatif-score");
    const badgeEl = document.getElementById("whatif-badge");
    const errEl = document.getElementById("whatif-error");

    if (
      Number.isNaN(rainVal) ||
      Number.isNaN(ndviVal) ||
      rainVal < 0 ||
      rainVal > 300 ||
      ndviVal < -0.5 ||
      ndviVal > 0.5
    ) {
      errEl.textContent = "Please enter a rain % between 0 and 300, and a greenness value between -0.50 and +0.50.";
      errEl.hidden = false;
      scoreEl.textContent = "—";
      badgeEl.textContent = "Check inputs";
      badgeEl.className = "stress-badge badge-nodata";
      return;
    }

    errEl.hidden = true;
    const sim = calculateStressScore(
      { rainfall_pct_normal: rainVal, ndvi_anomaly: ndviVal },
      CONFIG.weights
    );
    const cat = getCategory(sim);
    scoreEl.textContent = sim ? `${sim.score} / 100` : "—";
    badgeEl.textContent = cat.label;
    badgeEl.className = `stress-badge ${cat.badgeClass}`;
  }

  function syncMathAndWhatIf(data, result) {
    const breakdownEl = document.getElementById("math-live-breakdown");
    const rainInput = document.getElementById("whatif-rain");
    const ndviInput = document.getElementById("whatif-ndvi");

    if (!data || !result) {
      breakdownEl.textContent = "Pick a province with data to see its step-by-step math, or test your own numbers below.";
      rainInput.value = 60;
      ndviInput.value = -0.05;
      updateWhatIfResult();
      return;
    }

    breakdownEl.textContent =
      `Rain (${data.rainfall_pct_normal}% of normal) gives ${result.rainContribution.toFixed(1)} / 60 pts + ` +
      `Plant greenness (${data.ndvi_anomaly >= 0 ? "+" : ""}${data.ndvi_anomaly.toFixed(3)}) gives ${result.cropContribution.toFixed(1)} / 40 pts = ` +
      `${result.score} / 100.`;

    rainInput.value = data.rainfall_pct_normal;
    ndviInput.value = data.ndvi_anomaly.toFixed(3);
    updateWhatIfResult();
  }

  function showLoadErrors(errors) {
    if (!errors || errors.length === 0) return;
    const banner = document.getElementById("error-banner");
    const list = document.getElementById("error-list");
    list.innerHTML = "";
    errors.forEach((msg) => {
      const li = document.createElement("li");
      li.textContent = msg;
      list.appendChild(li);
    });
    banner.hidden = false;
  }

  async function loadJsonWithFallback(url, fallbackValue, label) {
    if (window.location.protocol === "file:" && fallbackValue) {
      return { data: fallbackValue, source: "fallback" };
    }

    try {
      const resp = await fetch(url);
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status} while loading ${url}`);
      }
      return { data: await resp.json(), source: "fetch" };
    } catch (fetchErr) {
      if (fallbackValue) {
        console.info(`Using offline fallback for ${label} (${fetchErr.message}).`);
        return { data: fallbackValue, source: "fallback" };
      }
      throw new Error(`Could not load ${label} from ${url}. Make sure the data folder is complete.`);
    }
  }

  // Custom Chart.js plugin to draw a dashed 100% normal reference line
  const referenceLinePlugin = {
    id: "normalReferenceLine",
    afterDatasetsDraw(chart) {
      const yScale = chart.scales && chart.scales.y;
      if (!yScale) return;
      const yPos = yScale.getPixelForValue(100);
      if (yPos < chart.chartArea.top || yPos > chart.chartArea.bottom) return;

      const ctx = chart.ctx;
      ctx.save();
      ctx.beginPath();
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "#334155";
      ctx.moveTo(chart.chartArea.left, yPos);
      ctx.lineTo(chart.chartArea.right, yPos);
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.fillStyle = "#334155";
      ctx.font = "600 10px sans-serif";
      ctx.textAlign = "right";
      ctx.fillText("100% normal rain", chart.chartArea.right - 4, yPos - 4);
      ctx.restore();
    }
  };

  function renderRainfallChart(series) {
    const canvas = document.getElementById("rainfall-chart");
    const container = document.getElementById("chart-container");
    const fallbackEl = document.getElementById("chart-fallback");

    if (rainfallChart) {
      rainfallChart.destroy();
      rainfallChart = null;
    }

    if (!Array.isArray(series) || series.length === 0) {
      container.hidden = true;
      fallbackEl.hidden = false;
      fallbackEl.textContent = "We do not have 12-month rain numbers for this province yet.";
      return;
    }

    if (typeof window.Chart === "undefined") {
      container.hidden = true;
      fallbackEl.hidden = false;
      fallbackEl.textContent = "The rain chart could not load because Chart.js 4.4.3 did not connect. Check your internet and refresh.";
      return;
    }

    container.hidden = false;
    fallbackEl.hidden = true;

    const labels =
      CONFIG.monthLabels && CONFIG.monthLabels.length === series.length
        ? CONFIG.monthLabels
        : series.map((_, idx) => `M${idx + 1}`);

    const barColors = series.map((val) => {
      if (val < 50) return "rgba(220, 38, 38, 0.85)";
      if (val < 85) return "rgba(234, 179, 8, 0.88)";
      return "rgba(42, 157, 92, 0.85)";
    });

    const maxVal = Math.max(120, ...series);

    rainfallChart = new window.Chart(canvas.getContext("2d"), {
      type: "bar",
      data: {
        labels,
        datasets: [
          {
            label: "Rain (% of normal)",
            data: series,
            backgroundColor: barColors,
            borderRadius: 4,
            borderSkipped: false
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 220 },
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (ctx) => `${ctx.parsed.y}% of normal rain`
            }
          }
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { font: { size: 10 }, color: "#475569" }
          },
          y: {
            beginAtZero: true,
            suggestedMax: Math.ceil(maxVal / 20) * 20,
            grid: { color: "rgba(148, 163, 184, 0.25)" },
            ticks: {
              font: { size: 10 },
              color: "#475569",
              callback: (v) => `${v}%`
            }
          }
        }
      },
      plugins: [referenceLinePlugin]
    });
  }

  function openProvincePanel(provinceName) {
    currentProvinceName = provinceName;
    const panel = document.getElementById("province-panel");
    const hint = document.getElementById("map-hint");
    const select = document.getElementById("province-select");
    const nodataNotice = document.getElementById("panel-nodata-notice");
    const nodataMsg = document.getElementById("panel-nodata-msg");
    const data = provinceDataMap[provinceName] || null;
    const result = calculateStressScore(data, CONFIG.weights);
    const category = getCategory(result);

    document.getElementById("panel-province-name").textContent = provinceName;
    document.getElementById("latest-month-tag").textContent = CONFIG.latestMonthLabel || "Latest";

    const scoreEl = document.getElementById("panel-score");
    const scaleEl = document.getElementById("panel-score-scale");
    const labelEl = document.getElementById("panel-label");

    if (result) {
      scoreEl.textContent = String(result.score);
      scaleEl.hidden = false;
      nodataNotice.hidden = true;
    } else {
      scoreEl.textContent = "—";
      scaleEl.hidden = true;
      nodataMsg.textContent = `We do not have rain or crop health numbers for ${provinceName} yet, so it is colored gray on the map.`;
      nodataNotice.hidden = false;
    }

    labelEl.textContent = category.label;
    labelEl.className = `stress-badge ${category.badgeClass}`;
    document.getElementById("panel-driver").textContent = buildDriverSentence(data, result);

    const interpEl = document.getElementById("panel-interpretation");
    const interpText = getScoreInterpretation(result);
    if (interpText) {
      interpEl.textContent = interpText;
      interpEl.hidden = false;
    } else {
      interpEl.hidden = true;
    }

    const cropTagsEl = document.getElementById("crop-tags");
    const outlookBadge = document.getElementById("crop-outlook-badge");
    cropTagsEl.innerHTML = "";

    const rainNormEl = document.getElementById("metric-rainfall-normal");
    const cropNormEl = document.getElementById("metric-crop-normal");
    const yieldNormEl = document.getElementById("crop-yield-normal");
    const damNormEl = document.getElementById("metric-dam-normal");

    if (data && result) {
      document.getElementById("metric-rainfall-val").textContent =
        `${data.rainfall_pct_normal}% of normal`;
      document.getElementById("metric-rainfall-desc").textContent = describeRainfall(data);
      const monthTag = CONFIG.latestMonthLabel ? CONFIG.latestMonthLabel.split(" ")[0] : "month";
      rainNormEl.textContent =
        typeof data.normal_mm_latest === "number"
          ? `Normal: 100% (${data.normal_mm_latest} mm avg for ${monthTag}, 2011–2020)`
          : "Normal: 100% (2011–2020 monthly avg)";
      rainNormEl.hidden = false;

      const greenInfo = describeGreenness(data.ndvi_anomaly);
      document.getElementById("metric-crop-val").textContent = greenInfo.headline;
      document.getElementById("metric-crop-desc").textContent = greenInfo.desc;
      cropNormEl.textContent = "Normal: 0.000 NDVI (usual seasonal greenness)";
      cropNormEl.hidden = false;

      (data.staple_crops || []).forEach((crop) => {
        const tag = document.createElement("span");
        tag.className = "crop-tag";
        tag.textContent = crop;
        cropTagsEl.appendChild(tag);
      });

      const perf = data.crop_performance;
      if (perf) {
        const signY = perf.yield_vs_5yr_pct >= 0 ? "+" : "";
        document.getElementById("crop-yield-val").textContent =
          `${signY}${perf.yield_vs_5yr_pct}% expected harvest vs. past 5 years`;
        document.getElementById("crop-damage-desc").textContent = perf.assessment;
        outlookBadge.textContent = perf.damage_outlook;
        outlookBadge.className = `outlook-pill ${category.badgeClass}`;
        yieldNormEl.textContent = "Normal: 0% change (2021–2025 avg harvest)";
        yieldNormEl.hidden = false;
      } else {
        document.getElementById("crop-yield-val").textContent = "No harvest estimate yet";
        document.getElementById("crop-damage-desc").textContent = "Crop harvest records are missing for this province.";
        outlookBadge.textContent = "No data";
        outlookBadge.className = "outlook-pill badge-nodata";
        yieldNormEl.hidden = true;
      }

      const damInfo = describeDamContext(data.dam_name, data.dam_level_pct);
      document.getElementById("metric-dam-val").textContent = damInfo.value;
      document.getElementById("metric-dam-desc").textContent = damInfo.desc;
      if (data.dam_level_pct !== null && typeof data.dam_level_pct === "number") {
        damNormEl.textContent = "Normal operating level: 70–100% full";
        damNormEl.hidden = false;
      } else {
        damNormEl.hidden = true;
      }

      renderSeasonTips(data, result);
      renderElNinoComparison(data);
      renderRainfallChart(data.rainfall_12mo);
      syncMathAndWhatIf(data, result);
    } else {
      document.getElementById("metric-rainfall-val").textContent = "No data";
      rainNormEl.hidden = true;
      document.getElementById("metric-rainfall-desc").textContent = "No rain numbers available yet.";
      document.getElementById("metric-crop-val").textContent = "No data";
      cropNormEl.hidden = true;
      document.getElementById("metric-crop-desc").textContent = "No plant greenness numbers available yet.";
      document.getElementById("crop-yield-val").textContent = "No data";
      yieldNormEl.hidden = true;
      document.getElementById("crop-damage-desc").textContent = "No crop harvest numbers available yet.";
      outlookBadge.textContent = "No data";
      outlookBadge.className = "outlook-pill badge-nodata";
      document.getElementById("metric-dam-val").textContent = "No data";
      damNormEl.hidden = true;
      document.getElementById("metric-dam-desc").textContent = "No dam info available yet.";
      renderSeasonTips(null, null);
      renderElNinoComparison(null);
      renderRainfallChart(null);
      syncMathAndWhatIf(null, null);
    }

    if (selectedLayer && geoLayer) {
      geoLayer.resetStyle(selectedLayer);
    }
    const nextLayer = layerByName.get(provinceName);
    if (nextLayer) {
      selectedLayer = nextLayer;
      nextLayer.setStyle({
        weight: 3,
        color: "#0f172a",
        lineJoin: "round",
        lineCap: "round",
        fillOpacity: 0.88
      });
      if (nextLayer.bringToFront) {
        nextLayer.bringToFront();
      }
    }

    if (select.value !== provinceName) {
      select.value = provinceName;
    }

    panel.classList.add("is-open");
    panel.setAttribute("aria-hidden", "false");
    if (hint) hint.hidden = true;

    if (map) {
      setTimeout(() => map.invalidateSize(), 60);
    }
  }

  function closeProvincePanel() {
    currentProvinceName = null;
    const panel = document.getElementById("province-panel");
    const select = document.getElementById("province-select");
    panel.classList.remove("is-open");
    panel.setAttribute("aria-hidden", "true");
    select.value = "";

    if (selectedLayer && geoLayer) {
      geoLayer.resetStyle(selectedLayer);
      selectedLayer = null;
    }
    if (map) {
      setTimeout(() => map.invalidateSize(), 60);
    }
  }

  function pointInRing(lon, lat, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0], yi = ring[i][1];
      const xj = ring[j][0], yj = ring[j][1];
      const intersect =
        yi > lat !== yj > lat &&
        lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi;
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function findProvinceByCoords(lat, lon) {
    if (!geoJsonData || !Array.isArray(geoJsonData.features)) return null;

    for (const feat of geoJsonData.features) {
      const geom = feat.geometry;
      if (!geom) continue;
      if (geom.type === "Polygon") {
        if (pointInRing(lon, lat, geom.coordinates[0])) {
          return feat.properties.shapeName;
        }
      } else if (geom.type === "MultiPolygon") {
        for (const poly of geom.coordinates) {
          if (pointInRing(lon, lat, poly[0])) {
            return feat.properties.shapeName;
          }
        }
      }
    }

    let bestName = null;
    let bestDist = Infinity;
    layerByName.forEach((layer, name) => {
      if (!layer.getBounds) return;
      const center = layer.getBounds().getCenter();
      const dist = Math.hypot(center.lat - lat, center.lng - lon);
      if (dist < bestDist) {
        bestDist = dist;
        bestName = name;
      }
    });
    return bestDist <= 1.2 ? bestName : null;
  }

  function handleLocateUser() {
    const btn = document.getElementById("locate-btn");
    const statusEl = document.getElementById("locate-status");

    function showLocateMsg(msg, isError) {
      statusEl.textContent = msg;
      statusEl.className = isError ? "locate-status is-error" : "locate-status";
      statusEl.hidden = false;
    }

    if (!navigator.geolocation) {
      showLocateMsg("Your browser does not support location lookup. Pick a province on the map or list above.", true);
      return;
    }

    btn.disabled = true;
    showLocateMsg("Finding your province…", false);

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        btn.disabled = false;
        const { latitude, longitude } = pos.coords;
        const matchedProvince = findProvinceByCoords(latitude, longitude);

        if (!matchedProvince) {
          showLocateMsg(
            "We couldn't find your location inside the Philippines. Tap any province on the map or pick one from the list.",
            true
          );
          return;
        }

        showLocateMsg(`Found you in or near ${matchedProvince}.`, false);

        if (map && typeof window.L !== "undefined") {
          if (userLocationMarker) map.removeLayer(userLocationMarker);
          userLocationMarker = window.L.circleMarker([latitude, longitude], {
            radius: 7,
            color: "#1d4ed8",
            weight: 2,
            fillColor: "#ffffff",
            fillOpacity: 1
          })
            .bindTooltip("Your location")
            .addTo(map);
        }

        openProvincePanel(matchedProvince);
        const layer = layerByName.get(matchedProvince);
        if (map && layer && layer.getBounds) {
          map.fitBounds(layer.getBounds(), { maxZoom: 9, padding: [30, 30] });
        }
      },
      (err) => {
        btn.disabled = false;
        const reason =
          err.code === 1
            ? "Location access was blocked."
            : "Could not find your location right now.";
        showLocateMsg(`${reason} You can still tap any province on the map or pick one from the list.`, true);
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 }
    );
  }

  function wireHelpToggles() {
    document.querySelectorAll(".help-toggle[data-help-target]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = document.getElementById(btn.dataset.helpTarget);
        if (!target) return;
        const nextHidden = !target.hidden;
        target.hidden = nextHidden;
        btn.setAttribute("aria-expanded", String(!nextHidden));
      });
    });
  }

  function populateSummaryAndDropdown(features) {
    const select = document.getElementById("province-select");
    const names = features
      .map((f) => f && f.properties && f.properties.shapeName)
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b));

    if (names.length === 0) {
      select.options[0].textContent = "No provinces found";
      select.disabled = true;
      return;
    }

    let high = 0;
    let mod = 0;
    let low = 0;

    names.forEach((name) => {
      const opt = document.createElement("option");
      opt.value = name;
      const result = calculateStressScore(provinceDataMap[name], CONFIG.weights);
      if (result) {
        opt.textContent = `${name} (${result.score})`;
        if (result.score <= CONFIG.thresholds.lowMax) low++;
        else if (result.score <= CONFIG.thresholds.moderateMax) mod++;
        else high++;
      } else {
        opt.textContent = `${name} (No data)`;
      }
      select.appendChild(opt);
    });

    document.getElementById("count-high").textContent = String(high);
    document.getElementById("count-mod").textContent = String(mod);
    document.getElementById("count-low").textContent = String(low);
    document.getElementById("summary-strip").hidden = false;
  }

  function initMap() {
    const L = window.L;
    map = L.map("map", {
      center: CONFIG.mapCenter,
      zoom: CONFIG.mapZoom,
      minZoom: 4,
      maxZoom: 12,
      zoomControl: true
    });

    L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}",
      {
        attribution: "Tiles &copy; Esri &mdash; Esri, DeLorme, NAVTEQ",
        maxZoom: 16
      }
    ).addTo(map);

    // Draw official DOST-PAGASA Philippine Area of Responsibility (PAR) boundary
    if (Array.isArray(CONFIG.parCoordinates) && CONFIG.parCoordinates.length >= 4) {
      const parLine = L.polyline(CONFIG.parCoordinates, {
        color: "#1d4ed8",
        weight: 2,
        dashArray: "7 6",
        opacity: 0.82,
        interactive: false
      });
      const parLabel = L.marker([24.4, 131.5], {
        interactive: false,
        icon: L.divIcon({
          className: "par-label-wrapper",
          html: '<span class="par-map-label">PAR (PAGASA)</span>',
          iconSize: [96, 22],
          iconAnchor: [48, 11]
        })
      });
      parLayer = L.layerGroup([parLine, parLabel]).addTo(map);
    }

    geoLayer = L.geoJSON(geoJsonData, {
      style(feature) {
        const name = feature && feature.properties && feature.properties.shapeName;
        const result = calculateStressScore(provinceDataMap[name], CONFIG.weights);
        const category = getCategory(result);
        return {
          fillColor: category.color,
          fillOpacity: 0.78,
          color: "#ffffff",
          weight: 1,
          lineJoin: "round",
          lineCap: "round",
          opacity: 0.9
        };
      },
      onEachFeature(feature, layer) {
        const name = (feature && feature.properties && feature.properties.shapeName) || "Unknown";
        layerByName.set(name, layer);

        const dataEntry = provinceDataMap[name];
        const result = calculateStressScore(dataEntry, CONFIG.weights);
        const scoreLabel = result ? `Stress Score: ${result.score}/100` : "No data yet";
        const cropsLine =
          dataEntry && Array.isArray(dataEntry.staple_crops) && dataEntry.staple_crops.length > 0
            ? `<br><span style="color:#475569;font-size:11px;">Staple crops: ${dataEntry.staple_crops.join(", ")}</span>`
            : "";
        layer.bindTooltip(`<strong>${name}</strong><br>${scoreLabel}${cropsLine}`, {
          sticky: true,
          direction: "top",
          opacity: 0.94
        });

        layer.on({
          mouseover(e) {
            const target = e.target;
            if (target !== selectedLayer) {
              target.setStyle({
                weight: 2.2,
                color: "#0f172a",
                lineJoin: "round",
                lineCap: "round",
                fillOpacity: 0.88
              });
            }
            if (target.bringToFront) target.bringToFront();
          },
          mouseout(e) {
            if (e.target !== selectedLayer) {
              geoLayer.resetStyle(e.target);
            }
          },
          click(e) {
            L.DomEvent.stopPropagation(e);
            openProvincePanel(name);
          }
        });
      }
    }).addTo(map);

    if (geoLayer.getBounds().isValid()) {
      map.fitBounds(geoLayer.getBounds(), { padding: [16, 16] });
    }
  }

  function renderNews(filterCategory) {
    currentNewsFilter = filterCategory || "All";
    const grid = document.getElementById("news-grid");
    if (!grid) return;
    grid.innerHTML = "";

    const items = Array.isArray(CONFIG.newsItems) ? CONFIG.newsItems : [];
    const filtered =
      currentNewsFilter === "All"
        ? items
        : items.filter((item) => item.category === currentNewsFilter);

    if (filtered.length === 0) {
      const empty = document.createElement("div");
      empty.className = "nodata-notice";
      empty.innerHTML = "<strong>No news items in this topic yet</strong><p>Pick \"All\" above to view every El Niño update.</p>";
      grid.appendChild(empty);
      return;
    }

    filtered.forEach((item) => {
      const card = document.createElement("article");
      card.className = "news-card";

      const meta = document.createElement("div");
      meta.className = "news-card-meta";
      const badge = document.createElement("span");
      badge.className = "news-category-badge";
      badge.textContent = item.category;
      const dateEl = document.createElement("span");
      dateEl.textContent = item.date;
      meta.appendChild(badge);
      meta.appendChild(dateEl);

      const h3 = document.createElement("h3");
      h3.textContent = item.title;

      const p = document.createElement("p");
      p.textContent = item.summary;

      const srcRow = document.createElement("div");
      srcRow.className = "news-card-source";
      const srcName = document.createElement("span");
      srcName.className = "news-source-name";
      srcName.textContent = `Source: ${item.sourceName}`;

      const link = document.createElement("a");
      link.className = "news-source-link";
      link.href = item.sourceUrl;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = "Read source →";

      srcRow.appendChild(srcName);
      srcRow.appendChild(link);

      card.appendChild(meta);
      card.appendChild(h3);
      card.appendChild(p);
      card.appendChild(srcRow);
      grid.appendChild(card);
    });
  }

  function switchTab(tabName) {
    const isNews = tabName === "news";
    const mapView = document.getElementById("map-view");
    const newsView = document.getElementById("news-view");
    const mapBtn = document.getElementById("tab-btn-map");
    const newsBtn = document.getElementById("tab-btn-news");
    const locateBtn = document.getElementById("locate-btn");
    const provSelect = document.getElementById("province-select");

    mapView.hidden = isNews;
    newsView.hidden = !isNews;

    mapBtn.classList.toggle("is-active", !isNews);
    mapBtn.setAttribute("aria-selected", String(!isNews));
    newsBtn.classList.toggle("is-active", isNews);
    newsBtn.setAttribute("aria-selected", String(isNews));

    if (locateBtn) locateBtn.hidden = isNews;
    if (provSelect) provSelect.hidden = isNews;

    if (!isNews && map) {
      setTimeout(() => map.invalidateSize(), 60);
    }
  }

  async function bootstrap() {
    document.getElementById("advisory-text").textContent = CONFIG.bannerText;

    const sampleBadge = document.getElementById("sample-badge");
    if (CONFIG.isSampleData) {
      sampleBadge.textContent = CONFIG.sampleBadgeText || "SAMPLE DATA";
      sampleBadge.hidden = false;
    }

    wireHelpToggles();
    renderNews("All");

    document.querySelectorAll(".tab-btn[data-tab]").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    document.querySelectorAll(".news-filter-btn[data-news-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".news-filter-btn").forEach((b) => {
          b.classList.toggle("is-active", b === btn);
        });
        renderNews(btn.dataset.newsFilter);
      });
    });

    document.getElementById("panel-close").addEventListener("click", closeProvincePanel);
    document.getElementById("locate-btn").addEventListener("click", handleLocateUser);

    const togglePar = document.getElementById("toggle-par");
    const fitParBtn = document.getElementById("fit-par-btn");
    if (togglePar) {
      togglePar.addEventListener("change", () => {
        if (!map || !parLayer) return;
        if (togglePar.checked) {
          parLayer.addTo(map);
        } else {
          map.removeLayer(parLayer);
        }
      });
    }
    if (fitParBtn) {
      fitParBtn.addEventListener("click", () => {
        if (!map || !Array.isArray(CONFIG.parCoordinates)) return;
        if (togglePar && !togglePar.checked) {
          togglePar.checked = true;
          if (parLayer) parLayer.addTo(map);
        }
        map.fitBounds(window.L.latLngBounds(CONFIG.parCoordinates), { padding: [18, 18] });
      });
    }

    const guideModal = document.getElementById("score-guide-modal");
    const guideBtn = document.getElementById("score-guide-btn");
    const guideClose = document.getElementById("guide-modal-close");
    if (guideModal && guideBtn && guideClose) {
      guideBtn.addEventListener("click", () => {
        guideModal.hidden = false;
      });
      guideClose.addEventListener("click", () => {
        guideModal.hidden = true;
      });
      guideModal.addEventListener("click", (e) => {
        if (e.target === guideModal) guideModal.hidden = true;
      });
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && !guideModal.hidden) {
          guideModal.hidden = true;
        }
      });
    }

    document.getElementById("province-select").addEventListener("change", (e) => {
      const name = e.target.value;
      if (!name) return;
      openProvincePanel(name);
      const layer = layerByName.get(name);
      if (map && layer && layer.getBounds) {
        map.fitBounds(layer.getBounds(), { maxZoom: 9, padding: [30, 30] });
      }
    });

    document.querySelectorAll(".season-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        currentSeason = btn.dataset.season || "dry";
        document.querySelectorAll(".season-btn").forEach((b) => {
          b.classList.toggle("is-active", b === btn);
        });
        if (currentProvinceName) {
          const data = provinceDataMap[currentProvinceName] || null;
          renderSeasonTips(data, calculateStressScore(data, CONFIG.weights));
        }
      });
    });

    document.getElementById("whatif-rain").addEventListener("input", updateWhatIfResult);
    document.getElementById("whatif-ndvi").addEventListener("input", updateWhatIfResult);
    document.getElementById("whatif-reset").addEventListener("click", () => {
      if (currentProvinceName && provinceDataMap[currentProvinceName]) {
        const d = provinceDataMap[currentProvinceName];
        syncMathAndWhatIf(d, calculateStressScore(d, CONFIG.weights));
      } else {
        document.getElementById("whatif-rain").value = 60;
        document.getElementById("whatif-ndvi").value = -0.05;
        updateWhatIfResult();
      }
    });

    const errors = Array.isArray(window.__ASSET_ERRORS__) ? [...window.__ASSET_ERRORS__] : [];
    if (typeof window.L === "undefined") {
      const msg = "The map tool (Leaflet 1.9.4) could not load. Check your internet connection and refresh.";
      if (!errors.includes(msg)) errors.push(msg);
    }
    if (typeof window.Chart === "undefined") {
      const msg = "The chart tool (Chart.js 4.4.3) could not load. You can still use the map, but the 12-month rain chart will stay hidden.";
      if (!errors.includes(msg)) errors.push(msg);
    }

    try {
      const [provRes, geoRes] = await Promise.all([
        loadJsonWithFallback(
          "data/provinces.json",
          window.__OFFLINE_PROVINCE_DATA__,
          "province stress data"
        ),
        loadJsonWithFallback(
          "data/provinces.geojson",
          window.__OFFLINE_PROVINCES_GEOJSON__,
          "province map shapes"
        )
      ]);
      provinceDataMap = provRes.data || {};
      geoJsonData = geoRes.data;
    } catch (err) {
      errors.push(err.message);
    }

    showLoadErrors(errors);

    const mapEmpty = document.getElementById("map-empty-state");
    const mapEmptyMsg = document.getElementById("map-empty-msg");

    if (!geoJsonData || !Array.isArray(geoJsonData.features) || geoJsonData.features.length === 0) {
      mapEmptyMsg.textContent = "We could not load the Philippine province map shapes. Check the error message above and refresh.";
      mapEmpty.hidden = false;
      return;
    }

    populateSummaryAndDropdown(geoJsonData.features);

    if (typeof window.L === "undefined") {
      mapEmptyMsg.textContent = "The map library did not finish loading. Check your internet connection and refresh.";
      mapEmpty.hidden = false;
      return;
    }

    mapEmpty.hidden = true;
    initMap();
  }

  document.addEventListener("DOMContentLoaded", bootstrap);
})();
