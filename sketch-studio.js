(function (root) {
  'use strict';

  const DEFAULT_COLOR = '#ffd166';
  const TIER_LUMA = { 1: 1.0, 2: 0.84, 3: 0.68 };
  const SWATCH_COLORS = [
    '#ffd166', // Vàng rực (Hero)
    '#ff9f43', // Hổ phách ấm
    '#ff5c8a', // Hồng đào / Sen
    '#5ce1e6', // Lam ngọc Vịnh
    '#7bf1a8', // Ngọc lục bảo
    '#a78bfa', // Tím hoàng gia
    '#ff6b6b', // Đỏ son
    '#f4f8ff', // Trắng kim cương
  ];

  let nextStrokeId = 1;
  function mkId() { return 's' + (nextStrokeId++); }

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

  function hexToRgb(hex) {
    const h = /^#[0-9a-f]{6}$/i.test(hex || '') ? hex : DEFAULT_COLOR;
    return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  }

  function rgbToHex(r, g, b) {
    const c = (x) => clamp(Math.round(x), 0, 255).toString(16).padStart(2, '0');
    return '#' + c(r) + c(g) + c(b);
  }

  function scaleHexLuminance(hex, factor) {
    const [r, g, b] = hexToRgb(hex);
    return rgbToHex(r * factor, g * factor, b * factor);
  }

  function boostLedHex(r, g, b) {
    const mx = Math.max(r, g, b, 1);
    const mn = Math.min(r, g, b);
    // Boost saturation & ensure bright night-sky LED luminance (>= 150)
    const targetMax = Math.max(170, Math.min(255, mx * 1.18));
    const k = targetMax / mx;
    const mid = (r + g + b) / 3;
    const sat = mn < mx ? 1.18 : 1.0;
    const rr = clamp(mid + (r - mid) * sat, 0, 255) * k;
    const gg = clamp(mid + (g - mid) * sat, 0, 255) * k;
    const bb = clamp(mid + (b - mid) * sat, 0, 255) * k;
    return rgbToHex(rr, gg, bb);
  }

  // Smooth Catmull-Rom curve sampler (returns [[u,v], ...])
  function catmullRom(ctrlPts, samplesPerSeg = 14, closed = false) {
    const n = ctrlPts.length;
    if (n < 2) return ctrlPts.map(p => [p[0], p[1]]);
    const out = [];
    const segs = closed ? n : n - 1;
    const get = (i) => closed ? ctrlPts[((i % n) + n) % n] : ctrlPts[clamp(i, 0, n - 1)];
    for (let i = 0; i < segs; i++) {
      const p0 = get(i - 1), p1 = get(i), p2 = get(i + 1), p3 = get(i + 2);
      const steps = i === segs - 1 && !closed ? samplesPerSeg : samplesPerSeg;
      for (let s = 0; s < steps; s++) {
        const t = s / steps;
        const t2 = t * t, t3 = t2 * t;
        const u = 0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
        const v = 0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
        out.push([u, v]);
      }
    }
    if (!closed) out.push([ctrlPts[n - 1][0], ctrlPts[n - 1][1]]);
    return out;
  }

  // Ramer-Douglas-Peucker simplification
  function rdpSimplify(pts, eps) {
    if (pts.length <= 2) return pts.slice();
    const a = pts[0], b = pts[pts.length - 1];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const len = Math.hypot(dx, dy);
    let maxD = -1, idx = -1;
    for (let i = 1; i < pts.length - 1; i++) {
      const p = pts[i];
      const d = len > 1e-8 ? Math.abs(dy * p[0] - dx * p[1] + b[0] * a[1] - b[1] * a[0]) / len : Math.hypot(p[0] - a[0], p[1] - a[1]);
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD > eps && idx > 0) {
      const left = rdpSimplify(pts.slice(0, idx + 1), eps);
      const right = rdpSimplify(pts.slice(idx), eps);
      return left.slice(0, -1).concat(right);
    }
    return [a, b];
  }

  // Corner-preserving 1-pass Chaikin smoothing
  function smoothCornerPreserving(pts, cornerDeg = 38) {
    if (pts.length < 3) return pts.slice();
    const cosThresh = Math.cos((cornerDeg * Math.PI) / 180);
    const corners = new Set([0, pts.length - 1]);
    for (let i = 1; i < pts.length - 1; i++) {
      const v1x = pts[i][0] - pts[i - 1][0], v1y = pts[i][1] - pts[i - 1][1];
      const v2x = pts[i + 1][0] - pts[i][0], v2y = pts[i + 1][1] - pts[i][1];
      const l1 = Math.hypot(v1x, v1y), l2 = Math.hypot(v2x, v2y);
      if (l1 > 1e-6 && l2 > 1e-6) {
        const dot = (v1x * v2x + v1y * v2y) / (l1 * l2);
        if (dot < cosThresh) corners.add(i);
      }
    }
    const out = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const p = pts[i], q = pts[i + 1];
      if (corners.has(i)) out.push([p[0], p[1]]);
      else out.push([p[0] * 0.75 + q[0] * 0.25, p[1] * 0.75 + q[1] * 0.25]);
      if (!corners.has(i + 1)) {
        out.push([p[0] * 0.25 + q[0] * 0.75, p[1] * 0.25 + q[1] * 0.75]);
      }
    }
    out.push([pts[pts.length - 1][0], pts[pts.length - 1][1]]);
    return out;
  }

  function strokeArcLength(pts, closed, zScale = 0.80) {
    if (!pts || pts.length < 2) return 0;
    let sum = 0;
    for (let i = 1; i < pts.length; i++) {
      sum += Math.hypot(pts[i][0] - pts[i - 1][0], (pts[i][1] - pts[i - 1][1]) * zScale);
    }
    if (closed && pts.length > 2) {
      sum += Math.hypot(pts[0][0] - pts[pts.length - 1][0], (pts[0][1] - pts[pts.length - 1][1]) * zScale);
    }
    return sum;
  }

  // Split a polyline into corner-locked sub-chains (angle > 38 deg)
  function splitAtCorners(pts, closed, cornerDeg = 38) {
    if (pts.length < 2) return [pts];
    const work = closed ? pts.concat([pts[0]]) : pts.slice();
    const cosThresh = Math.cos((cornerDeg * Math.PI) / 180);
    const chains = [];
    let cur = [work[0]];
    for (let i = 1; i < work.length - 1; i++) {
      cur.push(work[i]);
      const v1x = work[i][0] - work[i - 1][0], v1y = work[i][1] - work[i - 1][1];
      const v2x = work[i + 1][0] - work[i][0], v2y = work[i + 1][1] - work[i][1];
      const l1 = Math.hypot(v1x, v1y), l2 = Math.hypot(v2x, v2y);
      if (l1 > 1e-6 && l2 > 1e-6) {
        const dot = (v1x * v2x + v1y * v2y) / (l1 * l2);
        if (dot < cosThresh) {
          chains.push(cur);
          cur = [work[i]];
        }
      }
    }
    cur.push(work[work.length - 1]);
    chains.push(cur);
    return chains;
  }

  // Resample a single open sub-chain at exact equal ellipsoid-metric arc intervals (r_xy / r_z = 0.80)
  function sampleChainEqualArc(chain, stepNorm, includeStart, includeEnd, zScale = 0.80) {
    const n = chain.length;
    if (n === 0) return [];
    if (n === 1) return includeStart ? [[chain[0][0], chain[0][1]]] : [];
    const cum = new Float64Array(n);
    for (let i = 1; i < n; i++) {
      cum[i] = cum[i - 1] + Math.hypot(chain[i][0] - chain[i - 1][0], (chain[i][1] - chain[i - 1][1]) * zScale);
    }
    const total = cum[n - 1];
    if (total < 1e-7) return includeStart ? [[chain[0][0], chain[0][1]]] : [];
    const m = Math.max(1, Math.round(total / Math.max(1e-5, stepNorm)));
    const out = [];
    let segIdx = 0;
    const kStart = includeStart ? 0 : 1;
    const kEnd = includeEnd ? m : m - 1;
    for (let k = kStart; k <= kEnd; k++) {
      const targetS = (k / m) * total;
      while (segIdx < n - 2 && cum[segIdx + 1] < targetS) segIdx++;
      const s0 = cum[segIdx], s1 = cum[segIdx + 1];
      const u = s1 > s0 ? clamp((targetS - s0) / (s1 - s0), 0, 1) : 0;
      out.push([
        chain[segIdx][0] + (chain[segIdx + 1][0] - chain[segIdx][0]) * u,
        chain[segIdx][1] + (chain[segIdx + 1][1] - chain[segIdx][1]) * u,
      ]);
    }
    return out;
  }

  // Corner-Locked Equal Arc-Length Resampler + Junction Pruning + Ellipsoid Relaxation
  function resampleSketchToDrones(strokes, opts = {}) {
    const targetN = clamp(Math.round(opts.targetN || 400), 100, 1000);
    const minDistM = clamp(Number(opts.minDistM) || 2.20, 1.8, 4.0);
    const autoScale = opts.autoScale !== false;
    const manualHeightM = clamp(Number(opts.manualHeightM) || 84, 35, 180);
    const minZ = 26.0;

    const validStrokes = (strokes || []).filter(s => Array.isArray(s.points) && s.points.length > 0);
    if (!validStrokes.length) {
      return {
        drones: [],
        metrics: {
          count: 0, targetN, medianNN1: 0, minEuclid: 0, minEllip: 0,
          cv: 0, linePct: 0, clumpPct: 0, prunedCount: 0,
          venueSpan: { W: 0, D: 0, H: 0 }, tierCounts: [0, 0, 0], scaleM: 80, stepM: minDistM,
        },
      };
    }

    // Compute normalized bounding box across all strokes
    let uMin = Infinity, uMax = -Infinity, vMin = Infinity, vMax = -Infinity;
    let totalLineLen = 0, totalDotCount = 0;
    for (const s of validStrokes) {
      for (const p of s.points) {
        if (p[0] < uMin) uMin = p[0]; if (p[0] > uMax) uMax = p[0];
        if (p[1] < vMin) vMin = p[1]; if (p[1] > vMax) vMax = p[1];
      }
      if (s.isDots || s.points.length === 1) totalDotCount += s.points.length;
      else totalLineLen += strokeArcLength(s.points, s.closed);
    }
    const uSpan = Math.max(0.08, uMax - uMin);
    const vSpan = Math.max(0.08, vMax - vMin);
    const uCenter = 0.5 * (uMin + uMax);

    // Determine metric scaleM (meters per 1.0 normalized unit)
    const lineBudget = Math.max(20, targetN - Math.min(totalDotCount, Math.floor(targetN * 0.35)));
    let scaleM;
    if (autoScale && totalLineLen > 1e-4) {
      const idealScale = (lineBudget * minDistM * 1.12) / totalLineLen;
      // Keep figure within sensible outdoor height [55m .. 205m] so 400+ drones fit cleanly
      const minScale = 55 / vSpan;
      const maxScale = 205 / vSpan;
      scaleM = clamp(idealScale, minScale, maxScale);
    } else {
      scaleM = manualHeightM / vSpan;
    }

    const rXy = minDistM;
    const rZ = minDistM * 1.25;
    const invXy2 = 1 / (rXy * rXy);
    const invZ2 = 1 / (rZ * rZ);

    // Sort strokes strictly by tier priority: Tier 1 -> Tier 2 -> Tier 3
    const ordered = validStrokes.slice().sort((a, b) => (a.tier || 1) - (b.tier || 1));

    function runPass(stepM) {
      const stepNorm = stepM / Math.max(1e-4, scaleM);
      const placed = [];
      let prunedCount = 0;

      const tryPlace = (u, v, stroke) => {
        const x = (u - uCenter) * scaleM;
        const y = Number(stroke.depthM) || 0;
        const z = minZ + (vMax - v) * scaleM;
        for (let i = 0; i < placed.length; i++) {
          const q = placed[i];
          const dx = x - q.x, dy = y - q.y, dz = z - q.z;
          if ((dx * dx + dy * dy) * invXy2 + dz * dz * invZ2 < 1.0) {
            prunedCount++;
            return false;
          }
        }
        const tier = stroke.tier || 1;
        const color = scaleHexLuminance(stroke.color || DEFAULT_COLOR, TIER_LUMA[tier] || 1.0);
        placed.push({ x, y, z, color, tier, strokeId: stroke.id, isDot: Boolean(stroke.isDots || stroke.points.length === 1), u, v });
        return true;
      };

      for (const s of ordered) {
        if (s.isDots || s.points.length === 1) {
          for (const p of s.points) tryPlace(p[0], p[1], s);
          continue;
        }
        const chains = splitAtCorners(s.points, Boolean(s.closed), 38);
        for (let ci = 0; ci < chains.length; ci++) {
          const ch = chains[ci];
          const includeEnd = !(s.closed && ci === chains.length - 1);
          const pts = sampleChainEqualArc(ch, stepNorm, true, includeEnd);
          for (const p of pts) tryPlace(p[0], p[1], s);
        }
      }
      return { placed, prunedCount };
    }

    // 4-step iterative step convergence to targetN (floor strictly > minDistM to avoid self-pruning)
    let stepM = totalLineLen > 1e-4 ? Math.max(minDistM * 1.04, (totalLineLen * scaleM) / Math.max(10, lineBudget)) : minDistM * 1.05;
    let best = runPass(stepM);
    for (let iter = 0; iter < 4; iter++) {
      const diff = best.placed.length - targetN;
      if (Math.abs(diff) <= 2) break;
      const ratio = best.placed.length / Math.max(1, targetN);
      const nextStep = clamp(stepM * Math.pow(ratio, 0.85), minDistM * 1.03, minDistM * 4.5);
      if (Math.abs(nextStep - stepM) < 0.01) break;
      stepM = nextStep;
      best = runPass(stepM);
    }

    let drones = best.placed;
    // Trim lowest-priority excess if slightly above targetN
    if (drones.length > targetN) {
      const keep = [];
      const dropNeeded = drones.length - targetN;
      let dropped = 0;
      // Drop from Tier 3 / end of strokes first so Tier 1 silhouette stays 100% intact
      for (let tierTarget = 3; tierTarget >= 1 && dropped < dropNeeded; tierTarget--) {
        for (let i = drones.length - 1; i >= 0 && dropped < dropNeeded; i--) {
          if (drones[i] && drones[i].tier === tierTarget) {
            drones[i] = null;
            dropped++;
          }
        }
      }
      for (const d of drones) if (d) keep.push(d);
      drones = keep;
    }

    // Light 12-iteration pairwise ellipsoid relaxation to ensure minEuclid >= minDistM & minEllip >= 1.01
    const n = drones.length;
    const minRxy = minDistM * 1.02;
    const minRz = minDistM * 1.28;
    for (let it = 0; it < 12 && n > 1; it++) {
      let moved = false;
      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
          const a = drones[i], b = drones[j];
          const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
          const ell2 = (dx * dx + dy * dy) / (minRxy * minRxy) + (dz * dz) / (minRz * minRz);
          if (ell2 < 1.0) {
            const ell = Math.sqrt(Math.max(1e-8, ell2));
            const push = (1.02 - ell) * 0.5;
            const nx = dx / Math.max(1e-4, ell), ny = dy / Math.max(1e-4, ell), nz = dz / Math.max(1e-4, ell);
            a.x -= nx * push * 0.5; a.y -= ny * push * 0.5; a.z = Math.max(minZ, a.z - nz * push * 0.5);
            b.x += nx * push * 0.5; b.y += ny * push * 0.5; b.z = Math.max(minZ, b.z + nz * push * 0.5);
            moved = true;
          }
        }
      }
      if (!moved) break;
    }

    // Compute live optical & geometric quality telemetry
    let minEuclid = Infinity, minEllip = Infinity;
    let xMin = Infinity, xMax = -Infinity, yMin = Infinity, yMax = -Infinity, zMin = Infinity, zMax = -Infinity;
    const nn1 = new Float64Array(n);
    const tierCounts = [0, 0, 0];

    for (let i = 0; i < n; i++) {
      const a = drones[i];
      tierCounts[clamp((a.tier || 1) - 1, 0, 2)]++;
      if (a.x < xMin) xMin = a.x; if (a.x > xMax) xMax = a.x;
      if (a.y < yMin) yMin = a.y; if (a.y > yMax) yMax = a.y;
      if (a.z < zMin) zMin = a.z; if (a.z > zMax) zMax = a.z;
      let bestD = Infinity;
      for (let j = 0; j < n; j++) {
        if (i === j) continue;
        const b = drones[j];
        const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
        const d = Math.hypot(dx, dy, dz);
        if (d < bestD) bestD = d;
        if (j > i) {
          if (d < minEuclid) minEuclid = d;
          const ell = Math.sqrt((dx * dx + dy * dy) / (2.0 * 2.0) + (dz * dz) / (2.6 * 2.6));
          if (ell < minEllip) minEllip = ell;
        }
      }
      nn1[i] = Number.isFinite(bestD) ? bestD : 0;
    }

    const lineNN = [];
    for (let i = 0; i < n; i++) {
      if (!drones[i].isDot) lineNN.push(nn1[i]);
    }
    const cvArr = lineNN.length >= 6 ? lineNN : Array.from(nn1);
    const sortedNN = cvArr.slice().sort((a, b) => a - b);
    const medianNN1 = sortedNN.length ? sortedNN[Math.floor(sortedNN.length / 2)] : 0;
    let meanNN = 0;
    for (let i = 0; i < cvArr.length; i++) meanNN += cvArr[i];
    meanNN = cvArr.length ? meanNN / cvArr.length : 0;
    let varNN = 0;
    for (let i = 0; i < cvArr.length; i++) { const d = cvArr[i] - meanNN; varNN += d * d; }
    const cv = meanNN > 1e-6 ? Math.sqrt(varNN / cvArr.length) / meanNN : 0;

    // Local neighbor degree within 1.45 * medianNN1
    const rad = Math.max(minDistM * 1.35, medianNN1 * 1.45);
    let lineOrEnd = 0, clumps = 0;
    for (let i = 0; i < n; i++) {
      const a = drones[i];
      let deg = 0;
      for (let j = 0; j < n; j++) {
        if (i === j) continue;
        const b = drones[j];
        if (Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) < rad) deg++;
      }
      if (deg <= 2) lineOrEnd++;
      if (deg >= 4) clumps++;
    }

    return {
      drones,
      metrics: {
        count: n,
        targetN,
        medianNN1,
        minEuclid: Number.isFinite(minEuclid) ? minEuclid : 0,
        minEllip: Number.isFinite(minEllip) ? minEllip : 0,
        cv,
        linePct: n ? (lineOrEnd / n) * 100 : 0,
        clumpPct: n ? (clumps / n) * 100 : 0,
        prunedCount: best.prunedCount,
        venueSpan: {
          W: n ? xMax - xMin : 0,
          D: n ? yMax - yMin : 0,
          H: n ? zMax - zMin : 0,
        },
        tierCounts,
        scaleM,
        stepM,
      },
    };
  }

  // --- Cách B: Browser Zhang-Suen Skeletonization + Centerline Polyline Extractor ---
  function zhangSuenThin(bin, w, h) {
    const img = new Uint8Array(bin);
    let changed = true;
    let iter = 0;
    const toZero = [];
    while (changed && iter < 40) {
      changed = false;
      iter++;
      for (let step = 0; step < 2; step++) {
        toZero.length = 0;
        for (let y = 1; y < h - 1; y++) {
          const row = y * w;
          for (let x = 1; x < w - 1; x++) {
            const idx = row + x;
            if (!img[idx]) continue;
            const p2 = img[idx - w], p3 = img[idx - w + 1], p4 = img[idx + 1], p5 = img[idx + w + 1];
            const p6 = img[idx + w], p7 = img[idx + w - 1], p8 = img[idx - 1], p9 = img[idx - w - 1];
            const B = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
            if (B < 2 || B > 6) continue;
            let A = 0;
            if (!p2 && p3) A++; if (!p3 && p4) A++; if (!p4 && p5) A++; if (!p5 && p6) A++;
            if (!p6 && p7) A++; if (!p7 && p8) A++; if (!p8 && p9) A++; if (!p9 && p2) A++;
            if (A !== 1) continue;
            if (step === 0) {
              if (p2 * p4 * p6 !== 0 || p4 * p6 * p8 !== 0) continue;
            } else {
              if (p2 * p4 * p8 !== 0 || p2 * p6 * p8 !== 0) continue;
            }
            toZero.push(idx);
          }
        }
        if (toZero.length) {
          changed = true;
          for (let k = 0; k < toZero.length; k++) img[toZero[k]] = 0;
        }
      }
    }
    return img;
  }

  function traceImageToStrokes(imgEl, opts = {}) {
    const maxDim = 280;
    const natW = imgEl.naturalWidth || imgEl.width || 280;
    const natH = imgEl.naturalHeight || imgEl.height || 280;
    const s = Math.min(1, maxDim / Math.max(natW, natH));
    const w = Math.max(32, Math.round(natW * s));
    const h = Math.max(32, Math.round(natH * s));

    const off = document.createElement('canvas');
    off.width = w; off.height = h;
    const c = off.getContext('2d', { willReadFrequently: true });
    c.fillStyle = '#000000';
    c.fillRect(0, 0, w, h);
    c.drawImage(imgEl, 0, 0, w, h);
    const data = c.getImageData(0, 0, w, h).data;

    const luma = new Float32Array(w * h);
    let borderSum = 0, borderN = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const lv = (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / 255;
        luma[y * w + x] = lv;
        if (x < 3 || x >= w - 3 || y < 3 || y >= h - 3) { borderSum += lv; borderN++; }
      }
    }
    const borderMean = borderSum / Math.max(1, borderN);
    let mode = opts.mode || 'auto';
    if (mode === 'auto') {
      if (borderMean < 0.25) mode = 'white_on_black';
      else if (borderMean > 0.75) mode = 'black_on_white';
      else mode = 'sobel';
    }

    const thresh = clamp(Number(opts.threshold) || 0.36, 0.10, 0.85);
    const bin = new Uint8Array(w * h);
    if (mode === 'white_on_black') {
      for (let i = 0; i < luma.length; i++) if (luma[i] >= thresh) bin[i] = 1;
    } else if (mode === 'black_on_white') {
      for (let i = 0; i < luma.length; i++) if (1.0 - luma[i] >= thresh) bin[i] = 1;
    } else {
      // Sobel edge magnitude
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const i = y * w + x;
          const gx = -luma[i - w - 1] - 2 * luma[i - 1] - luma[i + w - 1] + luma[i - w + 1] + 2 * luma[i + 1] + luma[i + w + 1];
          const gy = -luma[i - w - 1] - 2 * luma[i - w] - luma[i - w + 1] + luma[i + w - 1] + 2 * luma[i + w] + luma[i + w + 1];
          if (Math.hypot(gx, gy) >= thresh * 1.45) bin[i] = 1;
        }
      }
    }

    const skel = zhangSuenThin(bin, w, h);

    // 8-neighbor offsets (4-connected first so L-corner stair steps stay smooth single curves)
    const dirs = [[0, -1], [1, 0], [0, 1], [-1, 0], [-1, -1], [1, -1], [1, 1], [-1, 1]];
    const nbrCount = new Uint8Array(w * h);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const idx = y * w + x;
        if (!skel[idx]) continue;
        let cnt = 0;
        for (const [dx, dy] of dirs) if (skel[(y + dy) * w + (x + dx)]) cnt++;
        nbrCount[idx] = cnt;
      }
    }

    // Continuous tangent-guided polyline tracer (immune to 8-connected L-corner splits)
    const visited = new Uint8Array(w * h);
    const chains = [];

    const traceFrom = (startIdx) => {
      const pts = [[startIdx % w, Math.floor(startIdx / w)]];
      visited[startIdx] = 1;
      let cur = startIdx;
      let prevDx = 0, prevDy = 0;
      let guard = 0;
      while (guard++ < 6000) {
        const cx = cur % w, cy = Math.floor(cur / w);
        let best = -1, bestScore = -1e9, bestDx = 0, bestDy = 0;
        for (const [dx, dy] of dirs) {
          const nx = cx + dx, ny = cy + dy;
          if (nx <= 0 || nx >= w - 1 || ny <= 0 || ny >= h - 1) continue;
          const ni = ny * w + nx;
          if (skel[ni] && !visited[ni]) {
            const stepLen = Math.hypot(dx, dy);
            const align = (prevDx || prevDy) ? (dx * prevDx + dy * prevDy) / stepLen : 0;
            const score = align * 2.0 + (stepLen < 1.1 ? 0.35 : 0);
            if (score > bestScore) {
              bestScore = score;
              best = ni;
              bestDx = dx / stepLen;
              bestDy = dy / stepLen;
            }
          }
        }
        if (best < 0) break;
        visited[best] = 1;
        pts.push([best % w, Math.floor(best / w)]);
        cur = best;
        prevDx = bestDx;
        prevDy = bestDy;
      }
      return pts;
    };

    // Pass 1: Endpoints (deg === 1) first
    for (let i = 0; i < skel.length; i++) {
      if (skel[i] && !visited[i] && nbrCount[i] === 1) chains.push(traceFrom(i));
    }
    // Pass 2: Remaining curves / closed loops
    for (let i = 0; i < skel.length; i++) {
      if (skel[i] && !visited[i]) chains.push(traceFrom(i));
    }

    const minStrokePx = clamp(Number(opts.minStrokePx) || 10, 4, 50);
    const maxDimNorm = Math.max(w, h);
    const ox = (maxDimNorm - w) * 0.5;
    const oy = (maxDimNorm - h) * 0.5;

    const strokes = [];
    for (const ch of chains) {
      let len = 0;
      for (let i = 1; i < ch.length; i++) len += Math.hypot(ch[i][0] - ch[i - 1][0], ch[i][1] - ch[i - 1][1]);
      if (len < minStrokePx) continue;

      const closed = ch.length > 4 && Math.hypot(ch[0][0] - ch[ch.length - 1][0], ch[0][1] - ch[ch.length - 1][1]) < 2.5;
      const simp = rdpSimplify(ch, 1.6);
      const smooth = smoothCornerPreserving(simp, 38);
      if (smooth.length < 2) continue;

      // Sample average RGB along centerline
      let rSum = 0, gSum = 0, bSum = 0;
      for (const [px, py] of ch) {
        const ix = clamp(Math.round(px), 0, w - 1), iy = clamp(Math.round(py), 0, h - 1);
        const k = (iy * w + ix) * 4;
        rSum += data[k]; gSum += data[k + 1]; bSum += data[k + 2];
      }
      const hex = (mode === 'black_on_white')
        ? '#ffd166'
        : boostLedHex(rSum / ch.length, gSum / ch.length, bSum / ch.length);

      strokes.push({
        id: mkId(),
        points: smooth.map(([px, py]) => [(px + ox) / maxDimNorm, (py + oy) / maxDimNorm]),
        tier: len > maxDimNorm * 0.16 ? 1 : 2,
        color: hex,
        depthM: 0,
        closed,
        isDots: false,
        _len: len,
      });
    }
    strokes.sort((a, b) => b._len - a._len);
    for (let i = 0; i < strokes.length; i++) {
      strokes[i].tier = i < Math.max(2, Math.ceil(strokes.length * 0.4)) ? 1 : 2;
      delete strokes[i]._len;
    }
    return strokes;
  }

  // --- 3 Curated Studio Templates (Pure Line-Art + 2.5D Depth + Tier Luminance) ---
  function getTemplateStrokes(name) {
    const s = (pts, tier, color, depthM = 0, closed = false, isDots = false) => ({
      id: mkId(), points: pts, tier, color, depthM, closed, isDots,
    });

    if (name === 'woman') {
      // Flowing celestial woman sowing seeds (comparable to droneshow.gallery 400-drone silhouette)
      return [
        // Hair & Head silhouette
        s(catmullRom([[0.50, 0.13], [0.55, 0.11], [0.60, 0.14], [0.60, 0.21], [0.55, 0.24], [0.50, 0.22]], 10, false), 1, '#ffd166', -3),
        s(catmullRom([[0.50, 0.13], [0.43, 0.16], [0.39, 0.24], [0.34, 0.31], [0.27, 0.35]], 12, false), 1, '#ffd166', -5),
        s(catmullRom([[0.56, 0.13], [0.46, 0.20], [0.41, 0.29], [0.35, 0.37]], 10, false), 2, '#ff9f43', -4),
        // Face & neck accent
        s([[0.55, 0.16], [0.57, 0.19], [0.54, 0.23]], 2, '#ffe89c', -2),
        // Left arm reaching down sowing seeds
        s(catmullRom([[0.48, 0.26], [0.41, 0.36], [0.35, 0.46], [0.29, 0.56]], 12, false), 1, '#ffd166', 4),
        // Right arm holding seed basket/fold
        s(catmullRom([[0.58, 0.27], [0.67, 0.37], [0.71, 0.47], [0.64, 0.53], [0.55, 0.51]], 12, false), 1, '#ffd166', -4),
        // Outer flowing dress (left & right contours)
        s(catmullRom([[0.48, 0.27], [0.46, 0.42], [0.42, 0.58], [0.45, 0.74], [0.51, 0.87]], 14, false), 1, '#ffd166', 0),
        s(catmullRom([[0.58, 0.27], [0.63, 0.43], [0.73, 0.56], [0.68, 0.70], [0.58, 0.82]], 14, false), 1, '#ffd166', 2),
        // Dress inner wind folds (Tier 2 with negative space)
        s(catmullRom([[0.50, 0.36], [0.55, 0.47], [0.60, 0.60], [0.54, 0.76]], 12, false), 2, '#ff9f43', 5),
        s(catmullRom([[0.45, 0.53], [0.52, 0.62], [0.64, 0.65]], 10, false), 2, '#ff9f43', 6),
        s(catmullRom([[0.48, 0.72], [0.52, 0.80], [0.55, 0.89]], 8, false), 2, '#ff9f43', -2),
        // Falling golden seeds (Tier 3 lower-luminance accents)
        s([[0.27, 0.60], [0.24, 0.64], [0.29, 0.66], [0.22, 0.71], [0.27, 0.74], [0.31, 0.71], [0.20, 0.78], [0.25, 0.81], [0.18, 0.85], [0.29, 0.79], [0.23, 0.88]], 3, '#ff9f43', 7, false, true),
      ];
    }

    if (name === 'dragon') {
      // Clean Line-Art Lac Viet Dragon (S-curve spine/belly + sharp corner-locked horns/claws + pearl + waves)
      return [
        // Dorsal spine S-curve
        s(catmullRom([[0.22, 0.34], [0.30, 0.24], [0.42, 0.27], [0.53, 0.42], [0.66, 0.46], [0.78, 0.35], [0.85, 0.24]], 16, false), 1, '#ffd166', 0),
        // Ventral belly S-curve
        s(catmullRom([[0.21, 0.41], [0.30, 0.34], [0.40, 0.37], [0.51, 0.51], [0.65, 0.54], [0.77, 0.42], [0.85, 0.24]], 16, false), 1, '#ffd166', 2),
        // Dragon head & snout (sharp corners locked)
        s([[0.22, 0.34], [0.14, 0.33], [0.11, 0.38], [0.16, 0.41], [0.21, 0.41]], 1, '#ffe89c', -3),
        // Antler horns & mane spikes (sharp corners)
        s([[0.21, 0.31], [0.18, 0.21], [0.24, 0.16]], 2, '#ff9f43', -5),
        s([[0.24, 0.30], [0.25, 0.20], [0.31, 0.17]], 2, '#ff9f43', -4),
        // Whiskers & flame tail tip
        s(catmullRom([[0.12, 0.36], [0.08, 0.30], [0.11, 0.24]], 8, false), 2, '#ff6b6b', -4),
        s([[0.85, 0.24], [0.91, 0.19], [0.87, 0.29], [0.92, 0.32]], 2, '#ff6b6b', 3),
        // Front & back legs (sharp elbows/claws)
        s([[0.34, 0.36], [0.33, 0.47], [0.27, 0.52]], 2, '#ffd166', 5),
        s([[0.63, 0.53], [0.64, 0.63], [0.58, 0.67]], 2, '#ffd166', -5),
        // Sacred Pearl (circle)
        s(catmullRom([[0.12, 0.50], [0.15, 0.47], [0.18, 0.50], [0.15, 0.53]], 6, true), 1, '#5ce1e6', -6, true),
        // Clean Bay water wave ribbons
        s(catmullRom([[0.14, 0.77], [0.30, 0.73], [0.48, 0.79], [0.68, 0.73], [0.86, 0.77]], 14, false), 3, '#5ce1e6', 8),
        s(catmullRom([[0.22, 0.84], [0.40, 0.80], [0.58, 0.85], [0.78, 0.81]], 12, false), 3, '#5ce1e6', 12),
      ];
    }

    // Default: 'lotus' — 3D Layered Golden Lotus (clear 2.5D depth separation)
    return [
      // Center hero petal
      s(catmullRom([[0.50, 0.66], [0.43, 0.47], [0.45, 0.29], [0.50, 0.19], [0.55, 0.29], [0.57, 0.47], [0.50, 0.66]], 10, false), 1, '#ffe89c', -8),
      // Inner left & right petals
      s(catmullRom([[0.46, 0.67], [0.34, 0.53], [0.31, 0.34], [0.36, 0.25], [0.43, 0.37]], 10, false), 1, '#ffd166', -4),
      s(catmullRom([[0.54, 0.67], [0.66, 0.53], [0.69, 0.34], [0.64, 0.25], [0.57, 0.37]], 10, false), 1, '#ffd166', -4),
      // Outer spreading petals
      s(catmullRom([[0.43, 0.69], [0.26, 0.63], [0.17, 0.49], [0.22, 0.41], [0.33, 0.49]], 10, false), 1, '#ff5c8a', 4),
      s(catmullRom([[0.57, 0.69], [0.74, 0.63], [0.83, 0.49], [0.78, 0.41], [0.67, 0.49]], 10, false), 1, '#ff5c8a', 4),
      // Back crown petals (deeper Y = +10m)
      s(catmullRom([[0.38, 0.33], [0.41, 0.20], [0.46, 0.25]], 8, false), 2, '#ff9f43', 10),
      s(catmullRom([[0.62, 0.33], [0.59, 0.20], [0.54, 0.25]], 8, false), 2, '#ff9f43', 10),
      // Lotus base bowl & stem
      s(catmullRom([[0.28, 0.68], [0.40, 0.74], [0.50, 0.75], [0.60, 0.74], [0.72, 0.68]], 12, false), 2, '#ffd166', 0),
      s([[0.50, 0.75], [0.50, 0.87]], 2, '#7bf1a8', 0),
      // Water ripples & floating sparkles
      s(catmullRom([[0.18, 0.86], [0.38, 0.89], [0.62, 0.89], [0.82, 0.86]], 12, false), 3, '#5ce1e6', 8),
      s([[0.22, 0.28], [0.78, 0.28], [0.15, 0.62], [0.85, 0.62], [0.50, 0.13]], 3, '#ffe89c', -6, false, true),
    ];
  }

  // --- Skybrush-Safe vanhoa.points.v1 Show Builder (2-Opt Pairing + Transit Deconfliction) ---
  function deconflictTransitMidpoint(p0, p1, rXy = 2.15, rZ = 2.78) {
    const n = p0.length;
    const mid = p0.map((a, i) => [
      0.5 * (a[0] + p1[i][0]),
      0.5 * (a[1] + p1[i][1]),
      0.5 * (a[2] + p1[i][2]),
    ]);
    const invXy2 = 1 / (rXy * rXy);
    const invZ2 = 1 / (rZ * rZ);
    const evalPos = (idx, u) => {
      // Piecewise smoothstep: 0..0.5 (p0 -> mid), 0.5..1.0 (mid -> p1)
      if (u <= 0.5) {
        const t = u * 2;
        const s = t * t * (3 - 2 * t);
        return [
          p0[idx][0] + (mid[idx][0] - p0[idx][0]) * s,
          p0[idx][1] + (mid[idx][1] - p0[idx][1]) * s,
          p0[idx][2] + (mid[idx][2] - p0[idx][2]) * s,
        ];
      }
      const t = (u - 0.5) * 2;
      const s = t * t * (3 - 2 * t);
      return [
        mid[idx][0] + (p1[idx][0] - mid[idx][0]) * s,
        mid[idx][1] + (p1[idx][1] - mid[idx][1]) * s,
        mid[idx][2] + (p1[idx][2] - mid[idx][2]) * s,
      ];
    };

    const sampleUs = [0.12, 0.22, 0.32, 0.42, 0.50, 0.58, 0.68, 0.78, 0.88];
    for (let pass = 0; pass < 35; pass++) {
      let anyConflict = false;
      for (const u of sampleUs) {
        const segT = u <= 0.5 ? u * 2.0 : (u - 0.5) * 2.0;
        const segS = segT * segT * (3 - 2 * segT);
        const w = u <= 0.5 ? segS : (1.0 - segS); // exact smoothstep weight of midpoint at u
        const pts = new Array(n);
        for (let i = 0; i < n; i++) pts[i] = evalPos(i, u);
        for (let i = 0; i < n; i++) {
          const pi = pts[i];
          for (let j = i + 1; j < n; j++) {
            const pj = pts[j];
            const dx = pj[0] - pi[0], dy = pj[1] - pi[1], dz = pj[2] - pi[2];
            const ell2 = (dx * dx + dy * dy) * invXy2 + dz * dz * invZ2;
            if (ell2 < 1.0) {
              anyConflict = true;
              const ell = Math.sqrt(Math.max(1e-6, ell2));
              const push = ((1.06 - ell) * 0.55) / Math.max(0.25, w);
              let nx = dx, ny = dy, nz = dz;
              if (ell < 0.08) {
                // Break exact head-on tie using deterministic orthogonal Y/Z separation
                nx = ((i % 2) ? 1 : -1) * 0.6;
                ny = ((i % 3) - 1) * 1.4 + 0.8;
                nz = 1.1;
              }
              const len = Math.max(1e-4, Math.hypot(nx, ny, nz));
              nx /= len; ny /= len; nz /= len;
              mid[i][0] -= nx * push; mid[i][1] -= ny * push; mid[i][2] = Math.max(12, mid[i][2] - nz * push * 1.15);
              mid[j][0] += nx * push; mid[j][1] += ny * push; mid[j][2] = Math.max(12, mid[j][2] + nz * push * 1.15);
            }
          }
        }
      }
      if (!anyConflict) break;
    }
    return mid;
  }

  function buildShowFromSketch(res, showTitle) {
    const air = res.drones || [];
    const n = air.length;
    if (!n) throw Error('Hãy vẽ ít nhất 1 nét hoặc chọn mẫu phác thảo trước.');

    // Build ground launch grid at z = 0 (3.2m spacing)
    const spacing = 3.2;
    const cols = Math.ceil(Math.sqrt(n));
    const rows = Math.ceil(n / cols);
    const grid = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (grid.length >= n) break;
        grid.push({
          gx: (c - (cols - 1) * 0.5) * spacing,
          gy: (r - (rows - 1) * 0.5) * spacing,
          row: r,
        });
      }
    }

    // Initial pairing by (ax, az), then 2-opt Euclidean^2 chord minimization
    const airIdx = Array.from({ length: n }, (_, i) => i).sort((a, b) => air[a].x - air[b].x || air[a].z - air[b].z);
    const gridIdx = Array.from({ length: n }, (_, i) => i).sort((a, b) => grid[a].gx - grid[b].gx || grid[a].gy - grid[b].gy);
    const pairedGround = new Array(n);
    for (let k = 0; k < n; k++) pairedGround[airIdx[k]] = grid[gridIdx[k]];

    for (let pass = 0; pass < 8; pass++) {
      let swapped = false;
      for (let i = 0; i < n; i++) {
        const ai = air[i];
        let gi = pairedGround[i];
        for (let j = i + 1; j < n; j++) {
          const aj = air[j], gj = pairedGround[j];
          const cur = (gi.gx - ai.x) ** 2 + (gi.gy - ai.y) ** 2 + (ai.z - 20) ** 2
                    + (gj.gx - aj.x) ** 2 + (gj.gy - aj.y) ** 2 + (aj.z - 20) ** 2;
          const swp = (gj.gx - ai.x) ** 2 + (gj.gy - ai.y) ** 2 + (ai.z - 20) ** 2
                    + (gi.gx - aj.x) ** 2 + (gi.gy - aj.y) ** 2 + (aj.z - 20) ** 2;
          if (swp + 1e-4 < cur) {
            pairedGround[i] = gj;
            pairedGround[j] = gi;
            gi = gj;
            swapped = true;
          }
        }
      }
      if (!swapped) break;
    }

    // Staging layer directly above ground grid (pure vertical climb -> zero takeoff collision)
    const pStage = new Array(n);
    const pAir = new Array(n);
    for (let i = 0; i < n; i++) {
      const g = pairedGround[i], a = air[i];
      pStage[i] = [g.gx, g.gy, 18.0 + (g.row % 3) * 3.0];
      pAir[i] = [a.x, a.y, a.z];
    }

    // Ellipsoid-deconflicted transit midpoint for pStage <-> pAir (with safety margin)
    const pMid = deconflictTransitMidpoint(pStage, pAir, 2.34, 2.98);

    let maxDxy1 = 0, maxDzUp1 = 0, maxDzDn1 = 0;
    let maxDxy2 = 0, maxDzUp2 = 0, maxDzDn2 = 0;
    for (let i = 0; i < n; i++) {
      const s0 = pStage[i], m = pMid[i], a = pAir[i];
      maxDxy1 = Math.max(maxDxy1, Math.hypot(m[0] - s0[0], m[1] - s0[1]));
      maxDzUp1 = Math.max(maxDzUp1, Math.max(0, m[2] - s0[2]));
      maxDzDn1 = Math.max(maxDzDn1, Math.max(0, s0[2] - m[2]));
      maxDxy2 = Math.max(maxDxy2, Math.hypot(a[0] - m[0], a[1] - m[1]));
      maxDzUp2 = Math.max(maxDzUp2, Math.max(0, a[2] - m[2]));
      maxDzDn2 = Math.max(maxDzDn2, Math.max(0, m[2] - a[2]));
    }

    // Smoothstep peak v = 1.5 * delta / dt, peak a = 6 * delta / dt^2
    const safeSegDur = (dxy, dzUp, dzDn, minS) => Math.max(
      minS,
      Math.ceil(1.5 * dxy / 6.2),
      Math.ceil(1.5 * dzUp / 2.45),
      Math.ceil(1.5 * dzDn / 1.68),
      Math.ceil(Math.sqrt(6 * Math.hypot(dxy, Math.max(dzUp, dzDn)) / 3.0))
    );

    const tLift = safeSegDur(0, 24, 0, 15);
    const tHalfAsc = Math.max(safeSegDur(maxDxy1, maxDzUp1, maxDzDn1, 14), safeSegDur(maxDxy2, maxDzUp2, maxDzDn2, 14));
    const tHold = 22;
    const tHalfDes = Math.max(safeSegDur(maxDxy2, maxDzDn2, maxDzUp2, 16), safeSegDur(maxDxy1, maxDzDn1, maxDzUp1, 16));
    const tLand = safeSegDur(0, 0, 24, 19);

    const T1 = tLift;
    const Tm1 = T1 + tHalfAsc;
    const T2 = Tm1 + tHalfAsc;
    const T3 = T2 + Math.round(tHold * 0.5);
    const T4 = T2 + tHold;
    const Tm2 = T4 + tHalfDes;
    const T5 = Tm2 + tHalfDes;
    const T6 = T5 + tLand;

    const drones = air.map((a, i) => {
      const g = pairedGround[i];
      const s0 = pStage[i], m = pMid[i];
      const swayZ = 0.65 * Math.sin(a.x * 0.04);
      return {
        drone_id: i + 1,
        keyframes: [
          { time_s: 0, x: Number(g.gx.toFixed(3)), y: Number(g.gy.toFixed(3)), z: 0, color: '#2b4360' },
          { time_s: T1, x: Number(s0[0].toFixed(3)), y: Number(s0[1].toFixed(3)), z: Number(s0[2].toFixed(3)), color: '#5ce1e6' },
          { time_s: Tm1, x: Number(m[0].toFixed(3)), y: Number(m[1].toFixed(3)), z: Number(m[2].toFixed(3)), color: a.color },
          { time_s: T2, x: Number(a.x.toFixed(3)), y: Number(a.y.toFixed(3)), z: Number(a.z.toFixed(3)), color: a.color },
          { time_s: T3, x: Number(a.x.toFixed(3)), y: Number((a.y - 1.2).toFixed(3)), z: Number((a.z + swayZ).toFixed(3)), color: a.color },
          { time_s: T4, x: Number(a.x.toFixed(3)), y: Number(a.y.toFixed(3)), z: Number(a.z.toFixed(3)), color: a.color },
          { time_s: Tm2, x: Number(m[0].toFixed(3)), y: Number(m[1].toFixed(3)), z: Number(m[2].toFixed(3)), color: '#5ce1e6' },
          { time_s: T5, x: Number(s0[0].toFixed(3)), y: Number(s0[1].toFixed(3)), z: Number(s0[2].toFixed(3)), color: '#5ce1e6' },
          { time_s: T6, x: Number(g.gx.toFixed(3)), y: Number(g.gy.toFixed(3)), z: 0, color: '#1b2b3d' },
        ],
      };
    });

    return {
      format: 'vanhoa.points.v1',
      name: showTitle || `Phác Thảo Line-Art (${n} Drone)`,
      units: 'm',
      up_axis: 'Z',
      interpolation: 'smoothstep',
      duration_s: T6,
      scenes: [
        { name: `Cất cánh lưới mặt đất (${n} Drone)`, start_s: 0, end_s: T2 },
        { name: showTitle || 'Tác phẩm Line-Art Chuẩn Tỉ Lệ', start_s: T2, end_s: T4 },
        { name: 'Hạ cánh an toàn về bãi đáp', start_s: T4, end_s: T6 },
      ],
      drones,
    };
  }

  // --- Interactive Sketch-to-Drone Studio Controller ---
  function enableSketchStudio() {
    const rootEl = el('sketchStudio');
    if (!rootEl) return;
    rootEl.hidden = false;
    el('preview').hidden = true;
    el('facts').textContent = 'Line-Art + Equal Arc-Length';

    const skCanvas = el('sketchCanvas');
    const sctx = skCanvas.getContext('2d');

    const state = {
      strokes: [],
      undoStack: [],
      redoStack: [],
      tool: 'draw',      // 'draw' | 'poly' | 'dots' | 'select' | 'erase'
      tier: 1,
      color: DEFAULT_COLOR,
      depthM: 0,
      targetN: 400,
      minDistM: 2.20,
      autoScale: true,
      manualHeightM: 86,
      selectedId: null,
      refImg: null,
      refOpacity: 0.42,
      traceMode: 'auto',
      traceThresh: 0.36,
      minStrokePx: 10,
      activeTitle: 'Thiếu Nữ Gieo Hạt (Line-Art 400)',
      res: null,
    };

    let activeFreehand = null;
    let activePoly = null;

    function snapshotUndo() {
      state.undoStack.push(JSON.stringify(state.strokes));
      if (state.undoStack.length > 40) state.undoStack.shift();
      state.redoStack.length = 0;
      if (el('skUndo')) el('skUndo').disabled = false;
      if (el('skRedo')) el('skRedo').disabled = true;
    }

    function recomputeAndRender() {
      state.res = resampleSketchToDrones(state.strokes, {
        targetN: state.targetN,
        minDistM: state.minDistM,
        autoScale: state.autoScale,
        manualHeightM: state.manualHeightM,
      });
      renderCanvas();
      updateScorecard();
    }

    function renderCanvas() {
      const box = skCanvas.getBoundingClientRect();
      const w = Math.max(320, Math.round(box.width || 620));
      const h = Math.max(260, Math.round(box.height || 440));
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (skCanvas.width !== Math.round(w * dpr) || skCanvas.height !== Math.round(h * dpr)) {
        skCanvas.width = Math.round(w * dpr);
        skCanvas.height = Math.round(h * dpr);
      }
      sctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Night-sky grid backdrop
      const grad = sctx.createRadialGradient(w * 0.5, h * 0.55, 20, w * 0.5, h * 0.5, Math.max(w, h) * 0.75);
      grad.addColorStop(0, '#0f2030');
      grad.addColorStop(1, '#050a12');
      sctx.fillStyle = grad;
      sctx.fillRect(0, 0, w, h);

      // Subtle proportion grid
      sctx.strokeStyle = 'rgba(174, 232, 203, 0.07)';
      sctx.lineWidth = 1;
      const step = Math.min(w, h) / 10;
      for (let x = step; x < w; x += step) { sctx.beginPath(); sctx.moveTo(x, 0); sctx.lineTo(x, h); sctx.stroke(); }
      for (let y = step; y < h; y += step) { sctx.beginPath(); sctx.moveTo(0, y); sctx.lineTo(w, y); sctx.stroke(); }

      const size = Math.min(w, h);
      const ox = (w - size) * 0.5, oy = (h - size) * 0.5;
      const toPx = ([u, v]) => [ox + u * size, oy + v * size];

      // Reference image overlay if uploaded
      if (state.refImg) {
        const iw = state.refImg.naturalWidth || state.refImg.width;
        const ih = state.refImg.naturalHeight || state.refImg.height;
        const sc = Math.min((w * 0.92) / iw, (h * 0.92) / ih);
        const dw = iw * sc, dh = ih * sc;
        sctx.save();
        sctx.globalAlpha = state.refOpacity;
        sctx.drawImage(state.refImg, (w - dw) * 0.5, (h - dh) * 0.5, dw, dh);
        sctx.restore();
      }

      // Draw faint vector paths behind drone dots
      for (const st of state.strokes) {
        if (!st.points.length) continue;
        const isSel = st.id === state.selectedId;
        if (!st.isDots && st.points.length >= 2) {
          sctx.beginPath();
          const p0 = toPx(st.points[0]);
          sctx.moveTo(p0[0], p0[1]);
          for (let i = 1; i < st.points.length; i++) {
            const p = toPx(st.points[i]);
            sctx.lineTo(p[0], p[1]);
          }
          if (st.closed) sctx.closePath();
          sctx.strokeStyle = isSel ? 'rgba(174, 232, 203, 0.72)' : 'rgba(255, 255, 255, 0.16)';
          sctx.lineWidth = isSel ? 3.0 : 1.2;
          sctx.stroke();
        } else if (st.isDots && isSel) {
          for (const pt of st.points) {
            const [px, py] = toPx(pt);
            sctx.strokeStyle = 'rgba(174, 232, 203, 0.75)';
            sctx.beginPath(); sctx.arc(px, py, 8, 0, Math.PI * 2); sctx.stroke();
          }
        }
      }

      // Draw active freehand or polyline in progress
      if (activeFreehand && activeFreehand.points.length > 1) {
        sctx.beginPath();
        const p0 = toPx(activeFreehand.points[0]); sctx.moveTo(p0[0], p0[1]);
        for (let i = 1; i < activeFreehand.points.length; i++) {
          const p = toPx(activeFreehand.points[i]); sctx.lineTo(p[0], p[1]);
        }
        sctx.strokeStyle = state.color; sctx.lineWidth = 2.0; sctx.stroke();
      }
      if (activePoly && activePoly.points.length >= 1) {
        sctx.beginPath();
        const p0 = toPx(activePoly.points[0]); sctx.moveTo(p0[0], p0[1]);
        for (let i = 1; i < activePoly.points.length; i++) {
          const p = toPx(activePoly.points[i]); sctx.lineTo(p[0], p[1]);
        }
        sctx.strokeStyle = '#aee8cb'; sctx.lineWidth = 2.0; sctx.stroke();
        for (const pt of activePoly.points) {
          const [px, py] = toPx(pt);
          sctx.fillStyle = '#aee8cb'; sctx.beginPath(); sctx.arc(px, py, 3.5, 0, Math.PI * 2); sctx.fill();
        }
      }

      // Draw resampled LED drones directly at exact normalized (u, v) coordinates
      const drones = state.res?.drones || [];
      for (const d of drones) {
        const [px, py] = toPx([d.u, d.v]);
        const [r, g, b] = hexToRgb(d.color);
        const isSel = d.strokeId === state.selectedId;
        // Soft halo
        sctx.fillStyle = `rgba(${r},${g},${b},0.22)`;
        sctx.beginPath(); sctx.arc(px, py, isSel ? 7.5 : 5.8, 0, Math.PI * 2); sctx.fill();
        // Crisp LED core
        sctx.fillStyle = d.color;
        sctx.beginPath(); sctx.arc(px, py, isSel ? 3.2 : 2.3, 0, Math.PI * 2); sctx.fill();
      }
    }

    function updateScorecard() {
      const m = state.res?.metrics;
      if (!m) return;
      if (el('skKpiCount')) {
        el('skKpiCount').textContent = `${m.count} / ${m.targetN}`;
        el('skKpiCount').closest('.sk-kpi').className = 'sk-kpi ' + (Math.abs(m.count - m.targetN) <= 15 ? 'kpi-good' : 'kpi-warn');
      }
      if (el('skKpiSpacing')) {
        el('skKpiSpacing').textContent = `${m.medianNN1.toFixed(2)} m (CV ${m.cv.toFixed(2)})`;
        el('skKpiSpacing').closest('.sk-kpi').className = 'sk-kpi ' + (m.cv <= 0.18 ? 'kpi-good' : 'kpi-warn');
      }
      if (el('skKpiLine')) {
        el('skKpiLine').textContent = `${m.linePct.toFixed(0)}% nét · ${m.clumpPct.toFixed(0)}% cụm`;
        el('skKpiLine').closest('.sk-kpi').className = 'sk-kpi ' + (m.clumpPct <= 8 ? 'kpi-good' : 'kpi-warn');
      }
      if (el('skKpiSafety')) {
        const ok = m.minEllip >= 1.0 && m.minEuclid >= 2.0;
        el('skKpiSafety').textContent = ok ? `✓ ${m.minEuclid.toFixed(2)}m (${m.minEllip.toFixed(2)}×)` : `! ${m.minEuclid.toFixed(2)}m (${m.minEllip.toFixed(2)}×)`;
        el('skKpiSafety').closest('.sk-kpi').className = 'sk-kpi ' + (ok ? 'kpi-good' : 'kpi-warn');
      }
      if (el('skKpiVenue')) {
        el('skKpiVenue').textContent = `${Math.round(m.venueSpan.W)}×${Math.round(m.venueSpan.H)}×${Math.round(Math.max(2, m.venueSpan.D))} m · Tỉa ${m.prunedCount} điểm`;
      }
      if (el('skBuildBtn')) el('skBuildBtn').disabled = m.count < 5;
    }

    function syncInspector() {
      const sel = state.strokes.find(s => s.id === state.selectedId);
      const activeTier = sel ? sel.tier : state.tier;
      const activeCol = sel ? sel.color : state.color;
      const activeDepth = sel ? sel.depthM : state.depthM;
      document.querySelectorAll('#skTierGroup button[data-tier]').forEach(b => {
        b.setAttribute('aria-pressed', String(Number(b.dataset.tier) === activeTier));
      });
      document.querySelectorAll('#skSwatches button[data-color]').forEach(b => {
        b.setAttribute('aria-pressed', String(b.dataset.color.toLowerCase() === activeCol.toLowerCase()));
      });
      if (el('skColorPicker')) el('skColorPicker').value = activeCol;
      if (el('skDepthSlider')) el('skDepthSlider').value = activeDepth;
      if (el('skDepthVal')) el('skDepthVal').textContent = `${activeDepth >= 0 ? '+' : ''}${activeDepth} m`;
      if (el('skSelectedNote')) el('skSelectedNote').textContent = sel ? `Đang chọn nét (${sel.points.length} điểm)` : 'Cài đặt cho nét vẽ mới';
    }

    function canvasPtToNorm(e) {
      const box = skCanvas.getBoundingClientRect();
      const w = Math.max(1, box.width), h = Math.max(1, box.height);
      const size = Math.min(w, h);
      const ox = (w - size) * 0.5, oy = (h - size) * 0.5;
      return [
        clamp((e.clientX - box.left - ox) / size, 0.02, 0.98),
        clamp((e.clientY - box.top - oy) / size, 0.02, 0.98),
      ];
    }

    function hitTestStroke(u, v) {
      let bestId = null, bestD = 0.032;
      for (const st of state.strokes) {
        if (st.isDots || st.points.length === 1) {
          for (const p of st.points) {
            const d = Math.hypot(p[0] - u, p[1] - v);
            if (d < bestD) { bestD = d; bestId = st.id; }
          }
          continue;
        }
        const n = st.points.length;
        const segs = st.closed ? n : n - 1;
        for (let i = 0; i < segs; i++) {
          const a = st.points[i], b = st.points[(i + 1) % n];
          const dx = b[0] - a[0], dy = b[1] - a[1];
          const l2 = dx * dx + dy * dy;
          const t = l2 > 1e-8 ? clamp(((u - a[0]) * dx + (v - a[1]) * dy) / l2, 0, 1) : 0;
          const d = Math.hypot(u - (a[0] + t * dx), v - (a[1] + t * dy));
          if (d < bestD) { bestD = d; bestId = st.id; }
        }
      }
      return bestId;
    }

    function finishPoly() {
      if (!activePoly) return;
      if (activePoly.points.length >= 2) {
        snapshotUndo();
        state.strokes.push({
          id: mkId(),
          points: activePoly.points.slice(),
          tier: state.tier,
          color: state.color,
          depthM: state.depthM,
          closed: false,
          isDots: false,
        });
        state.activeTitle = 'Phác thảo tự do (Line-Art)';
        recomputeAndRender();
      }
      activePoly = null;
      renderCanvas();
    }

    skCanvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const pt = canvasPtToNorm(e);

      if (state.tool === 'draw') {
        activeFreehand = { points: [pt] };
        skCanvas.setPointerCapture(e.pointerId);
        renderCanvas();
      } else if (state.tool === 'poly') {
        if (!activePoly) activePoly = { points: [pt] };
        else activePoly.points.push(pt);
        renderCanvas();
      } else if (state.tool === 'dots') {
        snapshotUndo();
        let dotStroke = state.strokes.find(s => s.isDots && s.tier === state.tier && s.color.toLowerCase() === state.color.toLowerCase());
        if (!dotStroke) {
          dotStroke = { id: mkId(), points: [], tier: state.tier, color: state.color, depthM: state.depthM, closed: false, isDots: true };
          state.strokes.push(dotStroke);
        }
        dotStroke.points.push(pt);
        state.activeTitle = 'Phác thảo tự do (Line-Art)';
        recomputeAndRender();
      } else if (state.tool === 'select') {
        state.selectedId = hitTestStroke(pt[0], pt[1]);
        syncInspector();
        renderCanvas();
      } else if (state.tool === 'erase') {
        const hit = hitTestStroke(pt[0], pt[1]);
        if (hit) {
          snapshotUndo();
          state.strokes = state.strokes.filter(s => s.id !== hit);
          if (state.selectedId === hit) state.selectedId = null;
          syncInspector();
          recomputeAndRender();
        }
      }
    });

    skCanvas.addEventListener('pointermove', (e) => {
      if (!activeFreehand) return;
      const pt = canvasPtToNorm(e);
      const last = activeFreehand.points[activeFreehand.points.length - 1];
      if (Math.hypot(pt[0] - last[0], pt[1] - last[1]) >= 0.006) {
        activeFreehand.points.push(pt);
        renderCanvas();
      }
    });

    const endFreehand = () => {
      if (!activeFreehand) return;
      const raw = activeFreehand.points;
      activeFreehand = null;
      if (raw.length >= 2) {
        const simp = rdpSimplify(raw, 0.008);
        const smooth = smoothCornerPreserving(simp, 38);
        if (smooth.length >= 2) {
          snapshotUndo();
          state.strokes.push({
            id: mkId(),
            points: smooth,
            tier: state.tier,
            color: state.color,
            depthM: state.depthM,
            closed: false,
            isDots: false,
          });
          state.activeTitle = 'Phác thảo tự do (Line-Art)';
          recomputeAndRender();
          return;
        }
      }
      renderCanvas();
    };
    skCanvas.addEventListener('pointerup', endFreehand);
    skCanvas.addEventListener('pointercancel', endFreehand);
    skCanvas.addEventListener('dblclick', () => { if (state.tool === 'poly') finishPoly(); });

    // Toolbar & control bindings
    document.querySelectorAll('#skTools button[data-tool]').forEach(b => {
      b.onclick = () => {
        if (state.tool === 'poly' && b.dataset.tool !== 'poly') finishPoly();
        state.tool = b.dataset.tool;
        document.querySelectorAll('#skTools button[data-tool]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
        skCanvas.dataset.tool = state.tool;
      };
    });

    document.querySelectorAll('#skTierGroup button[data-tier]').forEach(b => {
      b.onclick = () => {
        const t = Number(b.dataset.tier);
        const sel = state.strokes.find(s => s.id === state.selectedId);
        if (sel) { snapshotUndo(); sel.tier = t; recomputeAndRender(); }
        else state.tier = t;
        syncInspector();
      };
    });

    const swatchesEl = el('skSwatches');
    if (swatchesEl) {
      swatchesEl.replaceChildren(...SWATCH_COLORS.map(hex => {
        const b = document.createElement('button');
        b.type = 'button';
        b.dataset.color = hex;
        b.style.background = hex;
        b.setAttribute('aria-label', 'Màu ' + hex);
        b.onclick = () => {
          const sel = state.strokes.find(s => s.id === state.selectedId);
          if (sel) { snapshotUndo(); sel.color = hex; recomputeAndRender(); }
          else state.color = hex;
          syncInspector();
        };
        return b;
      }));
    }
    if (el('skColorPicker')) {
      el('skColorPicker').oninput = (e) => {
        const hex = e.target.value;
        const sel = state.strokes.find(s => s.id === state.selectedId);
        if (sel) { sel.color = hex; recomputeAndRender(); }
        else state.color = hex;
        syncInspector();
      };
    }
    if (el('skDepthSlider')) {
      el('skDepthSlider').oninput = (e) => {
        const d = Number(e.target.value);
        const sel = state.strokes.find(s => s.id === state.selectedId);
        if (sel) { sel.depthM = d; recomputeAndRender(); }
        else state.depthM = d;
        syncInspector();
      };
    }

    function doUndo() {
      if (!state.undoStack.length) return;
      state.redoStack.push(JSON.stringify(state.strokes));
      state.strokes = JSON.parse(state.undoStack.pop());
      state.selectedId = null;
      if (el('skUndo')) el('skUndo').disabled = !state.undoStack.length;
      if (el('skRedo')) el('skRedo').disabled = false;
      syncInspector();
      recomputeAndRender();
    }
    function doRedo() {
      if (!state.redoStack.length) return;
      state.undoStack.push(JSON.stringify(state.strokes));
      state.strokes = JSON.parse(state.redoStack.pop());
      state.selectedId = null;
      if (el('skUndo')) el('skUndo').disabled = false;
      if (el('skRedo')) el('skRedo').disabled = !state.redoStack.length;
      syncInspector();
      recomputeAndRender();
    }
    if (el('skUndo')) el('skUndo').onclick = doUndo;
    if (el('skRedo')) el('skRedo').onclick = doRedo;
    if (el('skClear')) {
      el('skClear').onclick = () => {
        if (!state.strokes.length) return;
        snapshotUndo();
        state.strokes = [];
        state.selectedId = null;
        state.activeTitle = 'Phác thảo mới (Line-Art)';
        syncInspector();
        recomputeAndRender();
      };
    }
    document.addEventListener('keydown', (e) => {
      if (rootEl.hidden) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) doRedo(); else doUndo();
      } else if (e.key === 'Enter' && state.tool === 'poly' && activePoly) {
        e.preventDefault(); finishPoly();
      }
    });

    // Templates
    const tplLabels = { woman: 'Thiếu Nữ Gieo Hạt (Line-Art 400)', dragon: 'Rồng Lạc Việt (Line-Art 400)', lotus: 'Hoa Sen Vàng 3D (Line-Art 400)' };
    document.querySelectorAll('#skTemplates button[data-tpl]').forEach(b => {
      b.onclick = () => {
        snapshotUndo();
        state.strokes = getTemplateStrokes(b.dataset.tpl);
        state.selectedId = null;
        state.activeTitle = tplLabels[b.dataset.tpl] || 'Line-Art 400';
        document.querySelectorAll('#skTemplates button[data-tpl]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
        syncInspector();
        recomputeAndRender();
      };
    });

    // Budget & spacing controls
    if (el('skTargetN')) {
      el('skTargetN').oninput = (e) => {
        state.targetN = Number(e.target.value);
        if (el('skTargetNVal')) el('skTargetNVal').textContent = state.targetN + ' drone';
        recomputeAndRender();
      };
    }
    if (el('skMinDist')) {
      el('skMinDist').oninput = (e) => {
        state.minDistM = Number(e.target.value);
        if (el('skMinDistVal')) el('skMinDistVal').textContent = state.minDistM.toFixed(2) + ' m';
        recomputeAndRender();
      };
    }
    if (el('skAutoScale')) {
      el('skAutoScale').onchange = (e) => {
        state.autoScale = e.target.checked;
        if (el('skManualHWrap')) el('skManualHWrap').hidden = state.autoScale;
        recomputeAndRender();
      };
    }
    if (el('skManualH')) {
      el('skManualH').oninput = (e) => {
        state.manualHeightM = Number(e.target.value);
        if (el('skManualHVal')) el('skManualHVal').textContent = state.manualHeightM + ' m';
        recomputeAndRender();
      };
    }

    // Reference image upload & Auto-Trace (Cách B)
    if (el('skUploadBtn') && el('skImgFile')) {
      el('skUploadBtn').onclick = () => el('skImgFile').click();
      el('skImgFile').onchange = () => {
        const f = el('skImgFile').files[0];
        el('skImgFile').value = '';
        if (!f) return;
        const url = URL.createObjectURL(f);
        const img = new Image();
        img.onload = () => {
          state.refImg = img;
          if (el('skTraceBtn')) el('skTraceBtn').disabled = false;
          if (el('skClearImgBtn')) el('skClearImgBtn').hidden = false;
          if (el('skRefOpacityWrap')) el('skRefOpacityWrap').hidden = false;
          renderCanvas();
        };
        img.src = url;
      };
    }
    if (el('skClearImgBtn')) {
      el('skClearImgBtn').onclick = () => {
        state.refImg = null;
        if (el('skTraceBtn')) el('skTraceBtn').disabled = true;
        el('skClearImgBtn').hidden = true;
        if (el('skRefOpacityWrap')) el('skRefOpacityWrap').hidden = true;
        renderCanvas();
      };
    }
    if (el('skRefOpacity')) {
      el('skRefOpacity').oninput = (e) => {
        state.refOpacity = Number(e.target.value);
        renderCanvas();
      };
    }
    if (el('skTraceMode')) el('skTraceMode').onchange = (e) => { state.traceMode = e.target.value; };
    if (el('skTraceThresh')) {
      el('skTraceThresh').oninput = (e) => {
        state.traceThresh = Number(e.target.value);
        if (el('skTraceThreshVal')) el('skTraceThreshVal').textContent = state.traceThresh.toFixed(2);
      };
    }
    if (el('skMinStrokePx')) {
      el('skMinStrokePx').oninput = (e) => {
        state.minStrokePx = Number(e.target.value);
        if (el('skMinStrokeVal')) el('skMinStrokeVal').textContent = state.minStrokePx + ' px';
      };
    }
    if (el('skTraceBtn')) {
      el('skTraceBtn').onclick = () => {
        if (!state.refImg) return;
        const traced = traceImageToStrokes(state.refImg, {
          mode: state.traceMode,
          threshold: state.traceThresh,
          minStrokePx: state.minStrokePx,
        });
        if (!traced.length) {
          if (el('skStatus')) el('skStatus').textContent = 'Chưa tách được nét rõ. Hãy hạ ngưỡng độ nhạy hoặc đổi chế độ nhận diện nét.';
          return;
        }
        snapshotUndo();
        state.strokes = traced;
        state.selectedId = null;
        state.activeTitle = `Tách nét Auto-Skeleton (${state.targetN} Drone)`;
        if (el('skStatus')) el('skStatus').textContent = `✓ Đã rút gọn về ${traced.length} nét đơn tâm 1 px (bấm công cụ Xóa nét nếu muốn bỏ nét thừa).`;
        syncInspector();
        recomputeAndRender();
      };
    }

    // Build & Push directly onto the live 3D Stage
    if (el('skBuildBtn')) {
      el('skBuildBtn').onclick = () => {
        try {
          if (!state.res || !state.res.drones.length) throw Error('Chưa có nét phác thảo.');
          const showData = buildShowFromSketch(state.res, state.activeTitle);
          const shots = showData.scenes.map(sc => [sc.name.split(' (')[0], sc.start_s]);
          loadShow(showData, shots);
          el('preview').hidden = false;
          // Jump straight to Scene 2 midpoint so the airborne Line-Art formation appears immediately!
          const hero = showData.scenes[1];
          time = (hero.start_s + hero.end_s) * 0.5;
          play(false);
          draw();
          applyBestView({ animate: false, jumpIfGround: false });
          ensureIdleLoop();
          if (el('skStatus')) el('skStatus').textContent = `✓ Đã dựng ${showData.drones.length} drone lên Sân Khấu 3D và đang chạy kiểm định an toàn Skybrush…`;
          el('preview').scrollIntoView({ behavior: 'smooth', block: 'start' });
        } catch (err) {
          if (el('skStatus')) el('skStatus').textContent = 'Lỗi dựng 3D: ' + (err?.message || err);
        }
      };
    }

    new ResizeObserver(() => renderCanvas()).observe(skCanvas);

    // Boot default template ('woman' 400-drone Line-Art)
    state.strokes = getTemplateStrokes('woman');
    syncInspector();
    recomputeAndRender();
  }

  root.enableSketchStudio = enableSketchStudio;
  root.SkyAirSketch = {
    resampleSketchToDrones,
    traceImageToStrokes,
    getTemplateStrokes,
    buildShowFromSketch,
  };
})(window);
