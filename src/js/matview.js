'use strict';
const c = document.getElementById('c'); c.width = innerWidth; c.height = innerHeight; initGL(c);
const t0 = performance.now(); const B = bakeMats(1024); for (let i = 0; i < MAT_N; i++) B.layer(i); B.done();
const pv = new Prog('mv', VS_FS, `in vec2 vUV;out vec4 o;` + G.mats + `void main(){vec2 g=vec2(vUV.x,1.-vUV.y)*vec2(4.,3.);vec2 i=floor(g);vec2 u=fract(g);u.y=1.-u.y;float L=i.x+i.y*4.;vec3 a,n;float h,r,ao;matS(u*1.0,L,a,h,n,r,ao);vec3 l=normalize(vec3(-.6,.5,.45));float d=max(dot(n,l),0.);vec3 hv=normalize(l+vec3(0,0,1));float s=pow(max(dot(n,hv),0.),mix(120.,4.,r))*(1.-r);o=vec4(sqrt(a*(d*2.4+.35)*ao+s*.4),1.);}`);
window.go = () => { bindFBO(null); pv.use().t('uMatA', TEX.matA).t('uMatB', TEX.matB); drawFS(); gl.finish(); return (performance.now() - t0) + ' err ' + gl.getError(); }; window.ready = 1;
