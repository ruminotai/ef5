'use strict';
// ================================================================= frame state shared with every shader
const ENV = { // world-space description of the light and the storm; game code animates this
  time: 0, sunAz: 0, sunEl: 6 * DEG, sunCol: [9.6, 6.3, 3.5], sunVis: 1, mie: 2.2,
  tor: [0, 1].map(() => ({ x: 0, y: 0, z: 0, r0: 60, lx: 0, lz: 0, H: 640, r1: 240, flare: 4.5, reach: 0, dust: 0, sway: 26, dr: 190, dh: 120, twist: 1.1, op: 0, rot: [0, 0, 0, 0] })),
  meso: { x: 0, z: 0, r: 420, d: 190 }, deckBase: 640, edge: 2600, mesoPh: 0,
  flash: [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], flashCol: [.78, .86, 1.25], flashAmb: 0,
  rain: 0, wet: .35, windSpd: 12, ext: 1 / 7000, wind: [8, 3], windOff: [0, 0], exposure: 1, bow: 1,
  car: { x: 0, y: 0, z: 0, yaw: 0, hl: 0, hdir: [0, 0, 1] },
};
const sunDir = () => { const c = Math.cos(ENV.sunEl); return [Math.sin(ENV.sunAz) * c, Math.sin(ENV.sunEl), Math.cos(ENV.sunAz) * c]; };

const SCENE = { opaque: [], shadow: [], forward: [], air: [], lights: [] };

const R = { ubo: null, buf: new Float32Array(232), P: {}, frame: 0, shadowRes: 2048, splits: [20, 88, 360], sm: [], smTex: null, smF: [], envStep: 0, dbg: 0, volDiv: 2, quality: 2, sharp: .55,
  compile() {
    const P = this.P;
    P.skylut = new Prog('skylut', VS_FS, FS_SKYLUT); P.env = new Prog('env', VS_FS, FS_ENV); P.pref = new Prog('pref', VS_FS, FS_PREF);
    P.vol = new Prog('vol', VS_FS, FS_VOL); P.volt = new Prog('volt', VS_FS, FS_VOLT); P.linz = new Prog('linz', VS_FS, FS_LINZ);
    P.ao = new Prog('ao', VS_FS, FS_AO); P.aob = new Prog('aob', VS_FS, FS_AOB); P.ssr = new Prog('ssr', VS_FS, FS_SSR); P.ssrb = new Prog('ssrb', VS_FS, FS_SSRB);
    P.light = new Prog('light', VS_FS, FS_LIGHT); P.taa = new Prog('taa', VS_FS, FS_TAA); P.tmax = new Prog('tmax', VS_FS, FS_TMAX); P.nmax = new Prog('nmax', VS_FS, FS_NMAX); P.mb = new Prog('mb', VS_FS, FS_MB);
    P.down = new Prog('down', VS_FS, FS_DOWN); P.up = new Prog('up', VS_FS, FS_UP); P.expo = new Prog('expo', VS_FS, FS_EXPO); P.final = new Prog('final', VS_FS, FS_FINAL); P.mir = new Prog('mir', VS_FS, FS_MIR);
  },
  init() {
    this.ubo = gl.createBuffer(); gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo); gl.bufferData(gl.UNIFORM_BUFFER, this.buf.byteLength, gl.DYNAMIC_DRAW); gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, this.ubo);
    TEX.sky = mkTex({ w: 256, h: 192, fmt: 'rgba16f' }); this.fSky = mkFBO(TEX.sky);
    const cube = (n, m) => mkTex({ type: 'cube', w: n, h: n, fmt: 'rgba16f', mips: m });
    TEX.envRaw = cube(128, 6); TEX.env = cube(128, 6); TEX.envB = cube(128, 6); this.fEnvB = []; TEX.irr = cube(16, 1); TEX.irrB = cube(16, 1); this.fRaw = []; this.fEnv = []; this.fIrr = []; this.fIrrB = [];
    for (let f = 0; f < 6; f++) { this.fRaw.push(mkFBO({ t: TEX.envRaw, face: f })); this.fIrr.push(mkFBO({ t: TEX.irr, face: f })); this.fIrrB.push(mkFBO({ t: TEX.irrB, face: f })); this.fEnv.push([]); this.fEnvB.push([]); for (let m = 0; m < 6; m++) { this.fEnv[f].push(mkFBO({ t: TEX.env, face: f, level: m })); this.fEnvB[f].push(mkFBO({ t: TEX.envB, face: f, level: m })); } }
    this.setShadowRes(this.shadowRes);
  },
  setShadowRes(n) { freeTex(this.smTex); this.shadowRes = n; this.smTex = mkTex({ type: 'arr', w: n, h: n, d: 3, fmt: 'depth24', cmp: true }); this.smF.forEach(f => gl.deleteFramebuffer(f)); this.smF = [0, 1, 2].map(i => mkFBO([], { t: this.smTex, layer: i })); this.frameSM = 0; },
  // -------- pack uniforms for a camera
  pack(cam, w, h, jit, commit = false) {
    const b = this.buf, E = ENV, asp = w / h, near = cam.near || .22, far = 14000; const ty = Math.tan(cam.fov / 2), tx = ty * asp;
    const V0 = M4.viewRot(cam.fwd, cam.up), P0 = M4.persp(cam.fov, asp, near, far), PJ = P0.slice(); PJ[8] -= jit[0]; PJ[9] -= jit[1];
    const vpn = M4.mul(P0, V0), vp = M4.mul(PJ, V0); const s = cam.state || (cam.state = {}); const pvpn = s.vpn || vpn, pp = s.pos || cam.pos, pj = s.jit || jit;
    const cut = Math.hypot(pp[0] - cam.pos[0], pp[1] - cam.pos[1], pp[2] - cam.pos[2]) > 60 || cam.cut; const prev = cut ? vpn : pvpn, ppos = cut ? cam.pos : pp;
    b.set(vp, 0); b.set(vpn, 16); b.set(prev, 32); b.set(V0, 48); const p = cam.pos;
    b.set([p[0], p[1], p[2], E.time % 3600], 64); b.set([mod(p[0], 1024), E.bow, mod(p[2], 1024), this.frame % 4096], 68); b.set([p[0] - ppos[0], p[1] - ppos[1], p[2] - ppos[2], this.dt], 72);
    b.set([w, h, 1 / w, 1 / h], 76); b.set([near, far, tx, ty], 80); b.set([jit[0], jit[1], pj[0], pj[1]], 84);
    const sd = sunDir(); b.set([sd[0], sd[1], sd[2], E.sunVis], 88); b.set([E.sunCol[0], E.sunCol[1], E.sunCol[2], 1], 92);
    for (let i = 0; i < 2; i++) { const t = E.tor[i]; b.set([t.x - p[0], t.y - p[1], t.z - p[2], t.r0], 96 + i * 4); b.set([t.lx, t.H, t.lz, t.r1], 104 + i * 4); b.set([t.flare, t.op > 0 ? t.reach : 0, t.dust, t.sway], 112 + i * 4); b.set([t.dr, t.dh, t.twist, t.op], 120 + i * 4); b.set(t.rot, 128 + i * 4); }
    b.set([E.meso.x - p[0], E.meso.z - p[2], E.meso.r, E.meso.d], 136); b.set([E.deckBase, E.edge, E.mesoPh, (E.time / 64) % 1], 140);
    for (let i = 0; i < 3; i++) { const f = E.flash[i]; b.set([f[0] - p[0], f[1] - p[1], f[2] - p[2], f[3]], 144 + i * 4); } b.set([...E.flashCol, E.flashAmb], 156);
    b.set([E.rain, E.wet, E.windSpd, E.ext], 160); b.set([E.wind[0], E.wind[1], mod(E.windOff[0], 4096), mod(E.windOff[1], 4096)], 164); b.set([0, 0, E.exposure, 0], 168);
    for (let i = 0; i < 3; i++) if (this.sm[i]) { const m = this.sm[i].m.slice(), o = this.sm[i].o; const d = [p[0] - o[0], p[1] - o[1], p[2] - o[2]]; m[12] += m[0] * d[0] + m[4] * d[1] + m[8] * d[2]; m[13] += m[1] * d[0] + m[5] * d[1] + m[9] * d[2]; m[14] += m[2] * d[0] + m[6] * d[1] + m[10] * d[2]; b.set(m, 172 + i * 16); }
    b.set([this.splits[0], this.splits[1], this.splits[2], 1 / this.shadowRes], 220); const c = E.car; b.set([c.x - p[0], c.y - p[1], c.z - p[2], c.yaw], 224); b.set([...c.hdir, c.hl], 228);
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo); gl.bufferSubData(gl.UNIFORM_BUFFER, 0, b);
    if (commit) { s.vpn = vpn; s.pos = [...p]; s.jit = jit; cam.ppos = ppos; } cam.vpn = vpn; cam.tx = tx; cam.ty = ty; return { vp, vpn, prev, ppos, cut };
  },
  // -------- sun cascades, texel-snapped in world space
  shadows(cam, asp) {
    const L = sunDir(), z = L, x = V.norm(V.cross([0, 1, 0], z)), y = V.cross(z, x); const ty = Math.tan(cam.fov / 2), tx = ty * asp; const f = V.norm(cam.fwd); let n = .2;
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.colorMask(false, false, false, false); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.6, 2.5);
    for (let c = 0; c < 3; c++) {
      const fz = this.splits[c]; if (c === 2 && this.sm[2] && (this.frame & 1)) { n = fz; continue; }
      const k = 1 + tx * tx + ty * ty; let cz = Math.min(fz, (n + fz) * .5 * k), rad = Math.sqrt((fz - cz) * (fz - cz) + fz * fz * (k - 1)); rad = Math.ceil(rad * 4) / 4;
      const ctr = V.mad(cam.pos, f, cz), tex = 2 * rad / this.shadowRes; let lx = V.dot(ctr, x), ly = V.dot(ctr, y), lz = V.dot(ctr, z); lx = Math.floor(lx / tex) * tex; ly = Math.floor(ly / tex) * tex;
      const o = [Math.round(cam.pos[0]), Math.round(cam.pos[1]), Math.round(cam.pos[2])]; const far = rad + 60, near = rad + 520; // towards sun
      // light space relative to origin o
      const tx0 = V.dot(o, x) - lx, ty0 = V.dot(o, y) - ly, tz0 = V.dot(o, z) - lz; const s = 1 / rad, d = 2 / (near + far);
      // clip: X = x.(p) * s ; Z: +sun -> near
      const m = new Float32Array([x[0] * s, y[0] * s, -z[0] * d, 0, x[1] * s, y[1] * s, -z[1] * d, 0, x[2] * s, y[2] * s, -z[2] * d, 0, tx0 * s, ty0 * s, -(tz0 - near) * d - 1, 1]);
      const uv = m.slice(); for (let i = 0; i < 4; i++) { uv[i * 4] *= .5; uv[i * 4 + 1] *= .5; uv[i * 4 + 2] *= .5; } uv[12] += .5; uv[13] += .5; uv[14] += .5;
      this.sm[c] = { m: uv, clip: m, o, rad, ctr, c }; bindFBO(this.smF[c]); gl.clear(gl.DEPTH_BUFFER_BIT); for (const fn of SCENE.shadow) fn(this.sm[c]); n = fz * .92;
    }
    gl.disable(gl.POLYGON_OFFSET_FILL); gl.colorMask(true, true, true, true);
  },
  torV() { const a = new Float32Array(8), s = this._tv || (this._tv = [0, 1].map(() => ({}))); // per-frame motion of each funnel (angle, dx, dz, dy)
    ENV.tor.forEach((t, i) => { const q = s[i]; if (q.f !== this.frame) { q.d = q.x === undefined ? [0, 0, 0] : [wrapPi(t.rot[2] - q.r) , t.x - q.x, t.z - q.z]; if (Math.hypot(q.d[1], q.d[2]) > 20) q.d = [0, 0, 0]; q.x = t.x; q.z = t.z; q.r = t.rot[2]; q.f = this.frame; } a.set([q.d[0] * .8, q.d[1], q.d[2], this.dt * 13], i * 4); }); return a; },
  bindStorm(p) { return p.t('uShape', TEX.shape).t('uDetail', TEX.detail).t('uSkyLUT', TEX.sky).t('uBlue', TEX.blue).t('uIrr', TEX.irr).t('uEnv', TEX.env); },
  // -------- sky LUT and reflection probe, amortised over frames
  probe(all) {
    const P = this.P; gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    if (all || this.envStep === 0) { bindFBO(this.fSky); P.skylut.use().f('uMie', ENV.mie); drawFS(); }
    const raw = f => { bindFBO(this.fRaw[f]); this.bindStorm(P.env.use()).i('uFace', f).f('uGndK', 1); drawFS(); };
    const mips = () => { gl.bindTexture(gl.TEXTURE_CUBE_MAP, TEX.envRaw); gl.generateMipmap(gl.TEXTURE_CUBE_MAP); };
    const pre = f => { P.pref.use().t('uSrc', TEX.envRaw).i('uFace', f).f('uIrrM', 0); for (let m = 0; m < 6; m++) { bindFBO(this.fEnvB[f][m]); P.pref.f('uRough', Math.max(.015, Math.pow(m / 4.6, 2))); drawFS(); } };
    const ir = () => { P.pref.use().t('uSrc', TEX.envRaw).f('uIrrM', 1); for (let f = 0; f < 6; f++) { bindFBO(this.fIrrB[f]); P.pref.i('uFace', f); drawFS(); } [TEX.irr, TEX.irrB] = [TEX.irrB, TEX.irr];[this.fIrr, this.fIrrB] = [this.fIrrB, this.fIrr]; };
    const swap = () => { [TEX.env, TEX.envB] = [TEX.envB, TEX.env];[this.fEnv, this.fEnvB] = [this.fEnvB, this.fEnv]; }; // the six faces change over together, so no seam shows between old and new ones
    if (all) { for (let k = 0; k < 3; k++) { for (let f = 0; f < 6; f++) raw(f); mips(); ir(); } for (let f = 0; f < 6; f++) pre(f); swap(); this.envStep = 0; return; }
    const s = this.envStep; if (s < 6) raw(s); else if (s === 6) { mips(); ir(); } else { pre(s - 7); if (s === 12) swap(); } this.envStep = (s + 1) % 13;
  },
};

const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };

class View {
  constructor(o = {}) { this.o = Object.assign({ ss: true, taa: true, mb: true, final: true }, o); this.w = 0; this.h = 0; this.n = 0; this.tx = []; this.fb = []; this.reset = 1; }
  T(o) { const t = mkTex(o); this.tx.push(t); return t; } F(c, d) { const f = mkFBO(c, d); this.fb.push(f); return f; }
  resize(w, h, volDiv) {
    if (w === this.w && h === this.h && volDiv === this.vd) return; const j = (this.n - 1) & 1, old = this.w > 16 && this.hist && !this.reset && this.o.final ? { w: this.w, h: this.h, vw: this.vw, vh_: this.vhh, hist: this.hist[j & 1], vh: this.vh[j & 1], ex: this.ex[j & 1], tx: this.tx, fb: this.fb } : null; if (!old) { this.tx.forEach(freeTex); this.fb.forEach(f => gl.deleteFramebuffer(f)); } this.tx = []; this.fb = []; this.w = w; this.h = h; this.vd = volDiv; this.reset = 1;
    const T = o => this.T(Object.assign({ w, h }, o)), hw = (w + 1) >> 1, hh = (h + 1) >> 1, vw = this.vw = Math.ceil(w / volDiv), vh = this.vhh = Math.ceil(h / volDiv);
    this.g0 = T({ fmt: 'rgba8', filter: 'nearest' }); this.g1 = T({ fmt: 'rgba16f', filter: 'nearest' }); this.g2 = T({ fmt: 'rg16f', filter: 'nearest' }); this.g3 = T({ fmt: 'r11g11b10', filter: 'nearest' }); this.dep = T({ fmt: 'depth24', filter: 'nearest' });
    this.fG = this.F([this.g0, this.g1, this.g2, this.g3], this.dep); this.z = T({ fmt: 'r32f', filter: 'nearest' }); this.fZ = this.F(this.z);
    this.hdr = T({ fmt: 'rgba16f' }); this.fH = this.F(this.hdr); this.fHD = this.F(this.hdr, this.dep);
    const v = f => T({ w: vw, h: vh, fmt: f }); this.vc = v('rgba16f'); this.vz = v('rg16f'); this.fV = this.F([this.vc, this.vz]); this.vh = [0, 1].map(() => { const c = v('rgba16f'), z = v('rg16f'); return { c, z, f: this.F([c, z]) }; });
    if (this.o.ss) { const H = f => T({ w: hw, h: hh, fmt: f }); this.ao = [0, 1].map(() => { const t = H('rg16f'); return { t, f: this.F(t) }; }); this.ssr = [0, 1].map(() => { const t = H('rgba16f'); return { t, f: this.F(t) }; }); }
    if (this.o.taa) this.hist = [0, 1].map(() => { const t = T({ fmt: 'rgba16f' }); return { t, f: this.F(t) }; });
    if (this.o.mb) { const tw = Math.ceil(w / 20), th = Math.ceil(h / 20); this.tm = [0, 1].map(() => { const t = T({ w: tw, h: th, fmt: 'rg16f', filter: 'nearest' }); return { t, f: this.F(t) }; }); this.mbt = T({ fmt: 'rgba16f' }); this.fMB = this.F(this.mbt); }
    if (this.o.final) { this.bl = []; let bw = w, bh = h; for (let i = 0; i < 7; i++) { bw = Math.max(2, bw >> 1); bh = Math.max(2, bh >> 1); const t = T({ w: bw, h: bh, fmt: 'r11g11b10' }); this.bl.push({ t, f: this.F(t), w: bw, h: bh }); } this.ex = [0, 1].map(() => { const t = T({ w: 1, h: 1, fmt: 'rgba32f', filter: 'nearest' }); return { t, f: this.F(t) }; }); }
    else { this.out = T({ fmt: 'rgba8' }); this.fO = this.F(this.out); }
    for (const f of this.fb) { bindFBO(f); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
    // a change of resolution keeps the accumulated image, so nothing flickers when it happens
    if (old) { const cp = (a, b, w0, h0, w1, h1, n) => { gl.bindFramebuffer(gl.READ_FRAMEBUFFER, a.fb || a); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, b.fb || b); for (let i = 0; i < n; i++) { gl.readBuffer(gl.COLOR_ATTACHMENT0 + i); gl.drawBuffers([...Array(n).keys()].map(k => k === i ? gl.COLOR_ATTACHMENT0 + i : gl.NONE)); gl.blitFramebuffer(0, 0, w0, h0, 0, 0, w1, h1, gl.COLOR_BUFFER_BIT, w0 === w1 ? gl.NEAREST : gl.LINEAR); } gl.readBuffer(gl.COLOR_ATTACHMENT0); gl.drawBuffers([...Array(n).keys()].map(k => gl.COLOR_ATTACHMENT0 + k)); };
      for (const k of [0, 1]) { cp(old.hist.f, this.hist[k].f, old.w, old.h, w, h, 1); cp(old.vh.f, this.vh[k].f, old.vw, old.vh_, vw, vh, 2); cp(old.ex.f, this.ex[k].f, 1, 1, 1, 1, 1); } old.tx.forEach(freeTex); old.fb.forEach(f => gl.deleteFramebuffer(f)); this.reset = 0; }
  }
  render(cam, opt = {}) {
    const P = R.P, { w, h } = this, i = this.n & 1, j = 1 - i, full = this.o.final; const k = this.n % 16 + 1; const jit = this.o.taa ? [(halton(k, 2) - .5) * 2 / w, (halton(k, 3) - .5) * 2 / h] : [0, 0];
    const T = n => full ? GPUT.begin(n) : GPUT.mir && GPUT.begin('m:' + n), E = () => (full || GPUT.mir) && GPUT.end(); const F = R.pack(cam, w, h, jit, true); if (F.cut || cam.cut) this.reset = 1; this.cam = cam;
    // G-buffer
    T('gbuf'); bindFBO(this.fG); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.disable(gl.BLEND); gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 1]); gl.clearBufferfv(gl.COLOR, 1, [0, 0, 1, 0]); gl.clearBufferfv(gl.COLOR, 2, [0, 0, 0, 0]); gl.clearBufferfv(gl.COLOR, 3, [0, 0, 0, 0]); gl.clearBufferfv(gl.DEPTH, 0, [1]);
    if (GPUT.mir) { E(); SCENE.opaque.forEach((fn, i) => { T('g' + i); fn(this, cam); E(); }); } else for (const fn of SCENE.opaque) fn(this, cam); gl.disable(gl.CULL_FACE); E();
    gl.disable(gl.DEPTH_TEST); gl.depthMask(false);
    bindFBO(this.fZ); P.linz.use().t('uDepth', this.dep); drawFS();
    if (this.o.ss) {
      T('ao'); bindFBO(this.ao[0].f); P.ao.use().t('uZ', this.z).t('uG1', this.g1).t('uBlue', TEX.blue); drawFS(); bindFBO(this.ao[1].f); P.aob.use().t('uSrc', this.ao[0].t).f('uDir', 1, 0); drawFS(); bindFBO(this.ao[0].f); P.aob.t('uSrc', this.ao[1].t).f('uDir', 0, 1); drawFS(); E();
      T('ssr'); bindFBO(this.ssr[0].f); P.ssr.use().t('uZ', this.z).t('uG1', this.g1).t('uHist', this.hist[j].t).t('uBlue', TEX.blue); drawFS(); bindFBO(this.ssr[1].f); P.ssrb.use().t('uSrc', this.ssr[0].t).t('uG1', this.g1).t('uZ', this.z).f('uFull', w, h); drawFS(); E();
    }
    // storm volume
    T('volume'); bindFBO(this.fV); R.bindStorm(P.vol.use()).t('uDepth', this.dep).f('uIn', ...(R.inside || [0, 0, 1, 0])); drawFS(); bindFBO(this.vh[i].f); P.volt.use().t('uCur', this.vc).t('uCurZ', this.vz).t('uHist', this.vh[j].c).t('uHistZ', this.vh[j].z).f('uReset', this.reset).v4('uTorV', R.torV()).t('uShape', TEX.shape).t('uDetail', TEX.detail); drawFS(); E();
    // lighting + atmosphere
    T('light'); bindFBO(this.fH); const L = R.bindStorm(P.light.use()).t('uG0', this.g0).t('uG1', this.g1).t('uG3', this.g3).t('uZ', this.z).t('uVolC', this.vh[i].c).t('uVolZ', this.vh[i].z).t('uShadow', R.smTex).f('uHasSS', this.o.ss ? 1 : 0).f('uDbg', full ? R.dbg : 0);
    if (this.o.ss) L.t('uAO', this.ao[0].t).t('uSSR', this.ssr[1].t); else L.t('uAO', TEX.white).t('uSSR', TEX.black);
    this.setLights(L, cam); drawFS(); E();
    // forward
    this.front = this.vh[i]; T('forward'); bindFBO(this.fHD); gl.enable(gl.DEPTH_TEST); gl.depthMask(false); for (const fn of SCENE.forward) fn(this, cam); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.disable(gl.DEPTH_TEST); E();
    let src = this.hdr;
    if (this.o.taa) { T('taa'); bindFBO(this.hist[i].f); P.taa.use().t('uCur', this.hdr).t('uHist', this.hist[j].t).t('uVel', this.g2).t('uZ', this.z).f('uReset', this.reset); drawFS(); src = this.hist[i].t; E(); }
    if (this.o.mb && !opt.noMB) { T('mblur'); const s = clamp(.5 * (1 / 60) / Math.max(R.dt, .004), .1, 1) * (opt.mb ?? 1); bindFBO(this.tm[0].f); P.tmax.use().t('uVel', this.g2).t('uZ', this.z).f('uK', s); drawFS(); bindFBO(this.tm[1].f); P.nmax.use().t('uT', this.tm[0].t); drawFS(); bindFBO(this.fMB); P.mb.use().t('uCol', src).t('uVel', this.g2).t('uZ', this.z).t('uN', this.tm[1].t).t('uBlue', TEX.blue).f('uK', s); drawFS(); src = this.mbt; for (const fn of SCENE.air) fn(this, cam); E(); }
    if (full) {
      T('bloom'); P.down.use(); let s = src, pw = w, ph = h; this.bl.forEach((b, n) => { bindFBO(b.f); P.down.t('uSrc', s).f('uPx', 1 / pw, 1 / ph).f('uFirst', n === 0 ? 1 : 0); drawFS(); s = b.t; pw = b.w; ph = b.h; });
      const fl = ENV.flashAmb > .03 * (FX.fk || 1) || FX.arcs.some(q => q.e > .05 && Math.hypot(q.p[0] - cam.pos[0], q.p[2] - cam.pos[2]) < 170); if (this.reset && fl) this.exr = 1; const er = this.reset || !fl && this.exr ? 1 : 0; if (!fl) this.exr = 0; // lightning is over before the iris can follow, so it hardly moves
      bindFBO(this.ex[i].f); P.expo.use().t('uSrc', this.bl[3].t).t('uPrev', this.ex[j].t).f('uDt', R.dt * (fl ? .2 : 1)).f('uReset', er).f('uKey', .235 * ENV.exposure); drawFS();
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); P.up.use(); for (let n = this.bl.length - 1; n > 0; n--) { const b = this.bl[n], d = this.bl[n - 1]; bindFBO(d.f); P.up.t('uSrc', b.t).f('uPx', 1 / b.w, 1 / b.h).f('uW', n > 4 ? .75 : .85); drawFS(); } gl.disable(gl.BLEND); E(); this.src = src;
    } else { bindFBO(this.fO); P.mir.use().t('uCol', src).t('uExp', opt.exp); drawFS(); }
    this.reset = 0; cam.cut = false; this.n++;
  }
  setLights(p, cam) { const l = SCENE.lights, n = Math.min(16, l.length), a = new Float32Array(64), c = new Float32Array(64), d = new Float32Array(64); for (let i = 0; i < n; i++) { const q = l[i]; a.set([q.p[0] - cam.pos[0], q.p[1] - cam.pos[1], q.p[2] - cam.pos[2], q.r], i * 4); c.set(q.c, i * 4); d.set(q.d ? [...q.d, q.cos] : [0, 0, 0, -2], i * 4); } p.i('uNL', n).v4('uPL', a).v4('uPC', c).v4('uPD', d); }
  present(o = {}) { // tonemap to the canvas
    const i = (this.n - 1) & 1; bindFBO(null); GPUT.begin('final'); R.pack(this.cam, this.w, this.h, [0, 0]); const p = R.P.final.use().t('uCol', this.src).t('uBloom', this.bl[0].t).t('uExp', this.ex[i].t).t('uBlue', TEX.blue).f('uOut', canvas.width, canvas.height).f('uLens', o.lens || 0).f('uFade', o.fade ?? 1).f('uDmg', o.dmg || 0).f('uSharp', R.sharp).f('uGrain', o.grain ?? .035).f('uHeat', o.heat || 0).f('uSat', o.sat ?? 1.04);
    p.f('uMirOn', o.mirror ? 1 : 0); if (o.mirror) p.t('uMir', o.mirror.out).f('uMirR', ...o.mirRect); drawFS(); GPUT.end(); }
  get expTex() { return this.ex[(this.n - 1) & 1].t; }
}
