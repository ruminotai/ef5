'use strict';
// ================================================================= moving vortices and the weather around them
const STORM = {
  c: [0, 1].map(() => ({ tx: 0, tz: 0, vx: 0, vz: 0, vmax: 30, r0: 60, r1: 240, dr: 190, dh: 120, flare: 4.5, reach: 1, dust: 1, op: 0, spin: 1, k: .5 })),
  reset() { this.c.forEach((c, i) => { Object.assign(c, { vx: 0, vz: 0, r0: i ? 13 : 50, r1: i ? 80 : 225, dr: i ? 60 : 180, dh: i ? 55 : 120, flare: i ? 3.2 : 4.5, reach: i ? 0 : 1, dust: i ? 0 : 1, op: i ? 0 : 1, vmax: 30, k: .5 }); const t = ENV.tor[i]; Object.assign(t, { r0: c.r0, r1: c.r1, dr: c.dr, dh: c.dh, flare: c.flare, reach: c.reach, dust: c.dust, op: c.op, lx: 40, lz: 60, sway: i ? 34 : 26, twist: i ? 1.8 : 1.1, H: 640 }); }); },
  put(i, x, z) { const c = this.c[i], t = ENV.tor[i]; t.x = c.tx = x; t.z = c.tz = z; t.y = groundH(x, z); c.vx = c.vz = 0; if (!i) { ENV.meso.x = x + t.lx; ENV.meso.z = z + t.lz; } },
  aim(i, x, z, vmax) { const c = this.c[i]; c.tx = x; c.tz = z; if (vmax) c.vmax = vmax; },
  update(dt) { for (let i = 0; i < 2; i++) { const c = this.c[i], t = ENV.tor[i]; if (t.op < .004 && c.op === 0) { t.op = 0; t.reach = c.reach; continue; }
      const dx = c.tx - t.x, dz = c.tz - t.z, d = Math.hypot(dx, dz) + 1e-6, v = Math.min(c.vmax, d * 1.5); c.vx = damp(c.vx, dx / d * v, 2.2, dt); c.vz = damp(c.vz, dz / d * v, 2.2, dt); t.x += c.vx * dt; t.z += c.vz * dt; t.y = damp(t.y, groundH(t.x, t.z) - 1, 3, dt);
      const m = i ? 1.4 : 2.1, L = 150; t.lx = damp(t.lx, clamp(c.vx * m, -L, L) + (i ? (ENV.tor[0].x + ENV.tor[0].lx - t.x) * .30 : 22), .35, dt); t.lz = damp(t.lz, clamp(c.vz * m, -L, L) + (i ? (ENV.tor[0].z + ENV.tor[0].lz - t.z) * .30 : 14), .35, dt); if (i) { t.lx = clamp(t.lx, -260, 260); t.lz = clamp(t.lz, -260, 260); }
      for (const k of ['r0', 'r1', 'dr', 'dh', 'flare']) t[k] = damp(t[k], c[k], c.k * .6, dt); t.reach = damp(t.reach, c.reach, c.k, dt); if (Math.abs(t.reach - c.reach) < .01) t.reach = c.reach; t.dust = damp(t.dust, c.dust, c.k * 1.4, dt); t.op = damp(t.op, c.op, c.k * 1.6, dt);
      const w = c.spin * (i ? 2.3 : clamp(62 / t.r0, .62, 1.2)); t.rot[0] += dt * .46 * w; t.rot[1] += dt * .70 * w; t.rot[2] += dt * .98 * w; t.rot[3] += dt * .22; }
    const a = ENV.tor[0]; ENV.meso.x = damp(ENV.meso.x, a.x + a.lx * .9, .8, dt); ENV.meso.z = damp(ENV.meso.z, a.z + a.lz * .9, .8, dt); ENV.meso.r = damp(ENV.meso.r, 300 + a.r1 * .55, .3, dt); ENV.mesoPh += dt * .055; },
  dist(p, i = 0) { const t = ENV.tor[i]; return Math.hypot(p[0] - t.x, p[2] - t.z); },
};

// light, rain and road surface as named moods; the game blends between them
const MOODS = {
  gold: { el: 6.0, col: [9.6, 6.3, 3.5], vis: 1, rain: 0, wet: .22, ext: 1 / 7500, wind: 9, night: 0, straw: .30, edge: 2600, exp: 1, mie: 2.2, bolt: .05, bow: .85 },
  town: { el: 4.8, col: [7.6, 4.4, 2.2], vis: .9, rain: .10, wet: .50, ext: 1 / 5600, wind: 14, night: .15, straw: .55, edge: 2500, exp: .97, mie: 2.8, bolt: .12, bow: .3 },
  dusk: { el: 3.6, col: [2.4, 1.7, 1.4], vis: .35, rain: .65, wet: .95, ext: 1 / 2400, wind: 18, night: .8, straw: .35, edge: 4200, exp: .86, mie: 3, bolt: .30, bow: 0 },
  dark: { el: 2.6, col: [.62, .62, .72], vis: 0, rain: 1, wet: 1, ext: 1 / 1500, wind: 21, night: 1, straw: .22, edge: 7000, exp: .78, mie: 3, bolt: .52, bow: 0 },
  red: { el: 2.9, col: [9.2, 3.7, 1.25], vis: 1, rain: .16, wet: .92, ext: 1 / 5200, wind: 20, night: .55, straw: .85, edge: 2300, exp: .96, mie: 3.6, bolt: .26, bow: .42 },
};
const WX = { m: null, bt: 0,
  set(n) { this.m = JSON.parse(JSON.stringify(MOODS[n])); this.apply(); },
  mix(a, b, t) { const A = MOODS[a], B = MOODS[b], o = {}; for (const k in A) o[k] = Array.isArray(A[k]) ? A[k].map((x, i) => lerp(x, B[k][i], t)) : lerp(A[k], B[k], t); o.ext = Math.exp(lerp(Math.log(A.ext), Math.log(B.ext), t)); return o; },
  toward(o, dt, r = .5) { const m = this.m, k = 1 - Math.exp(-r * dt); for (const q in o) if (Array.isArray(o[q])) o[q].forEach((x, i) => m[q][i] += (x - m[q][i]) * k); else m[q] += (o[q] - m[q]) * k; this.apply(); },
  apply() { const m = this.m; ENV.sunEl = m.el * DEG; ENV.sunCol = m.col; ENV.sunVis = m.vis; ENV.rain = m.rain < .015 ? 0 : m.rain; ENV.wet = m.wet; ENV.ext = m.ext; ENV.windSpd = m.wind; ENV.wind = [m.wind * .93, m.wind * .36]; ENV.night = m.night; ENV.edge = m.edge; ENV.exposure = m.exp; ENV.mie = m.mie; ENV.bow = m.bow; FX.sunK = lerp(.12, 1, clamp(m.vis)); },
  // random lightning; strikes favour the far side of the mesocyclone
  bolts(dt, cam) { this.bt -= dt; if (this.bt > 0) return; const r = this.m.bolt; this.bt = (.5 + Math.random() * 2.2) / Math.max(r, .02) * .5; const M = ENV.meso, a = Math.random() * TAU, d = 500 + Math.random() * 1500; let x = M.x + Math.cos(a) * d, z = M.z + Math.sin(a) * d; const f = cam.fwd, w = 700 + Math.random() * 1900, th = Math.atan2(f[0], f[2]) + (Math.random() - .5) * 1.5; if (Math.random() < .7) { x = cam.pos[0] + Math.sin(th) * w; z = cam.pos[2] + Math.cos(th) * w; } if (Math.random() < .42) FX.bolt(x, z, { I: .7 + Math.random() * .6, cloud: Math.random() < .25 }); else FX.sheet(x, z, .5 + Math.random() * .8); } };
