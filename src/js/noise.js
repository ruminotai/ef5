'use strict';
// ================================================================= 3-D noise volumes and small lookup textures (baked on the GPU at load)
const TEX = {};
const FS_NOISE3 = `
in vec2 vUV;out vec4 o;uniform float uZ;
uvec3 h3(uvec3 v){v=v*1664525u+1013904223u;v.x+=v.y*v.z;v.y+=v.z*v.x;v.z+=v.x*v.y;v^=v>>16u;v.x+=v.y*v.z;v.y+=v.z*v.x;v.z+=v.x*v.y;return v;}
vec3 hv(ivec3 c,int p,int s){c=((c%p)+p)%p;uvec3 u=h3(uvec3(c)+uvec3(uint(s)*71u,uint(s)*13u,uint(s)*37u));return vec3(u&0xffffffu)/float(0xffffffu);}
float worley(vec3 x,int p,int s){x*=float(p);ivec3 i=ivec3(floor(x));vec3 f=x-floor(x);float d=9.;for(int a=-1;a<=1;a++)for(int b=-1;b<=1;b++)for(int c=-1;c<=1;c++){ivec3 g=ivec3(a,b,c);vec3 r=vec3(g)+hv(i+g,p,s)-f;d=min(d,dot(r,r));}return 1.-sqrt(d);}
float grad(ivec3 c,vec3 f,int p,int s){vec3 g=hv(c,p,s)*2.-1.;return dot(normalize(g+1e-4),f);}
float perlin(vec3 x,int p,int s){x*=float(p);ivec3 i=ivec3(floor(x));vec3 f=x-floor(x),u=f*f*f*(f*(f*6.-15.)+10.);
 return mix(mix(mix(grad(i,f,p,s),grad(i+ivec3(1,0,0),f-vec3(1,0,0),p,s),u.x),mix(grad(i+ivec3(0,1,0),f-vec3(0,1,0),p,s),grad(i+ivec3(1,1,0),f-vec3(1,1,0),p,s),u.x),u.y),
 mix(mix(grad(i+ivec3(0,0,1),f-vec3(0,0,1),p,s),grad(i+ivec3(1,0,1),f-vec3(1,0,1),p,s),u.x),mix(grad(i+ivec3(0,1,1),f-vec3(0,1,1),p,s),grad(i+ivec3(1,1,1),f-vec3(1,1,1),p,s),u.x),u.y),u.z);}
float wf(vec3 x,int p,int s){return clamp(worley(x,p,s)*.625+worley(x,p*2,s+1)*.25+worley(x,p*4,s+2)*.125,0.,1.);}
float pf(vec3 x,int p,int oct,int s){float a=.5,v=0.;for(int i=0;i<oct;i++){v+=a*perlin(x,p,s+i);p*=2;a*=.52;}return v;}
void main(){vec3 x=vec3(vUV,uZ);
 
#if MODE==0
 {float p=clamp(pf(x,4,6,3)*1.15+.5,0.,1.);float w=wf(x,5,11);float pw=clamp((p-(1.-w)*.75)/(1.-(1.-w)*.75)*.75+.25*w+.08,0.,1.);
  float big=clamp(pf(x,3,5,41)*1.25+.5,0.,1.);o=vec4(pw,wf(x,6,21),wf(x,12,31),big);}
#else
 {float a=wf(x,3,51),b=wf(x,6,61),c=wf(x,10,71);vec3 q=x+.05*vec3(perlin(x,5,81),perlin(x,5,82),perlin(x,5,83));o=vec4(1.-wf(q,4,91),1.-b,1.-c,clamp(pf(x,6,4,95)*1.3+.5,0.,1.));}
#endif
}`;
const NOISE = { P: null, compile() { this.P = [0, 1].map(i => new Prog('noise' + i, VS_FS, FS_NOISE3, `#define MODE ${i}\n`)); } };
function bakeNoise() {
  if (!NOISE.P) NOISE.compile();
  const mk = (n, mode, fl) => { const t = mkTex({ type: '3d', w: n, h: n, d: n, fmt: 'rgba8', wrap: 'repeat', mips: true }); const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.viewport(0, 0, n, n); const pr = NOISE.P[mode].use();
    for (let z = 0; z < n; z++) { gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, t, 0, z); pr.f('uZ', (z + .5) / n); drawFS(); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(f); gl.bindTexture(gl.TEXTURE_3D, t); gl.generateMipmap(gl.TEXTURE_3D); return t; };
  gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
  TEX.shape = mk(128, 0); TEX.detail = mk(64, 1);
  TEX.rand = mkTex({ w: 256, h: 256, fmt: 'r32f', filter: 'nearest', wrap: 'repeat', data: RAND_TAB });
  const bn = Uint8Array.from(atob(BLUE_B64), c => c.charCodeAt(0));
  TEX.blue = mkTex({ w: 64, h: 64, fmt: 'rg8', filter: 'nearest', wrap: 'repeat', data: bn });
  TEX.white = mkTex({ w: 1, h: 1, data: new Uint8Array([255, 255, 255, 255]) }); TEX.black = mkTex({ w: 1, h: 1, data: new Uint8Array([0, 0, 0, 0]) });
}
