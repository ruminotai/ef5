'use strict';
// ================================================================= wind-blown prairie grass and wheat, instanced blades with continuous LOD
const GR_VS = shadow => G.frame + G.util + `uniform sampler3D uShape;` + G.map + G.wind + G.fieldcol + (shadow ? `uniform mat4 uSMx;` : G.velV + `out vec3 vN,vC;out vec4 vK;`) + `
uniform sampler2D uBl;uniform vec4 uT[220];uniform int uPer;uniform vec4 uGP;uniform vec4 uFd; // tile,segs,density ratio,width | fade-in a,b fade-out a,b
void main(){int b=gl_InstanceID%uPer,ti=gl_InstanceID/uPer;vec4 d=texelFetch(uBl,ivec2(b&127,b>>7),0);vec4 T=uT[ti];
 vec2 q=fract(d.xy+T.zw);if(T.z>.5)q=q.yx;vec2 p=T.xy+q*uGP.x;float dist=length(vec3(p,uCam.y-0.)*vec3(1,1,0));float rank=float(b)/float(uPer);
 float fade=smoothstep(uFd.x,uFd.y,dist)*(1.-smoothstep(uFd.z,uFd.w,dist));fade=mix(1.-smoothstep(uFd.z,uFd.w,dist),1.,step(rank,uGP.z))*smoothstep(uFd.x,uFd.y,dist+.001)*(uGP.z>=1.?fade:1.);
 vec4 c=cover(p);float gh=c.r*1.25;float r1=d.z,r2=d.w,r3=fract(r1*17.31+r2*5.7);
 float bare=smoothstep(.35,.75,c.b+(r3-.5)*.4);float isW=step(r2*.96+.02,c.g);
 float H=gh*mix(.45+.85*r1*r1+.25*r3,.80+.28*r1,isW)*fade*(1.-bare);
 if(H<.025){gl_Position=vec4(0,0,-2,1);${shadow ? '' : 'vCur=vPrv=vec4(0,0,0,1);vN=vC=vec3(0);vK=vec4(0);'}return;}
 float y=groundY(p);vec3 root=vec3(p.x,y-uCam.y-.02,p.y);
 float gust;vec2 w=windAt(root,gust);float ws=length(w);float ph=r1*TAU+r3*9.;
 float flex=mix(1.15,.78,isW)*(.75+.5*r3);vec2 lean=(vec2(cos(ph),sin(ph)))*(.20+.42*r2*(1.-isW*.6));
 vec2 B=lean+w/26.*flex;B+=vec2(-w.y,w.x)/26.*.35*sin(TIME*(3.1+2.*r1)+ph+dot(p+uCam.xz,vec2(.21,.17)))*min(ws/18.,1.);
 float bl=length(B);float phi=1.5*tanh(bl/1.15)+.06*sin(TIME*(9.+7.*r3)+ph)*min(ws/14.,1.6);vec2 bd=B/max(bl,1e-3);
 // the truck presses the stalks flat
 vec2 cd=p-uCarP.xz;float cr=length(cd);if(cr<2.4&&abs(root.y-uCarP.y)<2.){float k=smoothstep(2.4,1.1,cr);bd=normalize(mix(bd,cd/max(cr,.05),k));phi=mix(phi,1.45,k);}
 int vi=gl_VertexID;float S=uGP.y;float t=float(vi>>1)/S;float sd=(vi&1)==0?-1.:1.;if(float(vi)>=S*2.){t=1.;sd=0.;}
 float ph2=max(phi,.02);vec3 pos=root+vec3(bd.x,0.,bd.y)*H*(1.-cos(ph2*t))/ph2+vec3(0,1,0)*H*sin(ph2*t)/ph2;
 vec3 tg=normalize(vec3(bd.x,0.,bd.y)*sin(ph2*t)+vec3(0,1,0)*cos(ph2*t)+1e-4);
 vec3 vd=normalize(root+vec3(0,H*.5,0));float yaw=r2*TAU*3.;vec3 rs=vec3(cos(yaw),0.,sin(yaw));vec3 cs=normalize(cross(tg,vd));rs*=sign(dot(rs,cs)+1e-4);vec3 sdv=normalize(mix(rs,cs,.55+.4*smoothstep(4.,25.,dist)));
 float px=dist*2.*uProj.w*uRes.w;float wd=mix(.0042+.0034*r3,.0030,isW)*uGP.w;float prof=mix(1.-t*t*.85,mix(.75,2.9*sqrt(max(0.,1.-sq((t-.86)/.14))),step(.72,t)),isW);
 if(float(vi)>=S*2.)prof=0.;wd=max(wd,px*${shadow ? '1.2' : '.62'})*max(prof,.35*step(t,.99));pos+=sdv*sd*wd;
 ${shadow ? 'gl_Position=uSMx*vec4(pos,1.);' : `emitPos(pos,pos+uDCam.xyz);vec3 n=normalize(cross(sdv,tg));n*=sign(dot(n,-vd)+1e-4);vN=normalize(n+sdv*sd*.55);
 vec3 gc=grassCol(sat(r3*.75+gust*.25),sat(c.a+(r1-.5)*.45)),wc=mix(vec3(.33,.265,.085),wheatCol(r3,sat(c.a*.7)),smoothstep(.0,.55,t))*mix(.86,1.18,step(.72,t));vC=mix(gc*mix(.55,1.12,t),wc,isW)*(.86+.28*r2);
 vK=vec4(t,mix(.16,1.,smoothstep(0.,mix(.75,.9,isW),t)),isW,gh);`}}`;
const GR_FS = G.frame + G.util + G.vel + G.gout + `in vec3 vN,vC;in vec4 vK;void main(){vec3 n=normalize(vN);float up=mix(.55,.35,vK.z);n=normalize(n+vec3(0,up,0));gout(vC,vK.y,n,mix(.62,.80,vK.z)-uWea.y*.18,1.,.75,velocity(),vec3(0));}`;

const GRASS = {
  TILE: 6, BIG: 18, density: 1, compile() { this.P = new Prog('grass', GR_VS(false), GR_FS); this.PS = new Prog('grassS', GR_VS(true), 'void main(){}'); }, init() {
    const n = 128 * 64, d = new Float32Array(n * 4), r = rng(77); for (let i = 0; i < n * 4; i++) d[i] = r(); this.data = mkTex({ w: 128, h: 64, fmt: 'rgba32f', filter: 'nearest', data: d });
    if (!this.P) this.compile(); this.buf = new Float32Array(880);
  },
  // gather visible tiles in a distance ring, sorted near to far
  tiles(cam, size, r0, r1, planes, max) { const px = cam.pos[0], pz = cam.pos[2], R = Math.ceil(r1 / size) + 1, cx = Math.floor(px / size), cz = Math.floor(pz / size), l = [], rad = size * .75 + 1; const y = groundH(px, pz) - cam.pos[1];
    for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) { const tx = (cx + i) * size - px, tz = (cz + j) * size - pz, mx = tx + size / 2, mz = tz + size / 2, d = Math.hypot(mx, mz); if (d - rad > r1 || d + rad < r0) continue; if (planes) { let o = false; for (const p of planes) if (p[0] * mx + p[1] * y + p[2] * mz < -rad - 6) { o = true; break; } if (o) continue; } l.push([tx, tz, hash1((cx + i) * 7919 + (cz + j) * 104729), hash1((cx + i) * 31337 + (cz + j) * 7907 + 5), d]); }
    l.sort((a, b) => a[4] - b[4]); return l.slice(0, max); },
  pass(P, l, per, tile, segs, ratio, wid, fd, drawFrac = 1) { if (!l.length) return; const a = this.buf; l.forEach((t, i) => { a[i * 4] = t[0]; a[i * 4 + 1] = t[1]; a[i * 4 + 2] = t[2]; a[i * 4 + 3] = t[3]; }); P.v4('uT', a.subarray(0, l.length * 4)).i('uPer', per).f('uGP', tile, segs, ratio, wid).v4('uFd', fd); gl.bindVertexArray(GLX.emptyVAO); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, segs * 2 + 1, per * l.length); },
  planes(cam) { // side planes of the frustum in camera-relative space
    const f = V.norm(cam.fwd), r = V.norm(V.cross(f, cam.up)), a = cam.tx; const n = s => V.norm([f[0] * a + r[0] * s, 0 + f[1] * a + r[1] * s, f[2] * a + r[2] * s]); return [n(1), n(-1), f]; },
  setup(P, cam) { return TER.bindMap(P.use(), cam).t('uBl', this.data).t('uShape', TEX.shape); },
  draw(v, cam) { if (!v.o.final && !this.mirror) return; const D = this.density * (v.o.final ? 1 : .30), W = v.o.final ? 1 : 1.9, pl = this.planes(cam), P = this.setup(this.P, cam); const n0 = Math.round(4600 * D), n1 = Math.round(1500 * D), n2 = Math.round(4200 * D); gl.disable(gl.CULL_FACE);
    this.pass(P, this.tiles(cam, 6, 0, 19, pl, 60), n0, 6, 4, n1 / n0, W, [-2, -1, 13, 18.5]);
    this.pass(P, this.tiles(cam, 6, 18.5, 58, pl, 200), n1, 6, 2, 1, 1.35 * W, [-2, -1, 46, 58]);
    this.pass(P, this.tiles(cam, 18, 44, 150, pl, 110), n2, 18, 1, 1, 1.7 * W, [46, 58, 112, 150]); },
  shadow(sm, cam) { if (sm.c > 1 || !this.castShadows) return; const P = this.setup(this.PS, cam); P.m4('uSMx', this.relM(sm, cam)); const D = this.density; if (sm.c === 0) this.pass(P, this.tiles(cam, 6, 0, 24, null, 120), Math.round(1700 * D), 6, 2, 1, 2.0, [-2, -1, 20, 24]); else this.pass(P, this.tiles(cam, 6, 16, 50, null, 200), Math.round(420 * D), 6, 1, 1, 3.4, [-2, -1, 40, 50]); },
  relM(sm, cam) { const m = sm.clip.slice(), o = sm.o, p = cam.pos, d = [p[0] - o[0], p[1] - o[1], p[2] - o[2]]; for (let i = 0; i < 3; i++) m[12 + i] += m[i] * d[0] + m[4 + i] * d[1] + m[8 + i] * d[2]; return m; },
  castShadows: true, mirror: false,
};
