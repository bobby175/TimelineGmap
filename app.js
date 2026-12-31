(() => {
  "use strict";

  // ------------------------------------------------------------------
  // Constants & Helpers
  // ------------------------------------------------------------------
  let W = 1920, H = 1080, HALF_W = W / 2, HALF_H = H / 2;
  const TILE_SIZE = 256;
  const LUT_FPS = 60;
  const canvas = document.getElementById("stage");
  const ctx = canvas.getContext("2d", { alpha: false });
  const bgAudio = document.getElementById("bgAudio");
  const $ = (id) => document.getElementById(id);

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;

  const HARI = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
  const BULAN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  const BULAN_FULL = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];

  function fmtIdDate(ms) {
    const d = new Date(ms);
    return `${HARI[d.getDay()]}, ${String(d.getDate()).padStart(2, "0")} ${BULAN[d.getMonth()]} ${d.getFullYear()}`;
  }
  function fmtDateOnlyFull(ms) {
    const d = new Date(ms);
    return `${d.getDate()} ${BULAN_FULL[d.getMonth()]} ${d.getFullYear()}`;
  }
  function fmtMonthYear(ms) {
    const d = new Date(ms);
    return `${BULAN_FULL[d.getMonth()]} ${d.getFullYear()}`;
  }
  function fmtDayName(ms) {
    return HARI[new Date(ms).getDay()];
  }
  function fmtShortDate(ms) {
    const d = new Date(ms);
    return `${String(d.getDate()).padStart(2, "0")} ${BULAN[d.getMonth()]}`;
  }
  function fmtClock(ms) {
    const d = new Date(ms);
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")} WIB`;
  }
  function fmtDur(sec) {
    const s = Math.max(0, sec);
    const m = Math.floor(s / 60);
    const r = (s - m * 60).toFixed(1).padStart(4, "0");
    return `${String(m).padStart(2, "0")}:${r}`;
  }
  function fmtKm(meters) {
    return (meters / 1000).toLocaleString("id-ID", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  }
  function modeLabel(type) {
    const key = String(type || "").trim().toUpperCase().replace(/\s+/g, "_");
    switch (key) {
      case "MOTORCYCLING": return "Sepeda Motor";
      case "IN_PASSENGER_VEHICLE": return "Mobil";
      case "WALKING": return "Jalan Kaki";
      case "CYCLING": return "Sepeda";
      case "IN_BUS": return "Bus";
      case "IN_TRAIN":
      case "IN_SUBWAY":
      case "IN_TRAM": return "Kereta";
      case "FLYING": return "Pesawat";
      case "IN_FERRY": return "Kapal";
      default: return "Perjalanan";
    }
  }

  // Web Mercator world coords [0..1]
  function lngToWx(lng) { return (lng + 180) / 360; }
  function latToWy(lat) {
    const rad = (clamp(lat, -85.05, 85.05) * Math.PI) / 180;
    return (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2;
  }
  function wyToLat(wy) {
    const n = Math.PI - 2 * Math.PI * wy;
    return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  }

  function haversineM(a, b) {
    const R = 6371000;
    const dLat = ((b[0] - a[0]) * Math.PI) / 180;
    const dLng = ((b[1] - a[1]) * Math.PI) / 180;
    const lat1 = (a[0] * Math.PI) / 180;
    const lat2 = (b[0] * Math.PI) / 180;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(Math.min(1, h)));
  }

  // Vivid neon palette per trip (golden-angle hue spacing so every journey pops on satellite imagery!)
  function tripColor(idx) {
    return hslToHex((188 + idx * 137.507764) % 360, 92 + (idx % 3) * 3, 58 + (idx % 4) * 3.5);
  }

  function hslToHex(h, s, l) {
    s /= 100; l /= 100;
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = l - c / 2;
    let r = 0, g = 0, b = 0;
    if (h < 60) [r, g, b] = [c, x, 0];
    else if (h < 120) [r, g, b] = [x, c, 0];
    else if (h < 180) [r, g, b] = [0, c, x];
    else if (h < 240) [r, g, b] = [0, x, c];
    else if (h < 300) [r, g, b] = [x, 0, c];
    else [r, g, b] = [c, 0, x];
    const hex = (v) => Math.round((v + m) * 255).toString(16).padStart(2, "0");
    return `#${hex(r)}${hex(g)}${hex(b)}`;
  }

  // ------------------------------------------------------------------
  // Crisp Vector Region & City Labels (Indonesia + detailed East Java)
  // ------------------------------------------------------------------
  const PLACES = [
    // Major Indonesian cities (supports timelines from anywhere in Indonesia!)
    { name: "JAKARTA", lat: -6.2088, lng: 106.8456, kind: "city", minZ: 5.5 },
    { name: "SURABAYA", lat: -7.2575, lng: 112.7521, kind: "city", minZ: 5.5 },
    { name: "BANDUNG", lat: -6.9175, lng: 107.6191, kind: "city", minZ: 6.0 },
    { name: "SEMARANG", lat: -6.9667, lng: 110.4167, kind: "city", minZ: 6.0 },
    { name: "YOGYAKARTA", lat: -7.7956, lng: 110.3695, kind: "city", minZ: 6.0 },
    { name: "DENPASAR", lat: -8.6705, lng: 115.2126, kind: "city", minZ: 6.0 },
    { name: "MEDAN", lat: 3.5952, lng: 98.6722, kind: "city", minZ: 5.5 },
    { name: "PALEMBANG", lat: -2.9761, lng: 104.7754, kind: "city", minZ: 5.5 },
    { name: "MAKASSAR", lat: -5.1477, lng: 119.4327, kind: "city", minZ: 5.5 },
    { name: "BALIKPAPAN", lat: -1.2379, lng: 116.8529, kind: "city", minZ: 5.5 },
    { name: "BANJARMASIN", lat: -3.3194, lng: 114.5908, kind: "city", minZ: 5.5 },
    { name: "PONTIANAK", lat: -0.0263, lng: 109.3425, kind: "city", minZ: 5.5 },
    { name: "MANADO", lat: 1.4748, lng: 124.8421, kind: "city", minZ: 5.5 },
    { name: "PADANG", lat: -0.9471, lng: 100.4172, kind: "city", minZ: 5.5 },
    { name: "PEKANBARU", lat: 0.5071, lng: 101.4478, kind: "city", minZ: 5.5 },
    { name: "BANDAR LAMPUNG", lat: -5.4292, lng: 105.2610, kind: "city", minZ: 6.0 },
    { name: "SAMARINDA", lat: -0.5022, lng: 117.1536, kind: "city", minZ: 6.0 },
    { name: "MATARAM", lat: -8.5833, lng: 116.1167, kind: "city", minZ: 6.5 },
    { name: "BOGOR", lat: -6.5971, lng: 106.8060, kind: "city", minZ: 8.2 },
    { name: "DEPOK", lat: -6.4025, lng: 106.7942, kind: "city", minZ: 9.0 },
    { name: "TANGERANG", lat: -6.1783, lng: 106.6319, kind: "city", minZ: 8.8 },
    { name: "BEKASI", lat: -6.2383, lng: 106.9756, kind: "city", minZ: 8.8 },
    { name: "CIREBON", lat: -6.7320, lng: 108.5523, kind: "city", minZ: 7.5 },
    { name: "SOLO", lat: -7.5755, lng: 110.8243, kind: "city", minZ: 7.5 },
    { name: "PURWOKERTO", lat: -7.4244, lng: 109.2302, kind: "city", minZ: 7.8 },
    { name: "TEGAL", lat: -6.8694, lng: 109.1402, kind: "city", minZ: 7.8 },
    { name: "MAGELANG", lat: -7.4797, lng: 110.2177, kind: "city", minZ: 8.5 },
    { name: "MADIUN", lat: -7.6298, lng: 111.5239, kind: "city", minZ: 7.8 },
    { name: "KEDIRI", lat: -7.8480, lng: 112.0178, kind: "city", minZ: 7.8 },
    { name: "BLITAR", lat: -8.0955, lng: 112.1609, kind: "city", minZ: 8.2 },
    { name: "KOTA MALANG", lat: -7.9826, lng: 112.6308, kind: "city", minZ: 7.2 },
    { name: "KOTA BATU", lat: -7.8712, lng: 112.5269, kind: "city", minZ: 8.5 },
    { name: "PASURUAN", lat: -7.6453, lng: 112.9075, kind: "city", minZ: 8.2 },
    { name: "SIDOARJO", lat: -7.4478, lng: 112.7183, kind: "city", minZ: 8.5 },
    { name: "MOJOKERTO", lat: -7.4722, lng: 112.4336, kind: "city", minZ: 8.5 },
    { name: "PROBOLINGGO", lat: -7.7543, lng: 113.2159, kind: "city", minZ: 8.0 },
    { name: "GRESIK", lat: -7.1566, lng: 112.6555, kind: "city", minZ: 8.5 },
    { name: "JEMBER", lat: -8.1845, lng: 113.6681, kind: "city", minZ: 7.5 },
    { name: "BANYUWANGI", lat: -8.2192, lng: 114.3691, kind: "city", minZ: 7.2 },
    { name: "LUMAJANG", lat: -8.1335, lng: 113.2248, kind: "city", minZ: 8.2 },
    { name: "JOMBANG", lat: -7.5460, lng: 112.2331, kind: "city", minZ: 8.5 },
    { name: "LAMONGAN", lat: -7.1167, lng: 112.4167, kind: "city", minZ: 8.5 },
    { name: "TUBAN", lat: -6.8976, lng: 112.0649, kind: "city", minZ: 8.0 },
    { name: "BOJONEGORO", lat: -7.1502, lng: 111.8817, kind: "city", minZ: 8.0 },
    { name: "SITUBONDO", lat: -7.7063, lng: 114.0098, kind: "city", minZ: 8.2 },
    { name: "BONDOWOSO", lat: -7.9135, lng: 113.8214, kind: "city", minZ: 8.2 },
    { name: "UBUD", lat: -8.5069, lng: 115.2625, kind: "town", minZ: 9.8 },
    { name: "KUTA", lat: -8.7185, lng: 115.1686, kind: "town", minZ: 10.2 },

    // Detailed districts & towns in East Java
    { name: "Bangil", lat: -7.5990, lng: 112.7850, kind: "town", minZ: 10.6 },
    { name: "Gondangwetan", lat: -7.7050, lng: 112.9340, kind: "town", minZ: 11.2 },
    { name: "Rembang", lat: -7.6185, lng: 112.8050, kind: "town", minZ: 11.4 },
    { name: "Kejayan", lat: -7.7025, lng: 112.8745, kind: "town", minZ: 11.4 },
    { name: "Purwosari", lat: -7.7634, lng: 112.7490, kind: "town", minZ: 10.4 },
    { name: "Lawang", lat: -7.8355, lng: 112.6948, kind: "town", minZ: 10.4 },
    { name: "Singosari", lat: -7.8920, lng: 112.6656, kind: "town", minZ: 10.8 },
    { name: "Karangploso", lat: -7.8998, lng: 112.5965, kind: "town", minZ: 11.0 },
    { name: "Pandaan", lat: -7.6515, lng: 112.6945, kind: "town", minZ: 10.8 },
    { name: "Beji", lat: -7.5935, lng: 112.7420, kind: "town", minZ: 11.2 },
    { name: "Gempol", lat: -7.5590, lng: 112.6960, kind: "town", minZ: 10.8 },
    { name: "Porong", lat: -7.5355, lng: 112.7050, kind: "town", minZ: 11.3 },
    { name: "Waru", lat: -7.3530, lng: 112.7285, kind: "town", minZ: 11.0 },
    { name: "Kraton", lat: -7.6480, lng: 112.8520, kind: "town", minZ: 11.8 },
    { name: "Pohjentrek", lat: -7.6745, lng: 112.8935, kind: "town", minZ: 12.2 },
    { name: "Wonorejo", lat: -7.7165, lng: 112.8065, kind: "town", minZ: 11.6 },
    { name: "Purwodadi", lat: -7.7985, lng: 112.7345, kind: "town", minZ: 11.5 },
    { name: "Grati", lat: -7.7215, lng: 113.0120, kind: "town", minZ: 10.8 },
    { name: "Trawas", lat: -7.6660, lng: 112.5760, kind: "town", minZ: 11.0 },
    { name: "Prigen", lat: -7.6940, lng: 112.6360, kind: "town", minZ: 11.2 },
    { name: "Pujon", lat: -7.8485, lng: 112.4610, kind: "town", minZ: 11.2 },

    // Natural landmarks (subtle italic neutral gray-white)
    { name: "Gn. Arjuno–Welirang", lat: -7.7650, lng: 112.5890, kind: "nature", minZ: 9.8 },
    { name: "Gn. Penanggungan", lat: -7.6150, lng: 112.6190, kind: "nature", minZ: 10.8 },
    { name: "Gn. Bromo", lat: -7.9425, lng: 112.9530, kind: "nature", minZ: 9.8 },
    { name: "Selat Madura", lat: -7.4850, lng: 113.0400, kind: "nature", minZ: 9.4 },
  ].map((p) => ({ ...p, wx: lngToWx(p.lng), wy: latToWy(p.lat) }));

  function drawPlaceLabels(cam, scale) {
    if (!state.showLabels) return;
    const z = cam.zoom;
    const camWx = cam.wx, camWy = cam.wy;

    const placedBoxes = []; // screen-space collision avoidance [x0, y0, x1, y1]
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";

    for (let i = 0; i < PLACES.length; i++) {
      const p = PLACES[i];
      const fade = clamp((z - p.minZ) / 0.65, 0, 1);
      if (fade <= 0.02) continue;

      const sx = HALF_W + (p.wx - camWx) * scale;
      const sy = HALF_H + (p.wy - camWy) * scale;
      if (sx < -120 || sx > W + 120 || sy < -60 || sy > H + 60) continue;

      let font, fill, stroke, strokeW, dotR = 0, yOff = 0;
      if (p.kind === "city") {
        font = '800 22px "Inter", system-ui, sans-serif';
        fill = "#ffffff";
        stroke = "rgba(4, 9, 18, 0.92)";
        strokeW = 6;
        dotR = 4;
        yOff = -17;
      } else if (p.kind === "town") {
        font = '700 18px "Inter", system-ui, sans-serif';
        fill = "#eef2f6";
        stroke = "rgba(4, 9, 18, 0.88)";
        strokeW = 5;
        dotR = 3;
        yOff = -14;
      } else {
        font = 'italic 600 17px "Inter", system-ui, sans-serif';
        fill = "rgba(226, 232, 240, 0.72)";
        stroke = "rgba(4, 9, 18, 0.75)";
        strokeW = 4;
      }

      ctx.font = font;
      const tw = ctx.measureText(p.name).width;
      const th = p.kind === "city" ? 26 : 22;
      const bx0 = sx - tw / 2 - 8;
      const by0 = sy + yOff - th / 2 - 4;
      const bx1 = sx + tw / 2 + 8;
      const by1 = sy + yOff + th / 2 + 4;

      let overlaps = false;
      for (let b = 0; b < placedBoxes.length; b++) {
        const o = placedBoxes[b];
        if (bx0 < o[2] && bx1 > o[0] && by0 < o[3] && by1 > o[1]) {
          overlaps = true;
          break;
        }
      }
      if (overlaps) continue;
      placedBoxes.push([bx0, by0, bx1, by1]);

      ctx.globalAlpha = fade * (p.kind === "nature" ? 0.82 : 0.96);

      if (dotR > 0) {
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(sx, sy, dotR, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "rgba(4, 9, 18, 0.9)";
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      ctx.lineWidth = strokeW;
      ctx.strokeStyle = stroke;
      ctx.strokeText(p.name, sx, sy + yOff);
      ctx.fillStyle = fill;
      ctx.fillText(p.name, sx, sy + yOff);
    }

    ctx.restore();
  }

  // ------------------------------------------------------------------
  // Satellite Tile Manager (Bounded Priority Queue + Multi-Mirror + LRU)
  // ------------------------------------------------------------------
  const IS_MOBILE = (typeof navigator !== "undefined" && navigator.maxTouchPoints > 0 && typeof screen !== "undefined" && Math.min(screen.width || 9999, screen.height || 9999) <= 950)
    || (typeof window !== "undefined" && window.innerWidth < 900);

  // Primary mirrors serve 100% identical Esri World Imagery (no color/vintage mismatch!).
  // Fallback mirrors are ONLY activated if primary endpoints fail repeatedly.
  const PRIMARY_SAT_MIRRORS = [
    (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
    (z, x, y) => `https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
  ];
  const FALLBACK_SAT_MIRRORS = [
    (z, x, y) => `https://clarity.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
    (z, x, y) => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2021_3857/default/g/${z}/${y}/${x}.jpg`,
  ];
  const SAT_MIRRORS = [...PRIMARY_SAT_MIRRORS, ...FALLBACK_SAT_MIRRORS];
  const LBL_URL = (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/${z}/${y}/${x}`;

  const tileCache = new Map();
  const tileQueue = [];
  const MAX_TILE_CACHE = IS_MOBILE ? 360 : 750;
  let inFlightTiles = 0;
  let tileTouchSeq = 0;
  let preferredMirrorIdx = 0;
  let consecutiveTileErrs = 0;
  let tileErrNotified = false;
  let preloadActive = false;
  let lastRenderTileZ = null;

  function makeTileUrl(layer, z, x, y, mirrorIdx) {
    if (layer === "lbl") return LBL_URL(z, x, y);
    const fn = SAT_MIRRORS[mirrorIdx % SAT_MIRRORS.length];
    return fn(z, x, y);
  }

  function pruneTileCache() {
    if (tileCache.size <= MAX_TILE_CACHE) return;
    const candidates = [];
    // Never evict coarse base pyramid (z <= 10) or recently touched tiles
    const recentCutoff = tileTouchSeq - 120;
    for (const [k, e] of tileCache) {
      if (e.status === "ok" && e.z > 10 && e.lastUsed < recentCutoff) {
        candidates.push([e.lastUsed, k, e]);
      }
    }
    candidates.sort((a, b) => a[0] - b[0]);
    const toDrop = Math.min(candidates.length, tileCache.size - Math.floor(MAX_TILE_CACHE * 0.85));
    for (let i = 0; i < toDrop; i++) {
      const [, k, e] = candidates[i];
      if (e.bmp && typeof e.bmp.close === "function") {
        try { e.bmp.close(); } catch (_) {}
      }
      e.bmp = null;
      e.img = null;
      tileCache.delete(k);
    }
  }

  function settleTile(entry, st) {
    entry.status = st;
    const res = entry._resolvers;
    entry._resolvers = null;
    entry.promise = null;
    if (res) {
      for (let i = 0; i < res.length; i++) res[i](entry);
    }
  }

  function startTileLoad(entry) {
    entry.status = "loading";
    inFlightTiles++;
    const img = new Image();
    img.crossOrigin = "anonymous";
    let settled = false;
    let timer = null;

    const done = (ok) => {
      if (settled) return;
      settled = true;
      if (timer) { clearTimeout(timer); timer = null; }
      inFlightTiles = Math.max(0, inFlightTiles - 1);

      if (ok) {
        entry.img = img;
        entry.attempts = 0;
        entry.retryAfter = 0;
        // Only auto-stick to identical primary mirrors; don't mix fallback imagery from a single hiccup!
        if (entry.mirrorIdx < PRIMARY_SAT_MIRRORS.length) {
          preferredMirrorIdx = entry.mirrorIdx;
        }
        consecutiveTileErrs = 0;
        if (tileErrNotified && !state.recording) {
          tileErrNotified = false;
          if (activeTrips.length) {
            setStatus(`Peta satelit berhasil dimuat kembali (${activeTrips.length} perjalanan siap diputar).`);
          }
        }
        settleTile(entry, "ok");
        state.dirty = true;
        pruneTileCache();
        pumpTileQueue();
        return;
      }

      // Error or timeout: clean up broken image & retry cleanly
      try { img.onload = null; img.onerror = null; img.src = ""; } catch (_) {}
      entry.attempts++;
      consecutiveTileErrs++;

      // First try both identical Esri World_Imagery mirrors; only escalate to fallback mirrors on sustained outage!
      const allowFallback = consecutiveTileErrs >= 6;
      const poolSize = allowFallback ? SAT_MIRRORS.length : PRIMARY_SAT_MIRRORS.length;
      if (entry.layer === "sat" && entry.attempts < poolSize) {
        entry.mirrorIdx = (entry.mirrorIdx + 1) % poolSize;
        if (consecutiveTileErrs >= 6) preferredMirrorIdx = entry.mirrorIdx;
        entry.status = "queued";
        entry.queuedAt = Date.now();
        tileQueue.push(entry);
        pumpTileQueue();
        return;
      }

      entry.retryAfter = Date.now() + Math.min(8000, 2000 * Math.max(1, entry.attempts - poolSize + 1));
      settleTile(entry, "err");
      if (consecutiveTileErrs >= 8 && !tileErrNotified && !state.recording) {
        tileErrNotified = true;
        setStatus("Peringatan: tile peta satelit lambat/gagal dimuat. Pastikan perangkat terhubung ke internet, sistem otomatis mencoba server cadangan…");
      }
      pumpTileQueue();
    };

    img.onload = () => {
      if (!img.naturalWidth || !img.naturalHeight) {
        done(false);
        return;
      }
      if (typeof createImageBitmap === "function") {
        createImageBitmap(img)
          .then((bmp) => {
            if (settled) {
              try { bmp.close(); } catch (_) {}
              return;
            }
            entry.bmp = bmp;
            done(true);
          })
          .catch(() => done(true));
      } else {
        done(true);
      }
    };
    img.onerror = () => done(false);
    timer = setTimeout(() => done(false), 10000);
    img.src = makeTileUrl(entry.layer, entry.z, entry.x, entry.y, entry.mirrorIdx);
  }

  function pumpTileQueue() {
    const maxInflight = preloadActive ? 16 : (IS_MOBILE ? 8 : 12);
    const nowMs = Date.now();

    while (inFlightTiles < maxInflight && tileQueue.length > 0) {
      // Pick highest-priority / freshest tile; discard stale off-screen high-z tiles
      let bestIdx = -1;
      let bestScore = -Infinity;
      for (let i = tileQueue.length - 1; i >= 0; i--) {
        const e = tileQueue[i];
        if (e.status !== "queued") {
          tileQueue.splice(i, 1);
          continue;
        }
        // Drop stale unawaited high-zoom tiles that camera already flew past
        if (!e.pinned && e.z > 10 && nowMs - e.queuedAt > 2500) {
          tileQueue.splice(i, 1);
          tileCache.delete(e.key);
          settleTile(e, "err");
          continue;
        }
        const score = e.priority * 1e7 + e.lastUsed;
        if (score > bestScore) {
          bestScore = score;
          bestIdx = i;
        }
      }
      if (bestIdx < 0) break;
      const next = tileQueue.splice(bestIdx, 1)[0];
      startTileLoad(next);
    }
  }

  function getTile(layer, z, x, y, priority = 10, pinned = false) {
    const maxN = 1 << z;
    if (y < 0 || y >= maxN) return null;
    const wx = ((x % maxN) + maxN) % maxN;
    const key = `${layer}/${z}/${wx}/${y}`;
    const touch = ++tileTouchSeq;
    let entry = tileCache.get(key);

    if (entry) {
      entry.lastUsed = touch;
      if (priority > entry.priority) entry.priority = priority;
      if (pinned) entry.pinned = true;
      if (entry.status === "queued") {
        entry.queuedAt = Date.now();
        pumpTileQueue();
        return entry;
      }
      if (entry.status === "err" && (pinned || Date.now() >= entry.retryAfter)) {
        entry.status = "queued";
        entry.queuedAt = Date.now();
        const poolSize = consecutiveTileErrs >= 6 ? SAT_MIRRORS.length : PRIMARY_SAT_MIRRORS.length;
        entry.mirrorIdx = (entry.mirrorIdx + 1) % poolSize;
        if (entry.attempts >= poolSize + 2) entry.attempts = 0;
        entry.promise = new Promise((resolve) => {
          entry._resolvers = entry._resolvers || [];
          entry._resolvers.push(resolve);
        });
        tileQueue.push(entry);
        pumpTileQueue();
      }
      return entry;
    }

    entry = {
      key, layer, z, x: wx, y,
      img: null, bmp: null,
      status: "queued",
      mirrorIdx: preferredMirrorIdx,
      attempts: 0,
      retryAfter: 0,
      lastUsed: touch,
      queuedAt: Date.now(),
      priority,
      pinned,
      _resolvers: null,
      promise: null,
    };
    entry.promise = new Promise((resolve) => {
      entry._resolvers = [resolve];
    });
    tileCache.set(key, entry);
    tileQueue.push(entry);
    pumpTileQueue();
    return entry;
  }

  function waitTile(entry) {
    if (!entry || entry.status === "ok" || entry.status === "err") return Promise.resolve(entry);
    if (entry.promise) return entry.promise;
    return new Promise((resolve) => {
      entry._resolvers = entry._resolvers || [];
      entry._resolvers.push(resolve);
    });
  }

  function safeDrawTile(entry, sx, sy, sw, sh, dx, dy, dw, dh) {
    if (!entry || entry.status !== "ok") return false;
    const drawWith = (src) => {
      if (sx != null) ctx.drawImage(src, sx, sy, sw, sh, dx, dy, dw, dh);
      else ctx.drawImage(src, dx, dy, dw, dh);
    };
    if (entry.bmp) {
      try {
        drawWith(entry.bmp);
        return true;
      } catch (_) {
        entry.bmp = null;
      }
    }
    if (entry.img && entry.img.complete && entry.img.naturalWidth > 0) {
      try {
        drawWith(entry.img);
        return true;
      } catch (_) {}
    }
    // Backing image was evicted/lost by mobile GPU -> re-queue cleanly
    entry.status = "err";
    entry.retryAfter = 0;
    return false;
  }

  function tileZoomForCam(camZoom, useHysteresis = false) {
    const z = Number.isFinite(camZoom) ? camZoom : 7;
    if (useHysteresis && lastRenderTileZ != null) {
      if (Math.abs((z + 0.12) - lastRenderTileZ) < 0.62) {
        return lastRenderTileZ;
      }
    }
    const target = clamp(Math.round(z + 0.12), 2, 16);
    if (useHysteresis) lastRenderTileZ = target;
    return target;
  }

  function visibleTilesForCam(cam, layer, forcedZ = null) {
    const cWx = Number.isFinite(cam.wx) ? cam.wx : lngToWx(111.2);
    const cWy = Number.isFinite(cam.wy) ? cam.wy : latToWy(-7.35);
    const cZ = Number.isFinite(cam.zoom) ? cam.zoom : 7;
    const z = forcedZ != null ? clamp(Math.round(forcedZ), 2, 16) : tileZoomForCam(cZ);
    const scale = TILE_SIZE * Math.pow(2, cZ);
    const leftWx = cWx - HALF_W / scale;
    const rightWx = cWx + HALF_W / scale;
    const topWy = cWy - HALF_H / scale;
    const botWy = cWy + HALF_H / scale;
    const n = 1 << z;
    const x0 = Math.floor(leftWx * n);
    const x1 = Math.floor(rightWx * n);
    const y0 = Math.max(0, Math.floor(topWy * n));
    const y1 = Math.min(n - 1, Math.floor(botWy * n));
    const list = [];
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        list.push({ layer, z, x, y });
      }
    }
    return list;
  }

  async function warmBaseTilesForView(camList, maxWaitMs = 2400) {
    const entries = [];
    const seen = new Set();
    for (const item of camList) {
      for (const t of visibleTilesForCam(item.cam, "sat", item.z)) {
        const k = `${t.z}/${t.x}/${t.y}`;
        if (seen.has(k)) continue;
        seen.add(k);
        const e = getTile("sat", t.z, t.x, t.y, item.priority || 80, true);
        if (e) entries.push(e);
      }
    }
    if (!entries.length) return;
    await Promise.race([
      Promise.all(entries.map(waitTile)),
      new Promise((r) => setTimeout(r, maxWaitMs)),
    ]);
    state.dirty = true;
  }

  function drawMapLayerSeamless(zLayer, cWx, cWy, scale, requestMissing, priority) {
    const n = 1 << zLayer;
    const leftWx = cWx - HALF_W / scale;
    const rightWx = cWx + HALF_W / scale;
    const topWy = cWy - HALF_H / scale;
    const botWy = cWy + HALF_H / scale;
    const x0 = Math.floor(leftWx * n);
    const x1 = Math.floor(rightWx * n);
    const y0 = Math.max(0, Math.floor(topWy * n));
    const y1 = Math.min(n - 1, Math.floor(botWy * n));

    let drewAny = false;
    for (let tx = x0; tx <= x1; tx++) {
      // Exact shared integer pixel edges -> ZERO hairline seams and ZERO overlap shimmer!
      const xA = Math.floor(HALF_W + (tx / n - cWx) * scale);
      const xB = Math.floor(HALF_W + ((tx + 1) / n - cWx) * scale);
      const dw = xB - xA;
      if (dw <= 0) continue;
      for (let ty = y0; ty <= y1; ty++) {
        const yA = Math.floor(HALF_H + (ty / n - cWy) * scale);
        const yB = Math.floor(HALF_H + ((ty + 1) / n - cWy) * scale);
        const dh = yB - yA;
        if (dh <= 0) continue;
        const wx = ((tx % n) + n) % n;
        const entry = requestMissing
          ? getTile("sat", zLayer, tx, ty, priority, false)
          : tileCache.get(`sat/${zLayer}/${wx}/${ty}`);
        if (entry && entry.status === "ok") {
          entry.lastUsed = ++tileTouchSeq;
          if (safeDrawTile(entry, null, null, null, null, xA, yA, dw, dh)) drewAny = true;
        }
      }
    }
    return drewAny;
  }

  function drawMapBase(cam, withLabels) {
    const cWx = Number.isFinite(cam.wx) ? cam.wx : lngToWx(111.2);
    const cWy = Number.isFinite(cam.wy) ? cam.wy : latToWy(-7.35);
    const cZ = Number.isFinite(cam.zoom) ? clamp(cam.zoom, 2, 16.5) : 7;

    const z = tileZoomForCam(cZ, true);
    const scale = TILE_SIZE * Math.pow(2, cZ);
    const n = 1 << z;

    const leftWx = cWx - HALF_W / scale;
    const rightWx = cWx + HALF_W / scale;
    const topWy = cWy - HALF_H / scale;
    const botWy = cWy + HALF_H / scale;

    const x0 = Math.floor(leftWx * n);
    const x1 = Math.floor(rightWx * n);
    const y0 = Math.max(0, Math.floor(topWy * n));
    const y1 = Math.min(n - 1, Math.floor(botWy * n));

    // Fast pre-check: if ALL target zoom tiles are already loaded, skip background pyramid overdraw for max 60fps!
    let missingCount = 0;
    for (let tx = x0; tx <= x1; tx++) {
      const wx = ((tx % n) + n) % n;
      for (let ty = y0; ty <= y1; ty++) {
        const e = tileCache.get(`sat/${z}/${wx}/${ty}`);
        if (!e || e.status !== "ok") missingCount++;
      }
    }

    if (missingCount > 0) {
      // Fill crisp dark ocean/base backdrop only when fallback is needed
      ctx.fillStyle = "#060b14";
      ctx.fillRect(0, 0, W, H);

      // PASS 1: Seamless background pyramid (whole unbroken parent tiles — zero 4px sub-tile crop glitches!)
      // Always keep coarse zBase (<= 8) + immediate parent (z - 1) warm so fallback is smooth & sharp!
      const zBase = clamp(Math.min(z - 2, 8), 2, 8);
      for (let pz = 2; pz < z; pz++) {
        if (pz === zBase) {
          drawMapLayerSeamless(zBase, cWx, cWy, scale, true, 95);
        } else if (pz === z - 1 && z >= 9) {
          drawMapLayerSeamless(pz, cWx, cWy, scale, true, 65);
        } else {
          drawMapLayerSeamless(pz, cWx, cWy, scale, false, 0);
        }
      }
    }

    // PASS 2: Crisp target zoom `z` tiles with exact bit-identical shared integer pixel edges!
    for (let tx = x0; tx <= x1; tx++) {
      const xA = Math.floor(HALF_W + (tx / n - cWx) * scale);
      const xB = Math.floor(HALF_W + ((tx + 1) / n - cWx) * scale);
      const dw = xB - xA;
      if (dw <= 0) continue;

      for (let ty = y0; ty <= y1; ty++) {
        const yA = Math.floor(HALF_H + (ty / n - cWy) * scale);
        const yB = Math.floor(HALF_H + ((ty + 1) / n - cWy) * scale);
        const dh = yB - yA;
        if (dh <= 0) continue;

        const entry = getTile("sat", z, tx, ty, 35, false);
        let drewSat = false;
        if (entry && entry.status === "ok") {
          drewSat = safeDrawTile(entry, null, null, null, null, xA, yA, dw, dh);
        }

        // PASS 3: If zooming out and target `z` isn't ready yet, reuse already-cached `z + 1` children!
        if (!drewSat && z < 16) {
          const cz = z + 1;
          const cn = 1 << cz;
          for (let ox = 0; ox < 2; ox++) {
            const cx = tx * 2 + ox;
            const cwx = ((cx % cn) + cn) % cn;
            const cxA = Math.floor(HALF_W + (cx / cn - cWx) * scale);
            const cxB = Math.floor(HALF_W + ((cx + 1) / cn - cWx) * scale);
            const cdw = cxB - cxA;
            if (cdw <= 0) continue;
            for (let oy = 0; oy < 2; oy++) {
              const cy = ty * 2 + oy;
              if (cy < 0 || cy >= cn) continue;
              const cEntry = tileCache.get(`sat/${cz}/${cwx}/${cy}`);
              if (cEntry && cEntry.status === "ok") {
                const cyA = Math.floor(HALF_H + (cy / cn - cWy) * scale);
                const cyB = Math.floor(HALF_H + ((cy + 1) / cn - cWy) * scale);
                const cdh = cyB - cyA;
                if (cdh > 0) {
                  cEntry.lastUsed = ++tileTouchSeq;
                  safeDrawTile(cEntry, null, null, null, null, cxA, cyA, cdw, cdh);
                }
              }
            }
          }
        }

        if (withLabels) {
          const lEntry = getTile("lbl", z, tx, ty, 20, false);
          if (lEntry && lEntry.status === "ok") {
            ctx.globalAlpha = 0.88;
            safeDrawTile(lEntry, null, null, null, null, xA, yA, dw, dh);
            ctx.globalAlpha = 1;
          }
        }
      }
    }
  }

  async function preloadTilesForClip() {
    const keys = new Map();
    const D = state.duration;

    // Sample along the exact precomputed camera path (target z + z-1 parent + coarse z-2 base)
    const samples = Math.max(40, Math.ceil(D * 4));
    for (let i = 0; i <= samples; i++) {
      const cam = sampleCameraLUT((D * i) / samples);
      const zMain = tileZoomForCam(cam.zoom, false);
      for (const t of visibleTilesForCam(cam, "sat", zMain)) {
        keys.set(`${t.layer}/${t.z}/${t.x}/${t.y}`, t);
      }
      if (zMain > 8) {
        for (const t of visibleTilesForCam(cam, "sat", zMain - 1)) {
          keys.set(`${t.layer}/${t.z}/${t.x}/${t.y}`, t);
        }
      }
      if (zMain > 6) {
        const zParent = Math.max(4, Math.min(8, zMain - 2));
        for (const t of visibleTilesForCam(cam, "sat", zParent)) {
          keys.set(`${t.layer}/${t.z}/${t.x}/${t.y}`, t);
        }
      }
    }

    const queue = Array.from(keys.values());
    let done = 0;
    const total = queue.length;
    setStatus(`Memuat peta satelit ke GPU: 0 / ${total} tile…`);

    preloadActive = true;
    const CONCURRENCY = IS_MOBILE ? 10 : 16;
    let idx = 0;
    async function worker() {
      while (idx < queue.length) {
        const item = queue[idx++];
        const e = getTile(item.layer, item.z, item.x, item.y, 100, true);
        await waitTile(e);
        done++;
        if (done % 6 === 0 || done === total) {
          setStatus(`Memuat peta satelit ke GPU: ${done} / ${total} tile…`);
        }
      }
    }
    try {
      await Promise.all(Array.from({ length: CONCURRENCY }, worker));
    } finally {
      preloadActive = false;
    }
    state.dirty = true;
  }

  // ------------------------------------------------------------------
  // Dataset Preparation & Zero-GC Typed-Array Geometry
  // ------------------------------------------------------------------
  let rawDataset = window.TIMELINE_DATA || { trips: [], hubs: [], bounds: {} };
  let activeTrips = [];
  let tripStartTimes = new Float64Array(0);
  let tripEndTimes = new Float64Array(0);
  let views = { overall: { wx: 0.8135, wy: 0.521, zoom: 11 }, corridor: { wx: 0.8135, wy: 0.521, zoom: 12 } };
  let totalDistM = 0;
  let totalActiveDays = 0;
  let totalActiveMonths = 0;
  let timelineSpanDays = 0;
  let isYearSpan = false;
  let monthMarkers = [];
  let introDur = 0.6;
  let finaleDur = 1.2;

  function isMonthlyHud() {
    if (state.hudDateMode === "monthly") return true;
    if (state.hudDateMode === "daily") return false;
    return isYearSpan;
  }

  // Precomputed 60Hz camera Look-Up Table (O(1) per frame!)
  let camLutWx = new Float64Array(0);
  let camLutWy = new Float64Array(0);
  let camLutZ = new Float64Array(0);
  let camLutLen = 0;

  // Offscreen world-space trail cache: bakes completed trips ONCE so 60fps render does 1 GPU blit!
  const trailCanvas = document.createElement("canvas");
  const trailCtx = trailCanvas.getContext("2d");
  const trailBox = { minWx: 0, maxWx: 1, minWy: 0, maxWy: 1, scale: 1, w: 64, h: 64 };
  let bakedCount = 0;

  // Lightweight full-route overview cache for the zoomed-out opening video thumbnail (t = 0 .. introDur)
  const previewTrailCanvas = document.createElement("canvas");
  const previewTrailCtx = previewTrailCanvas.getContext("2d");
  const previewBox = { scale: 1, w: 64, h: 64 };

  function drawTripOntoCtx(targetCtx, tr, boxScale, minWx, minWy) {
    const ratio = clamp(boxScale / (TILE_SIZE * Math.pow(2, 12.6)), 0.72, 1.45);
    const offScale = tripOffScale(tr, ratio);
    const wxArr = tr.wxArr, wyArr = tr.wyArr, oxArr = tr.oxArr, oyArr = tr.oyArr;
    const n = tr.count;
    if (n < 2) return;

    targetCtx.beginPath();
    targetCtx.moveTo((wxArr[0] - minWx) * boxScale + oxArr[0] * offScale, (wyArr[0] - minWy) * boxScale + oyArr[0] * offScale);
    for (let k = 1; k < n; k++) {
      targetCtx.lineTo((wxArr[k] - minWx) * boxScale + oxArr[k] * offScale, (wyArr[k] - minWy) * boxScale + oyArr[k] * offScale);
    }

    // Soft colored neon outer glow
    targetCtx.strokeStyle = tr.color;
    targetCtx.globalAlpha = 0.22;
    targetCtx.lineWidth = 8.4 * ratio;
    targetCtx.stroke();

    // Crisp vivid neon trail core
    targetCtx.globalAlpha = 0.84;
    targetCtx.lineWidth = 3.1 * ratio;
    targetCtx.stroke();
    targetCtx.globalAlpha = 1;
  }

  function initTrailCache() {
    bakedCount = 0;
    if (!activeTrips.length) return;
    let minWx = Infinity, maxWx = -Infinity, minWy = Infinity, maxWy = -Infinity;
    for (const tr of activeTrips) {
      if (Number.isFinite(tr.minWx) && tr.minWx < minWx) minWx = tr.minWx;
      if (Number.isFinite(tr.maxWx) && tr.maxWx > maxWx) maxWx = tr.maxWx;
      if (Number.isFinite(tr.minWy) && tr.minWy < minWy) minWy = tr.minWy;
      if (Number.isFinite(tr.maxWy) && tr.maxWy > maxWy) maxWy = tr.maxWy;
    }
    if (!Number.isFinite(minWx) || !Number.isFinite(maxWx) || !Number.isFinite(minWy) || !Number.isFinite(maxWy)) return;
    const rawW = Math.max(0.0002, maxWx - minWx);
    const rawH = Math.max(0.0002, maxWy - minWy);
    const pad = Math.max(rawW, rawH) * 0.08 + 0.00012;
    trailBox.minWx = minWx - pad;
    trailBox.maxWx = maxWx + pad;
    trailBox.minWy = minWy - pad;
    trailBox.maxWy = maxWy + pad;

    const spanW = Math.max(1e-6, trailBox.maxWx - trailBox.minWx);
    const spanH = Math.max(1e-6, trailBox.maxWy - trailBox.minWy);
    const MAX_DIM = IS_MOBILE ? 2048 : 3072;
    trailBox.scale = Math.min(MAX_DIM / spanW, MAX_DIM / spanH, TILE_SIZE * Math.pow(2, 13.8));
    trailBox.w = clamp(Math.ceil(spanW * trailBox.scale), 64, MAX_DIM);
    trailBox.h = clamp(Math.ceil(spanH * trailBox.scale), 64, MAX_DIM);
    trailCanvas.width = trailBox.w;
    trailCanvas.height = trailBox.h;
    trailCtx.clearRect(0, 0, trailBox.w, trailBox.h);
    trailCtx.lineCap = "round";
    trailCtx.lineJoin = "round";

    // Pre-bake all routes once for crisp zoomed-out opening thumbnail (Frame 0)!
    const MAX_PREV = IS_MOBILE ? 1280 : 1920;
    previewBox.scale = Math.min(MAX_PREV / spanW, MAX_PREV / spanH, TILE_SIZE * Math.pow(2, 13.0));
    previewBox.w = clamp(Math.ceil(spanW * previewBox.scale), 64, MAX_PREV);
    previewBox.h = clamp(Math.ceil(spanH * previewBox.scale), 64, MAX_PREV);
    previewTrailCanvas.width = previewBox.w;
    previewTrailCanvas.height = previewBox.h;
    previewTrailCtx.clearRect(0, 0, previewBox.w, previewBox.h);
    previewTrailCtx.lineCap = "round";
    previewTrailCtx.lineJoin = "round";
    for (let i = 0; i < activeTrips.length; i++) {
      drawTripOntoCtx(previewTrailCtx, activeTrips[i], previewBox.scale, trailBox.minWx, trailBox.minWy);
    }
  }

  function tripOffScale(tr, ratio = 1) {
    return (tr.fixedLanePx ? tr.fixedLanePx : state.spread * 2.4 * tr.slot) * ratio;
  }

  function bakeTripToCache(tr) {
    drawTripOntoCtx(trailCtx, tr, trailBox.scale, trailBox.minWx, trailBox.minWy);
  }

  function syncTrailCache(doneLimit) {
    if (doneLimit < bakedCount) {
      trailCtx.clearRect(0, 0, trailBox.w, trailBox.h);
      bakedCount = 0;
    }
    while (bakedCount < doneLimit) {
      bakeTripToCache(activeTrips[bakedCount++]);
    }
  }

  function fitBoxToView(minWx, maxWx, minWy, maxWy, padX = 180, padY = 180, maxZoom = 14.5, minZoom = 2.0) {
    if (!Number.isFinite(minWx) || !Number.isFinite(maxWx) || !Number.isFinite(minWy) || !Number.isFinite(maxWy)) {
      return { wx: lngToWx(111.2), wy: latToWy(-7.35), zoom: W < H ? 6.2 : 6.9 };
    }
    const spanX = Math.max(0.0002, maxWx - minWx);
    const spanY = Math.max(0.0002, maxWy - minWy);
    const availW = Math.max(120, W - padX * 2);
    const availH = Math.max(120, H - padY * 2);
    const zx = Math.log2(availW / (spanX * TILE_SIZE));
    const zy = Math.log2(availH / (spanY * TILE_SIZE));
    const zoom = clamp(Math.min(zx, zy), minZoom, maxZoom);
    return { wx: (minWx + maxWx) / 2, wy: (minWy + maxWy) / 2, zoom };
  }

  function catmullRomSubdivide(pts, steps = 4) {
    if (pts.length < 2) return pts;
    if (pts.length === 2) {
      const [a, b] = pts;
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const out = [];
      const N = 16;
      for (let i = 0; i <= N; i++) {
        const u = i / N;
        out.push([a[0] + dx * u, a[1] + dy * u]);
      }
      return out;
    }
    const out = [];
    const tension = 0.45;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[Math.max(0, i - 1)];
      const p1 = pts[i];
      const p2 = pts[i + 1];
      const p3 = pts[Math.min(pts.length - 1, i + 2)];
      for (let s = 0; s < steps; s++) {
        const t = s / steps;
        const t2 = t * t, t3 = t2 * t;
        const m1x = (p2[0] - p0[0]) * tension;
        const m1y = (p2[1] - p0[1]) * tension;
        const m2x = (p3[0] - p1[0]) * tension;
        const m2y = (p3[1] - p1[1]) * tension;
        const h00 = 2 * t3 - 3 * t2 + 1;
        const h10 = t3 - 2 * t2 + t;
        const h01 = -2 * t3 + 3 * t2;
        const h11 = t3 - t2;
        out.push([
          h00 * p1[0] + h10 * m1x + h01 * p2[0] + h11 * m2x,
          h00 * p1[1] + h10 * m1y + h01 * p2[1] + h11 * m2y,
        ]);
      }
    }
    out.push(pts[pts.length - 1]);
    return out;
  }

  function gaussianSmooth1D(arr, sigmaFrames) {
    const n = arr.length;
    const out = new Float64Array(n);
    if (sigmaFrames <= 0.5 || n < 3) { out.set(arr); return out; }
    const rad = Math.max(1, Math.ceil(sigmaFrames * 2.6));
    const kernel = new Float64Array(rad * 2 + 1);
    let kSum = 0;
    for (let i = -rad; i <= rad; i++) {
      const w = Math.exp(-0.5 * (i / sigmaFrames) ** 2);
      kernel[i + rad] = w;
      kSum += w;
    }
    for (let i = 0; i < kernel.length; i++) kernel[i] /= kSum;

    for (let i = 0; i < n; i++) {
      let acc = 0;
      for (let j = -rad; j <= rad; j++) {
        const idx = i + j < 0 ? 0 : i + j >= n ? n - 1 : i + j;
        acc += arr[idx] * kernel[j + rad];
      }
      out[i] = acc;
    }
    return out;
  }

  function buildTimeline() {
    const period = state.period;
    const filtered = rawDataset.trips.filter((t) => {
      if (period === "all") return true;
      return (t.start || "").startsWith(period);
    });
    const list = filtered.length ? filtered : rawDataset.trips;

    const prepared = list
      .map((src, idx) => {
        const cleanPts = (src.pts || []).filter((p) =>
          Array.isArray(p) && p.length >= 2 &&
          Number.isFinite(p[0]) && Number.isFinite(p[1]) &&
          Math.abs(p[0]) <= 85.05 && Math.abs(p[1]) <= 180 &&
          !(p[0] === 0 && p[1] === 0)
        );
        if (cleanPts.length < 2) return null;
        const rawW = cleanPts.map(([lat, lng]) => [lngToWx(lng), latToWy(lat)]);
        // High-density road-snapped tracks (>=80 pts) already follow exact road curves -> keep exact vertices!
        const wPts = rawW.length >= 80 ? rawW : catmullRomSubdivide(rawW, rawW.length >= 35 ? 2 : 4);
        const count = wPts.length;
        const wxArr = new Float64Array(count);
        const wyArr = new Float64Array(count);
        const uArr = new Float32Array(count);
        const oxArr = new Float32Array(count);
        const oyArr = new Float32Array(count);

        let minWx = Infinity, maxWx = -Infinity, minWy = Infinity, maxWy = -Infinity;
        const cumLen = new Float64Array(count);
        for (let i = 0; i < count; i++) {
          const wx = wPts[i][0], wy = wPts[i][1];
          wxArr[i] = wx; wyArr[i] = wy;
          if (wx < minWx) minWx = wx;
          if (wx > maxWx) maxWx = wx;
          if (wy < minWy) minWy = wy;
          if (wy > maxWy) maxWy = wy;
          if (i > 0) cumLen[i] = cumLen[i - 1] + Math.hypot(wx - wxArr[i - 1], wy - wyArr[i - 1]);
        }
        const totalWLen = cumLen[count - 1] || 1e-9;

        const dx = wxArr[count - 1] - wxArr[0];
        const dy = wyArr[count - 1] - wyArr[0];
        const d = Math.hypot(dx, dy) || 1;
        const nx = -dy / d, ny = dx / d;
        const isMalangDualLane = !!src.dualLane;
        // Keep custom / long unique trips dead-center on the road; dualLane trips get local parallel road lanes!
        const slot = (src.custom || src.dualLane || src.dist > 32000) ? 0 : (idx % 13) - 6;
        const fixedLanePx = isMalangDualLane ? 3.2 : 0;

        if (isMalangDualLane) {
          // Compute local per-vertex road left-normal (-ty, tx) so outbound & return run parallel side-by-side ON the road!
          const rawNx = new Float32Array(count);
          const rawNy = new Float32Array(count);
          for (let i = 0; i < count; i++) {
            const i0 = Math.max(0, i - 1);
            const i1 = Math.min(count - 1, i + 1);
            const tx = wxArr[i1] - wxArr[i0];
            const ty = wyArr[i1] - wyArr[i0];
            const tl = Math.hypot(tx, ty) || 1;
            rawNx[i] = -ty / tl;
            rawNy[i] = tx / tl;
          }
          for (let i = 0; i < count; i++) {
            const u = cumLen[i] / totalWLen;
            uArr[i] = u;
            // Smooth local normal across immediate neighbors to prevent kinks at tight corners
            let snx = rawNx[i], sny = rawNy[i];
            if (i > 0) { snx += rawNx[i - 1] * 0.5; sny += rawNy[i - 1] * 0.5; }
            if (i + 1 < count) { snx += rawNx[i + 1] * 0.5; sny += rawNy[i + 1] * 0.5; }
            const sl = Math.hypot(snx, sny) || 1;
            const taper = Math.min(1, u / 0.02, (1 - u) / 0.02);
            oxArr[i] = (snx / sl) * taper;
            oyArr[i] = (sny / sl) * taper;
          }
        } else {
          for (let i = 0; i < count; i++) {
            const u = cumLen[i] / totalWLen;
            uArr[i] = u;
            const taper = Math.sin(u * Math.PI);
            oxArr[i] = nx * taper;
            oyArr[i] = ny * taper;
          }
        }

        const color = src.color || tripColor(idx);

        return {
          ...src,
          pts: cleanPts,
          seq: idx + 1,
          color,
          count,
          wxArr, wyArr, uArr, oxArr, oyArr,
          minWx, maxWx, minWy, maxWy,
          nx, ny, slot, fixedLanePx,
          dayKey: (src.start || "").slice(0, 10),
        };
      })
      .filter(Boolean);
    prepared.forEach((tr, i) => { tr.seq = i + 1; });

    const allWx = [], allWy = [];
    for (const tr of prepared) {
      for (let i = 0; i < tr.count; i++) { allWx.push(tr.wxArr[i]); allWy.push(tr.wyArr[i]); }
    }
    allWx.sort((a, b) => a - b);
    allWy.sort((a, b) => a - b);

    if (allWx.length) {
      views.overall = fitBoxToView(allWx[0], allWx[allWx.length - 1], allWy[0], allWy[allWy.length - 1], Math.round(W * 0.085), Math.round(H * 0.095), 13.6, 2.5);
      const pLo = Math.floor(allWx.length * 0.03);
      const pHi = Math.max(pLo, allWx.length - 1 - pLo);
      views.corridor = fitBoxToView(allWx[pLo], allWx[pHi], allWy[pLo], allWy[pHi], Math.round(W * 0.11), Math.round(H * 0.14), 13.0, 3.0);
    } else {
      // Clean empty default satellite view over Java / Indonesia
      views.overall = { wx: lngToWx(111.2), wy: latToWy(-7.35), zoom: W < H ? 6.2 : 6.9 };
      views.corridor = { ...views.overall };
    }

    const D = state.duration;
    if (state.cameraMode === "follow") {
      // Zoom-out opening thumbnail hold (~0.45s) + smooth Google-Earth dive-in to Trip #1!
      introDur = clamp(D * 0.045, 1.9, 2.5);
      finaleDur = clamp(D * 0.11, 3.8, 6.2); // smooth zoom-out + hold showing all routes!
    } else {
      introDur = clamp(D * 0.04, 1.6, 2.2);
      finaleDur = Math.min(4.8, D * 0.12);
    }
    const activeSpan = Math.max(3, D - introDur - finaleDur);

    const avgDist = prepared.reduce((a, tr) => a + Math.max(300, tr.dist), 0) / Math.max(1, prepared.length);
    const weights = prepared.map((tr) => 0.42 + 0.58 * Math.sqrt(Math.max(300, tr.dist) / avgDist));
    const sumW = weights.reduce((a, b) => a + b, 0) || 1;

    tripStartTimes = new Float64Array(prepared.length);
    tripEndTimes = new Float64Array(prepared.length);

    let cursorT = introDur;
    let accDist = 0;
    const seenDays = new Set();
    const seenMonths = new Set();
    monthMarkers = [];
    let lastMonthKey = "";
    prepared.forEach((tr, i) => {
      const span = (weights[i] / sumW) * activeSpan;
      tr.t0 = cursorT;
      tr.t1 = cursorT + span;
      tripStartTimes[i] = tr.t0;
      tripEndTimes[i] = tr.t1;
      tr.cumDistBefore = accDist;
      accDist += tr.dist;
      tr.cumDistAfter = accDist;
      seenDays.add(tr.dayKey);
      tr.daysSoFar = seenDays.size;
      const mKey = (tr.start || "").slice(0, 7) || (Number.isFinite(tr.startMs) ? new Date(tr.startMs).toISOString().slice(0, 7) : "");
      if (mKey) {
        seenMonths.add(mKey);
        if (mKey !== lastMonthKey) {
          const dObj = new Date(tr.startMs);
          monthMarkers.push({
            key: mKey,
            label: BULAN[dObj.getMonth()] || mKey.slice(5, 7),
            t0: tr.t0,
          });
          lastMonthKey = mKey;
        }
      }
      tr.monthKey = mKey;
      tr.monthsSoFar = seenMonths.size;
      tr.tripView = fitBoxToView(tr.minWx, tr.maxWx, tr.minWy, tr.maxWy, 260, 210, 13.6, 6.0);
      tr.isFar = tr.minWy < views.corridor.wy - 0.00055 || tr.maxWy > views.corridor.wy + 0.00055 ||
                 tr.minWx < views.corridor.wx - 0.00085 || tr.maxWx > views.corridor.wx + 0.00085 ||
                 tr.dist > 32000;
      cursorT += span;
    });

    activeTrips = prepared;
    totalDistM = accDist;
    totalActiveDays = seenDays.size;
    totalActiveMonths = seenMonths.size;
    timelineSpanDays = activeTrips.length >= 2
      ? Math.max(0, (activeTrips[activeTrips.length - 1].endMs - activeTrips[0].startMs) / 86400000)
      : 0;
    // Otomatis deteksi linimasa setahun / panjang (>= 270 hari atau >= 10 bulan unik)
    isYearSpan = timelineSpanDays >= 270 || totalActiveMonths >= 10;

    const emptyEl = $("emptyOverlay");
    if (emptyEl) emptyEl.classList.toggle("hidden", activeTrips.length > 0);

    if (activeTrips.length) {
      const firstDay = fmtShortDate(activeTrips[0].startMs);
      const lastDay = fmtShortDate(activeTrips[activeTrips.length - 1].endMs);
      const metaTxt = `${activeTrips.length} perjalanan • ${fmtKm(totalDistM)} km • ${firstDay} – ${lastDay}`;
      $("datasetMeta").textContent = metaTxt;
      if ($("datasetMetaMobile")) $("datasetMetaMobile").textContent = metaTxt;
    } else {
      $("datasetMeta").textContent = "Belum ada linimasa dimuat";
      if ($("datasetMetaMobile")) $("datasetMetaMobile").textContent = "Belum ada linimasa dimuat";
      $("liveDot").style.background = "#475569";
      $("liveDot").style.boxShadow = "none";
      $("liveInfo").textContent = "Belum ada data — pilih file linimasa (.json) untuk mulai.";
      $("fpsBadge").textContent = "-- FPS";
    }
    $("scrubber").max = String(D);

    initTrailCache();
    buildCameraLUT();
    lastRenderTileZ = null;
    state.dirty = true;
  }

  // O(log N) binary search for active trip at time t
  function findActiveTrip(t) {
    const n = activeTrips.length;
    if (!n) return { idx: -1, frac: 0, finished: false };
    if (t < tripStartTimes[0]) return { idx: -1, frac: 0, finished: false };
    if (t >= tripEndTimes[n - 1]) return { idx: n - 1, frac: 1, finished: true };

    let lo = 0, hi = n - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (t < tripStartTimes[mid]) hi = mid - 1;
      else if (t > tripEndTimes[mid]) lo = mid + 1;
      else {
        const tr = activeTrips[mid];
        return { idx: mid, frac: clamp((t - tr.t0) / Math.max(1e-5, tr.t1 - tr.t0), 0, 1), finished: false };
      }
    }
    const idx = clamp(hi, 0, n - 1);
    return { idx, frac: 1, finished: false };
  }

  function sampleTripPoint(tr, frac) {
    const f = clamp(frac, 0, 1);
    const uArr = tr.uArr;
    let lo = 0, hi = tr.count - 1;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (uArr[mid] <= f) lo = mid; else hi = mid;
    }
    const span = Math.max(1e-9, uArr[hi] - uArr[lo]);
    const local = clamp((f - uArr[lo]) / span, 0, 1);
    return {
      wx: lerp(tr.wxArr[lo], tr.wxArr[hi], local),
      wy: lerp(tr.wyArr[lo], tr.wyArr[hi], local),
      idx: lo,
      local,
    };
  }

  function headWorldPosAt(t) {
    const a = findActiveTrip(t);
    if (!activeTrips.length) return { wx: views.overall.wx, wy: views.overall.wy };
    if (a.idx < 0) return { wx: activeTrips[0].wxArr[0], wy: activeTrips[0].wyArr[0] };
    const tr = activeTrips[a.idx];
    if (a.finished) return { wx: tr.wxArr[tr.count - 1], wy: tr.wyArr[tr.count - 1] };
    const p = sampleTripPoint(tr, a.frac);
    return { wx: p.wx, wy: p.wy };
  }

  // ------------------------------------------------------------------
  // Precomputed 60Hz Smooth Follow & Cinematic Camera LUT (O(1) lookup!)
  // ------------------------------------------------------------------
  function buildCameraLUT() {
    const D = state.duration;
    const N = Math.max(2, Math.ceil(D * LUT_FPS) + 1);
    const rawWx = new Float64Array(N);
    const rawWy = new Float64Array(N);
    const rawZ = new Float64Array(N);
    const headWx = new Float64Array(N);
    const headWy = new Float64Array(N);
    const mode = state.cameraMode;
    const zOff = state.zoomOffset;

    if (!activeTrips.length) {
      for (let i = 0; i < N; i++) {
        rawWx[i] = views.overall.wx;
        rawWy[i] = views.overall.wy;
        rawZ[i] = clamp(views.overall.zoom, 2.5, 16);
      }
      camLutWx = rawWx; camLutWy = rawWy; camLutZ = rawZ; camLutLen = N;
      return;
    }

    // First sample exact moving beacon positions at every 60Hz tick
    for (let i = 0; i < N; i++) {
      const t = (i / (N - 1)) * D;
      const p = headWorldPosAt(t);
      headWx[i] = p.wx;
      headWy[i] = p.wy;
    }

    if (mode === "overview") {
      for (let i = 0; i < N; i++) {
        const u = i / (N - 1);
        rawWx[i] = views.overall.wx;
        rawWy[i] = views.overall.wy;
        rawZ[i] = clamp(views.overall.zoom + u * 0.14 + zOff, 2.5, 16);
      }
      camLutWx = rawWx; camLutWy = rawWy; camLutZ = rawZ; camLutLen = N;
      return;
    }

    if (mode === "corridor") {
      const introIdx = clamp(Math.floor((introDur / Math.max(1e-5, D)) * (N - 1)), 1, N - 1);
      const holdIdx = Math.min(introIdx - 1, Math.round(0.45 * LUT_FPS));
      const ovZ = clamp(views.overall.zoom, 2.5, 15.5);
      const corZ = clamp(views.corridor.zoom + zOff, 3.0, 16);
      for (let i = 0; i < N; i++) {
        if (i <= holdIdx) {
          rawWx[i] = views.overall.wx;
          rawWy[i] = views.overall.wy;
          rawZ[i] = ovZ;
        } else if (i < introIdx) {
          const u = (i - holdIdx) / Math.max(1, introIdx - holdIdx);
          const p = u * u * u * (u * (u * 6 - 15) + 10);
          rawWx[i] = lerp(views.overall.wx, views.corridor.wx, p);
          rawWy[i] = lerp(views.overall.wy, views.corridor.wy, p);
          rawZ[i] = lerp(ovZ, corZ, p);
        } else {
          const u = (i - introIdx) / Math.max(1, N - 1 - introIdx);
          rawWx[i] = views.corridor.wx;
          rawWy[i] = views.corridor.wy;
          rawZ[i] = clamp(corZ + u * 0.12, 3.0, 16);
        }
      }
      camLutWx = rawWx; camLutWy = rawWy; camLutZ = rawZ; camLutLen = N;
      return;
    }

    if (mode === "follow") {
      // Opening zoom-out thumbnail (all routes) -> smooth dive-in -> follow travel point -> finale zoom-out!
      const lookAheadFrames = Math.round(0.08 * LUT_FPS);
      const winFrames = Math.round(0.65 * LUT_FPS);
      const finaleStartT = Math.max(introDur + 0.5, D - finaleDur);
      const finaleIdx = clamp(Math.floor((finaleStartT / Math.max(1e-5, D)) * (N - 1)), 2, N - 1);
      const introIdx = clamp(Math.floor((introDur / Math.max(1e-5, D)) * (N - 1)), 1, finaleIdx - 1);
      const holdIdx = Math.min(introIdx - 1, Math.round(0.45 * LUT_FPS));
      const minFollowZ = clamp(views.overall.zoom - 0.25, 4.5, 12.2);

      for (let i = 0; i < N; i++) {
        const clampedI = clamp(i, introIdx, finaleIdx);
        const la = Math.min(finaleIdx, clampedI + lookAheadFrames);
        rawWx[i] = headWx[la];
        rawWy[i] = headWy[la];

        // Measure local travel span around tick i to choose ideal drone zoom
        const j0 = Math.max(introIdx, clampedI - winFrames);
        const j1 = Math.min(finaleIdx, clampedI + winFrames);
        let mnX = headWx[clampedI], mxX = mnX;
        let mnY = headWy[clampedI], mxY = mnY;
        for (let j = j0; j <= j1; j += 3) {
          if (headWx[j] < mnX) mnX = headWx[j];
          if (headWx[j] > mxX) mxX = headWx[j];
          if (headWy[j] < mnY) mnY = headWy[j];
          if (headWy[j] > mxY) mxY = headWy[j];
        }
        const spanX = Math.max(0.00014, mxX - mnX);
        const spanY = Math.max(0.00014, mxY - mnY);
        const zx = Math.log2((W * 0.60) / (spanX * TILE_SIZE));
        const zy = Math.log2((H * 0.60) / (spanY * TILE_SIZE));
        const idealZ = clamp(Math.min(zx, zy), minFollowZ, 14.3);
        rawZ[i] = clamp(idealZ + zOff, 3.5, 15.8);
      }

      // Double-pass Gaussian smoothing for the active follow portion
      let smWx = gaussianSmooth1D(gaussianSmooth1D(rawWx, 0.28 * LUT_FPS), 0.20 * LUT_FPS);
      let smWy = gaussianSmooth1D(gaussianSmooth1D(rawWy, 0.28 * LUT_FPS), 0.20 * LUT_FPS);
      const smZ = gaussianSmooth1D(gaussianSmooth1D(rawZ, 0.80 * LUT_FPS), 0.50 * LUT_FPS);

      // Safe-zone clamp ONLY during active travel [introIdx .. finaleIdx]
      for (let i = introIdx; i < finaleIdx; i++) {
        const scale = TILE_SIZE * Math.pow(2, smZ[i]);
        const maxDx = (W * 0.25) / scale;
        const maxDy = (H * 0.25) / scale;
        const dx = headWx[i] - smWx[i];
        const dy = headWy[i] - smWy[i];
        if (dx > maxDx) smWx[i] = headWx[i] - maxDx;
        else if (dx < -maxDx) smWx[i] = headWx[i] + maxDx;
        if (dy > maxDy) smWy[i] = headWy[i] - maxDy;
        else if (dy < -maxDy) smWy[i] = headWy[i] + maxDy;
      }
      smWx = gaussianSmooth1D(smWx, 0.10 * LUT_FPS);
      smWy = gaussianSmooth1D(smWy, 0.10 * LUT_FPS);

      // Opening Zoom-Out Thumbnail (0 .. holdIdx) + Smooth Google-Earth Dive-In (holdIdx .. introIdx)
      const ovWx = views.overall.wx;
      const ovWy = views.overall.wy;
      const ovZ = clamp(views.overall.zoom, 2.5, 15.5);
      const landWx = smWx[introIdx];
      const landWy = smWy[introIdx];
      const landZ = smZ[introIdx];
      const diveSpan = Math.max(1, introIdx - holdIdx);

      for (let i = 0; i <= introIdx; i++) {
        if (i <= holdIdx) {
          smWx[i] = ovWx;
          smWy[i] = ovWy;
          smZ[i] = ovZ;
        } else {
          const u = (i - holdIdx) / diveSpan;
          const p = u * u * u * (u * (u * 6 - 15) + 10);
          const z = lerp(ovZ, landZ, p);
          // Zoom-proportional pan (Google Earth dive-in: pan mostly while high, settle gently as zooming in!)
          let panP = p;
          if (landZ > ovZ + 0.08) {
            const denom = 1 - Math.pow(2, ovZ - landZ);
            panP = clamp((1 - Math.pow(2, ovZ - z)) / denom, 0, 1);
          }
          smWx[i] = lerp(ovWx, landWx, panP);
          smWy[i] = lerp(ovWy, landWy, panP);
          smZ[i] = z;
        }
      }

      // Grand Finale: smooth cinematic drone zoom-out to show ALL routes!
      const startWx = smWx[finaleIdx];
      const startWy = smWy[finaleIdx];
      const startZ = smZ[finaleIdx];
      const targetWx = ovWx;
      const targetWy = ovWy;
      const targetZ = ovZ; // full bounding box so every single route fits cleanly
      const zoomOutSpan = Math.max(1, Math.round((N - 1 - finaleIdx) * 0.62));
      const holdSpan = Math.max(1, N - 1 - finaleIdx - zoomOutSpan);

      for (let i = finaleIdx; i < N; i++) {
        const k = i - finaleIdx;
        if (k <= zoomOutSpan) {
          const u = k / zoomOutSpan;
          // Smooth quintic S-curve (zero velocity & zero acceleration at start and end!)
          const p = u * u * u * (u * (u * 6 - 15) + 10);
          const z = lerp(startZ, targetZ, p);
          // Zoom-proportional pan (Google Earth style: pan accelerates naturally as altitude rises)
          let panP = p;
          if (startZ > targetZ + 0.08) {
            const denom = Math.pow(2, startZ - targetZ) - 1;
            panP = clamp(1 - (Math.pow(2, z - targetZ) - 1) / denom, 0, 1);
          }
          smWx[i] = lerp(startWx, targetWx, panP);
          smWy[i] = lerp(startWy, targetWy, panP);
          smZ[i] = z;
        } else {
          // Gentle slow pull-back hold showing the complete route network
          const hu = (k - zoomOutSpan) / holdSpan;
          smWx[i] = targetWx;
          smWy[i] = targetWy;
          smZ[i] = Math.max(2.2, targetZ - hu * 0.08);
        }
      }

      camLutWx = smWx;
      camLutWy = smWy;
      camLutZ = smZ;
      camLutLen = N;
      return;
    }

    // "cinematic" mode (starts zoomed-out at views.overall for opening thumbnail!)
    const cinIntroIdx = clamp(Math.floor((introDur / Math.max(1e-5, D)) * (N - 1)), 1, N - 1);
    const cinHoldIdx = Math.min(cinIntroIdx - 1, Math.round(0.45 * LUT_FPS));
    for (let i = 0; i < N; i++) {
      const t = (i / (N - 1)) * D;
      const inFinale = t >= D - finaleDur;
      const inIntro = t < introDur;
      const a = findActiveTrip(t);
      if (inFinale || inIntro || a.idx < 0) {
        rawWx[i] = views.overall.wx;
        rawWy[i] = views.overall.wy;
        rawZ[i] = clamp(views.overall.zoom + (inFinale ? zOff : 0), 2.5, 15.8);
      } else {
        const tr = activeTrips[a.idx];
        if (tr.isFar || activeTrips.length <= 6) {
          rawWx[i] = lerp(tr.tripView.wx, headWx[i], 0.3);
          rawWy[i] = lerp(tr.tripView.wy, headWy[i], 0.3);
          rawZ[i] = clamp(Math.min(tr.tripView.zoom, views.overall.zoom + 0.7) + zOff, 3.0, 15.8);
        } else {
          rawWx[i] = lerp(views.corridor.wx, headWx[i], 0.25);
          rawWy[i] = lerp(views.corridor.wy, headWy[i], 0.25);
          rawZ[i] = clamp(views.corridor.zoom + 0.15 + zOff, 3.0, 15.8);
        }
      }
    }
    const cSmWx = gaussianSmooth1D(rawWx, 0.75 * LUT_FPS);
    const cSmWy = gaussianSmooth1D(rawWy, 0.75 * LUT_FPS);
    const cSmZ = gaussianSmooth1D(rawZ, 0.85 * LUT_FPS);
    // Keep Frame 0 .. cinHoldIdx pinned crisply to views.overall for the zoomed-out opening thumbnail!
    const cinOvZ = clamp(views.overall.zoom, 2.5, 15.5);
    for (let i = 0; i <= cinIntroIdx; i++) {
      if (i <= cinHoldIdx) {
        cSmWx[i] = views.overall.wx;
        cSmWy[i] = views.overall.wy;
        cSmZ[i] = cinOvZ;
      } else {
        const u = (i - cinHoldIdx) / Math.max(1, cinIntroIdx - cinHoldIdx);
        const p = u * u * u * (u * (u * 6 - 15) + 10);
        cSmWx[i] = lerp(views.overall.wx, cSmWx[cinIntroIdx], p);
        cSmWy[i] = lerp(views.overall.wy, cSmWy[cinIntroIdx], p);
        cSmZ[i] = lerp(cinOvZ, cSmZ[cinIntroIdx], p);
      }
    }
    camLutWx = cSmWx;
    camLutWy = cSmWy;
    camLutZ = cSmZ;
    camLutLen = N;
  }

  function sampleCameraLUT(t) {
    if (camLutLen < 2) return views.overall;
    const f = clamp((t / Math.max(1e-5, state.duration)) * (camLutLen - 1), 0, camLutLen - 1);
    const i0 = Math.floor(f);
    const i1 = i0 + 1 < camLutLen ? i0 + 1 : i0;
    const a = f - i0;
    const wx = camLutWx[i0] + (camLutWx[i1] - camLutWx[i0]) * a;
    const wy = camLutWy[i0] + (camLutWy[i1] - camLutWy[i0]) * a;
    const zoom = camLutZ[i0] + (camLutZ[i1] - camLutZ[i0]) * a;
    if (!Number.isFinite(wx) || !Number.isFinite(wy) || !Number.isFinite(zoom)) return views.overall;
    return { wx, wy, zoom };
  }

  // ------------------------------------------------------------------
  // Fast Zero-GC Route & Beacon Rendering
  // ------------------------------------------------------------------
  function drawHubs(cam, scale, t) {
    if (!state.showHubs || !rawDataset.hubs || !rawDataset.hubs.length) return;
    const topHubs = rawDataset.hubs.slice(0, 4);
    ctx.save();
    for (let i = 0; i < topHubs.length; i++) {
      const h = topHubs[i];
      if (!h || !Number.isFinite(h.lat) || !Number.isFinite(h.lng)) continue;
      const sx = HALF_W + (lngToWx(h.lng) - cam.wx) * scale;
      const sy = HALF_H + (latToWy(h.lat) - cam.wy) * scale;
      if (sx < -60 || sx > W + 60 || sy < -60 || sy > H + 60) continue;
      const pulse = (t * 0.65 + i * 0.35) % 1;
      const rOuter = 10 + pulse * 26;

      ctx.strokeStyle = `rgba(240, 237, 230, ${(1 - pulse) * 0.42})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(sx, sy, rOuter, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = "rgba(18, 18, 16, 0.88)";
      ctx.beginPath();
      ctx.arc(sx, sy, 7.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = "#f0ede6";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(sx, sy, 7.5, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = i === 0 ? "#d97736" : "#c8c3b8";
      ctx.beginPath();
      ctx.arc(sx, sy, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function traceFullTrip(tr, camWx, camWy, scale, offScale) {
    const wxArr = tr.wxArr, wyArr = tr.wyArr, oxArr = tr.oxArr, oyArr = tr.oyArr;
    const n = tr.count;
    ctx.beginPath();
    ctx.moveTo(
      HALF_W + (wxArr[0] - camWx) * scale + oxArr[0] * offScale,
      HALF_H + (wyArr[0] - camWy) * scale + oyArr[0] * offScale
    );
    for (let k = 1; k < n; k++) {
      ctx.lineTo(
        HALF_W + (wxArr[k] - camWx) * scale + oxArr[k] * offScale,
        HALF_H + (wyArr[k] - camWy) * scale + oyArr[k] * offScale
      );
    }
  }

  function drawTrips(cam, scale, t, active) {
    const nTrips = activeTrips.length;
    if (!nTrips) return;

    const camWx = cam.wx, camWy = cam.wy;
    const padW = 80 / scale;
    const viewL = camWx - HALF_W / scale - padW;
    const viewR = camWx + HALF_W / scale + padW;
    const viewT = camWy - HALF_H / scale - padW;
    const viewB = camWy + HALF_H / scale + padW;

    // Slightly richer line width when zoomed closer in Follow mode
    const zScale = clamp(0.85 + (cam.zoom - 11.2) * 0.14, 0.85, 1.38);
    const spreadBase = state.spread * 2.4;

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    // 0. Opening zoom-out thumbnail preview: show ALL routes glowing at Frame 0, then dissolve smoothly during dive-in!
    if (active.idx < 0 && previewTrailCanvas.width > 0 && previewTrailCanvas.height > 0) {
      const introHold = Math.min(0.45, introDur * 0.28);
      const fadeSpan = Math.max(0.25, (introDur - introHold) * 0.68);
      const u = t <= introHold ? 0 : clamp((t - introHold) / fadeSpan, 0, 1);
      const previewAlpha = (1 - u) * (1 - u);
      if (previewAlpha > 0.008) {
        const ix0 = Math.max(trailBox.minWx, viewL);
        const ix1 = Math.min(trailBox.maxWx, viewR);
        const iy0 = Math.max(trailBox.minWy, viewT);
        const iy1 = Math.min(trailBox.maxWy, viewB);
        if (ix1 > ix0 && iy1 > iy0) {
          const sx = clamp((ix0 - trailBox.minWx) * previewBox.scale, 0, previewTrailCanvas.width - 1);
          const sy = clamp((iy0 - trailBox.minWy) * previewBox.scale, 0, previewTrailCanvas.height - 1);
          const sw = clamp((ix1 - ix0) * previewBox.scale, 0, previewTrailCanvas.width - sx);
          const sh = clamp((iy1 - iy0) * previewBox.scale, 0, previewTrailCanvas.height - sy);
          const dx = HALF_W + (ix0 - camWx) * scale;
          const dy = HALF_H + (iy0 - camWy) * scale;
          const dw = (ix1 - ix0) * scale;
          const dh = (iy1 - iy0) * scale;
          if (sw >= 0.5 && sh >= 0.5 && dw > 0 && dh > 0) {
            ctx.globalAlpha = previewAlpha;
            try { ctx.drawImage(previewTrailCanvas, sx, sy, sw, sh, dx, dy, dw, dh); } catch (_) {}
            ctx.globalAlpha = 1;
          }
        }
      }
    }

    // 1. All completed trips blitted in ONE single GPU drawImage() call!
    const doneLimit = active.finished ? nTrips : Math.max(0, active.idx);
    syncTrailCache(doneLimit);
    if (bakedCount > 0) {
      const ix0 = Math.max(trailBox.minWx, viewL);
      const ix1 = Math.min(trailBox.maxWx, viewR);
      const iy0 = Math.max(trailBox.minWy, viewT);
      const iy1 = Math.min(trailBox.maxWy, viewB);
      if (ix1 > ix0 && iy1 > iy0 && trailCanvas.width > 0 && trailCanvas.height > 0) {
        const sx = clamp((ix0 - trailBox.minWx) * trailBox.scale, 0, trailCanvas.width - 1);
        const sy = clamp((iy0 - trailBox.minWy) * trailBox.scale, 0, trailCanvas.height - 1);
        const sw = clamp((ix1 - ix0) * trailBox.scale, 0, trailCanvas.width - sx);
        const sh = clamp((iy1 - iy0) * trailBox.scale, 0, trailCanvas.height - sy);
        const dx = HALF_W + (ix0 - camWx) * scale;
        const dy = HALF_H + (iy0 - camWy) * scale;
        const dw = (ix1 - ix0) * scale;
        const dh = (iy1 - iy0) * scale;
        if (sw >= 0.5 && sh >= 0.5 && dw > 0 && dh > 0) {
          try { ctx.drawImage(trailCanvas, sx, sy, sw, sh, dx, dy, dw, dh); } catch (_) {}
        }
      }

      // Soft warm glow pulse ONLY on the 2 most recently finished trips (max 2 strokes!)
      const recentStart = Math.max(0, doneLimit - 2);
      for (let i = recentStart; i < doneLimit; i++) {
        const tr = activeTrips[i];
        const age = t - tr.t1;
        if (age < 0 || age >= 1.1) continue;
        const boost = Math.exp(-age * 2.2);
        traceFullTrip(tr, camWx, camWy, scale, tripOffScale(tr));
        ctx.strokeStyle = tr.color;
        ctx.globalAlpha = boost * 0.35;
        ctx.lineWidth = (9 * boost + 4) * zScale;
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    // 2. Currently animating trip with bright glowing comet head & ripple!
    if (active.idx >= 0 && !active.finished) {
      const tr = activeTrips[active.idx];
      const frac = active.frac;
      const head = sampleTripPoint(tr, frac);
      const offScale = tripOffScale(tr);
      const wxArr = tr.wxArr, wyArr = tr.wyArr, oxArr = tr.oxArr, oyArr = tr.oyArr;
      const hNext = Math.min(tr.count - 1, head.idx + 1);
      const hOx = lerp(oxArr[head.idx], oxArr[hNext], head.local);
      const hOy = lerp(oyArr[head.idx], oyArr[hNext], head.local);
      const hx = HALF_W + (head.wx - camWx) * scale + hOx * offScale;
      const hy = HALF_H + (head.wy - camWy) * scale + hOy * offScale;

      ctx.beginPath();
      ctx.moveTo(
        HALF_W + (wxArr[0] - camWx) * scale + oxArr[0] * offScale,
        HALF_H + (wyArr[0] - camWy) * scale + oyArr[0] * offScale
      );
      for (let k = 1; k <= head.idx; k++) {
        ctx.lineTo(
          HALF_W + (wxArr[k] - camWx) * scale + oxArr[k] * offScale,
          HALF_H + (wyArr[k] - camWy) * scale + oyArr[k] * offScale
        );
      }
      ctx.lineTo(hx, hy);

      // Wide neon bloom
      ctx.strokeStyle = tr.color;
      ctx.globalAlpha = 0.28;
      ctx.lineWidth = 19 * zScale;
      ctx.stroke();

      // Mid neon glow
      ctx.globalAlpha = 0.62;
      ctx.lineWidth = 9.5 * zScale;
      ctx.stroke();

      // Bright vivid neon core
      ctx.globalAlpha = 1;
      ctx.lineWidth = 4.8 * zScale;
      ctx.stroke();

      // Leading bright white-tinted comet tail (last 22% of active segment)
      const tailStart = Math.max(0, Math.floor(head.idx * 0.78));
      ctx.beginPath();
      ctx.moveTo(
        HALF_W + (wxArr[tailStart] - camWx) * scale + oxArr[tailStart] * offScale,
        HALF_H + (wyArr[tailStart] - camWy) * scale + oyArr[tailStart] * offScale
      );
      for (let k = tailStart + 1; k <= head.idx; k++) {
        ctx.lineTo(
          HALF_W + (wxArr[k] - camWx) * scale + oxArr[k] * offScale,
          HALF_H + (wyArr[k] - camWy) * scale + oyArr[k] * offScale
        );
      }
      ctx.lineTo(hx, hy);
      ctx.strokeStyle = "#ffffff";
      ctx.globalAlpha = 0.82;
      ctx.lineWidth = 2.8 * zScale;
      ctx.stroke();

      // Origin launch ripple
      const startAge = clamp((t - tr.t0) / 0.65, 0, 1);
      if (startAge < 1) {
        const ox = HALF_W + (wxArr[0] - camWx) * scale + oxArr[0] * offScale;
        const oy = HALF_H + (wyArr[0] - camWy) * scale + oyArr[0] * offScale;
        ctx.strokeStyle = tr.color;
        ctx.globalAlpha = (1 - startAge) * 0.85;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(ox, oy, 6 + startAge * 38, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Beacon radar ring
      const beaconPulse = (t * 2.4) % 1;
      ctx.strokeStyle = tr.color;
      ctx.globalAlpha = (1 - beaconPulse) * 0.75;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(hx, hy, 10 + beaconPulse * 28, 0, Math.PI * 2);
      ctx.stroke();

      // Beacon radial neon bloom + crisp white center dot
      const rg = ctx.createRadialGradient(hx, hy, 0, hx, hy, 38);
      rg.addColorStop(0, "rgba(255,255,255,1)");
      rg.addColorStop(0.26, tr.color);
      rg.addColorStop(1, "rgba(0,0,0,0)");
      ctx.globalAlpha = 1;
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(hx, hy, 38, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(hx, hy, 7.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(10,15,28,0.65)";
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }

    ctx.restore();
  }

  // ------------------------------------------------------------------
  // Optional In-Video HUD (OFF by default so only clean map is recorded!)
  // ------------------------------------------------------------------
  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawGlassCard(x, y, w, h, r = 16, border = "rgba(148, 163, 184, 0.28)") {
    ctx.save();
    roundRect(x, y, w, h, r);
    ctx.fillStyle = "rgba(7, 12, 22, 0.76)";
    ctx.fill();
    ctx.strokeStyle = border;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();
  }

  function drawScaleBar(cam) {
    const lat = wyToLat(cam.wy);
    const metersPerPx = (156543.03392 * Math.cos((lat * Math.PI) / 180)) / Math.pow(2, cam.zoom);
    const steps = [100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000];
    let distM = 2000;
    for (const s of steps) {
      if (s / metersPerPx >= 95 && s / metersPerPx <= 240) { distM = s; break; }
    }
    const px = distM / metersPerPx;
    const label = distM >= 1000 ? `${distM / 1000} km` : `${distM} m`;

    const x = 48, y = H - 74;
    ctx.save();
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.shadowColor = "rgba(0, 0, 0, 0.8)";
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 2;

    // Crisp scale bracket with dark halo (no background box!)
    ctx.beginPath();
    ctx.moveTo(x, y - 6);
    ctx.lineTo(x, y + 4);
    ctx.lineTo(x + px, y + 4);
    ctx.lineTo(x + px, y - 6);
    ctx.strokeStyle = "rgba(4, 9, 18, 0.85)";
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.strokeStyle = "#f8fafc";
    ctx.lineWidth = 2.6;
    ctx.stroke();

    ctx.textBaseline = "bottom";
    ctx.font = '700 17px "JetBrains Mono", Consolas, monospace';
    ctx.lineWidth = 5;
    ctx.strokeStyle = "rgba(4, 9, 18, 0.85)";
    ctx.strokeText(label, x + 6, y - 4);
    ctx.fillStyle = "#ffffff";
    ctx.fillText(label, x + 6, y - 4);

    ctx.font = '600 14px "Inter", system-ui, sans-serif';
    ctx.lineWidth = 4;
    ctx.strokeText("Citra Satelit © Esri", x + px + 16, y + 5);
    ctx.fillStyle = "rgba(226, 232, 240, 0.88)";
    ctx.fillText("Citra Satelit © Esri", x + px + 16, y + 5);
    ctx.restore();
  }

  function drawHud(cam, t, active) {
    if (!state.showHud || !activeTrips.length) return;
    const D = state.duration;
    let curDateMs = activeTrips[0].startMs;
    let curDistM = 0, doneCount = 0, daysCount = 0, monthsCount = 0, curTrip = null;

    if (active.idx >= 0) {
      curTrip = activeTrips[active.idx];
      if (active.finished) {
        curDateMs = curTrip.endMs;
        curDistM = totalDistM;
        doneCount = activeTrips.length;
        daysCount = totalActiveDays;
        monthsCount = totalActiveMonths;
      } else {
        curDateMs = lerp(curTrip.startMs, curTrip.endMs, active.frac);
        curDistM = curTrip.cumDistBefore + curTrip.dist * active.frac;
        doneCount = active.idx + 1;
        daysCount = curTrip.daysSoFar;
        monthsCount = curTrip.monthsSoFar || 1;
      }
    }

    const monthly = isMonthlyHud();
    const introHold = Math.min(0.45, introDur * 0.28);
    const introMid = introHold + (introDur - introHold) * 0.52;
    const inOpeningThumb = active.idx < 0 && t < introMid;
    let hudAlpha = 1;
    if (active.idx < 0) {
      if (inOpeningThumb) {
        hudAlpha = t <= introHold ? 1 : clamp(1 - (t - introHold) / Math.max(0.15, introMid - introHold), 0, 1);
      } else {
        hudAlpha = clamp((t - introMid) / Math.max(0.15, introDur - introMid), 0, 1);
      }
      if (hudAlpha <= 0.01) return;
    }
    let primaryDateText = monthly ? fmtMonthYear(curDateMs) : fmtDateOnlyFull(curDateMs);
    if (inOpeningThumb) {
      curDistM = totalDistM;
      doneCount = activeTrips.length;
      daysCount = totalActiveDays;
      monthsCount = totalActiveMonths;
      const firstMs = activeTrips[0].startMs;
      const lastMs = activeTrips[activeTrips.length - 1].endMs;
      const d0 = new Date(firstMs), d1 = new Date(lastMs);
      if (d0.getFullYear() === d1.getFullYear() && d0.getMonth() === d1.getMonth()) {
        primaryDateText = fmtMonthYear(firstMs);
      } else if (d0.getFullYear() === d1.getFullYear()) {
        primaryDateText = `${BULAN[d0.getMonth()]} – ${BULAN[d1.getMonth()]} ${d1.getFullYear()}`;
      } else {
        primaryDateText = `${BULAN[d0.getMonth()]} ${d0.getFullYear()} – ${BULAN[d1.getMonth()]} ${d1.getFullYear()}`;
      }
    }
    const isPortraitHud = W < 1200;

    // Portrait HUD: minimalis tanpa background sama sekali (Total Jarak -> Tanggal / Bulan -> Daerah)
    if (isPortraitHud) {
      ctx.save();
      ctx.globalAlpha = hudAlpha;
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.lineJoin = "round";
      ctx.shadowColor = "rgba(0, 0, 0, 0.78)";
      ctx.shadowBlur = 16;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 3;

      const cx = HALF_W;
      const topY = 110;

      // 1. Total jarak
      const distStr = `${fmtKm(curDistM)} km`;
      ctx.font = '800 74px "JetBrains Mono", Consolas, monospace';
      ctx.lineWidth = 8;
      ctx.strokeStyle = "rgba(4, 9, 18, 0.82)";
      ctx.strokeText(distStr, cx, topY);
      ctx.fillStyle = "#ffffff";
      ctx.fillText(distStr, cx, topY);

      // 2. Tanggal (atau Bulan & Tahun jika mode Bulanan / linimasa setahun)
      ctx.font = '700 36px "Inter", system-ui, sans-serif';
      ctx.lineWidth = 6;
      ctx.strokeStyle = "rgba(4, 9, 18, 0.82)";
      ctx.strokeText(primaryDateText, cx, topY + 90);
      ctx.fillStyle = "#f1f5f9";
      ctx.fillText(primaryDateText, cx, topY + 90);

      // 3. Nama tempat / daerah yang sedang dilalui
      let placeLabel = "";
      if (active.finished || inOpeningThumb) {
        const midArea = formatPlaceDisplay(nearestPlaceName(views.overall.wx, views.overall.wy, 0.008));
        placeLabel = midArea ? `Semua Rute • ${midArea}` : "Semua Rute";
      } else {
        const hp = active.idx >= 0
          ? sampleTripPoint(activeTrips[active.idx], active.frac)
          : { wx: activeTrips[0].wxArr[0], wy: activeTrips[0].wyArr[0] };
        placeLabel = formatPlaceDisplay(nearestPlaceName(hp.wx, hp.wy));
      }
      if (placeLabel) {
        ctx.font = '600 30px "Inter", system-ui, sans-serif';
        ctx.lineWidth = 5;
        ctx.strokeStyle = "rgba(4, 9, 18, 0.82)";
        ctx.strokeText(placeLabel, cx, topY + 142);
        ctx.fillStyle = "#e2e8f0";
        ctx.fillText(placeLabel, cx, topY + 142);
      }

      ctx.restore();
      return;
    }

    // Landscape HUD: bersih tanpa background card (floating text dengan outline & drop shadow)
    const drawOutlinedText = (txt, x, y, font, fill, lineW = 6) => {
      ctx.font = font;
      ctx.lineWidth = lineW;
      ctx.strokeStyle = "rgba(4, 9, 18, 0.85)";
      ctx.strokeText(txt, x, y);
      ctx.fillStyle = fill;
      ctx.fillText(txt, x, y);
    };

    ctx.save();
    ctx.globalAlpha = hudAlpha;
    ctx.textBaseline = "top";
    ctx.lineJoin = "round";
    ctx.shadowColor = "rgba(0, 0, 0, 0.82)";
    ctx.shadowBlur = 14;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 3;

    // Live place name for Landscape HUD
    let landPlace = "";
    if (active.finished || inOpeningThumb) {
      const midArea = formatPlaceDisplay(nearestPlaceName(views.overall.wx, views.overall.wy, 0.008));
      landPlace = midArea ? `Semua Rute • ${midArea}` : "Semua Rute";
    } else {
      const hp = active.idx >= 0
        ? sampleTripPoint(activeTrips[active.idx], active.frac)
        : { wx: activeTrips[0].wxArr[0], wy: activeTrips[0].wyArr[0] };
      landPlace = formatPlaceDisplay(nearestPlaceName(hp.wx, hp.wy));
    }

    // Top-left floating text (editorial monochrome, tanpa kotak background)
    ctx.textAlign = "left";
    drawOutlinedText(primaryDateText, 48, 38, '700 34px "Inter", system-ui, sans-serif', "#f5f2eb", 6.5);
    const subClock = inOpeningThumb
      ? (landPlace || `${activeTrips.length} Perjalanan`)
      : monthly
        ? (landPlace ? `Bulan ${monthsCount}/${Math.max(1, totalActiveMonths)}  •  ${landPlace}` : `Bulan ${monthsCount} dari ${Math.max(1, totalActiveMonths)}`)
        : (landPlace ? `${fmtClock(curDateMs)}  •  ${landPlace}` : fmtClock(curDateMs));
    drawOutlinedText(subClock, 48, 82, '600 21px "JetBrains Mono", Consolas, monospace', "#dcd7cc", 5);
    if (curTrip) {
      ctx.fillStyle = curTrip.color;
      ctx.beginPath(); ctx.arc(56, 125, 6.5, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "rgba(12, 12, 11, 0.9)";
      ctx.lineWidth = 2.4;
      ctx.stroke();
      drawOutlinedText(
        `Perjalanan #${curTrip.seq}  •  ${modeLabel(curTrip.type)}  •  ${fmtKm(curTrip.dist)} km`,
        72, 114, '500 18.5px "Inter", system-ui, sans-serif', "#e8e4db", 4.5
      );
    }

    // Top-right floating stats (editorial monochrome + subtle warm tone, tanpa kotak background)
    ctx.textAlign = "right";
    const stats = [
      monthly
        ? { label: "BULAN AKTIF", val: `${monthsCount} / ${Math.max(1, totalActiveMonths)}`, color: "#ebe7de", x: W - 48 }
        : { label: "HARI AKTIF", val: `${daysCount}`, color: "#ebe7de", x: W - 48 },
      { label: "PERJALANAN", val: `${doneCount} / ${activeTrips.length}`, color: "#ebe7de", x: W - (monthly ? 225 : 205) },
      { label: "TOTAL JARAK", val: `${fmtKm(curDistM)} km`, color: "#f5f2eb", x: W - (monthly ? 455 : 435) },
    ];
    for (const s of stats) {
      drawOutlinedText(s.label, s.x, 38, '600 12.5px "Inter", system-ui, sans-serif', "#c4bfb4", 4);
      drawOutlinedText(s.val, s.x, 60, '700 31px "JetBrains Mono", Consolas, monospace', s.color, 6);
    }
    ctx.restore();

    // Minimalist hairline timeline bar at bottom (tanpa kotak card background)
    ctx.save();
    const trackX = 48, trackW = W - 96, trackY = H - 34, trackH = 7;
    ctx.shadowColor = "rgba(0, 0, 0, 0.72)";
    ctx.shadowBlur = 6;
    ctx.fillStyle = "rgba(16, 16, 14, 0.52)";
    roundRect(trackX, trackY, trackW, trackH, 3.5);
    ctx.fill();
    const actStart = introDur, actEnd = Math.max(introDur + 0.1, D - finaleDur);
    for (const tr of activeTrips) {
      const x1 = trackX + clamp((tr.t0 - actStart) / (actEnd - actStart), 0, 1) * trackW;
      const x2 = trackX + clamp((tr.t1 - actStart) / (actEnd - actStart), 0, 1) * trackW;
      ctx.fillStyle = tr.color;
      ctx.globalAlpha = tr.t0 <= t ? 0.92 : 0.25;
      ctx.fillRect(x1, trackY + 1, Math.max(2, x2 - x1 - 0.5), trackH - 2);
    }
    ctx.globalAlpha = 1;
    // In Monthly mode, show subtle floating month ticks (Jan, Feb, Mar, ...) along the timeline bar
    if (monthly && monthMarkers.length >= 2) {
      ctx.font = '600 12px "Inter", system-ui, sans-serif';
      ctx.textBaseline = "bottom";
      ctx.textAlign = "left";
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = "rgba(4, 9, 18, 0.85)";
      let lastLx = -999;
      for (const m of monthMarkers) {
        const mx = trackX + clamp((m.t0 - actStart) / (actEnd - actStart), 0, 1) * trackW;
        if (mx - lastLx < 52 || mx > trackX + trackW - 36) continue;
        lastLx = mx;
        const activeM = m.t0 <= t;
        ctx.strokeText(m.label, mx, trackY - 7);
        ctx.fillStyle = activeM ? "#f5f2eb" : "rgba(214, 209, 198, 0.58)";
        ctx.fillText(m.label, mx, trackY - 7);
      }
    }
    const playFrac = clamp((t - actStart) / (actEnd - actStart), 0, 1);
    const px = trackX + playFrac * trackW;
    ctx.fillStyle = "#f5f2eb";
    roundRect(px - 2, trackY - 4, 4, trackH + 8, 2);
    ctx.fill();
    ctx.restore();

    drawScaleBar(cam);
  }

  // Pre-rendered tiny vignette texture (128x72 for 16:9, 72x128 for 9:16)
  const vignetteCanvas = document.createElement("canvas");
  vignetteCanvas.width = 128;
  vignetteCanvas.height = 72;
  const vignetteCtx = vignetteCanvas.getContext("2d");

  function rebuildGradeGrad() {
    const vw = W >= H ? 128 : 72;
    const vh = W >= H ? 72 : 128;
    if (vignetteCanvas.width !== vw || vignetteCanvas.height !== vh) {
      vignetteCanvas.width = vw;
      vignetteCanvas.height = vh;
    }
    const d = clamp(state.dim / 100, 0, 0.6);
    const edgeA = clamp(d + 0.34 * (1 - d), 0, 0.80);
    vignetteCtx.clearRect(0, 0, vw, vh);
    const r0 = Math.min(vw, vh) * 0.35;
    const r1 = Math.max(vw, vh) * 0.68;
    const g = vignetteCtx.createRadialGradient(vw / 2, vh / 2, r0, vw / 2, vh / 2, r1);
    g.addColorStop(0, `rgba(14, 14, 12, ${d.toFixed(3)})`);
    g.addColorStop(1, `rgba(10, 10, 9, ${edgeA.toFixed(3)})`);
    vignetteCtx.fillStyle = g;
    vignetteCtx.fillRect(0, 0, vw, vh);
  }

  function render(t) {
    const cam = sampleCameraLUT(t);
    const scale = TILE_SIZE * Math.pow(2, cam.zoom);
    const active = findActiveTrip(t);

    // 1. Satellite base tiles (pure high-res imagery, zero raster label blur)
    drawMapBase(cam, false);

    // 2. Fast GPU-scaled 128x72 dark grade + vignette overlay
    ctx.drawImage(vignetteCanvas, 0, 0, W, H);

    // 3. Visited major hubs
    drawHubs(cam, scale, t);

    // 4. All distinct-colored trip trajectories + glowing beacon
    drawTrips(cam, scale, t, active);

    // 5. Crisp vector region, district & landmark names (rendered cleanly above trails!)
    drawPlaceLabels(cam, scale, active, t);

    // 6. Optional HUD (off by default -> pure clean map!)
    if (state.showHud) {
      drawHud(cam, t, active);
    }

    // 7. Gentle end fade-out only (Frame 0 stays 100% bright & crisp as the zoomed-out video thumbnail!)
    if (activeTrips.length) {
      const D = state.duration;
      const f = clamp((t - (D - 0.42)) / 0.42, 0, 1);
      if (f > 0.005) {
        ctx.fillStyle = `rgba(10, 10, 9, ${f})`;
        ctx.fillRect(0, 0, W, H);
      }
    }

    return active;
  }

  // ------------------------------------------------------------------
  // Playback, Live Strip (outside canvas), & 60fps Loop
  // ------------------------------------------------------------------
  const state = {
    aspect: "16:9",
    playing: false,
    perfStart: performance.now(),
    pausedAt: 0,
    duration: 60,
    period: "all",
    cameraMode: "follow",
    zoomOffset: 0,
    spread: 0.8,
    dim: 15,
    showLabels: true,
    showHubs: true,
    showHud: false, // Clean map only by default!
    hudDateMode: "auto", // "auto" (bulanan jika setahun) | "monthly" | "daily"
    recording: false,
    scrubbing: false,
    dirty: true,
    hasAudio: false,
  };

  let fpsFrames = 0, fpsLast = performance.now(), uiLast = 0;

  function now() {
    if (state.playing) return (performance.now() - state.perfStart) / 1000;
    return state.pausedAt;
  }

  function nearestPlaceName(wx, wy, maxWorldDist = 0.0016) {
    let best = null, bestD = maxWorldDist * maxWorldDist;
    for (let i = 0; i < PLACES.length; i++) {
      const p = PLACES[i];
      if (p.kind === "nature") continue;
      const d = (p.wx - wx) ** 2 + (p.wy - wy) ** 2;
      if (d < bestD) { bestD = d; best = p.name; }
    }
    return best;
  }

  function formatPlaceDisplay(name) {
    if (!name) return "";
    return name === name.toUpperCase()
      ? name.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())
      : name;
  }

  function updateOutsideLiveStrip(t, D, active) {
    $("clockLabel").textContent = `${fmtDur(t)} / ${fmtDur(D)}`;
    if (!state.scrubbing) $("scrubber").value = String(t);

    if (!activeTrips.length) return;
    if (active.idx < 0) {
      $("liveDot").style.background = "#d97736";
      $("liveDot").style.boxShadow = "none";
      $("liveInfo").textContent = `Memulai perjalanan • ${fmtIdDate(activeTrips[0].startMs)}`;
      return;
    }
    const tr = activeTrips[active.idx];
    const curMs = active.finished ? tr.endMs : lerp(tr.startMs, tr.endMs, active.frac);
    const curDist = active.finished ? totalDistM : tr.cumDistBefore + tr.dist * active.frac;
    const hp = active.finished
      ? { wx: tr.wxArr[tr.count - 1], wy: tr.wyArr[tr.count - 1] }
      : sampleTripPoint(tr, active.frac);
    const area = formatPlaceDisplay(nearestPlaceName(hp.wx, hp.wy));
    $("liveDot").style.background = tr.color;
    $("liveDot").style.boxShadow = "none";
    $("liveInfo").textContent =
      `${fmtIdDate(curMs)} • ${fmtClock(curMs)}${area ? `  |  ${area}` : ""}  |  #${tr.seq}/${activeTrips.length} (${fmtKm(tr.dist)} km)  |  Total: ${fmtKm(curDist)} km`;
  }

  async function play(from = state.pausedAt) {
    if (!activeTrips.length) {
      setStatus("Pilih file linimasa (.json) terlebih dahulu.");
      return;
    }
    state.pausedAt = from;
    state.perfStart = performance.now() - from * 1000;
    state.playing = true;
    state.dirty = true;
    $("playBtn").textContent = "⏸ Pause";
    if (state.hasAudio) {
      try {
        bgAudio.currentTime = from % Math.max(1, bgAudio.duration || 9999);
        await bgAudio.play();
      } catch (e) { /* ignore autoplay */ }
    }
  }

  function pause() {
    state.pausedAt = clamp(now(), 0, state.duration);
    state.playing = false;
    state.dirty = true;
    bgAudio.pause();
    $("playBtn").textContent = "▶ Play";
  }

  function restart() {
    pause();
    play(0);
  }

  function loop(ts) {
    if (state.playing || state.dirty) {
      let t = now();
      const D = state.duration;
      if (state.playing && t >= D) {
        if (state.recording) {
          stopRecording();
          t = D;
        } else {
          state.perfStart = performance.now();
          t = 0;
          if (state.hasAudio) { try { bgAudio.currentTime = 0; } catch (e) {} }
        }
      }
      const clamped = clamp(t, 0, D);
      try {
        const active = render(clamped);

        // Throttle DOM text updates (2 Hz while recording, 10 Hz during preview) so 60fps stays silky!
        const uiInterval = state.recording ? 500 : 100;
        if (!state.playing || state.dirty || ts - uiLast >= uiInterval) {
          updateOutsideLiveStrip(clamped, D, active);
          uiLast = ts;
        }
      } catch (err) {
        console.error("Render error:", err);
      }
      state.dirty = false;

      if (state.playing) {
        fpsFrames++;
        if (ts - fpsLast >= 500) {
          const fps = Math.round((fpsFrames * 1000) / (ts - fpsLast));
          $("fpsBadge").textContent = `${fps} FPS`;
          fpsFrames = 0;
          fpsLast = ts;
        }
      }
    }
    requestAnimationFrame(loop);
  }

  // ------------------------------------------------------------------
  // Pure-Map 1920x1080 60fps Video Recording
  // ------------------------------------------------------------------
  let audioCtx = null, audioDest = null, recorder = null, chunks = [];

  async function ensureAudioGraph() {
    if (!state.hasAudio) return;
    if (!audioCtx) {
      audioCtx = new AudioContext();
      const src = audioCtx.createMediaElementSource(bgAudio);
      audioDest = audioCtx.createMediaStreamDestination();
      src.connect(audioDest);
      src.connect(audioCtx.destination);
    }
    if (audioCtx.state === "suspended") await audioCtx.resume();
  }

  function pickMime() {
    const list = [
      "video/mp4;codecs=avc1.42E02A,mp4a.40.2",
      "video/mp4;codecs=avc1.4d402a,mp4a.40.2",
      "video/mp4;codecs=avc1.64002a,mp4a.40.2",
      "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
      "video/mp4;codecs=avc1.640028,mp4a.40.2",
      "video/mp4",
      "video/webm;codecs=vp9,opus",
      "video/webm;codecs=vp8,opus",
      "video/webm",
    ];
    return list.find((m) => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || "";
  }

  async function startRecording() {
    if (state.recording) return;
    if (!activeTrips.length) return setStatus("Pilih file linimasa (.json) terlebih dahulu sebelum merekam.");
    if (!window.MediaRecorder) return setStatus("Browser tidak mendukung perekaman. Gunakan Chrome/Edge.");

    const btn = $("recordBtn");
    btn.disabled = true;
    pause();

    try {
      await preloadTilesForClip();
    } catch (e) {
      setStatus("Peringatan muat tile: " + e.message);
    }

    btn.disabled = false;
    await ensureAudioGraph();

    let stream;
    try {
      stream = canvas.captureStream(60);
    } catch (e) {
      setStatus("Canvas tidak bisa direkam: " + e.message);
      return;
    }
    if (state.hasAudio && audioDest) audioDest.stream.getAudioTracks().forEach((tr) => stream.addTrack(tr));

    const mimeType = pickMime();
    recorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: 8_000_000,
      audioBitsPerSecond: 192_000,
    });
    chunks = [];
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.onstop = async () => {
      const type = recorder.mimeType || mimeType || "video/webm";
      const ext = type.includes("mp4") ? "mp4" : "webm";
      let blob = new Blob(chunks, { type });

      if (ext === "mp4" && typeof window.convertFmp4ToMobileMp4 === "function") {
        setStatus("Mengonversi MP4 agar kompatibel di HP (Android / iPhone / WA)…");
        try {
          const ab = await blob.arrayBuffer();
          const fixedParts = window.convertFmp4ToMobileMp4(ab);
          blob = new Blob(Array.isArray(fixedParts) ? fixedParts : [fixedParts], { type: "video/mp4" });
        } catch (err) {
          console.warn("MP4 remux fallback:", err);
        }
      }

      const ratioTag = state.aspect === "9:16" ? "9x16" : "16x9";
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `map-satelit-${ratioTag}-HP-60fps-${state.period}-${Date.now()}.${ext}`;
      a.click();
      setStatus(
        `Selesai! Video ${state.aspect} (${W}×${H}) ${ext.toUpperCase()} siap putar di HP ter-download (${(blob.size / 1e6).toFixed(1)} MB).`
      );
      updateRecordButtonText();
    };

    state.recording = true;
    state.pausedAt = 0;
    initTrailCache();
    render(0);
    recorder.start(1000);
    await play(0);
    btn.classList.add("is-recording");
    btn.textContent = "Merekam 60fps… (klik untuk stop)";
    setStatus(`Merekam peta ${state.aspect} (${W}×${H} • 60fps) selama ${state.duration} detik… jangan pindah tab.`);
  }

  function stopRecording() {
    if (!state.recording) return;
    state.recording = false;
    $("recordBtn").classList.remove("is-recording");
    pause();
    state.pausedAt = 0;
    if (recorder && recorder.state !== "inactive") recorder.stop();
  }

  // ------------------------------------------------------------------
  // Universal Browser-Side Timeline JSON Loader
  // Mendukung:
  //   1. File simpanan aplikasi ini ({ trips: [...], hubs: [...] })
  //   2. Google Maps Android Timeline (semanticSegments + rawSignals)
  //   3. Google Takeout Semantic History (timelineObjects)
  //   4. Google Takeout Records.json (locations)
  // ------------------------------------------------------------------
  function parseLatLngStr(s) {
    if (!s) return null;
    const m = String(s).match(/-?\d+(?:\.\d+)?/g);
    return m && m.length >= 2 ? [parseFloat(m[0]), parseFloat(m[1])] : null;
  }

  function parseAnyCoord(obj) {
    if (!obj) return null;
    if (typeof obj === "string") return parseLatLngStr(obj);
    if (Array.isArray(obj) && obj.length >= 2) {
      const a = Number(obj[0]), b = Number(obj[1]);
      return Number.isFinite(a) && Number.isFinite(b) ? [a, b] : null;
    }
    if (typeof obj.latLng === "string") return parseLatLngStr(obj.latLng);
    if (typeof obj.LatLng === "string") return parseLatLngStr(obj.LatLng);
    if (typeof obj.latitudeE7 === "number" && typeof obj.longitudeE7 === "number") {
      return [obj.latitudeE7 / 1e7, obj.longitudeE7 / 1e7];
    }
    if (typeof obj.latE7 === "number" && typeof obj.lngE7 === "number") {
      return [obj.latE7 / 1e7, obj.lngE7 / 1e7];
    }
    if (typeof obj.latitude === "number" && typeof obj.longitude === "number") {
      return [obj.latitude, obj.longitude];
    }
    if (typeof obj.lat === "number" && typeof obj.lng === "number") {
      return [obj.lat, obj.lng];
    }
    return null;
  }

  function parseAnyTimeMs(val) {
    if (val == null) return NaN;
    if (typeof val === "number") return val > 1e11 ? val : val * 1000;
    if (/^\d+$/.test(String(val))) {
      const n = Number(val);
      return n > 1e11 ? n : n * 1000;
    }
    return Date.parse(val);
  }

  function cleanTrackPoints(pts) {
    // pts: [[ms, lat, lng], ...] sorted by ms
    const dedup = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (!Number.isFinite(p[1]) || !Number.isFinite(p[2])) continue;
      if (Math.abs(p[1]) > 90 || Math.abs(p[2]) > 180 || (p[1] === 0 && p[2] === 0)) continue;
      if (!dedup.length) { dedup.push(p); continue; }
      const prev = dedup[dedup.length - 1];
      const d = haversineM([prev[1], prev[2]], [p[1], p[2]]);
      const isLast = i === pts.length - 1;
      if (d >= 18 || (isLast && d >= 5)) dedup.push(p);
    }
    // Filter wild GPS teleport spikes (>1.5km jump and immediate jump back)
    const out = [];
    for (let i = 0; i < dedup.length; i++) {
      const p = dedup[i];
      if (i > 0 && i < dedup.length - 1 && out.length > 0) {
        const prev = out[out.length - 1];
        const next = dedup[i + 1];
        const d1 = haversineM([prev[1], prev[2]], [p[1], p[2]]);
        const d2 = haversineM([p[1], p[2]], [next[1], next[2]]);
        const dd = haversineM([prev[1], prev[2]], [next[1], next[2]]);
        if (d1 > 1500 && d2 > 1500 && dd < Math.min(d1, d2) * 0.35) continue;
      }
      out.push(p);
    }
    return out;
  }

  function sliceTimeRange(arr, t0, t1) {
    // Binary search slice on sorted [[ms, lat, lng], ...]
    let lo = 0, hi = arr.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (arr[mid][0] < t0) lo = mid + 1; else hi = mid;
    }
    const startIdx = lo;
    lo = startIdx; hi = arr.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (arr[mid][0] <= t1) lo = mid + 1; else hi = mid;
    }
    return arr.slice(startIdx, lo);
  }

  function clusterHubs(visitCoords) {
    const map = new Map();
    for (const [lat, lng] of visitCoords) {
      const k = `${Math.round(lat * 400) / 400},${Math.round(lng * 400) / 400}`;
      let rec = map.get(k);
      if (!rec) { rec = { slat: 0, slng: 0, n: 0 }; map.set(k, rec); }
      rec.slat += lat; rec.slng += lng; rec.n++;
    }
    return Array.from(map.values())
      .filter((r) => r.n >= 2)
      .sort((a, b) => b.n - a.n)
      .slice(0, 10)
      .map((r) => ({ lat: +(r.slat / r.n).toFixed(5), lng: +(r.slng / r.n).toFixed(5), visits: r.n }));
  }

  function parseUploadedTimeline(json, fileName = "Uploaded JSON") {
    if (!json || typeof json !== "object") {
      return { sourceName: fileName, hubs: [], trips: [] };
    }

    // Format 1: File simpanan aplikasi ini ({ trips: [...], hubs: [...] })
    if (!Array.isArray(json) && Array.isArray(json.trips)) {
      const trips = json.trips
        .filter((t) => Array.isArray(t.pts) && t.pts.length >= 2)
        .map((t, i) => {
          const startMs = Number.isFinite(t.startMs) ? t.startMs : parseAnyTimeMs(t.start);
          const endMs = Number.isFinite(t.endMs) ? t.endMs : parseAnyTimeMs(t.end);
          return {
            ...t,
            id: i + 1,
            start: t.start || (Number.isFinite(startMs) ? new Date(startMs).toISOString() : ""),
            end: t.end || (Number.isFinite(endMs) ? new Date(endMs).toISOString() : ""),
            startMs: Number.isFinite(startMs) ? startMs : i * 60000,
            endMs: Number.isFinite(endMs) ? endMs : (i + 1) * 60000,
            type: t.type || "UNKNOWN",
            dist: Number(t.dist) || 100,
            color: t.color || tripColor(i),
          };
        });
      trips.sort((a, b) => a.startMs - b.startMs);
      return { sourceName: json.sourceName || fileName, hubs: Array.isArray(json.hubs) ? json.hubs : [], trips };
    }

    const trips = [];
    const visitCoords = [];

    // Format 2: Google Maps Android (semanticSegments + rawSignals) & iOS (top-level array location-history.json)
    const segs = Array.isArray(json) ? json : (Array.isArray(json.semanticSegments) ? json.semanticSegments : null);
    if (segs && segs.length) {
      const tp = [];
      for (const s of segs) {
        if (!s || typeof s !== "object") continue;
        const segStartMs = parseAnyTimeMs(s.startTime);
        for (const p of s.timelinePath || []) {
          const ll = parseLatLngStr(p.point);
          let ms = parseAnyTimeMs(p.time);
          if (!Number.isFinite(ms) && Number.isFinite(segStartMs) && p.durationMinutesOffsetFromStartTime != null) {
            const offMin = Number(p.durationMinutesOffsetFromStartTime);
            if (Number.isFinite(offMin)) ms = segStartMs + offMin * 60000;
          }
          if (ll && Number.isFinite(ms)) tp.push([ms, ll[0], ll[1]]);
        }
        if (s.visit) {
          const vll = parseAnyCoord(s.visit.topCandidate?.placeLocation);
          if (vll) visitCoords.push(vll);
        }
      }
      tp.sort((a, b) => a[0] - b[0]);

      const rawPts = [];
      const rawSignalsList = Array.isArray(json.rawSignals) ? json.rawSignals : [];
      for (const r of rawSignalsList) {
        const pos = r.position;
        if (!pos) continue;
        if (pos.accuracyMeters != null && pos.accuracyMeters > 55) continue;
        const ll = parseAnyCoord(pos);
        const ms = parseAnyTimeMs(pos.timestamp);
        if (ll && Number.isFinite(ms)) rawPts.push([ms, ll[0], ll[1]]);
      }
      rawPts.sort((a, b) => a[0] - b[0]);

      for (const s of segs) {
        if (!s.activity) continue;
        const a = s.activity;
        const st = parseAnyTimeMs(s.startTime), et = parseAnyTimeMs(s.endTime);
        if (!Number.isFinite(st) || !Number.isFinite(et)) continue;
        const sLL = parseAnyCoord(a.start);
        const eLL = parseAnyCoord(a.end);
        const pts = [];
        if (sLL) pts.push([st, sLL[0], sLL[1]]);
        for (const p of sliceTimeRange(tp, st - 45000, et + 45000)) pts.push(p);
        for (const p of sliceTimeRange(rawPts, st, et)) pts.push(p);
        if (eLL) pts.push([et, eLL[0], eLL[1]]);
        pts.sort((x, y) => x[0] - y[0]);

        const clean = cleanTrackPoints(pts);
        if (clean.length < 2) continue;
        let pathLen = 0;
        for (let i = 1; i < clean.length; i++) pathLen += haversineM([clean[i - 1][1], clean[i - 1][2]], [clean[i][1], clean[i][2]]);
        const dist = Number(a.distanceMeters) >= 30 ? Number(a.distanceMeters) : pathLen;
        if (dist < 30 && pathLen < 30) continue;

        trips.push({
          start: s.startTime,
          end: s.endTime,
          startMs: st,
          endMs: et,
          type: a.topCandidate?.type || "UNKNOWN",
          dist: Math.round(dist),
          pts: clean.map((p) => [+p[1].toFixed(5), +p[2].toFixed(5)]),
        });
      }
    }

    // Format 3: Legacy Google Takeout Semantic Location History (timelineObjects)
    else if (Array.isArray(json.timelineObjects) && json.timelineObjects.length) {
      for (const obj of json.timelineObjects) {
        if (obj.placeVisit) {
          const vll = parseAnyCoord(obj.placeVisit.location);
          if (vll) visitCoords.push(vll);
        }
        const a = obj.activitySegment;
        if (!a) continue;
        const st = parseAnyTimeMs(a.duration?.startTimestamp || a.duration?.startTimestampMs);
        const et = parseAnyTimeMs(a.duration?.endTimestamp || a.duration?.endTimestampMs);
        if (!Number.isFinite(st) || !Number.isFinite(et)) continue;
        const pts = [];
        const sLL = parseAnyCoord(a.startLocation);
        const eLL = parseAnyCoord(a.endLocation);
        if (sLL) pts.push([st, sLL[0], sLL[1]]);
        const rawList = a.simplifiedRawPath?.points || [];
        for (const p of rawList) {
          const ll = parseAnyCoord(p);
          const ms = parseAnyTimeMs(p.timestamp || p.timestampMs) || st;
          if (ll) pts.push([ms, ll[0], ll[1]]);
        }
        const wpList = a.waypointPath?.waypoints || [];
        for (let wi = 0; wi < wpList.length; wi++) {
          const ll = parseAnyCoord(wpList[wi]);
          const ms = st + ((et - st) * (wi + 1)) / (wpList.length + 1);
          if (ll) pts.push([ms, ll[0], ll[1]]);
        }
        if (eLL) pts.push([et, eLL[0], eLL[1]]);
        pts.sort((x, y) => x[0] - y[0]);

        const clean = cleanTrackPoints(pts);
        if (clean.length < 2) continue;
        let pathLen = 0;
        for (let i = 1; i < clean.length; i++) pathLen += haversineM([clean[i - 1][1], clean[i - 1][2]], [clean[i][1], clean[i][2]]);
        const dist = Number(a.distance) >= 30 ? Number(a.distance) : pathLen;
        if (dist < 30 && pathLen < 30) continue;

        trips.push({
          start: new Date(st).toISOString(),
          end: new Date(et).toISOString(),
          startMs: st,
          endMs: et,
          type: a.activityType || a.activities?.[0]?.activityType || "UNKNOWN",
          dist: Math.round(dist),
          pts: clean.map((p) => [+p[1].toFixed(5), +p[2].toFixed(5)]),
        });
      }
    }

    // Format 4: Legacy Google Takeout Records.json (locations array)
    else if (Array.isArray(json.locations) && json.locations.length) {
      const raw = [];
      for (const loc of json.locations) {
        if (loc.accuracy != null && loc.accuracy > 100) continue;
        const ll = parseAnyCoord(loc);
        const ms = parseAnyTimeMs(loc.timestamp || loc.timestampMs);
        if (ll && Number.isFinite(ms)) raw.push([ms, ll[0], ll[1]]);
      }
      raw.sort((a, b) => a[0] - b[0]);

      let cur = [];
      const flush = () => {
        const clean = cleanTrackPoints(cur);
        cur = [];
        if (clean.length < 2) return;
        let pathLen = 0;
        for (let i = 1; i < clean.length; i++) pathLen += haversineM([clean[i - 1][1], clean[i - 1][2]], [clean[i][1], clean[i][2]]);
        if (pathLen < 200) return;
        const st = clean[0][0], et = clean[clean.length - 1][0];
        trips.push({
          start: new Date(st).toISOString(),
          end: new Date(et).toISOString(),
          startMs: st,
          endMs: et,
          type: "UNKNOWN",
          dist: Math.round(pathLen),
          pts: clean.map((p) => [+p[1].toFixed(5), +p[2].toFixed(5)]),
        });
      };

      for (const p of raw) {
        if (cur.length && p[0] - cur[cur.length - 1][0] > 20 * 60 * 1000) flush();
        cur.push(p);
      }
      flush();
    }

    trips.sort((a, b) => a.startMs - b.startMs);
    trips.forEach((tr, i) => {
      tr.id = i + 1;
      tr.color = tripColor(i);
    });
    return { sourceName: fileName, hubs: clusterHubs(visitCoords), trips };
  }

  function populatePeriodDropdown() {
    const sel = $("periodSelect");
    sel.innerHTML = "";
    const addOpt = (val, txt) => {
      const o = document.createElement("option");
      o.value = val; o.textContent = txt; sel.appendChild(o);
    };

    if (!rawDataset.trips || !rawDataset.trips.length) {
      addOpt("all", "Belum ada data");
      sel.value = "all";
      state.period = "all";
      return;
    }

    const years = Array.from(new Set(rawDataset.trips.map((t) => (t.start || "").slice(0, 4)).filter((y) => /^\d{4}$/.test(y)))).sort();
    const months = Array.from(new Set(rawDataset.trips.map((t) => (t.start || "").slice(0, 7)).filter(Boolean))).sort();
    addOpt("all", `Semua Data (${rawDataset.trips.length} perjalanan)`);
    if (years.length > 1) {
      for (const y of years) {
        const cnt = rawDataset.trips.filter((t) => (t.start || "").startsWith(y)).length;
        addOpt(y, `Tahun ${y} (${cnt} perjalanan)`);
      }
    }
    for (const m of months) {
      const [yy, mm] = m.split("-");
      const cnt = rawDataset.trips.filter((t) => (t.start || "").startsWith(m)).length;
      const mIdx = parseInt(mm, 10) - 1;
      addOpt(m, `${BULAN[mIdx] || mm} ${yy} (${cnt} perjalanan)`);
    }

    // Otomatis deteksi hari perjalanan jauh (highlight >= 45 km) dari linimasa apa pun!
    const dayTotals = new Map();
    for (const tr of rawDataset.trips) {
      const dk = (tr.start || "").slice(0, 10);
      if (!dk) continue;
      dayTotals.set(dk, (dayTotals.get(dk) || 0) + (tr.dist || 0));
    }
    const highlights = Array.from(dayTotals.entries())
      .filter(([, dist]) => dist >= 45000)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .sort((a, b) => a[0].localeCompare(b[0]));

    for (const [dk, dist] of highlights) {
      const ms = Date.parse(`${dk}T00:00:00+07:00`);
      const labelDate = Number.isFinite(ms) ? fmtShortDate(ms) : dk;
      addOpt(dk, `Highlight ${labelDate} (${fmtKm(dist)} km)`);
    }

    sel.value = "all";
    state.period = "all";
  }

  // ------------------------------------------------------------------
  // UI Wiring
  // ------------------------------------------------------------------
  function setStatus(msg) { $("status").textContent = msg; }

  function updateFileBadges() {
    const jf = $("jsonFileName");
    if (jf) {
      const has = activeTrips.length > 0;
      jf.textContent = has ? (rawDataset.sourceName || "linimasa.json") : "Kosong";
      jf.classList.toggle("has-file", has);
    }
  }

  function clearTimeline() {
    if (state.recording) stopRecording();
    pause();
    state.pausedAt = 0;
    rawDataset = { sourceName: "", hubs: [], trips: [], bounds: {} };
    $("jsonFile").value = "";
    populatePeriodDropdown();
    buildTimeline();
    updateFileBadges();
    setStatus("Linimasa dikosongkan. Pilih file linimasa (.json) untuk memulai.");
  }

  function saveCurrentTimelineJson() {
    if (!rawDataset.trips || !rawDataset.trips.length) {
      return setStatus("Belum ada linimasa untuk disimpan. Muat file .json terlebih dahulu.");
    }
    let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
    for (const tr of rawDataset.trips) {
      for (const p of tr.pts || []) {
        if (p[0] < minLat) minLat = p[0];
        if (p[0] > maxLat) maxLat = p[0];
        if (p[1] < minLng) minLng = p[1];
        if (p[1] > maxLng) maxLng = p[1];
      }
    }
    const payload = {
      format: "timeline-satelit-v1",
      sourceName: rawDataset.sourceName || "linimasa.json",
      savedAt: new Date().toISOString(),
      bounds: Number.isFinite(minLat) ? { minLat, maxLat, minLng, maxLng } : {},
      hubs: rawDataset.hubs || [],
      trips: rawDataset.trips,
    };
    const blob = new Blob([JSON.stringify(payload)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `linimasa-saved-${Date.now()}.json`;
    a.click();
    setStatus(`Linimasa (${rawDataset.trips.length} perjalanan) berhasil disimpan (${(blob.size / 1024).toFixed(1)} KB).`);
  }

  function readFileAsArrayBuffer(file) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result);
      fr.onerror = () => reject(fr.error || new Error("FileReader gagal membaca file"));
      fr.readAsArrayBuffer(file);
    });
  }

  function decodeBytesSmart(ab) {
    const u8 = new Uint8Array(ab);
    if (!u8.length) return "";
    // Auto-detect UTF-16LE / UTF-16BE / UTF-8 BOM
    let encoding = "utf-8";
    let start = 0;
    if (u8.length >= 2 && u8[0] === 0xff && u8[1] === 0xfe) { encoding = "utf-16le"; start = 2; }
    else if (u8.length >= 2 && u8[0] === 0xfe && u8[1] === 0xff) { encoding = "utf-16be"; start = 2; }
    else if (u8.length >= 3 && u8[0] === 0xef && u8[1] === 0xbb && u8[2] === 0xbf) { start = 3; }
    const txt = new TextDecoder(encoding).decode(start ? u8.subarray(start) : u8);
    return txt.replace(/^\uFEFF/, "").trim();
  }

  async function readTextRobust(file) {
    // 1. FileReader.readAsArrayBuffer (paling stabil untuk content:// URI di Chrome Android)
    try {
      const ab = await readFileAsArrayBuffer(file);
      if (ab && ab.byteLength > 0) return decodeBytesSmart(ab);
    } catch (e) { /* fallback */ }
    // 2. file.arrayBuffer()
    try {
      if (typeof file.arrayBuffer === "function") {
        const ab = await file.arrayBuffer();
        if (ab && ab.byteLength > 0) return decodeBytesSmart(ab);
      }
    } catch (e) { /* fallback */ }
    // 3. file.text()
    try {
      if (typeof file.text === "function") {
        const t = (await file.text()).replace(/^\uFEFF/, "").trim();
        if (t.length > 0) return t;
      }
    } catch (e) { /* fallback */ }
    return "";
  }

  async function loadTimelineFile(file) {
    if (!file) return;
    if (state.recording) stopRecording();
    const sizeLabel = file.size >= 1024 * 1024
      ? `${(file.size / (1024 * 1024)).toFixed(2)} MB`
      : `${(file.size / 1024).toFixed(1)} KB`;
    setStatus(`Membaca ${file.name} (${sizeLabel})…`);
    try {
      const text = await readTextRobust(file);
      if (!text) {
        throw new Error(
          `Browser menerima file kosong (0 KB) untuk "${file.name}".\n` +
          `Di HP Android, hal ini terjadi jika file dipilih dari tab "Terbaru/Recent", Google Drive, atau terblokir filter MIME .json.\n` +
          `Solusi: 1) Pilih lewat menu ☰ → Penyimpanan Internal → Download, ATAU 2) Ubah nama file dari .json menjadi .txt lalu pilih lagi.`
        );
      }
      const json = JSON.parse(text);
      const parsed = parseUploadedTimeline(json, file.name);
      if (!parsed.trips.length) {
        throw new Error("File JSON terbaca, tapi tidak ditemukan data perjalanan (semanticSegments / timelineObjects / locations / trips).");
      }
      rawDataset = parsed;
      populatePeriodDropdown();
      buildTimeline();
      updateFileBadges();
      pause();
      state.pausedAt = 0;
      state.dirty = true;
      setStatus(`Memuat peta satelit untuk ${parsed.trips.length} perjalanan (${fmtKm(totalDistM)} km)…`);

      // Warm coarse base pyramid + overview (Frame 0 thumbnail!) + dive-in landing tiles FIRST
      const camStart = sampleCameraLUT(introDur);
      const zCoarse = clamp(Math.floor(views.overall.zoom) - 1, 2, 7);
      const zOver = clamp(Math.round(views.overall.zoom), 3, 10);
      const zStart = clamp(tileZoomForCam(camStart.zoom) - 1, 3, 12);
      await warmBaseTilesForView([
        { cam: { wx: views.overall.wx, wy: views.overall.wy, zoom: zCoarse }, z: zCoarse, priority: 100 },
        { cam: { wx: views.overall.wx, wy: views.overall.wy, zoom: zOver }, z: zOver, priority: 95 },
        { cam: camStart, z: zStart, priority: 85 },
      ], 2500);

      restart();
      const hudAutoNote = isMonthlyHud() ? " • HUD otomatis mode Bulanan" : "";
      setStatus(`Berhasil memuat ${parsed.trips.length} perjalanan (${fmtKm(totalDistM)} km${hudAutoNote}) dari ${file.name} (${sizeLabel}).`);
    } catch (err) {
      setStatus("Gagal membaca file: " + err.message);
    }
  }

  $("playBtn").onclick = () => (state.playing ? pause() : play());
  $("stageWrap").onclick = (e) => {
    if (e.target.closest("#emptyOverlay")) return;
    state.playing ? pause() : play();
  };
  $("emptyPickBtn").onclick = () => $("jsonFile").click();
  $("saveJsonBtn").onclick = saveCurrentTimelineJson;
  $("clearBtn").onclick = clearTimeline;
  $("restartBtn").onclick = () => {
    if (!activeTrips.length) return setStatus("Pilih file linimasa (.json) terlebih dahulu.");
    restart();
  };
  $("recordBtn").onclick = () => (state.recording ? stopRecording() : startRecording());

  $("scrubber").oninput = (e) => {
    if (!activeTrips.length) return;
    state.scrubbing = true;
    const v = +e.target.value || 0;
    state.pausedAt = v;
    state.perfStart = performance.now() - v * 1000;
    state.dirty = true;
  };
  $("scrubber").onchange = () => { state.scrubbing = false; };

  $("periodSelect").onchange = (e) => {
    state.period = e.target.value;
    buildTimeline();
    if (activeTrips.length) restart();
  };
  $("cameraSelect").onchange = (e) => {
    state.cameraMode = e.target.value;
    buildTimeline();
    state.dirty = true;
  };
  $("durationRange").oninput = (e) => {
    state.duration = +e.target.value || 60;
    $("durationVal").textContent = `${state.duration} dtk`;
    buildTimeline();
  };
  $("zoomRange").oninput = (e) => {
    state.zoomOffset = +e.target.value || 0;
    const lbl = state.zoomOffset > 0.05 ? `+${state.zoomOffset.toFixed(1)}`
              : state.zoomOffset < -0.05 ? `${state.zoomOffset.toFixed(1)}`
              : "0.0";
    $("zoomVal").textContent = lbl;
    buildCameraLUT();
    state.dirty = true;
  };
  $("spreadRange").oninput = (e) => {
    state.spread = +e.target.value;
    $("spreadVal").textContent = state.spread.toFixed(1);
    initTrailCache();
    state.dirty = true;
  };
  $("dimRange").oninput = (e) => {
    state.dim = +e.target.value;
    $("dimVal").textContent = `${state.dim}%`;
    rebuildGradeGrad();
    state.dirty = true;
  };
  function updateRecordButtonText() {
    const isP = state.aspect === "9:16";
    $("exportTitle").textContent = `Export Peta Saja (${state.aspect} • 60fps)`;
    $("recordBtn").classList.remove("is-recording");
    $("recordBtn").textContent = `Rekam Map ${state.aspect} (${W}×${H} • 60fps)`;
    $("btnLandscape").classList.toggle("active", !isP);
    $("btnPortrait").classList.toggle("active", isP);
  }

  function setAspect(aspect) {
    if (state.recording) return setStatus("Hentikan rekaman dulu sebelum mengganti rasio layar.");
    const isPortrait = aspect === "9:16";
    state.aspect = isPortrait ? "9:16" : "16:9";
    W = isPortrait ? 1080 : 1920;
    H = isPortrait ? 1920 : 1080;
    HALF_W = W / 2;
    HALF_H = H / 2;
    canvas.width = W;
    canvas.height = H;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "medium";
    $("stageWrap").classList.toggle("portrait", isPortrait);
    if (isPortrait) {
      state.showHud = true;
      $("showHud").checked = true;
    }
    rebuildGradeGrad();
    updateRecordButtonText();
    buildTimeline();
    setStatus(
      activeTrips.length
        ? `Mode ${isPortrait ? "Portrait 9:16 (1080×1920)" : "Landscape 16:9 (1920×1080)"} aktif. Klik Rekam untuk export MP4 siap HP.`
        : `Mode ${isPortrait ? "Portrait 9:16" : "Landscape 16:9"} aktif. Pilih file linimasa (.json) untuk mulai.`
    );
  }

  $("btnLandscape").onclick = () => setAspect("16:9");
  $("btnPortrait").onclick = () => setAspect("9:16");

  $("showLabels").onchange = (e) => { state.showLabels = e.target.checked; state.dirty = true; };
  $("showHubs").onchange = (e) => { state.showHubs = e.target.checked; state.dirty = true; };
  $("showHud").onchange = (e) => { state.showHud = e.target.checked; state.dirty = true; };
  if ($("hudDateMode")) {
    $("hudDateMode").onchange = (e) => {
      state.hudDateMode = e.target.value || "auto";
      state.dirty = true;
      const eff = isMonthlyHud() ? "Bulanan (Januari 2026)" : "Harian (21 November 2026)";
      setStatus(`Format HUD: ${state.hudDateMode === "auto" ? `Otomatis → ${eff}` : eff}.`);
    };
  }

  function clearAudioTrack() {
    bgAudio.pause();
    bgAudio.removeAttribute("src");
    bgAudio.load();
    state.hasAudio = false;
    $("audioFile").value = "";
    if ($("audioFileName")) {
      $("audioFileName").textContent = "Tanpa musik";
      $("audioFileName").classList.remove("has-audio");
    }
    if ($("clearAudioBtn")) $("clearAudioBtn").classList.add("hidden");
    setStatus("Musik latar dihapus.");
  }

  $("audioFile").onchange = (e) => {
    const f = e.target.files[0];
    if (!f) return;
    bgAudio.src = URL.createObjectURL(f);
    state.hasAudio = true;
    if ($("audioFileName")) {
      $("audioFileName").textContent = f.name;
      $("audioFileName").classList.add("has-audio");
    }
    if ($("clearAudioBtn")) $("clearAudioBtn").classList.remove("hidden");
    setStatus(`Musik latar dimuat: ${f.name} (ikut terekam saat Export Video).`);
  };

  if ($("clearAudioBtn")) $("clearAudioBtn").onclick = clearAudioTrack;

  // Mobile segmented tabs switcher
  if (typeof document.querySelectorAll === "function") {
    const tabs = document.querySelectorAll(".panel-tab");
    const panels = document.querySelectorAll(".ctrl-card[data-panel]");
    tabs.forEach((tab) => {
      tab.onclick = () => {
        const target = tab.dataset.tab;
        tabs.forEach((t) => {
          const on = t === tab;
          t.classList.toggle("active", on);
          t.setAttribute("aria-selected", on ? "true" : "false");
        });
        panels.forEach((p) => p.classList.toggle("tab-active", p.dataset.panel === target));
      };
    });
  }

  $("jsonFile").onchange = (e) => {
    const f = e.target.files[0];
    if (f) loadTimelineFile(f);
    e.target.value = "";
  };

  // Guide modal (Cara Ekspor Google Maps Timeline Android & iOS)
  const guideModal = $("guideModal");
  function setGuideTab(platform) {
    if (typeof document.querySelectorAll !== "function") return;
    document.querySelectorAll(".guide-tab").forEach((b) => {
      const on = b.dataset.guide === platform;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    document.querySelectorAll(".guide-pane").forEach((p) => {
      p.classList.toggle("active", p.dataset.guidePane === platform);
    });
  }
  function openGuideModal() {
    if (!guideModal) return;
    const isIOS = typeof navigator !== "undefined" && /iPad|iPhone|iPod/i.test(navigator.userAgent || "");
    setGuideTab(isIOS ? "ios" : "android");
    guideModal.classList.remove("hidden");
  }
  function closeGuideModal() {
    if (guideModal) guideModal.classList.add("hidden");
  }
  if ($("openGuideBtn")) $("openGuideBtn").onclick = openGuideModal;
  if ($("emptyGuideBtn")) $("emptyGuideBtn").onclick = openGuideModal;
  if ($("closeGuideBtn")) $("closeGuideBtn").onclick = closeGuideModal;
  if (guideModal) {
    guideModal.onclick = (e) => { if (e.target === guideModal) closeGuideModal(); };
  }
  if (typeof document.querySelectorAll === "function") {
    document.querySelectorAll(".guide-tab").forEach((b) => {
      b.onclick = () => setGuideTab(b.dataset.guide);
    });
  }

  // Drag & Drop JSON anywhere on the page
  const appRoot = $("appRoot");
  window.addEventListener("dragover", (e) => {
    e.preventDefault();
    appRoot.classList.add("drag-over");
  });
  window.addEventListener("dragleave", (e) => {
    if (e.relatedTarget === null) appRoot.classList.remove("drag-over");
  });
  window.addEventListener("drop", (e) => {
    e.preventDefault();
    appRoot.classList.remove("drag-over");
    const f = e.dataTransfer?.files?.[0];
    if (f) loadTimelineFile(f);
  });

  window.addEventListener("keydown", (e) => {
    if (e.code === "Escape" && guideModal && !guideModal.classList.contains("hidden")) {
      closeGuideModal();
      return;
    }
    if (["INPUT", "SELECT", "TEXTAREA"].includes(e.target.tagName)) return;
    if (e.code === "Space") {
      e.preventDefault();
      state.playing ? pause() : play();
    }
  });

  window.addEventListener("online", () => {
    consecutiveTileErrs = 0;
    tileErrNotified = false;
    for (const e of tileCache.values()) {
      if (e.status === "err") {
        e.retryAfter = 0;
        e.attempts = 0;
      }
    }
    state.dirty = true;
    pumpTileQueue();
  });

  // ------------------------------------------------------------------
  // Boot
  // ------------------------------------------------------------------
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "low";
  rebuildGradeGrad();
  populatePeriodDropdown();
  const urlRatio = new URLSearchParams(location.search).get("ratio");
  if (urlRatio === "9:16" || urlRatio === "portrait") {
    setAspect("9:16");
  } else {
    updateRecordButtonText();
    buildTimeline();
  }

  if (activeTrips.length) {
    $("playBtn").textContent = "⏸ Pause";
    play(0);
    setStatus("Siap! Pilih 16:9 Landscape atau 9:16 Portrait, lalu klik Rekam untuk export MP4 siap HP.");
  } else {
    $("playBtn").textContent = "▶ Play";
    setStatus("Belum ada linimasa dimuat. Pilih atau tarik file .json ke area peta.");
  }
  updateFileBadges();

  // Warm overview satellite tiles for initial viewport
  const bootZ = clamp(Math.round(views.overall.zoom), 4, 10);
  for (const t of visibleTilesForCam({ wx: views.overall.wx, wy: views.overall.wy, zoom: bootZ }, "sat", bootZ)) {
    getTile(t.layer, t.z, t.x, t.y, 90, false);
  }
  requestAnimationFrame(loop);
})();
