'use strict';
// ================================================================= highway centreline (arc-length samples every 2 m; z strictly increases)
const RD = { DS: 2, n: 0, x: null, y: null, z: null, h: null, k: null, len: 0 };
const W_ROAD = 3.95, W_SHOULDER = 5.7; // half widths
// rolling plains. Must match GLSL baseH()
const baseH = (x, z) => (vnoise(x / 900, z / 900) - .5) * 40 + (vnoise(x / 310 + 7.3, z / 310 + 7.3) - .5) * 11 + (vnoise(x / 95 + 3.1, z / 95 + 3.1) - .5) * 2.4;
const bumpH = (x, z) => (vnoise(x / 17, z / 17) - .5) * .55 + (vnoise(x / 5.3 + 9.2, z / 5.3 + 9.2) - .5) * .17;

function genRoad(seed, len, tail = 0) {
  const r = rng(seed), DS = RD.DS, n = Math.ceil(len / DS) + 1; const kap = new Float64Array(n); let i = 0, h = 0; const segs = [];
  const push = (L, k) => { const a = i; for (let j = 0; j < L / DS && i < n; j++) kap[i++] = k; segs.push([a * DS, i * DS, k]); };
  push(760, 0); let first = true;
  while (i < n) { let t = (r() * 2 - 1) * 56 * DEG; if (first) { t = 34 * DEG; first = false; } if (Math.abs(t - h) < 20 * DEG) t = clamp(h + (h > 0 ? -1 : 1) * (28 + 30 * r()) * DEG, -58 * DEG, 58 * DEG);
    const Rr = lerp(230, 620, r()), d = Math.sign(t - h); if (tail && i * DS + Math.abs(t - h) * Rr > len - tail) { push(len, 0); break; } push(Math.abs(t - h) * Rr, d / Rr); h = t; push(lerp(110, 520, r() * r()), 0); }
  // clothoid-like easing
  const box = (a, w) => { const o = new Float64Array(n); let s = 0; for (let j = 0; j < n; j++) { s += a[j]; if (j >= w) s -= a[j - w]; o[j] = s / w; } return o; }; let k2 = box(box(kap, 22), 22);
  const X = new Float64Array(n), Z = new Float64Array(n), Hh = new Float64Array(n), Y = new Float64Array(n); let hh = 0, x = 0, z = 0;
  for (let j = 0; j < n; j++) { X[j] = x; Z[j] = z; Hh[j] = hh; const km = k2[j]; const hm = hh + km * DS * .5; x += Math.sin(hm) * DS; z += Math.cos(hm) * DS; hh += km * DS; }
  // grade: low-passed terrain
  const raw = new Float64Array(n); for (let j = 0; j < n; j++) raw[j] = baseH(X[j], Z[j]); const w = 34; let y = raw; for (let p = 0; p < 3; p++) { const o = new Float64Array(n); let s = 0, c = 0; for (let j = -w; j < n; j++) { if (j + w < n) { s += y[j + w]; c++; } if (j - w - 1 >= 0) { s -= y[j - w - 1]; c--; } if (j >= 0) o[j] = s / c; } y = o; }
  for (let j = 0; j < n; j++) Y[j] = y[j] + .75;
  Object.assign(RD, { n, x: X, y: Y, z: Z, h: Hh, k: k2, len: (n - 1) * DS, segs });
}
const _rp = { x: 0, y: 0, z: 0, h: 0, k: 0, g: 0 };
function roadAt(s, o = _rp) { const f = clamp(s / RD.DS, 0, RD.n - 1.001), i = f | 0, t = f - i; o.x = lerp(RD.x[i], RD.x[i + 1], t); o.y = lerp(RD.y[i], RD.y[i + 1], t); o.z = lerp(RD.z[i], RD.z[i + 1], t); o.h = lerp(RD.h[i], RD.h[i + 1], t); o.k = RD.k[i]; o.g = (RD.y[i + 1] - RD.y[i]) / RD.DS; return o; }
// project a point on the centreline: s along, u signed lateral (+ = left of travel, i.e. +x when heading +z)
const _rl = { s: 0, u: 0, y: 0, h: 0 };
function roadLocate(x, z, o = _rl) { let a = 0, b = RD.n - 1; while (b - a > 1) { const m = (a + b) >> 1; RD.z[m] < z ? a = m : b = m; } let s = a * RD.DS; const p = o._p || (o._p = {});
  for (let i = 0; i < 9; i++) { roadAt(s, p); const d = (x - p.x) * Math.sin(p.h) + (z - p.z) * Math.cos(p.h); s = clamp(s + d * .85, 0, RD.len); if (Math.abs(d) < .02) break; }
  roadAt(s, p); o.s = s; o.u = (x - p.x) * Math.cos(p.h) - (z - p.z) * Math.sin(p.h); o.y = p.y; o.h = p.h; return o; }
const roadXZ = (s, u) => { const p = roadAt(s); return [p.x + Math.cos(p.h) * u, p.z - Math.sin(p.h) * u]; };
// cross-section relative to the centreline height; must match GLSL roadProf()
function roadProf(a) { a = Math.abs(a); if (a < W_ROAD) return -.018 * a; if (a < W_SHOULDER) return -.018 * W_ROAD - .055 * (a - W_ROAD); const y0 = -.018 * W_ROAD - .055 * (W_SHOULDER - W_ROAD); return y0 - .82 * sstep(W_SHOULDER, 9.2, a) + .28 * sstep(9.2, 13, a); }
// ---- fields: 380 m parcels. returns random 0..1 for the parcel and distance to its border
const FIELD = 380;
function fieldAt(x, z) { const fx = x / FIELD + .37, fz = z / FIELD + .11, ix = Math.floor(fx), iz = Math.floor(fz), a = fx - ix, b = fz - iz; return { r: RAND_TAB[(ix & 255) + (iz & 255) * 256], e: Math.min(a, 1 - a, b, 1 - b) * FIELD, ix, iz }; }
const _gl = { s: 0, u: 0, y: 0, h: 0 };
let FLATS = [], PADS = [], MOUND = null; // farmyards {x,z,r,y,s}; earth bank over the shelter {x,z,s,c,y}
function moundH(x, z, h, o) { const dx = x - o.x, dz = z - o.z, l = Math.abs(dx * o.c - dz * o.s), a = dx * o.s + dz * o.c; if (a < 1.6 || a > 104 || l > 22) return h; if (l < 5.4 && a < 62.6) return o.y + (l < 3.8 ? .05 : -.1); const p = clamp(5.4 - (l - 6.8) * .52, 0, 5.4) * (1 - sstep(65, 102, a)); return Math.max(h, o.y - .6 + p); }
function groundH(x, z, out) { const L = roadLocate(x, z, _gl), a = Math.abs(L.u); const rp = L.y + roadProf(a); if (out) { out.s = L.s; out.u = L.u; out.rh = L.h; } if (MOUND && L.s > MOUND.sg - 4) { const m = moundH(x, z, -1e9, MOUND); if (m > -1e8) return m; } if (a < W_SHOULDER) return rp;
  let h = baseH(x, z) + bumpH(x, z) * sstep(7, 14, a); for (const f of FLATS) { if (Math.abs(f.s - L.s) > 240) continue; const d = Math.hypot(x - f.x, z - f.z); if (d < f.r * 1.7) h = lerp(f.y, h, sstep(f.r, f.r * 1.7, d)); }
  h = lerp(rp + bumpH(x, z) * sstep(7, 14, a), h, sstep(12, 34, a)); for (const P of PADS) { if (L.s < P[0] - 6 || L.s > P[1] + 6) continue; const k = sstep(P[0] - 6, P[0], L.s) * (1 - sstep(P[1], P[1] + 6, L.s)) * sstep(P[2] - 5, P[2], L.u) * (1 - sstep(P[3], P[3] + 5, L.u)); h = lerp(h, L.y - .17, k); } return h; }
function groundN(x, z, e = .6) { const a = groundH(x - e, z), b = groundH(x + e, z), c = groundH(x, z - e), d = groundH(x, z + e); return V.norm([a - b, 2 * e, c - d]); }

G.ground = `
float baseH(vec2 w){return (vnoise(w/900.)-.5)*40.+(vnoise(w/310.+7.3)-.5)*11.+(vnoise(w/95.+3.1)-.5)*2.4;}
float bumpH(vec2 w){return (vnoise(w/17.)-.5)*.55+(vnoise(w/5.3+9.2)-.5)*.17;}
float roadProf(float a){a=abs(a);if(a<3.95)return -.018*a;if(a<5.7)return -.0711-.055*(a-3.95);return -.16735-.82*smoothstep(5.7,9.2,a)+.28*smoothstep(9.2,13.,a);}
vec2 fieldAt(vec2 w){vec2 f=w/380.+vec2(.37,.11);vec2 i=floor(f),q=f-i;vec2 e=min(q,1.-q);return vec2(texelFetch(uRand,ivec2(i)&255,0).r,min(e.x,e.y)*380.);}
`;
