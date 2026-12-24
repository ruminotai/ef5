'use strict';
// ================================================================= keyboard, gamepad and touch merged into one control state
const IN = { k: {}, steer: 0, thr: 0, brk: 0, hb: 0, back: 0, horn: 0, touch: false, auto: false, tb: {}, pad: null, last: 'key', on: {}, st: 0,
  bind(n, f) { (this.on[n] || (this.on[n] = [])).push(f); }, fire(n) { for (const f of this.on[n] || []) f(); },
  init(el) { const M = { KeyC: 'cam', KeyL: 'lights', KeyM: 'mute', KeyP: 'pause', Escape: 'pause', KeyF: 'full', KeyR: 'reset', Enter: 'ok', KeyV: 'mirror' };
    addEventListener('keydown', e => { if (e.ctrlKey || e.metaKey || e.altKey) return; const g = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code); if (g && GAME.st !== 'title' && !e.target.closest?.('button,input,select,[role=slider]')) e.preventDefault(); this.last = 'key'; if (!e.repeat) { this.k[e.code] = 1; if (M[e.code]) this.fire(M[e.code]); this.fire('any'); } });
    addEventListener('keyup', e => { this.k[e.code] = 0; }); addEventListener('blur', () => { this.k = {}; this.fire('blur'); }); document.addEventListener('visibilitychange', () => { if (document.hidden) this.fire('blur'); });
    addEventListener('gamepadconnected', () => { this.last = 'pad'; });
    const enableTouch = () => { if (!this.touch) { this.touch = true; document.body.classList.add('touch'); this.fire('touch'); } this.last = 'touch'; };
    if (navigator.maxTouchPoints && matchMedia('(pointer: coarse)').matches) enableTouch();
    addEventListener('touchstart', enableTouch, { passive: true }); },
  poll(dt, v) { const k = this.k; let L = (k.ArrowLeft || k.KeyA ? 1 : 0) - (k.ArrowRight || k.KeyD ? 1 : 0), an = null, thr = k.ArrowUp || k.KeyW ? 1 : 0, brk = k.ArrowDown || k.KeyS ? 1 : 0, hb = k.Space ? 1 : 0, back = k.KeyQ || k.ShiftLeft || k.ShiftRight ? 1 : 0, horn = k.KeyH ? 1 : 0;
    const p = navigator.getGamepads ? [...navigator.getGamepads()].find(g => g && g.connected && g.mapping === 'standard') : null; if (p) { const x = p.axes[0] || 0, b = i => p.buttons[i] ? p.buttons[i].value : 0; if (Math.abs(x) > .09) { an = -Math.sign(x) * Math.pow((Math.abs(x) - .09) / .91, 1.5); this.last = 'pad'; } if (b(14) || b(15)) L = b(14) - b(15); thr = Math.max(thr, b(7), b(0) > .5 && GAME.st === 'drive' ? 1 : 0); brk = Math.max(brk, b(6)); hb = Math.max(hb, b(1) > .5 ? 1 : 0); back = Math.max(back, b(4) > .5 || b(11) > .5 ? 1 : 0); horn = Math.max(horn, b(10) > .5 ? 1 : 0); if (thr || brk) this.last = 'pad'; const e = this.pe || (this.pe = {}); for (const [i, n] of [[3, 'cam'], [9, 'pause'], [2, 'lights'], [0, 'ok']]) { const d = b(i) > .5; if (d && !e[i]) this.fire(n); e[i] = d; } }
    if (this.touch && GAME.st === 'drive') {
      const t = this.tb;
      if (t.left || t.right) { L = Number(t.left) - Number(t.right); an = null; }
      if (t.brk) { brk = 1; thr = 0; }
      else if (t.gas || (this.auto && this.last === 'touch' && !brk)) thr = 1;
      if (t.back) back = 1;
    }
    // digital steering eases in, returns quickly, and gets gentler with speed
    if (an !== null) this.st = damp(this.st, an, 16, dt); else { const tg = L, turning = tg && Math.sign(tg) !== Math.sign(this.st || tg), rate = tg ? (turning ? 7.5 : lerp(3.4, 2.1, sstep(12, 50, v))) : 5.2; this.st += clamp(tg - this.st, -rate * dt, rate * dt); }
    const s = this.st; this.steer = (an !== null ? s : s * (.38 + .62 * Math.abs(s))) * lerp(1, .74, sstep(18, 52, v)); this.thr = thr; this.brk = brk; this.hb = hb; this.back = back; this.horn = horn; },
  rumble(a, b, ms) { try { const p = [...navigator.getGamepads()].find(g => g && g.connected && g.vibrationActuator); if (p && this.last === 'pad') p.vibrationActuator.playEffect('dual-rumble', { duration: ms, strongMagnitude: clamp(a), weakMagnitude: clamp(b) }).catch(() => { }); } catch { } } };
