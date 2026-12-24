'use strict';
// ---------------------------------------------------------------- thin WebGL2 layer
let gl, GLX = {}, canvas;
function initGL(c) {
  canvas = c;
  gl = c.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
  if (!gl) return false;
  GLX.cbf = gl.getExtension('EXT_color_buffer_float'); GLX.cbhf = gl.getExtension('EXT_color_buffer_half_float');
  GLX.fl = gl.getExtension('OES_texture_float_linear'); GLX.aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  GLX.par = gl.getExtension('KHR_parallel_shader_compile'); GLX.tq = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  GLX.maxAniso = GLX.aniso ? gl.getParameter(GLX.aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT) : 1;
  const di = gl.getExtension('WEBGL_debug_renderer_info'); GLX.renderer = di ? gl.getParameter(di.UNMASKED_RENDERER_WEBGL) : '';
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  GLX.emptyVAO = gl.createVertexArray();
  return !!GLX.cbf;
}

// ---- textures
const FMT = () => ({
  rgba8: [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE], srgba8: [gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE], rg8: [gl.RG8, gl.RG, gl.UNSIGNED_BYTE], r8: [gl.R8, gl.RED, gl.UNSIGNED_BYTE],
  rgba16f: [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT], rg16f: [gl.RG16F, gl.RG, gl.HALF_FLOAT], r16f: [gl.R16F, gl.RED, gl.HALF_FLOAT],
  rgba32f: [gl.RGBA32F, gl.RGBA, gl.FLOAT], rg32f: [gl.RG32F, gl.RG, gl.FLOAT], r32f: [gl.R32F, gl.RED, gl.FLOAT],
  r11g11b10: [gl.R11F_G11F_B10F, gl.RGB, gl.HALF_FLOAT], rgb10a2: [gl.RGB10_A2, gl.RGBA, gl.UNSIGNED_INT_2_10_10_10_REV],
  depth24: [gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT], depth32f: [gl.DEPTH_COMPONENT32F, gl.DEPTH_COMPONENT, gl.FLOAT],
});
function mkTex(o) { // {w,h,d?,fmt,filter,wrap,mips,type:'2d'|'3d'|'arr'|'cube',data,aniso,cmp}
  const target = { '2d': gl.TEXTURE_2D, '3d': gl.TEXTURE_3D, arr: gl.TEXTURE_2D_ARRAY, cube: gl.TEXTURE_CUBE_MAP }[o.type || '2d'];
  const [i, f, t] = FMT()[o.fmt || 'rgba8']; const tex = gl.createTexture(); gl.bindTexture(target, tex);
  const levels = o.mips === true ? Math.floor(Math.log2(Math.max(o.w, o.h, o.type === '3d' ? o.d : 1))) + 1 : (o.mips || 1);
  if (o.type === '3d' || o.type === 'arr') gl.texStorage3D(target, levels, i, o.w, o.h, o.d); else gl.texStorage2D(target, levels, i, o.w, o.h);
  if (o.data) { if (o.type === '3d' || o.type === 'arr') gl.texSubImage3D(target, 0, 0, 0, 0, o.w, o.h, o.d, f, t, o.data); else gl.texSubImage2D(target, 0, 0, 0, o.w, o.h, f, t, o.data); if (levels > 1) gl.generateMipmap(target); }
  const lin = (o.filter || 'linear') === 'linear';
  gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, levels > 1 ? (lin ? gl.LINEAR_MIPMAP_LINEAR : gl.NEAREST_MIPMAP_NEAREST) : (lin ? gl.LINEAR : gl.NEAREST));
  gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, lin ? gl.LINEAR : gl.NEAREST);
  const w = { clamp: gl.CLAMP_TO_EDGE, repeat: gl.REPEAT, mirror: gl.MIRRORED_REPEAT }[o.wrap || 'clamp'];
  gl.texParameteri(target, gl.TEXTURE_WRAP_S, w); gl.texParameteri(target, gl.TEXTURE_WRAP_T, o.wrapT ? { clamp: gl.CLAMP_TO_EDGE, repeat: gl.REPEAT }[o.wrapT] : w); if (o.type === '3d') gl.texParameteri(target, gl.TEXTURE_WRAP_R, w);
  if (o.aniso && GLX.aniso) gl.texParameterf(target, GLX.aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(o.aniso, GLX.maxAniso));
  if (o.cmp) { gl.texParameteri(target, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE); gl.texParameteri(target, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL); }
  return Object.assign(tex, { target, w: o.w, h: o.h, d: o.d || 1, levels, fmt: o.fmt });
}
const freeTex = t => t && gl.deleteTexture(t);

// ---- framebuffers: colors:[{t,layer?,level?,face?}|tex], depth
function mkFBO(colors, depth) {
  const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); const bufs = [];
  colors = Array.isArray(colors) ? colors : [colors]; let w = 0, h = 0;
  colors.forEach((c, i) => { const t = c.t || c, lv = c.level || 0, at = gl.COLOR_ATTACHMENT0 + i;
    if (t.target === gl.TEXTURE_2D) gl.framebufferTexture2D(gl.FRAMEBUFFER, at, gl.TEXTURE_2D, t, lv);
    else if (t.target === gl.TEXTURE_CUBE_MAP) gl.framebufferTexture2D(gl.FRAMEBUFFER, at, gl.TEXTURE_CUBE_MAP_POSITIVE_X + (c.face || 0), t, lv);
    else gl.framebufferTextureLayer(gl.FRAMEBUFFER, at, t, lv, c.layer || 0);
    bufs.push(at); w = Math.max(1, t.w >> lv); h = Math.max(1, t.h >> lv); });
  if (depth) { const t = depth.t || depth; if (t.target === gl.TEXTURE_2D) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, t, 0); else gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, t, 0, depth.layer || 0); w = w || t.w; h = h || t.h; }
  gl.drawBuffers(bufs.length ? bufs : [gl.NONE]); if (!bufs.length) gl.readBuffer(gl.NONE);
  const s = gl.checkFramebufferStatus(gl.FRAMEBUFFER); if (s !== gl.FRAMEBUFFER_COMPLETE) console.error('FBO incomplete 0x' + s.toString(16), colors.map(c => (c.t || c).fmt));
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); return Object.assign(f, { w, h });
}
function bindFBO(f, w, h) { gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.viewport(0, 0, w ?? (f ? f.w : canvas.width), h ?? (f ? f.h : canvas.height)); }

// ---- programs
const PROGRAMS = [];
const GLSL_HEAD = `#version 300 es
precision highp float;precision highp int;precision highp sampler2D;precision highp sampler3D;precision highp samplerCube;precision highp sampler2DArray;precision highp sampler2DShadow;precision highp sampler2DArrayShadow;
`;
class Prog {
  constructor(name, vs, fs, defs = '') {
    this.name = name; this.src = [GLSL_HEAD + defs + vs, GLSL_HEAD + defs + fs]; this.ready = false; this.u = {}; this.units = {};
    const mk = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); return x; };
    this.vs = mk(gl.VERTEX_SHADER, this.src[0]); this.fs = mk(gl.FRAGMENT_SHADER, this.src[1]);
    this.p = gl.createProgram(); gl.attachShader(this.p, this.vs); gl.attachShader(this.p, this.fs); gl.linkProgram(this.p); PROGRAMS.push(this);
  }
  poll() { return this.ready || !GLX.par || gl.getProgramParameter(this.p, GLX.par.COMPLETION_STATUS_KHR); }
  finish() {
    if (this.ready) return this; const p = this.p;
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      const show = (sh, src) => { const l = gl.getShaderInfoLog(sh); if (!l) return ''; const ln = src.split('\n'); return l + '\n' + [...l.matchAll(/ERROR: 0:(\d+)/g)].slice(0, 6).map(m => { const n = +m[1]; return ln.slice(Math.max(0, n - 2), n + 1).map((x, i) => (Math.max(0, n - 2) + i + 1) + ': ' + x).join('\n'); }).join('\n--\n'); };
      const msg = 'PROGRAM ' + this.name + ' failed: ' + (gl.getProgramInfoLog(p) || '') + '\nVS ' + show(this.vs, this.src[0]) + '\nFS ' + show(this.fs, this.src[1]); console.error(msg); this.failed = true; throw new Error(msg.slice(0, 1500));
    }
    gl.useProgram(p); const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); let unit = 0;
    for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i), nm = a.name.replace(/\[0\]$/, ''), loc = gl.getUniformLocation(p, a.name); if (!loc) continue; this.u[nm] = loc;
      if ([gl.SAMPLER_2D, gl.SAMPLER_3D, gl.SAMPLER_CUBE, gl.SAMPLER_2D_ARRAY, gl.SAMPLER_2D_SHADOW, gl.SAMPLER_2D_ARRAY_SHADOW, gl.INT_SAMPLER_2D, gl.UNSIGNED_INT_SAMPLER_2D].includes(a.type)) { if (a.size > 1) { const arr = []; for (let k = 0; k < a.size; k++) arr.push(unit + k); gl.uniform1iv(loc, arr); } else gl.uniform1i(loc, unit); this.units[nm] = unit; unit += a.size; } }
    const b = gl.getUniformBlockIndex(p, 'Frame'); if (b !== gl.INVALID_INDEX) gl.uniformBlockBinding(p, b, 0);
    gl.deleteShader(this.vs); gl.deleteShader(this.fs); this.ready = true; return this;
  }
  use() { if (!this.ready) this.finish(); gl.useProgram(this.p); return this; }
  t(n, tex) { const u = this.units[n]; if (u === undefined || !tex) return this; gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(tex.target, tex); return this; }
  f(n, ...v) { const l = this.u[n]; if (l) (v.length === 1 ? gl.uniform1f(l, v[0]) : v.length === 2 ? gl.uniform2f(l, v[0], v[1]) : v.length === 3 ? gl.uniform3f(l, v[0], v[1], v[2]) : gl.uniform4f(l, v[0], v[1], v[2], v[3])); return this; }
  i(n, v) { const l = this.u[n]; if (l) gl.uniform1i(l, v); return this; }
  v2(n, a) { const l = this.u[n]; if (l) gl.uniform2fv(l, a); return this; }
  v3(n, a) { const l = this.u[n]; if (l) gl.uniform3fv(l, a); return this; }
  v4(n, a) { const l = this.u[n]; if (l) gl.uniform4fv(l, a); return this; }
  fv(n, a) { const l = this.u[n]; if (l) gl.uniform1fv(l, a); return this; }
  m4(n, a) { const l = this.u[n]; if (l) gl.uniformMatrix4fv(l, false, a); return this; }
}
const VS_FS = `out vec2 vUV;void main(){vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));vUV=p;gl_Position=vec4(p*2.-1.,0.,1.);}`;
function drawFS() { gl.bindVertexArray(GLX.emptyVAO); gl.drawArrays(gl.TRIANGLES, 0, 3); }

// ---- geometry: {attrs:[{loc,size,type?,norm?,data,div?,int?}], index}
function mkGeo(attrs, index, count) {
  const vao = gl.createVertexArray(); gl.bindVertexArray(vao); const bufs = {};
  for (const a of attrs) { const b = a.buf || gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); if (!a.buf) gl.bufferData(gl.ARRAY_BUFFER, a.data, a.usage || gl.STATIC_DRAW); bufs[a.loc] = b;
    const ty = a.type || gl.FLOAT; gl.enableVertexAttribArray(a.loc); if (a.int) gl.vertexAttribIPointer(a.loc, a.size, ty, a.stride || 0, a.off || 0); else gl.vertexAttribPointer(a.loc, a.size, ty, !!a.norm, a.stride || 0, a.off || 0); if (a.div) gl.vertexAttribDivisor(a.loc, a.div); }
  let itype = 0, ib = null; if (index) { ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW); itype = index instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT; count = index.length; }
  gl.bindVertexArray(null); return { vao, count, itype, bufs, ib };
}
function drawGeo(g, inst = 0, mode) { gl.bindVertexArray(g.vao); mode = mode ?? gl.TRIANGLES; if (g.itype) inst ? gl.drawElementsInstanced(mode, g.count, g.itype, 0, inst) : gl.drawElements(mode, g.count, g.itype, 0); else inst ? gl.drawArraysInstanced(mode, 0, g.count, inst) : gl.drawArrays(mode, 0, g.count); }

// ---- GPU timers (rolling averages, ms)
const GPUT = { on: false, q: {}, ms: {}, cur: null,
  begin(n) { if (!this.on || !GLX.tq || this.cur) return; const l = this.q[n] || (this.q[n] = []); if (l.length > 4) return; const q = gl.createQuery(); gl.beginQuery(GLX.tq.TIME_ELAPSED_EXT, q); this.cur = [n, q]; },
  end() { if (!this.cur) return; gl.endQuery(GLX.tq.TIME_ELAPSED_EXT); this.q[this.cur[0]].push(this.cur[1]); this.cur = null; },
  poll() { if (!GLX.tq) return; const dj = gl.getParameter(GLX.tq.GPU_DISJOINT_EXT); for (const n in this.q) { const l = this.q[n]; while (l.length && gl.getQueryParameter(l[0], gl.QUERY_RESULT_AVAILABLE)) { const q = l.shift(); if (!dj) { const v = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6; this.ms[n] = this.ms[n] === undefined ? v : this.ms[n] * .9 + v * .1; } gl.deleteQuery(q); } } } };
