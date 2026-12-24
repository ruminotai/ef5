'use strict';
// ================================================================= wind on the CPU, vehicle dynamics, flying debris
// mirrors G.wind, with inflow and updraught added for loose objects
function windCPU(p, o) {
  const g = noise1(ENV.time * .23 + p[2] * .004, 3) * .5 + .5, m = .35 + 1.35 * g; o[0] = ENV.wind[0] * m; o[1] = 0; o[2] = ENV.wind[1] * m;
  for (const t of ENV.tor) { if (t.op < .05 || t.reach < .2) continue; const s = t.reach * t.op, h = p[1] - t.y, k = clamp(h / t.H, 0, 1), ax = t.x + t.lx * k * k * (1.6 - .6 * k), az = t.z + t.lz * k * k * (1.6 - .6 * k); const dx = p[0] - ax, dz = p[2] - az, r = Math.hypot(dx, dz) + 1, R0 = t.r0 * 1.25, Rh = lerp(t.r0, t.r1, .34 * k + .66 * Math.pow(k, t.flare)) * 1.2; const R = Math.max(R0, Rh);
    const vt = 78 * s * (r < R ? r / R : Math.pow(R / r, .72)), nx = dx / r, nz = dz / r; const inn = vt * (h < 60 ? .42 : h < 200 ? .22 : lerp(.12, -.35, sstep(.45, .95, k))); o[0] += nz * vt - nx * inn; o[2] += -nx * vt - nz * inn;
    const up = s * 62 * Math.exp(-Math.pow((r - R * .75) / (R * .62), 2)) * sstep(-2, 26, h) * (1 - sstep(.72, 1.05, k)); o[1] += up; }
  return o; }
const windSpeedAt = p => { const w = windCPU(p, [0, 0, 0]); return Math.hypot(w[0], w[2]); };

// ---------------------------------------------------------------- the truck: rigid body on four sprung wheels with a combined-slip tyre
class Truck {
  constructor(viz) { this.viz = viz; this.m = 2550; this.I = [4300, 4900, 1050]; this.cg = [0, .62, .10]; this.wheels = WHEEL_POS.map((w, i) => ({ c: [w[0], w[1] + .02, w[2]], front: i < 2, x: 0, v: 0, om: 0, spin: 0, steer: 0, fz: 0, slip: 0, sa: 0, gnd: false, surf: 0, cp: [0, 0, 0] })); this.reset(0, 0, 0); }
  reset(s, u, v) { const p = roadAt(s), [x, z] = roadXZ(s, u); this.q = Q.axis([0, 1, 0], p.h); this.p = V.add([x, groundH(x, z) + .02, z], Q.rot(this.q, this.cg)); this.v = [Math.sin(p.h) * v, p.g * v, Math.cos(p.h) * v]; this.w = [0, 0, 0]; this.steer = 0; this.thr = this.brk = 0; this.gear = 1; this.rpm = 800; this.shift = 0; this.dmg = 0; this.air = 0; this.imp = 0; this.load = 0; this.held = false; this.latG = this.lonG = 0; this.onRoad = 1; this.wheels.forEach(w => { w.om = v / .435; w.x = 0; w.v = 0; w.slip = w.sa = 0; }); this.sync(); this.viz.latch(); }
  // body origin (ground plane under the car) for rendering
  sync() { const z = this.viz; z.q = [...this.q]; z.p = V.sub(this.p, Q.rot(this.q, this.cg)); this.wheels.forEach((w, i) => { const k = z.wh[i]; k.y = w.x; k.steer = w.steer; k.spin = w.spin; }); }
  get fwd() { return Q.rot(this.q, [0, 0, 1]); } get up() { return Q.rot(this.q, [0, 1, 0]); }
  get speed() { return Math.hypot(this.v[0], this.v[1], this.v[2]); } get fspd() { return V.dot(this.v, this.fwd); }
  surface(u, x, z) { const a = Math.abs(u); return a < W_ROAD + .1 ? 0 : a < W_SHOULDER + .4 ? 1 : 2; } // asphalt, gravel, field
  step(dt, inp) { // inp: steer -1..1 (+ = left), thr 0..1, brk 0..1, hb
    const n = clamp(Math.ceil(dt * 235), 2, 12), h = dt / n; this.imp = 0; const wnd = windCPU(this.p, this._w || (this._w = [0, 0, 0])); const v0 = [...this.v];
    for (let k = 0; k < n; k++) this.sub(h, inp, wnd, k === 0); const a = [(this.v[0] - v0[0]) / dt, (this.v[1] - v0[1]) / dt, (this.v[2] - v0[2]) / dt], f = this.fwd, l = Q.rot(this.q, [1, 0, 0]); this.lonG = damp(this.lonG, V.dot(a, f) / 9.81, 9, dt); this.latG = damp(this.latG, V.dot(a, l) / 9.81, 9, dt); this.sync(); }
  sub(h, inp, wnd, k0) {
    const q = this.q, f = Q.rot(q, [0, 0, 1]), l = Q.rot(q, [1, 0, 0]), up = Q.rot(q, [0, 1, 0]), vf = V.dot(this.v, f), vl = V.dot(this.v, l), sp = Math.abs(vf);
    // speed-sensitive steering with a helping hand when the tail steps out
    const lim = lerp(.62, .052, Math.pow(clamp(sp / 52), .62)); let tgt = inp.steer * lim; if (sp > 6) { const b = clamp(Math.atan2(vl, sp), -.6, .6); tgt += (b - clamp(b, -.055, .055)) * .85 * (inp.assist ?? 1); } this.steer = damp(this.steer, clamp(tgt, -.64, .64), 11, h);
    const pw = 1 - this.dmg * .38; // engine: torque curve through six gears
    const G = [3.9, 2.35, 1.62, 1.22, 1.0, .80], fd = 3.55, wr = this.wheels[2].om * .5 + this.wheels[3].om * .5, rpm = Math.max(780, Math.abs(wr) * G[this.gear - 1] * fd * 9.549); this.rpm = damp(this.rpm, this.shift > 0 ? rpm * .92 : Math.max(rpm, 800 + inp.thr * 900 * (sp < 4 ? 1 : 0)), 14, h); this.shift -= h;
    if (this.shift <= 0) { if (rpm > (inp.thr > .7 ? 5750 : 3900) && this.gear < 6) { this.gear++; this.shift = .22; } else if (this.gear > 1 && rpm < (inp.thr > .7 ? 3300 : 1700) && Math.abs(wr) * G[this.gear - 2] * fd * 9.549 < 5300) { this.gear--; this.shift = .16; } }
    const rn = clamp(rpm / 6000, .12, 1.02), tq = 640 * pw * (1.02 - 1.35 * (rn - .60) * (rn - .60)) * (rpm > 6050 ? 0 : 1), rev = inp.brk > .1 && vf < 1.2 && inp.thr < .1; let drive = this.shift > 0 ? 0 : inp.thr * tq * G[this.gear - 1] * fd * .90; drive *= 1 - sstep(49, 53.5, vf); if (rev) drive = vf > -9 ? -2600 : 0; const brake = rev ? 0 : inp.brk;
    let F = [0, -9.81 * this.m, 0], T = [0, 0, 0]; const add = (P, r) => { F[0] += P[0]; F[1] += P[1]; F[2] += P[2]; const c = V.cross(r, P); T[0] += c[0]; T[1] += c[1]; T[2] += c[2]; };
    let ng = 0, slipM = 0, onr = 0; const loc = this._l || (this._l = {});
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i], c = [w.c[0], w.c[1] - this.cg[1], w.c[2] - this.cg[2]], R = .435; w.steer = w.front ? this.steer : 0; const top = V.add(this.p, Q.rot(q, [c[0], c[1] + .26, c[2]])); // strut top 0.26 above rest
      const gy = groundH(top[0], top[2], loc), len = (top[1] - gy) / Math.max(up[1], .35) - R; w.surf = this.surface(loc.u); const rest = .46, comp = rest - len; const cp = [top[0] - up[0] * (len + R), gy, top[2] - up[2] * (len + R)]; w.cp = cp;
      if (comp <= 0 || up[1] < .2) { w.fz = 0; w.gnd = false; w.x = damp(w.x, -.20, 12, h); w.om += (w.front ? drive * .4 : drive * .6) * .5 / 3.2 * h * .3; w.om *= 1 - .6 * h; if (brake > 0 || inp.hb) w.om *= 1 - 6 * h; w.spin += w.om * h; continue; }
      ng++; const r = V.sub(cp, this.p), pv = V.add(this.v, V.cross(this.w, r)), N = k0 ? (w.N = groundN(cp[0], cp[2], .5)) : (w.N || [0, 1, 0]), vz = V.dot(pv, N); w.x = clamp(.26 - len, -.20, .22);
      const kS = 46000, cD = vz < 0 ? 4600 : 5900; let fz = kS * comp - cD * vz; if (comp > .40) fz += 260000 * (comp - .40); fz = clamp(fz, 0, 62000); w.fz = fz; w.gnd = true; if (!w.surf) onr++;
      // anti-roll
      const st = Math.sin(w.steer), ct = Math.cos(w.steer); let wf = V.add(V.mul(f, ct), V.mul(l, st)); wf = V.norm(V.sub(wf, V.mul(N, V.dot(wf, N)))); const wl = V.cross(N, wf), vx = V.dot(pv, wf), vy = V.dot(pv, wl);
      const wet = ENV.wet, mu = [lerp(1.12, .96, wet), .74, lerp(.66, .57, wet)][w.surf] * (w.front ? 1.0 : 1.06), Kx = [13, 8, 6][w.surf], Ky = [10.5, 7, 5.5][w.surf];
      const I = 3.4, tqD = (w.front ? .38 : .62) * drive * .5; let tb = brake * (w.front ? 3500 : 2100) + (inp.hb && !w.front ? 4200 : 0); const roll = [.012, .028, .058][w.surf] * fz * R;
      // semi-implicit wheel spin: solve slip with the tyre's own stiffness so it stays stable at any speed
      const vr = Math.max(Math.abs(vx), 2.2); let s = (w.om * R - vx) / vr, al = Math.atan2(vy, Math.max(Math.abs(vx), 1.6)); const sx = s * Kx, sy = al * Ky, sm = Math.hypot(sx, sy) + 1e-6; const curve = x => Math.sin(1.42 * Math.atan(x)) ; const fr = mu * fz * curve(sm) / sm; let fx = fr * sx, fy = -fr * sy;
      const dF = mu * fz * Kx * R / vr * (sm < 1.2 ? 1 : .15), acc = (tqD - fx * R) / I / (1 + dF * R / I * h); w.om += acc * h; const bt = (tb + roll) / I / (1 + dF * R / I * h) * h; w.om = Math.abs(w.om) < bt ? 0 : w.om - Math.sign(w.om) * bt; if (w.front && s < -.14 && !inp.hb) w.om += (vx * .88 / R - w.om) * Math.min(1, 40 * h); if (inp.thr > 0 && s > .22 && sp < 60) w.om += (vx * 1.14 / R + .6 - w.om) * Math.min(1, (w.surf ? 6 : 16) * h); w.spin += w.om * h; w.slip = s; w.sa = al; slipM = Math.max(slipM, Math.min(1, Math.max(Math.abs(s) * 2.2 - .25, Math.abs(al) * 4.5 - .35)) * clamp((Math.abs(vx) + Math.abs(vy) + Math.abs(w.om) * .3) / 6));
      const Fw = [N[0] * fz + wf[0] * fx + wl[0] * fy, N[1] * fz + wf[1] * fx + wl[1] * fy, N[2] * fz + wf[2] * fx + wl[2] * fy]; add(Fw, V.add(r, V.mul(up, .10)));
    }
    const wa = this.wheels; for (const [a, b, k] of [[0, 1, 21000], [2, 3, 12000]]) { if (wa[a].gnd || wa[b].gnd) { const d = (wa[a].x - wa[b].x) * k; add(V.mul(up, d), Q.rot(q, [wa[a].c[0], 0, wa[a].c[2]])); add(V.mul(up, -d), Q.rot(q, [wa[b].c[0], 0, wa[b].c[2]])); } }
    // air: drag against the storm's own wind, side force at the centre of pressure, lift near the vortex
    // short of the funnel wall only part of the gale reaches the cab, or no one could hold the road
    const ws = Math.hypot(wnd[0], wnd[2]), kw = this.held ? 1 : lerp(.60, 1, sstep(66, 100, ws)), ra = [wnd[0] * kw - this.v[0], wnd[1] - this.v[1], wnd[2] * kw - this.v[2]], al = V.dot(ra, f), as = V.dot(ra, l), au = ra[1], ap = .5 * 1.16; const df = -ap * 2.4 * vf * Math.abs(vf) * (ng ? 1 : 0); add([f[0] * ap * 1.85 * al * Math.abs(al) + l[0] * ap * 4.2 * as * Math.abs(as) * this.wk, ap * 7.5 * au * Math.abs(au) * (this.held ? 1.6 : .8) + df, f[2] * ap * 1.85 * al * Math.abs(al) + l[2] * ap * 4.2 * as * Math.abs(as) * this.wk], V.add(V.mul(up, .32), V.mul(f, -.10)));
    if (!this.held && up[1] < .92) { const c = V.cross(up, [0, 1, 0]), k = 34000 * sstep(.92, .70, up[1]); T = V.add(T, V.sub(V.mul(c, k), V.mul(this.w, 3200))); } // quietly rights itself after a bad landing
    // stability control: after a knock the brakes on one side keep the tail from coming right round
    if (ng >= 2 && !this.held && !inp.hb && sp > 5 && up[1] > .8) { const e = V.dot(this.w, up) - clamp(vf * Math.tan(this.steer) / 3.7, -7.5 / sp, 7.5 / sp), x = e - clamp(e, -.30, .30), m = GAME.diff > 1 ? 7000 : 16000; T = V.add(T, V.mul(up, clamp(-x * 26000, -m, m))); }
    if (this.xf) { add(this.xf, [0, 0, 0]); T = V.add(T, this.xt || [0, 0, 0]); }
    // hull contact when rolled or landing hard
    for (const c of Truck.HULL) { const r = Q.rot(q, [c[0], c[1] - this.cg[1], c[2] - this.cg[2]]), P = V.add(this.p, r); const g = groundH(P[0], P[2]); if (P[1] < g) { const d = g - P[1], pv = V.add(this.v, V.cross(this.w, r)); const fn = clamp(90000 * d - 9000 * pv[1], 0, 190000), vt = Math.hypot(pv[0], pv[2]) + .1, ft = Math.min(.55 * fn, vt * 5200); add([-pv[0] / vt * ft, fn, -pv[2] / vt * ft], r); if (pv[1] < -2.5) this.imp = Math.max(this.imp, -pv[1] * .12); } }
    this.v = V.mad(this.v, F, h / this.m); // rotate into body axes for the inertia tensor
    const qi = [-q[0], -q[1], -q[2], q[3]], tb = Q.rot(qi, T), wb = Q.rot(qi, this.w), I = this.I; const L = [wb[0] * I[0], wb[1] * I[1], wb[2] * I[2]], gy = V.cross(wb, L); wb[0] += (tb[0] - gy[0]) / I[0] * h; wb[1] += (tb[1] - gy[1]) / I[1] * h; wb[2] += (tb[2] - gy[2]) / I[2] * h; if (ng >= 3 && !this.held) wb[1] *= 1 - .9 * h; this.w = Q.rot(q, wb); const wl = V.len(this.w); if (wl > 9) this.w = V.mul(this.w, 9 / wl);
    this.p = V.mad(this.p, this.v, h); this.q = Q.integ(q, this.w, h); this.slipM = slipM; this.air = ng ? 0 : this.air + h; this.onRoad = onr / 4; this.load = drive; }
  // push from a collision: world impulse at a world point
  hit(J, P) { this.v = V.mad(this.v, J, 1 / this.m); const r = V.sub(P, this.p), qi = [-this.q[0], -this.q[1], -this.q[2], this.q[3]], t = Q.rot(qi, V.cross(r, J)); this.w = V.add(this.w, Q.rot(this.q, [t[0] / this.I[0], t[1] / this.I[1], t[2] / this.I[2]])); }
}
Truck.prototype.wk = .55;
Truck.HULL = []; for (const x of [-.98, .98]) for (const z of [-2.95, -1.0, 1.0, 2.92]) Truck.HULL.push([x, .52, z]); for (const x of [-.70, .70]) for (const z of [-1.15, .45]) Truck.HULL.push([x, 2.0, z]); for (const x of [-.9, .9]) for (const z of [-2.9, 2.6]) Truck.HULL.push([x, 1.3, z]);

// lane keeping for the attract mode, scripted moments and automated tests
const _ad = { s: 0, u: 0 };
function autoDrive(t, uT, vMax = 99, aLat = 6.4) { const p = t.viz.p, L = roadLocate(p[0], p[2], _ad), v = Math.max(t.fspd, 0), f = t.fwd; let vm = vMax; for (let k = 8; k < 170; k += 9) { const q = roadAt(Math.min(L.s + k, RD.len - 5)); vm = Math.min(vm, Math.sqrt(aLat / Math.max(Math.abs(q.k), 1e-4) + 2 * 4.6 * Math.max(k - 14, 0))); }
  const a = roadAt(Math.min(L.s + v * .22, RD.len - 5)), kap = a.k, e = uT - L.u, he = wrapPi(a.h - Math.atan2(f[0], f[2])); const d = he * .95 + Math.atan(1.35 * e / (v + 5)) + 3.7 * kap + .0021 * v * v * kap, lim = lerp(.62, .052, Math.pow(clamp(v / 52), .62)); return { steer: clamp(d / lim, -1, 1), thr: v < vm ? clamp((vm - v) * .8 + .12) : 0, brk: v > vm + .8 ? clamp((v - vm) * .28) : 0, hb: 0, s: L.s, u: L.u }; }

// ---------------------------------------------------------------- loose objects thrown about by the storm
const DENS = [0, 0, 0, 0, 480, 480, 7, 11, 480, 1500, 150, 700]; // kg/m3 for solids, kg/m2 for sheet goods
// mass, drag k (a = k v^2), contact radius, half length, centre of mass above the model origin
const BODY = { bale: [420, .0042, .82, 0, 0], post: [9, .02, .08, .7, .6], tpost: [4, .02, .05, .7, .5], delin: [2, .06, .06, .5, .5], mailbox: [12, .02, .15, .5, .6], propane: [300, .005, .46, 1.3, .95], bin: [1500, .017, 2.6, 2.5, 3.4], bush: [15, .12, .5, 0, .6], silo: [9000, .003, 2.5, 7, 8], cow: [560, .0052, .42, .6, 1.0], spire: [520, .012, .9, 3.4, 3.2], lamp: [140, .008, .1, 3.8, 3.8], signal: [260, .007, .12, 3.2, 4.2] };
const SIGNB = [42, .034, .06, 2.4, 0];
const _lx = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const BOD = {
  L: [], max: 760, hits: [], fr: 0,
  spawn(type, p, q, sc, o = {}) { if (this.L.length >= this.max) { let k = 0, best = -1; for (let i = 0; i < 24; i++) { const j = (Math.random() * this.L.length) | 0, b = this.L[j]; if (b.keep) continue; const v = b.t + (b.rest ? 30 : 0) + b.far * .05; if (v > best) { best = v; k = j; } } this.free(k); }
    const T = typeof type === 'string' ? PROPS.types[type] : type; const R = () => (Math.random() - .5) * 4; const b = { T, p: [...p], q: [...q], sc: [...sc], c: o.c || [1, 1, 1], seed: o.seed ?? Math.random(), aux: o.aux || 0, v: o.v ? [...o.v] : [0, 0, 0], w: o.w ? [...o.w] : [R(), R(), R()], k: o.k || .03, r: o.r || .3, m: o.m || 20, t: 0, rest: 0, far: 0, life: o.life || 40, keep: o.keep, hh: o.hh || 0, solid: o.solid || 0, lift: Math.random() * 1.1 + .55, on: 0, bal: 0, cool: 0, viz: o.viz, long: o.long || null, co: o.co && (o.co[0] || o.co[1] || o.co[2]) ? [...o.co] : null };
    b.x = b.co ? V.add(b.p, Q.rot(b.q, b.co)) : b.p; this.L.push(b); if (T) T.dyn.push(b); return b; },
  free(i) { const b = this.L[i]; this.L[i] = this.L[this.L.length - 1]; this.L.pop(); if (b.T) { const d = b.T.dyn, j = d.indexOf(b); if (j >= 0) { d[j] = d[d.length - 1]; d.pop(); } } b.gone = true; if (b.viz) b.viz.vis = false; },
  clear() { for (const b of this.L) { b.gone = true; if (b.viz) b.viz.vis = false; } this.L = []; for (const k in PROPS.types) PROPS.types[k].dyn = []; },
  axis(b) { if (b.long) return b.long; const s = b.sc; return b.long = b.T && b.T.name === 'box' ? _lx[s[0] >= s[1] && s[0] >= s[2] ? 0 : s[1] >= s[2] ? 1 : 2] : _lx[1]; },
  flat(b) { if (b.fl) return b.fl; const s = b.sc; return b.fl = b.T && b.T.name === 'box' ? _lx[s[0] <= s[1] && s[0] <= s[2] ? 0 : s[1] <= s[2] ? 1 : 2] : null; },
  // turn a static instance into a free body
  loosen(it, v) { const T = it.type, s = it.sc; T.kill(it); let m, k, r, hh, co = null; if (T.name === 'box') { const a = [s[0] * s[1], s[1] * s[2], s[0] * s[2]].sort((x, y) => y - x)[0], vol = s[0] * s[1] * s[2], mt = it.aux | 0; m = mt === 6 || mt === 7 ? a * DENS[mt] : mt >= 20 ? vol * 700 + a * 2 : vol * (DENS[mt] || 500); m = Math.max(m, .8); k = .5 * 1.2 * 1.05 * a * .62 / m; r = clamp(Math.min(s[0], s[1], s[2]) * .5 + .03, .04, .5); hh = Math.max(s[0], s[1], s[2]) * .5; } else { const P = BODY[T.name] || (T.name.startsWith('b_') ? [900, .022, .3, 4.5, 5] : T.name.startsWith('g_') ? SIGNB : [34, .045, .06, 1.2, 1.7]); [m, k, r, hh] = P; const sm = s[1]; m *= sm * sm * sm; k /= sm; r *= sm; hh *= sm; if (P[4]) co = [0, P[4] * sm, 0]; }
    k = Math.min(k, .20); const big = T.name === 'propane' || T.name === 'cow'; return this.spawn(T, it.p, it.q, s, { c: it.c, seed: it.seed, aux: it.aux, k, m, r, hh, v, co, solid: m > 60 ? 1 : 0, life: m > 200 ? 80 : 30, long: big ? _lx[T.name === 'cow' ? 2 : 0] : T.name === 'bale' ? _lx[0] : null }); },
  update(dt, cp) { const W = [0, 0, 0], L = this.L; this.hits.length = 0; this.fr++;
    for (let i = L.length - 1; i >= 0; i--) { const b = L[i], x = b.x; b.t += dt; const dx = x[0] - cp[0], dz = x[2] - cp[2]; b.far = Math.hypot(dx, dz); if (b.t > b.life && (b.far > 130 || b.t > b.life + 40) || b.far > 2400 || x[1] > cp[1] + 1000) { this.free(i); continue; }
      if (b.far > 240 && (this.fr + i) & 1) { b.skip = (b.skip || 0) + dt; continue; } const d = Math.min(dt + (b.skip || 0), .06); b.skip = 0;
      if (b.rest > .6 && (this.fr + i) % 6) continue; windCPU(x, W); const rx = W[0] - b.v[0], ry = W[1] - b.v[1], rz = W[2] - b.v[2], rs = Math.hypot(rx, ry, rz);
      if (b.rest > .6) { if (rs * rs * b.k < 6) { b.v[0] = b.v[1] = b.v[2] = 0; continue; } b.rest = 0; b.v[1] = 1.5; }
      if (b.bal > 0) { b.bal -= d; b.v[1] -= 9.81 * d; } else { const tb = 1 + .5 * Math.sin(b.t * (3 + b.seed * 5) + b.seed * 40), f = Math.min(b.k * rs * tb, .8 / d); const li = b.k * rs * rs * .30 * Math.sin(b.t * (2.3 + b.seed * 4) + b.seed * 17) * b.lift; b.v[0] += rx * f * d; b.v[1] += (ry * f - 9.81 + clamp(li, -14, 22)) * d; b.v[2] += rz * f * d; }
      x[0] += b.v[0] * d; x[1] += b.v[1] * d; x[2] += b.v[2] * d; if (!b.on) { const sp = clamp(rs * .06 / (.4 + b.hh * .35), 0, 5) * (b.car ? .5 : 1); b.w[0] += (Math.sin(b.t * 1.7 + b.seed * 9) * sp - b.w[0] * .6) * d * 2; b.w[2] += (Math.cos(b.t * 1.3 + b.seed * 19) * sp - b.w[2] * .6) * d * 2; b.w[1] += (sp * .5 - b.w[1]) * d; } b.q = Q.integ(b.q, b.w, d);
      b.on = 0; if (x[1] < (b.gy ?? -1e9) + 40 || (this.fr + i) % 8 === 0 || b.gy === undefined) { const g = b.gy = groundH(x[0], x[2]); let ext = b.r, a = null; if (b.hh > b.r) { a = Q.rot(b.q, this.axis(b)); ext = b.r + Math.abs(a[1]) * b.hh * .92; }
        if (x[1] - ext < g) { b.on = 1; const pen = g + ext - x[1]; x[1] += Math.min(pen, .5); const vy = b.v[1], hv = Math.hypot(b.v[0], b.v[2]); if (vy < -2.2) { this.hits.push([b, -vy]); const e = b.m > 200 ? .16 : .30; b.v[1] = -vy * e; const kk = -vy * .45 / (.4 + b.hh * .5); b.w[0] += (Math.random() - .5) * kk; b.w[2] += (Math.random() - .5) * kk; } else b.v[1] = Math.max(0, vy);
          const round = b.T && b.T.name === 'bale', fr = Math.exp(-d * (round ? .35 : b.car ? 1.0 + 4 / (1 + hv * .2) : 2.8)); b.v[0] *= fr; b.v[2] *= fr;
          if (round) { const ax = Q.rot(b.q, _lx[0]), rl = V.cross([0, 1, 0], b.v), c = V.cross(ax, [0, -ax[1], 0]); b.w = [damp(b.w[0], rl[0] / b.r + c[0] * 6, 7, d), damp(b.w[1], c[1] * 6, 7, d), damp(b.w[2], rl[2] / b.r + c[2] * 6, 7, d)]; }
          else if (a) { // lay long and flat things down along the ground, let them slew and tumble while they are fast
            const fl = b.car ? null : this.flat(b); let c = V.mul(V.cross(a, V.norm([a[0], 0, a[2] + 1e-4])), 10); if (b.car) { const u = Q.rot(b.q, _lx[1]), s = Math.abs(u[1]) > .55 ? Math.sign(u[1]) : 0; const tg = s ? [0, s, 0] : V.norm([u[0], 0, u[2] + 1e-4]); c = V.add(c, V.mul(V.cross(u, tg), 5)); } else if (fl) { const u = Q.rot(b.q, fl); c = V.add(c, V.mul(V.cross(u, [0, Math.sign(u[1]) || 1, 0]), 8)); } const roll = V.cross([0, 1, 0], b.v), k2 = clamp(hv / 16) * (b.car ? .32 : .5); b.w = V.add(V.mul(b.w, Math.exp(-(b.car ? 1.6 : 4) * d)), V.mul(V.add(c, V.mul(roll, k2 / (.5 + b.r * 2))), d * (b.car ? 2.2 : 1))); }
          if (Math.hypot(b.v[0], b.v[1], b.v[2]) < .5 && Math.hypot(b.w[0], b.w[1], b.w[2]) < .7) b.rest += d; else b.rest = 0; } }
      if (b.co) { const o = Q.rot(b.q, b.co); b.p[0] = x[0] - o[0]; b.p[1] = x[1] - o[1]; b.p[2] = x[2] - o[2]; } } },
};
