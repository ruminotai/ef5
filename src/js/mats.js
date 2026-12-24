'use strict';
// ================================================================= procedural PBR material array (albedo+height, normal+roughness+cavity)
const MAT = { asphalt: 0, gravel: 1, soil: 2, thatch: 3, redwood: 4, greywood: 5, metal: 6, shingle: 7, siding: 8, concrete: 9, hay: 10, bark: 11, brick: 12 };
const MAT_N = 13;
const GL_MATS = `
uvec2 h2(uvec2 v){v=v*1664525u+1013904223u;v.x+=v.y*1664525u;v.y+=v.x*1664525u;v^=v>>16u;v.x+=v.y*1664525u;v.y+=v.x*1664525u;v^=v>>16u;return v;}
vec2 H(ivec2 c,int p,int s){c=((c%p)+p)%p;return vec2(h2(uvec2(c)+uvec2(uint(s)*97u,uint(s)*57u))&0xffffffu)/float(0xffffffu);}
float vn(vec2 x,int px,int py,int s){x*=vec2(px,py);ivec2 i=ivec2(floor(x));vec2 f=x-floor(x),u=f*f*(3.-2.*f);
 #define HH(o) (h2(uvec2(((i.x+o.x)%px+px)%px,((i.y+o.y)%py+py)%py)+uvec2(uint(s)*97u,uint(s)*57u)).x&0xffffffu)
 float a=float(HH(ivec2(0,0))),b=float(HH(ivec2(1,0))),c=float(HH(ivec2(0,1))),d=float(HH(ivec2(1,1)));return mix(mix(a,b,u.x),mix(c,d,u.x),u.y)/float(0xffffffu);}
float fb(vec2 x,int px,int py,int o,int s){float a=.5,v=0.,n=0.;for(int i=0;i<o;i++){v+=a*vn(x,px,py,s+i);n+=a;px*=2;py*=2;a*=.5;}return v/n;}
// F1, F2, id
vec4 voro(vec2 x,int p,int s,float jit){x*=float(p);ivec2 i=ivec2(floor(x));vec2 f=x-floor(x);float a=9.,b=9.;vec2 id=vec2(0);for(int y=-1;y<=1;y++)for(int z=-1;z<=1;z++){ivec2 g=ivec2(z,y);vec2 h=H(i+g,p,s);vec2 r=vec2(g)+mix(vec2(.5),h,jit)-f;float d=dot(r,r);if(d<a){b=a;a=d;id=h;}else if(d<b)b=d;}return vec4(sqrt(a),sqrt(b),id);}
// scattered strokes (straw, twigs): returns height, shade
vec2 strokes(vec2 x,int p,int s,float len,float wid,float dirA,float spread){x*=float(p);ivec2 i=ivec2(floor(x));vec2 f=x-floor(x);vec2 best=vec2(0);for(int y=-2;y<=2;y++)for(int z=-2;z<=2;z++)for(int k=0;k<2;k++){ivec2 g=ivec2(z,y);vec2 h=H(i+g,p,s+k*7),h3=H(i+g,p,s+k*7+3);float a=dirA+(h3.x-.5)*spread;vec2 d=vec2(cos(a),sin(a));vec2 r=f-vec2(g)-h;float t=clamp(dot(r,d),-len,len);float e=length(r-d*t);float w=wid*(.6+.8*h3.y);float m=1.-e/w;if(m>0.){float z2=sqrt(m)*.35+h.x*.65;if(z2>best.x)best=vec2(z2,h3.y);}}return best;}
struct Mt{vec3 a;float h,r;};
Mt mat(int L,vec2 u){Mt m;m.r=.9;m.h=.5;m.a=vec3(.5);
 if(L==0){ // asphalt with exposed aggregate
  vec4 v=voro(u,150,1,.95),w=voro(u,310,2,.95);float st=smoothstep(.55,.12,v.x)*step(.38,v.z);float s2=smoothstep(.55,.1,w.x)*step(.45,w.z);float f=fb(u,8,8,6,5);float g=vn(u,700,700,9);
  vec3 bind=vec3(.052,.052,.055)*(.7+.6*f);vec3 stone=mix(vec3(.115,.112,.108),vec3(.215,.20,.185),v.w*v.w);vec3 stone2=mix(vec3(.085),vec3(.19,.185,.175),w.w);
  m.a=mix(bind,stone2,s2*.75);m.a=mix(m.a,stone,st*.85);m.a*=.82+.36*g;m.h=.34+st*.34*(.6+.4*v.w)+s2*.17+g*.08+f*.10;m.r=.88-st*.12;
  vec2 wq=vec2(fb(u,7,7,6,31),fb(u,7,7,6,37))-.5;vec4 c=voro(u+.16*wq+.02*vec2(vn(u,60,60,33),vn(u,60,60,35)),4,3,1.);float cr=smoothstep(.011,.0,(c.y-c.x)*(.6+.8*fb(u,20,20,3,43)))*smoothstep(.60,.72,fb(u,3,3,4,41));m.h-=cr*.35;m.a*=1.-cr*.55;}
 else if(L==1){vec4 v=voro(u,34,11,.95),w=voro(u,82,12,.95),x=voro(u,190,13,.95);float a=smoothstep(.62,.0,v.x)*step(.45,v.z),b=smoothstep(.6,.05,w.x),c=smoothstep(.6,.05,x.x);float f=fb(u,6,6,5,15);
  m.h=max(a*.9*(.6+.4*v.w),max(b*.55*(.6+.4*w.z),c*.3))+f*.1;vec3 ca=mix(vec3(.25,.215,.17),vec3(.44,.40,.345),v.w),cb=mix(vec3(.20,.165,.125),vec3(.40,.355,.29),w.w);m.a=mix(vec3(.15,.118,.082),cb,b);m.a=mix(m.a,ca,a);m.a*=.65+.7*fb(u,24,24,4,17);m.a*=.35+.65*smoothstep(.05,.45,m.h);m.r=.92;}
 else if(L==2){float f=fb(u,5,5,7,21),g=fb(u,22,22,5,22);vec4 v=voro(u+.03*g,26,23,1.);float cl=smoothstep(.7,.1,v.x)*v.z;m.h=f*.45+cl*.4+g*.2;m.a=mix(vec3(.082,.055,.036),vec3(.205,.145,.092),m.h)*(.75+.5*g);vec2 s=strokes(u,16,24,.55,.045,0.,6.28);if(s.x>.75){m.a=mix(m.a,vec3(.36,.29,.16),.75);m.h+=.12;}m.r=.95;}
 else if(L==3){ // matted prairie grass seen from above
  float f=fb(u,5,5,6,41);vec2 a=strokes(u,14,42,1.1,.060,0.,6.28),b=strokes(u,24,45,1.0,.075,1.,6.28),c=strokes(u,38,48,.9,.10,2.,6.28);float h=max(a.x,max(b.x*.86,c.x*.7));float sh=a.x>=b.x*.86?a.y:b.y;
  m.h=h*.8+f*.2;vec3 gr=mix(vec3(.115,.135,.045),vec3(.19,.19,.075),f),dr=mix(vec3(.30,.235,.115),vec3(.45,.365,.19),sh);m.a=mix(gr,dr,smoothstep(.25,.65,sh*.7+f*.5));m.a*=.12+.88*smoothstep(.1,.85,m.h);m.r=.92;}
 else if(L==4||L==5){ // vertical boards; 8 per tile
  float n=8.;float bx=u.x*n;float id=floor(bx);float fx=fract(bx);vec2 hh=H(ivec2(int(id),0),8,51);vec2 q=vec2(u.x,u.y+hh.x);
  float warp=fb(q,6,3,4,52)*.05;float gr=fb(vec2(q.x+warp,q.y),96,4,4,int(id)+60);float ring=.5+.5*sin((fx*7.+fb(q,8,2,3,57)*9.+hh.y*20.)*3.1);float grain=gr*.65+ring*.35;
  float edge=smoothstep(.0,.035,fx)*smoothstep(1.,.965,fx);float bow=1.-sq2(fx*2.-1.)*.25;m.h=edge*(.72*bow+grain*.22);
  vec3 wd=mix(vec3(.165,.140,.112),vec3(.36,.325,.275),grain)*(.72+.5*hh.y);wd*=.8+.4*fb(u,3,2,4,71);
  if(L==4){float pe=fb(u,14,9,5,81)*.55+gr*.45+(.5-abs(fx-.5))*.15;float p=smoothstep(.36,.45,pe+.06*hh.x);vec3 red=mix(vec3(.23,.032,.022),vec3(.36,.062,.040),fb(u,5,3,4,85))*(.75+.4*hh.y);float dirt=fb(u,4,2,5,88);red*=.65+.5*dirt;m.a=mix(wd,red,p);m.h+=p*.045;m.r=mix(.93,.66,p);}
  else{m.a=wd;m.r=.92;}
  vec2 nl=vec2((fx-.5)*.25,fract(u.y*2.)-.5);float nd=min(length(nl-vec2(.075,.0)),length(nl+vec2(.075,.0)));float na=smoothstep(.0075,.004,nd);m.a=mix(m.a,vec3(.07,.05,.04),na);m.a*=mix(.16,1.,edge);
  float drip=smoothstep(.02,.0,abs(abs(nl.x)-.075))*smoothstep(-.35,.0,nl.y)*step(nl.y,0.);m.a*=1.-drip*.22;}
 else if(L==12){ // running-bond brick with raked mortar
  vec2 q=u*vec2(10.,30.);float row=floor(q.y);q.x+=.5*mod(row,2.);vec2 f=fract(q);vec2 hh=H(ivec2(int(mod(floor(q.x),10.)),int(row)),30,101),h3=H(ivec2(int(mod(floor(q.x),10.)),int(row)),30,107);vec2 d=min(f,1.-f)*vec2(3.,1.);float rg=fb(u,70,70,4,103);float b=smoothstep(.055,.15,min(d.x,d.y)+(rg-.5)*.10);
  vec3 br=mix(vec3(.190,.076,.056),vec3(.335,.158,.106),hh.x)*(.70+.55*rg);br=mix(br,vec3(.115,.055,.048),step(.88,hh.y)*.8);br=mix(br,vec3(.47,.27,.17),step(.93,h3.x)*.6);float st=fb(u,3,2,5,105);
  m.a=mix(vec3(.37,.345,.31)*(.70+.5*rg),br,b)*(.62+.62*st);m.h=b*(.58+.24*h3.y+.22*rg)+.10*rg;m.r=mix(.95,.84,b);}
 else if(L==6){ // galvanised corrugated sheet
  float w=.5+.5*cos(u.x*TAU*26.);float seam=smoothstep(.004,.0,abs(fract(u.x*2.)-.5)-.0);float f=fb(u,4,4,6,91);vec4 sp=voro(u,60,92,1.);float ru=smoothstep(.52,.72,fb(vec2(u.x,u.y),22,3,5,93)*.6+f*.45);
  m.h=w*.9+.1*f;vec3 zn=mix(vec3(.38,.40,.41),vec3(.56,.575,.58),sp.z*.5+f*.5);vec3 rs=mix(vec3(.13,.052,.022),vec3(.33,.145,.06),fb(u,40,40,4,95));m.a=mix(zn,rs,ru);m.a*=.55+.45*w;m.r=mix(.36,.85,ru)+.1*f;float ss=smoothstep(.012,.006,length(vec2(fract(u.x*13.)-.5,(fract(u.y*2.)-.5)*6.5)/6.5));m.a*=1.-ss*.5;}
 else if(L==7){ // asphalt shingles
  float n=14.;float ry=u.y*n;float r=floor(ry),fy=fract(ry);float ox=mod(r,2.)*.5+H(ivec2(0,int(r)),14,101).x*.3;float cx=u.x*8.+ox;float c=floor(cx),fx=fract(cx);vec2 h=H(ivec2(int(c)&7,int(r)),64,102);float g=vn(u,420,420,103),f=fb(u,4,4,5,104);
  float gap=smoothstep(.0,.02,fx)*smoothstep(1.,.98,fx);float lift=1.-fy;m.h=gap*(.35+.55*lift)+g*.07;m.a=mix(vec3(.075,.07,.068),vec3(.165,.15,.135),h.x)*(.6+.7*g)*(.75+.45*f);m.a*=mix(.35,1.,gap*smoothstep(.0,.10,1.-fy+.02));m.r=.93;}
 else if(L==8){ // painted clapboard; 10 rows
  float n=10.;float fy=fract(u.y*n);float f=fb(u,4,4,6,111),g=fb(u,80,5,4,112);m.h=(1.-fy)*.8+g*.05;float dirt=fb(vec2(u.x,u.y),18,3,5,113);m.a=vec3(.60,.595,.565)*(.80+.25*f)*mix(.72,1.,smoothstep(.25,.6,dirt));float pe=smoothstep(.70,.76,fb(u,16,12,5,114));m.a=mix(m.a,vec3(.30,.26,.21)*(.6+.8*g),pe);m.a*=mix(.28,1.,smoothstep(.0,.09,1.-fy))*1.;m.h-=pe*.05;m.r=mix(.62,.9,pe);}
 else if(L==9){float f=fb(u,4,4,7,121),g=vn(u,360,360,122);vec4 v=voro(u,70,123,1.);float pit=smoothstep(.16,.05,v.x)*step(.72,v.z);m.h=.6+f*.25+g*.08-pit*.5;m.a=mix(vec3(.27,.26,.24),vec3(.44,.43,.405),f)*(.85+.3*g)*(1.-pit*.5);m.a*=mix(.72,1.,smoothstep(.3,.6,fb(u,9,2,5,125)));m.r=.86;}
 else if(L==10){vec2 a=strokes(u,18,131,1.4,.055,.12,1.1),b=strokes(u,30,134,1.3,.07,-.1,1.5);float h=max(a.x,b.x*.85);float sh=a.x>b.x*.85?a.y:b.y;float f=fb(u,5,5,5,137);m.h=h;m.a=mix(vec3(.34,.245,.115),vec3(.60,.475,.245),sh)*(.7+.5*f)*(.16+.84*smoothstep(.05,.8,h));m.r=.9;}
 else{float f=fb(vec2(u.x+.04*fb(u,4,4,3,140),u.y),18,4,5,141);float rd=abs(f*2.-1.);float g=fb(u,40,16,5,143);m.h=rd*.7+g*.3;m.a=mix(vec3(.060,.046,.035),vec3(.235,.195,.155),m.h)*(.7+.6*g);m.r=.95;}
 m.h=clamp(m.h,0.,1.);return m;}
`;
// single-output passes only: D3D back ends rebuild a program at its first draw when it has several outputs
const FS_MATA = `in vec2 vUV;out vec4 o;const float TAU=6.2831853;float sq2(float x){return x*x;}` + GL_MATS + `void main(){Mt m=mat(LID,vUV);o=vec4(sqrt(clamp(m.a,0.,1.)),floor(m.h*1023.+.5)+clamp(m.r,0.,.98));}`;
const FS_MATC = `out vec4 o;uniform sampler2D uT;void main(){vec4 t=texelFetch(uT,ivec2(gl_FragCoord.xy),0);o=vec4(t.rgb,floor(t.a)/1023.);}`;
const FS_MATB = `out vec4 o;uniform sampler2D uT;uniform float uS;
float hh(ivec2 p){ivec2 n=textureSize(uT,0).xy;return floor(texelFetch(uT,(p%n+n)%n,0).a)/1023.;}
void main(){ivec2 p=ivec2(gl_FragCoord.xy);float dx=(hh(p+ivec2(1,0))-hh(p-ivec2(1,0)))+.5*(hh(p+ivec2(2,0))-hh(p-ivec2(2,0))),dy=(hh(p+ivec2(0,1))-hh(p-ivec2(0,1)))+.5*(hh(p+ivec2(0,2))-hh(p-ivec2(0,2)));
 vec3 n=normalize(vec3(-dx*uS,-dy*uS,1.));float c=hh(p),s=0.;for(int i=0;i<16;i++){float a=float(i)*2.4;float r=3.+float(i)*1.3;s+=max(hh(p+ivec2(cos(a)*r,sin(a)*r))-c,0.);}float ao=clamp(1.-s/16.*3.2,0.,1.);
 o=vec4(n.xy*.5+.5,fract(texelFetch(uT,p,0).a),ao);}`;
// one small program per material so that the driver can build them side by side
const MATS = { A: [], compile() { for (let i = 0; i < MAT_N; i++) this.A.push(new Prog('mat' + i, VS_FS, FS_MATA, `#define LID ${i}\n`)); this.B = new Prog('matB', VS_FS, FS_MATB); this.C = new Prog('matC', VS_FS, FS_MATC); } };
function bakeMats(res = 1024) {
  if (!MATS.B) MATS.compile(); const mk = () => mkTex({ type: 'arr', w: res, h: res, d: MAT_N, fmt: 'rgba8', wrap: 'repeat', mips: true, aniso: 8 }), a = TEX.matA = mk(), b = TEX.matB = mk(), T = mkTex({ w: res, h: res, fmt: 'rgba32f', filter: 'nearest' }), fT = mkFBO(T);
  const S = [.62, 3.0, 3.0, 2.6, 2.2, 2.4, 3.4, 2.6, 3.2, 1.4, 3.0, 3.4, 2.6], fs = [fT];
  return { layer(i) { gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); const fa = mkFBO([{ t: a, layer: i }]), fb = mkFBO([{ t: b, layer: i }]); fs.push(fa, fb); bindFBO(fT); MATS.A[i].use(); drawFS(); bindFBO(fa); MATS.C.use().t('uT', T); drawFS(); bindFBO(fb); MATS.B.use().t('uT', T).f('uS', S[i] * res / 1024); drawFS(); },
    done() { gl.bindFramebuffer(gl.FRAMEBUFFER, null); fs.forEach(f => gl.deleteFramebuffer(f)); freeTex(T); for (const t of [a, b]) { gl.bindTexture(gl.TEXTURE_2D_ARRAY, t); gl.generateMipmap(gl.TEXTURE_2D_ARRAY); } MATS.A.forEach(p => gl.deleteProgram(p.p)); } };
}
// sampling helpers for G-buffer shaders
G.mats = `
uniform sampler2DArray uMatA,uMatB;
void matS(vec2 uv,float L,out vec3 a,out float h,out vec3 n,out float r,out float ao){vec4 x=texture(uMatA,vec3(uv,L)),y=texture(uMatB,vec3(uv,L));a=x.rgb*x.rgb;h=x.a;vec2 q=y.xy*2.-1.;n=vec3(q,sqrt(max(1.-dot(q,q),.02)));r=y.z;ao=y.w;}
`;
