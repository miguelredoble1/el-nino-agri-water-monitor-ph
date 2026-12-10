/**
 * Configuration for the El Niño Agri-Water Stress Monitor.
 * Edit values here to update the advisory banner, stress score weights,
 * color thresholds, or chart month labels without touching app logic.
 */
window.APP_CONFIG = {
  // Top advisory banner text and status badge
  bannerText:
    "Strong El Niño is active — rain data updated through Nov 2026 (Open-Meteo). Watch for dry-weather farm stress. Source: DOST-PAGASA & Open-Meteo",
  isSampleData: true,
  sampleBadgeText: "REAL RAIN DATA · SAMPLE CROP/NDVI",

  // Stress score formula weights (rainfall + vegetation greenness only).
  // Dam storage is intentionally excluded so provinces without dams are scored fairly.
  weights: {
    rainfall: 0.6,
    crop: 0.4
  },

  // Score category thresholds (0-100, higher = worse)
  thresholds: {
    lowMax: 33,      // 0-33: Low stress (green)
    moderateMax: 66  // 34-66: Moderate stress (yellow); 67-100: High stress (red)
  },

  // Map and badge colors
  colors: {
    low: "#2a9d5c",
    moderate: "#eab308",
    high: "#dc2626",
    noData: "#94a3b8"
  },

  // 12-month bar chart labels (Dec 2025 -> Nov 2026)
  monthLabels: [
    "Dec", "Jan", "Feb", "Mar", "Apr", "May",
    "Jun", "Jul", "Aug", "Sep", "Oct", "Nov"
  ],
  latestMonthLabel: "Nov 2026",

  // Map initial view (centered on the Philippines)
  mapCenter: [12.8797, 121.7740],
  mapZoom: 6,

  // Official DOST-PAGASA Philippine Area of Responsibility (PAR) boundary vertices [lat, lon]
  parCoordinates: [
    [25, 120],
    [25, 135],
    [5, 135],
    [5, 115],
    [15, 115],
    [21, 120],
    [25, 120]
  ],

  // Recent El Niño & Philippine agriculture news items (shown in the News tab)
  newsItems: [
    {
      category: "Dams & Water",
      date: "Dec 7, 2026",
      title: "Angat Dam reaches year-end water target ahead of dry months",
      summary:
        "PAGASA reported that Angat Dam in Bulacan climbed to about 213.22 meters, passing its 212-meter year-end target. This gives Metro Manila and nearby Bulacan/Pampanga farms a better water buffer heading into early 2027.",
      sourceName: "Philstar.com (citing DOST-PAGASA)",
      sourceUrl: "https://www.philstar.com/nation/2026/12/07/2575023/angat-dam-water-level-target-reached"
    },
    {
      category: "Crops & Farms",
      date: "Dec 3, 2026",
      title: "El Niño watch: Philippine farm damage reaches ₱10.59 billion",
      summary:
        "The Department of Agriculture reported that dry spells linked to El Niño have caused ₱10.59 billion in losses across rice, corn, high-value crops, and livestock, affecting hundreds of thousands of farmers.",
      sourceName: "ABS-CBN News (citing Dept. of Agriculture)",
      sourceUrl: "https://www.abs-cbn.com/news/weather-traffic/2026/12/3/el-ni-o-watch-agriculture-damage-hits-p10-59-billion-1058"
    },
    {
      category: "PAGASA Advisory",
      date: "Late 2026",
      title: "DOST-PAGASA Seasonal Climate Outlook & El Niño Update",
      summary:
        "PAGASA warns that a strong El Niño in the Pacific is bringing below-normal rainfall across parts of Luzon, Visayas, and Mindanao, with dry-weather impacts expected to last into the first half of 2027.",
      sourceName: "DOST-PAGASA Climate Forum Outlook (PDF)",
      sourceUrl: "https://pubfiles.pagasa.dost.gov.ph/climps/climateforum/outlook.pdf"
    },
    {
      category: "Crops & Farms",
      date: "2026",
      title: "DA uses drought-risk maps to guide rice planting on 2.26M hectares",
      summary:
        "The Department of Agriculture is mapping drought risk across major rice provinces so local offices can advise farmers on planting dates and water-saving schedules.",
      sourceName: "Inquirer.net (citing Dept. of Agriculture)",
      sourceUrl: "https://newsinfo.inquirer.net/2351421/da-uses-risk-maps-to-guide-el-nino-rice-planting-on-2-26m-hectares"
    },
    {
      category: "Crops & Farms",
      date: "2026",
      title: "DA expands solar irrigation pumps and cloud seeding to protect crops",
      summary:
        "To help farms cope with dry weather, the government is rolling out solar-powered water pumps, small water-impounding projects, and targeted cloud seeding over key farm watersheds.",
      sourceName: "Philippine News Agency (PNA)",
      sourceUrl: "https://www.pna.gov.ph/article/da-expands-irrigation-cloud-seeding-to-counter-el-nino"
    },
    {
      category: "Crops & Farms",
      date: "2026",
      title: "Rice farmers urged to shift to drought-tolerant crops amid El Niño",
      summary:
        "Agricultural offices are encouraging farmers in high-risk rainfed areas to plant hardy alternatives like mungbean, cassava, sweet potato, or drought-tolerant rice seeds, alongside crop insurance.",
      sourceName: "Philippine Information Agency (PIA)",
      sourceUrl: "https://pia.gov.ph/news/rice-farmers-urged-to-shift-to-drought-tolerant-crops-amid-el-nino/"
    },
    {
      category: "PAGASA Advisory",
      date: "2026",
      title: "PAGASA urges early El Niño water preparedness in Western Visayas",
      summary:
        "Local governments and farming communities in provinces like Aklan are advised to save rainwater early and prepare water-sharing plans before peak dry-season months.",
      sourceName: "Philippine Information Agency (PIA)",
      sourceUrl: "https://pia.gov.ph/news/pagasa-urges-early-el-nino-preparedness-in-aklan/"
    }
  ]
};
