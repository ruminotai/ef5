'use strict';
// ================================================================= instruments, subtitles, menus
const $ = id => document.getElementById(id);
const SET = Object.assign({ q: -1, mir: 1, vol: .85, mus: .6, shake: 1, diff: 1, assist: 1 }, STORE.get('ef5.set') || {});

// the wordmark: heavy condensed letters whose trailing edges are being torn off by the wind
function wordmark() { const N = 62, H = 100, h = H / N, W = 50, B = 17, r = rng(41); const L = { E: y => y < B || y > H - B ? [[0, W]] : Math.abs(y - H / 2) < B / 2 ? [[0, W - 6]] : [[0, B]], F: y => y < B ? [[0, W]] : Math.abs(y - H / 2 - 1) < B / 2 ? [[0, W - 6]] : [[0, B]], 5: y => y < B ? [[0, W]] : y < 40 ? [[0, B]] : y < 40 + B * .95 ? [[0, W - Math.max(0, 47 - y) * .8]] : y < H - B - 3 ? (y > 76 ? [[0, B - 1], [W - B, W]] : [[W - B, W]]) : [[y > H - 5 ? 4 : 0, W - Math.max(0, y - H + 7) * 1.2]] }; let d = '', x0 = 0;
  for (const c of ['E', 'F', '5']) { let run = 0, amp = 0; for (let i = 0; i < N; i++) { const y = i * h; if (run-- <= 0) { run = 1 + (r() * 3 | 0); amp = Math.pow(r(), 3.2) * 17; } for (const [a, b] of L[c](y + h / 2)) { const lean = (H - y) * .10, tear = b > W - 14 || r() < .3 ? amp * (c === '5' ? 1.7 : 1) * (.4 + .6 * r()) : 0, X = x0 + a + lean, w = b - a + tear; d += `M${X.toFixed(1)} ${y.toFixed(2)}h${w.toFixed(1)}v${(h + .12).toFixed(2)}h${(-w).toFixed(1)}z`; if (tear > 5 && r() < .55) { const g = 2 + r() * 9, l = 1 + r() * 9; d += `M${(X + w + g).toFixed(1)} ${(y + h * .2).toFixed(2)}h${l.toFixed(1)}v${(h * .55).toFixed(2)}h${(-l).toFixed(1)}z`; } } } x0 += W + 11; } return d; }

const HUD = {
  q: [], cur: null, fk: 1, hurtK: 0, wt: 0, dt: 0, rt: 0, c: {},
  init() {
    for (const e of document.querySelectorAll('.wm')) e.innerHTML = `<svg viewBox="0 -1 212 102" role="img" aria-label="EF5"><path d="${wordmark()}"/></svg>`;
    this.rc = $('rd'); this.rx = this.rc.getContext('2d'); this.off = document.createElement('canvas'); this.off.width = this.off.height = 84; this.ox = this.off.getContext('2d'); this.im = this.ox.createImageData(84, 84);
    const on = (id, f) => $(id).addEventListener('click', () => { AUDIO.wake(); EV.emit('ui', {}); f(); });
    on('b-go', () => MAIN.wipe(() => GAME.start('story'))); on('b-end', () => MAIN.wipe(() => GAME.start('endless'))); on('b-set', () => this.panel('set')); on('b-how', () => this.panel('how')); on('b-res', () => GAME.pause()); on('b-pcp', () => MAIN.wipe(() => GAME.retry())); on('b-pset', () => this.panel('set')); on('b-ptt', () => MAIN.wipe(() => GAME.title())); on('b-again', () => MAIN.wipe(() => GAME.st === 'clear' ? GAME.start(GAME.mode) : GAME.retry())); on('b-first', () => MAIN.wipe(() => GAME.st === 'clear' ? GAME.start('endless') : GAME.start(GAME.mode))); on('b-tt', () => MAIN.wipe(() => GAME.title()));
    for (const b of document.querySelectorAll('.back')) b.addEventListener('click', () => { EV.emit('ui', {}); this.panel(null); }); for (const b of document.querySelectorAll('.full')) b.addEventListener('click', () => this.full()); $('t-pause').addEventListener('click', () => GAME.pause()); $('t-cam').addEventListener('click', () => IN.fire('cam')); $('b-reset').addEventListener('click', () => { GAME.unstick(); document.activeElement?.blur(); });
    this.settings(); this.touch(); IN.bind('full', () => this.full()); IN.bind('ok', () => { if (IN.last === 'pad') { const f = document.activeElement; if (f && f.tagName === 'BUTTON') f.click(); } }); IN.bind('pause', () => { if (this.pn) this.panel(null); }); IN.bind('mirror', () => { SET.mir = SET.mir ? 0 : 1; this.save(); });
    addEventListener('keydown', e => { const d = { ArrowDown: 1, ArrowUp: -1 }[e.code]; if (d && document.body.dataset.st !== 'drive' && e.target.type !== 'range') { this.nav(d); e.preventDefault(); } }); },
  full() { try { (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen({ navigationUI: 'hide' })).catch(() => { }); } catch { } },
  nav(d) { const L = [...document.querySelectorAll('button,input')].filter(b => b.offsetParent !== null && !b.closest('#tc')); if (!L.length) return; const i = L.indexOf(document.activeElement); L[(i + d + L.length) % L.length].focus(); },
  // ---- settings
  settings() { const seg = (id, k, vals, f) => { const el = $(id); vals.forEach(([v, t]) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = t; b.addEventListener('click', () => { SET[k] = v; this.save(); up(); if (f) f(); EV.emit('ui', {}); }); el.append(b); b.v = v; }); const up = () => { for (const b of el.children) b.setAttribute('aria-pressed', b.v === SET[k] ? 'true' : 'false'); }; up(); };
    seg('s-q', 'q', [[-1, '自動'], [0, '低'], [1, '中'], [2, '高'], [3, '最高']], () => MAIN.preset(SET.q)); seg('s-mir', 'mir', [[1, '表示'], [0, '隠す']]); seg('s-sh', 'shake', [[1, '標準'], [.4, '控えめ'], [0, 'なし']]); seg('s-df', 'diff', [[0, 'やさしい'], [1, '標準'], [2, '極限']], () => { GAME.diff = SET.diff; }); for (const [id, k] of [['s-vol', 'vol'], ['s-mus', 'mus']]) { const e = $(id); e.value = SET[k] * 100; e.addEventListener('input', () => { SET[k] = e.value / 100; this.save(); AUDIO.vol(); }); } GAME.diff = SET.diff; CAMR.k.shake = SET.shake; },
  save() { STORE.set('ef5.set', SET); CAMR.k.shake = SET.shake; },
  panel(n) { if (!n && !this.pn) return; this.pn = n; document.body.dataset.pn = n || ''; const s = n ? $(n) : null; if (s) setTimeout(() => s.querySelector('button')?.focus({ preventScroll: true }), 30); else this.focus(); },
  focus() { const st = document.body.dataset.st, id = { title: 'title', pause: 'pause', result: 'result' }[st]; if (id && !IN.touch) setTimeout(() => $(id).querySelector('button')?.focus({ preventScroll: true }), 40); },
  // A pointer stays with its control group, so either thumb can slide between its two buttons.
  touch() {
    const auto = $('t-auto'), fingers = new Map();
    const keys = ['left', 'right', 'gas', 'brk', 'back'];
    const buttons = Object.fromEntries(keys.map(k => [k, $('t-' + k)]));
    const sync = () => {
      const held = new Set([...fingers.values()].map(p => p.key));
      for (const key of keys) {
        IN.tb[key] = held.has(key);
        buttons[key].classList.toggle('held', IN.tb[key]);
      }
    };
    const setAuto = value => {
      IN.auto = value;
      auto.setAttribute('aria-pressed', String(value));
      auto.firstElementChild.textContent = value ? 'ON' : 'OFF';
    };
    auto.addEventListener('click', () => setAuto(!IN.auto));
    const clear = () => {
      if (IN.tb.left || IN.tb.right) IN.st = 0;
      fingers.clear();
      sync();
    };
    this.releaseTouch = next => {
      clear();
      if (next !== 'pause' && next !== 'drive') setAuto(false);
    };
    const layout = () => {
      if (!IN.touch) return;
      clear();
      IN.touchTop = (parseFloat(getComputedStyle($('title')).paddingTop) || 10) + 52;
    };
    addEventListener('resize', layout);
    addEventListener('orientationchange', clear);
    IN.bind('blur', clear);
    IN.bind('touch', layout);
    layout();
    const move = e => {
      const p = fingers.get(e.pointerId);
      if (!p) return;
      const { left, right, top, bottom } = p.box;
      const dx = e.clientX - (left + right) / 2;
      // A small margin absorbs thumb drift. Sliding outside the pair releases the pedal.
      const outside = e.clientX < left - 18 || e.clientX > right + 18 || e.clientY < top - 28 || e.clientY > bottom + 28;
      const key = outside ? null : p.keys.length === 1 ? p.keys[0] : Math.abs(dx) <= 4 ? null : p.keys[dx < 0 ? 0 : 1];
      if (key !== p.key) { p.key = key; sync(); }
    };
    const release = e => { if (fingers.delete(e.pointerId)) sync(); };
    for (const [id, pair] of [['t-steer', ['left','right']], ['t-pedals', ['brk','gas']], ['t-back', ['back']]]) {
      const el = $(id);
      el.addEventListener('pointerdown', e => {
        if (e.button !== 0 || GAME.st !== 'drive') return;
        e.preventDefault();
        IN.last = 'touch';
        fingers.set(e.pointerId, { box: el.getBoundingClientRect(), keys: pair });
        try { el.setPointerCapture(e.pointerId); } catch {}
        move(e);
      });
      el.addEventListener('lostpointercapture', release);
    }
    addEventListener('pointermove', move, { passive: true });
    addEventListener('pointerup', release);
    addEventListener('pointercancel', release);
    $('tc').addEventListener('contextmenu', e => e.preventDefault());
  },
  // ---- called by the game
  state(st) { if (IN.touch) this.releaseTouch(st); const m = { over: 'result', clear: 'result' }[st] || st; document.body.dataset.st = m; if (st === 'drive' && this.last !== 'pause') { this.q.length = 0; this.cur = null; this.sub(null); this.warn(null); this.hurtK = 0; this.fk = 1; $('door').hidden = true; } if (st === 'title') { this.q.length = 0; this.cur = null; this.sub(null); this.warn(null); this.fk = 1; const b = STORE.get('ef5.best') || {}; $('best').textContent = b.story ? (b.story.win ? `生還の記録あり　観測データ ${b.story.data.toFixed(0)} MB` : `最長 ${(b.story.dist / 1000).toFixed(1)} km　観測データ ${b.story.data.toFixed(0)} MB`) + (b.endless ? `　／　終わりのない道 ${(b.endless.dist / 1000).toFixed(1)} km` : '') : ''; } if (st === 'pause') $('b-pcp').textContent = GAME.mode === 'story' && GAME.cpNow > 0 ? 'チェックポイントからやり直す' : '最初からやり直す'; if (st === 'taken' || st === 'enter') { this.warn(null); this.q.length = 0; if (st === 'taken') { this.cur = null; this.sub(null); } $('door').hidden = true; } this.last = st; this.panel(null); this.focus(); },
  say(w, t, d = 3.4) { if (this.q.length > 3) this.q.shift(); this.q.push([w, t, d]); },
  sub(c) { const e = $('sub'); if (!c) { e.className = ''; return; } const [n, k] = RADIO[c[0]]; e.firstElementChild.textContent = n; e.lastElementChild.textContent = c[1]; e.className = 'on ' + k; EV.emit('voice', { w: c[0], n: c[1].length, d: c[2] }); },
  warn(t, s, d = 4) { const e = $('warn'); if (!t) { e.className = ''; this.wt = 0; return; } e.children[0].textContent = t; e.children[1].textContent = s || ''; e.className = 'on'; this.wt = d; EV.emit('alert', {}); },
  toast(t) { const e = $('toast'); e.textContent = t; e.className = 'on'; this.tt = 2.2; EV.emit('check', {}); },
  hurt(d) { this.hurtK = Math.min(1, this.hurtK + .25 + d * 3); }, fade(k) { this.fk = k; },
  door(s) { const e = $('door'); e.hidden = false; const t = Math.max(0, s); this.set('dsec', t.toFixed(1)); e.classList.toggle('hot', t < 12); },
  set(id, v) { if (this.c[id] !== v) { this.c[id] = v; $(id).textContent = v; } },
  result(win) { if (IN.touch) this.releaseTouch('result'); const g = GAME, S = g.stat, st = g.mode === 'story'; document.body.dataset.st = 'result'; $('result').className = 'scr ' + (win ? 'win' : 'lose'); $('r-h').textContent = win && st ? '生還' : win ? '走り切った' : '呑まれた'; const left = (g.goal - g.far) / 1000; $('r-s').textContent = win && st ? '夜が明けて、扉が開いた。' : st ? `シェルターまで、あと ${left.toFixed(1)} km だった。` : `竜巻から ${(g.far / 1000).toFixed(1)} km 逃げ続けた。`; $('r-rank').textContent = win && st ? g.rank() : ''; $('r-rk').hidden = !(win && st);
    const t = S.time, rows = [['観測データ', g.data.toFixed(1), 'MB'], ['走行距離', (g.far / 1000).toFixed(2), 'km'], ['竜巻に最も近づいた距離', S.near < 1e8 ? Math.max(0, S.near).toFixed(0) : '—', 'm'], ['受けた最大の風', S.wind.toFixed(0), 'm/s'], ['最高速度', (S.top * 3.6).toFixed(0), 'km/h'], ['時間', `${t / 60 | 0}分${(t % 60 | 0).toString().padStart(2, '0')}`, '秒']]; if (S.deaths) rows.push(['やり直し', S.deaths, '回']); $('r-t').innerHTML = rows.map(r => `<div><dt>${r[0]}</dt><dd>${r[1]}<small>${r[2]}</small></dd></div>`).join(''); $('r-new').hidden = !g.isBest; $('b-again').textContent = win ? 'もう一度走る' : st && (g.cpNow || 0) > 0 ? 'この地点からやり直す' : 'もう一度走る'; $('b-first').textContent = win ? '終わりのない道へ' : '最初から走る'; $('b-first').hidden = !win && !(st && (g.cpNow || 0) > 0); this.last = 'result'; this.focus(); },
  // ---- every frame
  update(dt) { const g = GAME, st = g.st; this.hurtK = Math.max(0, this.hurtK - dt * .9); if (this.wt > 0 && (this.wt -= dt) <= 0) this.warn(null); if (this.tt > 0 && (this.tt -= dt) <= 0) $('toast').className = '';
    if (st !== 'pause') { if (this.cur && (this.ct -= dt) <= 0) { this.cur = null; this.sub(null); this.gap = .28; } if (!this.cur && this.q.length && (this.gap = (this.gap || 0) - dt) <= 0) { this.cur = this.q.shift(); this.ct = this.cur[2]; this.sub(this.cur); } }
    if (IN.last === 'pad' && document.body.dataset.st !== 'drive') { const p = navigator.getGamepads && [...navigator.getGamepads()].find(q => q && q.connected); if (p) { const y = (p.buttons[13]?.pressed ? 1 : 0) - (p.buttons[12]?.pressed ? 1 : 0) || (Math.abs(p.axes[1]) > .6 ? Math.sign(p.axes[1]) : 0); if (y && !this.py) this.nav(y); this.py = y; } }
    if (this.mb !== MAIN.mirB) { this.mb = MAIN.mirB; document.documentElement.style.setProperty('--mir', this.mb.toFixed(0) + 'px'); }
    { const k = st === 'drive' && (g.stuck || 0) > 1.3; if (this.sk !== k) { this.sk = k; $('b-reset').hidden = !k; } }
    if (st !== 'drive') return; const c = g.car; this.set('kmh', Math.abs(c.fspd * 3.6).toFixed(0)); this.set('gear', c.fspd < -.5 ? 'R' : 'D' + c.gear);
    if ((this.dt -= dt) <= 0) { this.dt = .1; const d = Math.max(0, g.torD ?? 0); this.set('dist', d < 1000 ? (Math.round(d / 5) * 5).toString() : (d / 1000).toFixed(1)); this.set('distu', d < 1000 ? 'm' : 'km'); this.set('wind', (g.windNow || 0).toFixed(0)); const e = $('radar'); e.classList.toggle('hot', d < 130); this.set('data', g.data.toFixed(1)); const hp = Math.round((1 - c.dmg) * 100); if (this.hp !== hp) { this.hp = hp; $('hp').style.transform = `scaleX(${hp / 100})`; $('spd').classList.toggle('bad', hp < 45); this.set('hpn', hp); } this.track(); }
    if ((this.rt -= dt) <= 0) { this.rt = .125; this.radar(); } this.marks(); },
  // the run as a strip of road: you, the storm behind you, and what is still ahead
  track() { const g = GAME, e = $('track'); if (g.mode !== 'story') { e.hidden = true; $('run').hidden = false; this.set('runk', (g.far / 1000).toFixed(1)); return; } e.hidden = false; $('run').hidden = true; const k = s => clamp(s / g.goal), S = e.clientHeight || 200; const L = roadLocate(ENV.tor[0].x, ENV.tor[0].z).s; $('k-me').style.transform = `translateY(${-k(g.cs) * S}px)`; $('k-tor').style.transform = `translateY(${-k(L) * S}px)`; $('k-fill').style.transform = `scaleY(${k(g.far)})`; this.set('left', Math.max(0, (g.goal - g.cs) / 1000).toFixed(1)); },
  // brackets around heavy debris that is about to come down near the lane
  marks() { const m = $('marks'), P = this.mp || (this.mp = [...m.children]); let n = 0; const W = innerWidth, H = innerHeight, M = cam.vpn; if (M && !CAMR.back) for (const b of BOD.L) { if (!b.warn || b.bal <= .05 || n >= P.length) continue; const x = b.x[0] - cam.pos[0], y = b.x[1] - cam.pos[1], z = b.x[2] - cam.pos[2], w = M[3] * x + M[7] * y + M[11] * z + M[15]; if (w < 6) continue; const sx = (M[0] * x + M[4] * y + M[8] * z + M[12]) / w, sy = (M[1] * x + M[5] * y + M[9] * z + M[13]) / w; if (Math.abs(sx) > 1.05 || Math.abs(sy) > 1.05) continue; const r = clamp((b.hh > 1 ? 7 : 3) / w * H * .9, 14, 120), e = P[n++]; e.style.display = 'block'; e.style.transform = `translate(${((sx * .5 + .5) * W - r).toFixed(1)}px,${((.5 - sy * .5) * H - r).toFixed(1)}px)`; e.style.width = e.style.height = (r * 2).toFixed(1) + 'px'; e.style.opacity = clamp(b.bal * 2).toFixed(2); e.firstChild.textContent = b.bal.toFixed(1); } for (; n < P.length; n++) if (P[n].style.display !== 'none') P[n].style.display = 'none'; },
  // Doppler scope: hook echo, road, vortices; heading up
  radar() { const R0 = 900, n = 84, c = this.rc, d = Math.min(2, devicePixelRatio || 1), S = Math.round(c.clientWidth * d) || 150; if (c.width !== S) c.width = c.height = S; const x = this.rx, g = GAME, P = g.viz.p, f = g.car.fwd, fl = Math.hypot(f[0], f[2]) || 1, fx = f[0] / fl, fz = f[2] / fl, T = ENV.tor[0], D = this.im.data, tx = T.x - P[0], tz = T.z - P[2], mv = Math.atan2(ENV.wind[0], ENV.wind[1]) - .5, cm = Math.cos(mv), smm = Math.sin(mv), k0 = T.op * .8 + .2, tt = ENV.time * .06;
    for (let j = 0, i = 0; j < n; j++) for (let q = 0; q < n; q++, i += 4) { const a = (q + .5 - n / 2) / (n / 2), b = (n / 2 - j - .5) / (n / 2); if (a * a + b * b > 1) { D[i + 3] = 0; continue; } const wx = (fx * b - fz * a) * R0 - tx, wz = (fz * b + fx * a) * R0 - tz; const u = (wx * cm - wz * smm) / 1000, v = (wx * smm + wz * cm) / 1000, r = Math.hypot(u, v), an = Math.atan2(u, v); const core = Math.exp(-(Math.pow((u + .30) / .62, 2) + Math.pow((v - .62) / .50, 2))) * 66; const hr = .10 + .055 * (an + PI), hk = Math.exp(-Math.pow((r - hr - .05) / .075, 2)) * 58 * sstep(-3.0, -1.4, an) * (1 - .35 * sstep(1.5, 3.1, an)); const eye = Math.exp(-Math.pow(r / .085, 2)) * 64; const N = (vnoise(wx * .0085 + tt, wz * .0085) - .5) * 17 + (vnoise(wx * .03, wz * .03 + tt) - .5) * 9; const z = (Math.max(core, hk, eye) + N) * k0 + ENV.rain * 14; const C = z < 17 ? null : z < 24 ? [24, 92, 60] : z < 32 ? [28, 134, 66] : z < 40 ? [94, 168, 52] : z < 46 ? [214, 188, 52] : z < 52 ? [226, 134, 38] : z < 58 ? [214, 64, 36] : [196, 60, 128]; if (!C) { D[i + 3] = 0; continue; } D[i] = C[0]; D[i + 1] = C[1]; D[i + 2] = C[2]; D[i + 3] = 205; }
    this.ox.putImageData(this.im, 0, 0); const h = S / 2; x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, S, S); x.save(); x.beginPath(); x.arc(h, h, h - 1.5 * d, 0, TAU); x.fillStyle = 'rgba(8,11,12,.72)'; x.fill(); x.clip(); x.imageSmoothingEnabled = false; x.drawImage(this.off, 0, 0, S, S); const at = (wx, wz) => { const a = wx - P[0], b = wz - P[2]; return [h - (a * fz - b * fx) / R0 * h, h - (a * fx + b * fz) / R0 * h]; };
    x.strokeStyle = 'rgba(241,236,226,.20)'; x.lineWidth = d; for (const r of [1 / 3, 2 / 3]) { x.beginPath(); x.arc(h, h, h * r, 0, TAU); x.stroke(); } x.strokeStyle = 'rgba(241,236,226,.92)'; x.lineWidth = 1.8 * d; x.beginPath(); for (let s = -R0; s <= R0; s += 50) { const q = g.cs + s; if (q < 0 || q > RD.len || g.goal && q > g.goal + 10) continue; const p = roadAt(q), [a, b] = at(p.x, p.z); s === -R0 ? x.moveTo(a, b) : x.lineTo(a, b); } x.stroke();
    if (g.goal && g.goal - g.cs < R0) { const p = roadAt(g.goal), [a, b] = at(p.x, p.z); x.fillStyle = '#f1ece2'; x.fillRect(a - 4 * d, b - 4 * d, 8 * d, 8 * d); }
    for (let i = 1; i >= 0; i--) { const t = ENV.tor[i]; if (t.op < .3) continue; let [a, b] = at(t.x, t.z); const dx = a - h, dy = b - h, l = Math.hypot(dx, dy), m = h - 11 * d; if (l > m) { a = h + dx / l * m; b = h + dy / l * m; } const r = (i ? 5.5 : 8.5) * d; x.beginPath(); x.moveTo(a - r, b - r * .8); x.lineTo(a + r, b - r * .8); x.lineTo(a, b + r); x.closePath(); x.fillStyle = '#ff4a30'; x.fill(); x.lineWidth = 1.6 * d; x.strokeStyle = '#fff'; x.stroke(); }
    x.fillStyle = '#ffb44c'; for (const b of BOD.L) if (b.warn && b.bal > 0) { const [a, e] = at(b.x[0], b.x[2]); x.fillRect(a - 1.5 * d, e - 1.5 * d, 3 * d, 3 * d); }
    x.beginPath(); x.moveTo(h, h - 7 * d); x.lineTo(h + 5 * d, h + 5.5 * d); x.lineTo(h, h + 3 * d); x.lineTo(h - 5 * d, h + 5.5 * d); x.closePath(); x.fillStyle = '#f1ece2'; x.fill(); x.lineWidth = 1.4 * d; x.strokeStyle = 'rgba(8,11,12,.9)'; x.stroke(); x.restore(); x.beginPath(); x.arc(h, h, h - 1.2 * d, 0, TAU); x.strokeStyle = 'rgba(241,236,226,.42)'; x.lineWidth = 1.2 * d; x.stroke(); },
};
