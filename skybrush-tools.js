(function (root) {
  'use strict';

  // --- 1. IEEE 802.3 CRC32 + Pure-JS PKZIP Writer ---
  const CRC_TABLE = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    CRC_TABLE[i] = c >>> 0;
  }

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  }

  async function deflateRaw(bytes) {
    if (typeof CompressionStream === 'undefined') return null;
    try {
      const cs = new CompressionStream('deflate-raw');
      const writer = cs.writable.getWriter();
      writer.write(bytes);
      writer.close();
      const buf = await new Response(cs.readable).arrayBuffer();
      return new Uint8Array(buf);
    } catch {
      return null;
    }
  }

  function encodeUtf8(str) {
    return new TextEncoder().encode(str);
  }

  async function createZip(entries) {
    const localChunks = [];
    const centralChunks = [];
    let offset = 0;

    for (const entry of entries) {
      const nameBytes = encodeUtf8(entry.name);
      const raw = entry.data instanceof Uint8Array ? entry.data : encodeUtf8(String(entry.data));
      const crc = crc32(raw);
      const compressed = await deflateRaw(raw);
      const useDeflate = compressed !== null && compressed.length < raw.length;
      const payload = useDeflate ? compressed : raw;
      const method = useDeflate ? 8 : 0;

      // Local file header (30 bytes + name)
      const lh = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(lh.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
      lv.setUint16(8, method, true);
      lv.setUint16(10, 0, true);
      lv.setUint16(12, 0, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, payload.length, true);
      lv.setUint32(22, raw.length, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      lh.set(nameBytes, 30);

      localChunks.push(lh, payload);

      // Central directory header (46 bytes + name)
      const ch = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, method, true);
      cv.setUint16(12, 0, true);
      cv.setUint16(14, 0, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, payload.length, true);
      cv.setUint32(24, raw.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      ch.set(nameBytes, 46);

      centralChunks.push(ch);
      offset += lh.length + payload.length;
    }

    let centralSize = 0;
    for (const c of centralChunks) centralSize += c.length;

    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    const totalLen = offset + centralSize + eocd.length;
    const out = new Uint8Array(totalLen);
    let pos = 0;
    for (const chunk of localChunks) { out.set(chunk, pos); pos += chunk.length; }
    for (const chunk of centralChunks) { out.set(chunk, pos); pos += chunk.length; }
    out.set(eocd, pos);
    return out;
  }

  // --- 2. Smoothstep Trajectory Evaluator ---
  function hexToRgb(hex) {
    const h = hex.charCodeAt(0) === 35 ? hex.slice(1) : hex;
    return [
      parseInt(h.slice(0, 2), 16),
      parseInt(h.slice(2, 4), 16),
      parseInt(h.slice(4, 6), 16),
    ];
  }

  function evalDroneAt(keys, t) {
    const n = keys.length;
    if (t <= keys[0].t) return keys[0];
    if (t >= keys[n - 1].t) return keys[n - 1];
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (keys[mid].t <= t) lo = mid;
      else hi = mid;
    }
    const a = keys[lo];
    const b = keys[hi];
    const dt = b.t - a.t;
    const u = dt > 1e-9 ? (t - a.t) / dt : 0;
    const s = u * u * (3 - 2 * u);
    return {
      p: [
        a.p[0] + (b.p[0] - a.p[0]) * s,
        a.p[1] + (b.p[1] - a.p[1]) * s,
        a.p[2] + (b.p[2] - a.p[2]) * s,
      ],
      c: [
        Math.round(a.c[0] + (b.c[0] - a.c[0]) * s),
        Math.round(a.c[1] + (b.c[1] - a.c[1]) * s),
        Math.round(a.c[2] + (b.c[2] - a.c[2]) * s),
      ],
    };
  }

  function parseShow(data) {
    return data.drones.map((d) => ({
      id: d.drone_id,
      keys: d.keyframes.map((k) => ({
        t: Number(k.time_s),
        p: [Number(k.x), Number(k.y), Number(k.z)],
        c: hexToRgb(k.color),
      })),
    }));
  }

  // --- 3. Skybrush .skyc Exporter (libskybrush light bytecode + NWU trajectory) ---
  const OP_END = 0x00;
  const OP_SLEEP = 0x02;
  const OP_SET_COLOR = 0x04;
  const OP_FADE_TO_COLOR = 0x08;

  function writeVarint(value, out) {
    let n = Math.max(0, Math.round(value));
    do {
      let byte = n & 0x7f;
      n >>>= 7;
      if (n) byte |= 0x80;
      out.push(byte);
    } while (n);
  }

  function bytesToBase64(bytes) {
    if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
    let bin = '';
    for (let i = 0; i < bytes.length; i += 4096) {
      bin += String.fromCharCode.apply(null, bytes.slice(i, i + 4096));
    }
    return btoa(bin);
  }

  function encodeLightProgram(stops) {
    const ops = [];
    if (!stops.length) {
      ops.push(OP_END);
      return bytesToBase64(ops);
    }
    if (stops[0].t > 0) {
      ops.push(OP_SLEEP);
      writeVarint(stops[0].t * 50, ops);
    }
    ops.push(OP_SET_COLOR, stops[0].r, stops[0].g, stops[0].b);
    writeVarint(0, ops);

    for (let k = 1; k < stops.length; k++) {
      const prev = stops[k - 1];
      const cur = stops[k];
      const gap = Math.max(0, cur.t - prev.t);
      const fade = Math.min(gap, 1.0);
      const hold = gap - fade;
      if (hold > 0.001) {
        ops.push(OP_SET_COLOR, prev.r, prev.g, prev.b);
        writeVarint(hold * 50, ops);
      }
      ops.push(OP_FADE_TO_COLOR, cur.r, cur.g, cur.b);
      writeVarint(Math.max(1, fade * 50), ops);
    }
    ops.push(OP_END);
    return bytesToBase64(ops);
  }

  async function buildSkycFromPoints(data, opts) {
    const tracks = parseShow(data);
    const dur = Number(data.duration_s);
    const fps = opts?.fps || (dur > 300 ? 1 : 2);
    const step = 1 / fps;

    // Collect keyframe boundary timestamps + regular sampling timestamps for smoothstep fidelity
    const tSet = new Set([0, Math.round(dur * 100) / 100]);
    for (const tr of tracks) {
      for (const kf of tr.keys) tSet.add(Math.round(kf.t * 100) / 100);
    }
    for (let t = 0; t < dur; t += step) {
      tSet.add(Math.round(t * 100) / 100);
    }
    const times = Array.from(tSet).sort((a, b) => a - b);

    const count = tracks.length;
    const traj = Array.from({ length: count }, () => []);
    const colorStops = Array.from({ length: count }, () => []);
    const last = Array.from({ length: count }, () => ({
      x: NaN, y: NaN, z: NaN, r: -1, g: -1, b: -1,
    }));

    for (let ti = 0; ti < times.length; ti++) {
      const tm = times[ti];
      const boundary = ti === 0 || ti === times.length - 1;
      for (let i = 0; i < count; i++) {
        const f = evalDroneAt(tracks[i].keys, tm);
        const x = Math.round(f.p[0] * 100) / 100;
        const y = Math.round(f.p[1] * 100) / 100;
        const z = Math.round(f.p[2] * 100) / 100;
        const r = f.c[0];
        const g = f.c[1];
        const b = f.c[2];
        const p = last[i];

        if (boundary || x !== p.x || y !== p.y || z !== p.z) {
          traj[i].push([tm, [x, y, z], []]);
          p.x = x; p.y = y; p.z = z;
        }
        if (boundary || r !== p.r || g !== p.g || b !== p.b) {
          colorStops[i].push({ t: tm, r, g, b });
          p.r = r; p.g = g; p.b = b;
        }
      }
      if (typeof window !== 'undefined' && ti % 80 === 79) {
        await new Promise((res) => setTimeout(res, 0));
      }
    }

    const skycShow = {
      version: 1,
      settings: {
        coordinateSystem: 'nwu',
      },
      meta: {
        title: data.name || 'Van Hoa Drone Show',
        generator: 'Van Hoa Drone Studio (Skybrush Export)',
      },
      swarm: {
        drones: tracks.map((tr, i) => ({
          type: 'generic',
          settings: {
            name: 'Drone ' + String(tr.id).padStart(3, '0'),
            trajectory: { version: 1, points: traj[i] },
            lights: { version: 1, data: encodeLightProgram(colorStops[i]) },
          },
        })),
      },
    };

    const bytes = await createZip([
      { name: 'meta/version', data: '1' },
      { name: 'show.json', data: JSON.stringify(skycShow) },
    ]);

    return {
      bytes,
      droneCount: count,
      pointsPerDrone: traj[0]?.length || 0,
      duration_s: dur,
    };
  }

  // --- 4. Fast Sweep-and-Prune Skybrush Flight-Safety Auditor ---
  function minSeparationAtFrame(xs, ys, zs, order, rXy, rZ) {
    const n = xs.length;
    order.sort((a, b) => xs[a] - xs[b]);

    let minEuc2 = Infinity;
    let minEll2 = Infinity;
    const invXy2 = 1 / (rXy * rXy);
    const invZ2 = 1 / (rZ * rZ);

    // First sweep with generous X cutoff (6m) for near-instant exact minimums
    const cutoff = 8.0;
    for (let ii = 0; ii < n; ii++) {
      const i = order[ii];
      const xi = xs[i], yi = ys[i], zi = zs[i];
      for (let jj = ii + 1; jj < n; jj++) {
        const j = order[jj];
        const dx = xs[j] - xi;
        if (dx > cutoff) break;
        const dy = ys[j] - yi;
        const dz = zs[j] - zi;
        const euc2 = dx * dx + dy * dy + dz * dz;
        if (euc2 < minEuc2) minEuc2 = euc2;
        const ell2 = (dx * dx + dy * dy) * invXy2 + dz * dz * invZ2;
        if (ell2 < minEll2) minEll2 = ell2;
      }
    }

    // Fallback if drones are all > 8m apart (very sparse show)
    if (!Number.isFinite(minEuc2)) {
      for (let ii = 0; ii < n; ii++) {
        const i = order[ii];
        for (let jj = ii + 1; jj < n; jj++) {
          const j = order[jj];
          const dx = xs[j] - xs[i], dy = ys[j] - ys[i], dz = zs[j] - zs[i];
          const euc2 = dx * dx + dy * dy + dz * dz;
          if (euc2 < minEuc2) minEuc2 = euc2;
          const ell2 = (dx * dx + dy * dy) * invXy2 + dz * dz * invZ2;
          if (ell2 < minEll2) minEll2 = ell2;
        }
      }
    }

    return {
      minEuclid: Math.sqrt(Math.max(0, minEuc2)),
      minEllip: Math.sqrt(Math.max(0, minEll2)),
    };
  }

  async function auditShow(data, opts) {
    const rXy = opts?.rXy ?? 2.0;
    const rZ = opts?.rZ ?? 2.6;
    const limVxy = opts?.vXy ?? 8.0;
    const limVup = opts?.vUp ?? 3.0;
    const limVdn = opts?.vDn ?? 2.0;
    const limAcc = opts?.aMax ?? 4.0;

    const tracks = parseShow(data);
    const n = tracks.length;
    const dur = Number(data.duration_s);
    const dt = opts?.dt || (dur > 300 ? 0.25 : 0.1);

    const ts = [];
    for (let t = 0; t <= dur + 1e-9; t += dt) ts.push(Math.round(t * 1000) / 1000);
    if (Math.abs(ts[ts.length - 1] - dur) > 1e-4) ts.push(dur);

    const xs = new Float32Array(n);
    const ys = new Float32Array(n);
    const zs = new Float32Array(n);
    const prevX = new Float32Array(n);
    const prevY = new Float32Array(n);
    const prevZ = new Float32Array(n);
    const prevVx = new Float32Array(n);
    const prevVy = new Float32Array(n);
    const prevVz = new Float32Array(n);
    const order = Array.from({ length: n }, (_, i) => i);

    let minEuclid = Infinity, worstEuclidT = 0;
    let minEllip = Infinity, worstEllipT = 0;
    let maxVxy = 0, worstVxyT = 0;
    let maxVup = 0, worstVupT = 0;
    let maxVdn = 0, worstVdnT = 0;
    let maxAcc = 0, worstAccT = 0;
    let startMaxZ = 0, endMaxZ = 0;

    const euclidSeries = [];
    const ellipSeries = [];
    const speedSeries = [];
    const climbSeries = [];
    const accSeries = [];

    for (let ti = 0; ti < ts.length; ti++) {
      const t = ts[ti];
      for (let i = 0; i < n; i++) {
        const f = evalDroneAt(tracks[i].keys, t);
        xs[i] = f.p[0];
        ys[i] = f.p[1];
        zs[i] = f.p[2];
        if (ti === 0 && Math.abs(zs[i]) > startMaxZ) startMaxZ = Math.abs(zs[i]);
        if (ti === ts.length - 1 && Math.abs(zs[i]) > endMaxZ) endMaxZ = Math.abs(zs[i]);
      }

      const sep = minSeparationAtFrame(xs, ys, zs, order, rXy, rZ);
      euclidSeries.push(sep.minEuclid);
      ellipSeries.push(sep.minEllip);
      if (sep.minEuclid < minEuclid) { minEuclid = sep.minEuclid; worstEuclidT = t; }
      if (sep.minEllip < minEllip) { minEllip = sep.minEllip; worstEllipT = t; }

      let frameVxy = 0, frameVup = 0, frameVdn = 0, frameAcc = 0;
      if (ti > 0) {
        const stepDt = t - ts[ti - 1];
        for (let i = 0; i < n; i++) {
          const vx = (xs[i] - prevX[i]) / stepDt;
          const vy = (ys[i] - prevY[i]) / stepDt;
          const vz = (zs[i] - prevZ[i]) / stepDt;
          const vxy = Math.hypot(vx, vy);
          if (vxy > frameVxy) frameVxy = vxy;
          if (vz > frameVup) frameVup = vz;
          if (-vz > frameVdn) frameVdn = -vz;
          if (ti > 1) {
            const ax = (vx - prevVx[i]) / stepDt;
            const ay = (vy - prevVy[i]) / stepDt;
            const az = (vz - prevVz[i]) / stepDt;
            const a = Math.hypot(ax, ay, az);
            if (a > frameAcc) frameAcc = a;
          }
          prevVx[i] = vx; prevVy[i] = vy; prevVz[i] = vz;
        }
        if (frameVxy > maxVxy) { maxVxy = frameVxy; worstVxyT = t; }
        if (frameVup > maxVup) { maxVup = frameVup; worstVupT = t; }
        if (frameVdn > maxVdn) { maxVdn = frameVdn; worstVdnT = t; }
        if (frameAcc > maxAcc) { maxAcc = frameAcc; worstAccT = t; }
      }
      speedSeries.push(frameVxy);
      climbSeries.push(Math.max(frameVup, frameVdn));
      accSeries.push(frameAcc);

      prevX.set(xs); prevY.set(ys); prevZ.set(zs);

      if (typeof window !== 'undefined' && ti % 40 === 39) {
        if (opts?.onProgress) opts.onProgress(Math.round((ti / ts.length) * 100));
        await new Promise((res) => setTimeout(res, 0));
      }
    }

    // Exact analytical keyframe peak velocity & acceleration check
    for (const tr of tracks) {
      const ks = tr.keys;
      for (let k = 1; k < ks.length; k++) {
        const segDt = ks[k].t - ks[k - 1].t;
        if (segDt <= 1e-9) continue;
        const dx = ks[k].p[0] - ks[k - 1].p[0];
        const dy = ks[k].p[1] - ks[k - 1].p[1];
        const dz = ks[k].p[2] - ks[k - 1].p[2];
        const vxy = 1.5 * Math.hypot(dx, dy) / segDt;
        const vup = 1.5 * Math.max(0, dz) / segDt;
        const vdn = 1.5 * Math.max(0, -dz) / segDt;
        const d3 = Math.hypot(dx, dy, dz);
        const acc = (6.0 * d3) / (segDt * segDt);
        if (vxy > maxVxy) { maxVxy = vxy; worstVxyT = (ks[k].t + ks[k - 1].t) * 0.5; }
        if (vup > maxVup) { maxVup = vup; worstVupT = (ks[k].t + ks[k - 1].t) * 0.5; }
        if (vdn > maxVdn) { maxVdn = vdn; worstVdnT = (ks[k].t + ks[k - 1].t) * 0.5; }
        if (acc > maxAcc) { maxAcc = acc; worstAccT = ks[k - 1].t; }
      }
    }

    const groundTakeoffLanding = startMaxZ < 0.05 && endMaxZ < 0.05;
    const passed =
      minEuclid >= rXy &&
      minEllip >= 1.0 &&
      maxVxy <= limVxy &&
      maxVup <= limVup &&
      maxVdn <= limVdn &&
      maxAcc <= limAcc;

    return {
      passed,
      groundTakeoffLanding,
      sampleCount: ts.length,
      dt,
      limits: { rXy, rZ, limVxy, limVup, limVdn, limAcc },
      minEuclid, worstEuclidT,
      minEllip, worstEllipT,
      maxVxy, worstVxyT,
      maxVup, worstVupT,
      maxVdn, worstVdnT,
      maxAcc, worstAccT,
      startMaxZ, endMaxZ,
      series: { ts, euclidSeries, ellipSeries, speedSeries, climbSeries, accSeries },
    };
  }

  const api = { createZip, buildSkycFromPoints, auditShow, evalDroneAt };
  root.VanHoaSkybrush = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
