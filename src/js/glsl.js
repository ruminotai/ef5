'use strict';
// ================================================================= shared GLSL chunks
const G = {};

// ---- per-frame uniform block. Everything spatial is camera-relative so precision never degrades with distance travelled.
G.frame = `
layout(std140) uniform Frame{
 mat4 uVP;      // jittered view-projection (camera-relative)
 mat4 uVPn;     // un-jittered
 mat4 uPVPn;    // previous frame, un-jittered
 mat4 uView;    // rotation only
 vec4 uCam;     // world camera position, time
 vec4 uCamW;    // camera xz wrapped to 1024 m (x,_,z), frame index
 vec4 uDCam;    // camera - previous camera, dt
 vec4 uRes;     // w,h,1/w,1/h
 vec4 uProj;    // near, far, tan(fovx/2), tan(fovy/2)
 vec4 uJit;     // jitter in ndc (xy), previous (zw)
 vec4 uSunD;    // direction to sun, sun disc visibility
 vec4 uSunC;    // sun irradiance at ground, specular scale
 vec4 uTorA[2]; // ground contact (camera relative), core radius at ground
 vec4 uTorB[2]; // top offset x, cloud-base height, top offset z, radius at cloud base
 vec4 uTorC[2]; // flare exponent, funnel reach 0..1, debris amount, sway metres
 vec4 uTorD[2]; // debris radius, debris height, twist, opacity
 vec4 uTorR[2]; // accumulated rotation phases (radians): slow, mid, fast, sway phase
 vec4 uMeso;    // rotating wall cloud: centre xz (camera relative), radius, depth
 vec4 uDeck;    // cloud base world y, sunward edge distance, mesocyclone phase, two-phase clock
 vec4 uFlash[3];// lightning light sources: camera-relative position, intensity
 vec4 uFlashC;  // flash colour, ambient flash
 vec4 uWea;     // rain amount, wetness, wind speed, extinction (1/m)
 vec4 uWind;    // wind xz (m/s), accumulated wind offset xz (wrapped 1024)
 vec4 uMisc;    // terrain-map origin..., exposure, view id
 mat4 uSM[3];   // shadow matrices (camera-relative -> uvz)
 vec4 uSMc;     // cascade far distances xyz, texel
 vec4 uCarP;    // player car position (camera relative), yaw
 vec4 uHLd;     // headlight forward dir, intensity
};
#define TIME uCam.w
#define PI 3.14159265
#define TAU 6.2831853
#define sat(x) clamp(x,0.,1.)
`;

G.util = `
float hash11(float p){p=fract(p*.1031);p*=p+33.33;p*=p+p;return fract(p);}
float hash12(vec2 p){vec3 p3=fract(vec3(p.xyx)*.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
vec2 hash22(vec2 p){vec3 p3=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));p3+=dot(p3,p3.yzx+33.33);return fract((p3.xx+p3.yz)*p3.zy);}
vec3 hash31(float p){vec3 p3=fract(vec3(p)*vec3(.1031,.1030,.0973));p3+=dot(p3,p3.yzx+33.33);return fract((p3.xxy+p3.yzz)*p3.zyx);}
float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
vec2 octE(vec3 n){n/=abs(n.x)+abs(n.y)+abs(n.z);vec2 e=n.y>=0.?n.xz:(1.-abs(n.zx))*vec2(n.x>=0.?1.:-1.,n.z>=0.?1.:-1.);return e;}
vec3 octD(vec2 e){vec3 n=vec3(e.x,1.-abs(e.x)-abs(e.y),e.y);if(n.y<0.)n.xz=(1.-abs(n.zx))*vec2(n.x>=0.?1.:-1.,n.z>=0.?1.:-1.);return normalize(n);}
mat2 rot2(float a){float c=cos(a),s=sin(a);return mat2(c,s,-s,c);}
float lum(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
float remap(float x,float a,float b,float c,float d){return c+(x-a)/(b-a)*(d-c);}
float sq(float x){return x*x;}
`;

G.view = `
vec3 rayDir(vec2 uv){vec3 v=vec3((uv*2.-1.-uJit.xy)*uProj.zw,-1.);return v*mat3(uView);} // world dir with view z = 1
float linZ(float d){float n=uProj.x,f=uProj.y;return 2.*n*f/(f+n-(d*2.-1.)*(f-n));}
`;

// lattice value noise identical to the CPU version
G.lattice = `
uniform sampler2D uRand;
float vnoise(vec2 p){ivec2 i=ivec2(floor(p));vec2 f=p-floor(p);f=f*f*f*(f*(f*6.-15.)+10.);
 float a=texelFetch(uRand,i&255,0).r,b=texelFetch(uRand,(i+ivec2(1,0))&255,0).r,c=texelFetch(uRand,(i+ivec2(0,1))&255,0).r,d=texelFetch(uRand,(i+ivec2(1,1))&255,0).r;
 return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);}
float vfbm(vec2 p){float s=0.,a=.5;for(int i=0;i<4;i++){s+=a*vnoise(p);p=p*2.03+17.7;a*=.5;}return s/.9375;}
`;

// ---- Hillaire-style single scattering with a cheap multi-scatter term, baked to a sky-view LUT
G.atmo = `
const float RG=6371e3,RT=6451e3;
const vec3 bR=vec3(5.802,13.558,33.1)*1e-6;const vec3 bO=vec3(.65,1.881,.085)*1e-6;
uniform float uMie; // turbidity
float sphI(vec3 o,vec3 d,float r){float b=dot(o,d),c=dot(o,o)-r*r,h=b*b-c;if(h<0.)return -1.;h=sqrt(h);float t0=-b-h,t1=-b+h;return t0>0.?t0:t1;}
void media(float h,out vec3 sR,out float sM,out vec3 ext){float r=exp(-h/8000.),m=exp(-h/1300.)*uMie,o=max(0.,1.-abs(h-25e3)/15e3);sR=bR*r;sM=3.996e-6*m;ext=sR+vec3(sM*1.11)+bO*o;}
vec3 sunT(vec3 p,vec3 s){if(sphI(p,s,RG)>0.&&dot(p,s)<0.)return vec3(0);float L=sphI(p,s,RT),dt=L/10.;vec3 od=vec3(0),a,b;float m;for(int i=0;i<10;i++){vec3 q=p+s*dt*(float(i)+.5);media(length(q)-RG,a,m,b);od+=b*dt;}return exp(-od);}
vec3 atmosphere(vec3 rd,vec3 sd){vec3 o=vec3(0,RG+300.,0);float tg=sphI(o,rd,RG),L=sphI(o,rd,RT);if(tg>0.&&rd.y<0.)L=min(L,tg);float mu=dot(rd,sd);
 float pR=3./(16.*PI)*(1.+mu*mu),g=.76,pM=3./(8.*PI)*((1.-g*g)*(1.+mu*mu))/((2.+g*g)*pow(1.+g*g-2.*g*mu,1.5));
 vec3 T=vec3(1),S=vec3(0);float t=0.;const int N=32;for(int i=0;i<N;i++){float t1=L*sq((float(i)+1.)/float(N)),dt=t1-t;vec3 p=o+rd*(t+dt*.5);t=t1;vec3 a,e;float m;media(length(p)-RG,a,m,e);vec3 st=sunT(p,sd);
  vec3 ms=(a+m)*.06*(.35+.65*sat(sd.y*3.+.45))*vec3(.8,.9,1.);vec3 s=(a*pR+m*pM)*st+ms*exp(-max(length(p)-RG,0.)*2e-5);vec3 tr=exp(-e*dt);S+=T*(s-s*tr)/max(e,vec3(1e-9));T*=tr;}
 return S;}
`;
// LUT mapping: x azimuth about the sun (mirrored), y elevation with sqrt concentration at the horizon
G.skymap = `
uniform sampler2D uSkyLUT;
vec2 skyUV(vec3 d){vec2 s=normalize(uSunD.xz+1e-5),h=normalize(d.xz+1e-6);float az=acos(clamp(dot(s,h),-1.,1.))/PI;float el=asin(clamp(d.y,-1.,1.))/(.5*PI);return vec2(sqrt(az),.5+.5*sign(el)*sqrt(abs(el)));}
vec3 skyBase(vec3 d){return textureLod(uSkyLUT,skyUV(d),0.).rgb;}
`;

// ---- the storm. Densities return extinction in 1/m.
G.storm = `
uniform sampler3D uShape,uDetail;
vec2 torAxis(int i,float h){float k=clamp(h/uTorB[i].y,-.02,1.15),s=uTorC[i].w,p=uTorR[i].w;
 vec2 c=uTorA[i].xz+vec2(uTorB[i].x,uTorB[i].z)*(k*k*(1.6-.6*k));
 return c+s*vec2(sin(k*3.7+p)+.4*sin(k*8.3-p*1.9),cos(k*3.1-p*.83)+.4*cos(k*7.7+p*1.31))*(.18+k*(1.12-k)*2.6);}
float torR(int i,float h){float k=clamp(h/uTorB[i].y,0.,1.12);float f=.34*k+.66*pow(k,uTorC[i].x);float R=mix(uTorA[i].w,uTorB[i].w,f);
 float tip=1.-uTorC[i].y; // retracted funnel: taper to a point above the ground
 return R*smoothstep(tip-.34,tip+.30,k+.0001+step(.999,uTorC[i].y));}
// signed distance-ish (metres, positive outside) to the undisplaced funnel
float torSD(int i,vec3 p){float h=p.y-uTorA[i].y;return length(p.xz-torAxis(i,h))-torR(i,h);}

// funnel density. nrm = outward direction, occ = crevice darkness 0..1, dirt = soil fraction
float torDens(int i,vec3 p,bool fine,out vec3 nrm,out float occ,out float dirt,out float so){
 vec4 A=uTorA[i],B=uTorB[i],C=uTorC[i],D=uTorD[i],P=uTorR[i];
 float h=p.y-A.y,k=h/B.y;vec2 q=p.xz-torAxis(i,h);float r=length(q)+1e-3,R=torR(i,h);nrm=vec3(q.x/r,0.,q.y/r);occ=1.;dirt=0.;
 float hd=D.y,rd=D.x;float dust=C.z;
 float zone=max(R*1.45+30.,h<hd*1.6?rd*1.15:0.);so=r-zone;if(r>zone||h<-6.)return 0.;
 float a=atan(q.y,q.x)/TAU;
 // helical displacement: bands wound round the funnel, stretched along the flow
 float tw=k*D.z;
 vec4 n1=textureLod(uShape,vec3(a*2.+P.x/TAU*2.+tw,h/330.-tw*.35+a,r/520.+.13),0.);
 vec4 n2=textureLod(uShape,vec3(a*5.+P.y/TAU*5.+tw*2.3,h/118.+a*2.,r/300.+TIME*.006),0.);
 float rough=mix(1.25,.62,smoothstep(.05,.75,k));
 float disp=((n1.a-.5)*.75+(n1.r-.45)*.35)*R*.52*rough+(n2.a-.5)*(10.+R*.20)*rough;
 float d=R+disp-r;so=-d;
 float s=0.;
 if(d>-22.){
  float er=0.;
  if(fine){vec2 c=rot2(P.z+tw*3.14)*q;vec3 u=vec3(c.x,h-TIME*16.,c.y);
   vec4 e=textureLod(uDetail,u/78.,0.);vec4 e2=textureLod(uDetail,u/29.+.37,0.);
   er=e.r*.62+e.g*.38;float e3=e2.r*.55+e2.g*.45;occ=mix(1.,1.-er*.62-e3*.38,.9);er=er*(9.+8.*rough)+e3*(3.4+3.2*rough);}
  else er=6.*rough;
  float soft=mix(8.,17.,smoothstep(.0,.95,k));
  s=smoothstep(0.,soft,d-er)*D.w;
  occ*=mix(1.,smoothstep(.12,.62,n2.r*.6+n1.r*.4),.7);
 }
 float cond=s*.115;
 // soil being drawn in: ragged plumes thrown up round the base, wrapped by the inflow, plus a sheath climbing the funnel
 float dd=0.;
 if(dust>.001&&h<hd*1.6){
  float x=r/rd,y=max(h,0.)/hd;
  float lob=textureLod(uShape,vec3(a*2.+P.x/TAU*2.,.37,TIME*.011),0.).a; // uneven lobes: some sides throw much more
  vec4 m=textureLod(uShape,vec3(a*3.+P.x/TAU*3.+x*1.1,h/175.-TIME*.085,r/210.-TIME*.05),0.);
  vec4 m2=textureLod(uShape,vec3(a*9.+P.y/TAU*9.+x*2.1,h/58.-TIME*.24,r/80.-TIME*.11),0.);
  float n=m.a*.50+m.r*.22+m2.r*.28;
  float core=exp(-sq(max(r-R*.8,0.)/(R*.55+22.)));                    // sheath hugging the funnel
  float skirt=(1.-smoothstep(.10,1.02,x));
  float top=mix(.10,1.15,sat(core*.9+skirt*.55))*mix(.45,1.55,lob);
  float env=smoothstep(top*1.25,top*.05,y)*max(core,skirt*1.05);
  float v=env-(1.-n)*mix(.88,1.18,x);
  if(fine){vec2 c=rot2(P.y)*q;vec4 e=textureLod(uDetail,vec3(c.x,h-TIME*11.,c.y)/52.,0.);v-=(e.r*.6+e.g*.4)*.20;v-=textureLod(uDetail,vec3(c.x,h-TIME*14.,c.y)/19.,0.).g*.06;}
  dd=smoothstep(.0,.36,v)*dust*.055*mix(1.,.5,y);
  dd+=dust*.0035*skirt*smoothstep(.55,.0,y)*(.4+n);                   // thin general haze
  occ=mix(occ,mix(.28,1.,smoothstep(.32,.72,n)),sat(dd/(cond+dd+1e-5)));
  so=min(so,max(-v*55.,.0));
 }
 dirt=sat((dd*1.2+cond*(1.-smoothstep(.0,.42,k))*(.35+.65*dust))/(cond+dd+1e-5));
 return cond+dd;}

// ---- storm deck: signed height above the (wobbling) cloud base, positive = inside
vec2 mesoRot(vec2 q,float ph){float r=length(q);float w=1./(1.+sq(r/700.));return rot2(ph*w)*q;}
float deckBase(vec2 xz,out float wall,out float lay){
 vec2 q=xz-uMeso.xy;float r=length(q);
 float c=uDeck.w,w0=1.-abs(c*2.-1.);vec2 q0=mesoRot(q,uDeck.z+c*3.2),q1=mesoRot(q,uDeck.z+fract(c+.5)*3.2);
 vec4 n0=textureLod(uShape,vec3(q0/2600.+.5,.31),0.),n1=textureLod(uShape,vec3(q1/2600.+.5,.31),0.);vec4 n=mix(n1,n0,w0);
 vec4 m0=textureLod(uShape,vec3(q0/900.,.77),0.),m1=textureLod(uShape,vec3(q1/900.,.77),0.);vec4 m=mix(m1,m0,w0);
 wall=smoothstep(1.32,.62,r/uMeso.z+(n.a-.5)*1.1+(m.a-.5)*.5); // blocky rotating lowering
 float skirt=exp(-sq(r/(uMeso.z*2.6)));
 // stacked plates spiralling into the mesocyclone
 float th=atan(q.y,q.x);float sp=sin(log(r+90.)*7.5-th*2.-uDeck.z*1.2+n.a*5.);lay=sp;
 float b=uDeck.x+(n.a-.5)*210.+(m.a-.5)*110.;
 b+=sp*mix(5.,34.,exp(-sq(r/1500.)))*(.5+m.r);
 float mam=smoothstep(700.,2000.,r);b-=mam*62.*sq(m.g*1.25); // mammatus pouches away from the updraught
 b-=uMeso.w*(wall*(.78+.55*m.a)+skirt*.34);
 return b;}
// how far a point lies beyond the sunward edge of the storm (positive = clear air)
float deckEdge(vec2 xz){vec2 q=xz-uMeso.xy,s=normalize(uSunD.xz+1e-5);float al=dot(q,s),ac=dot(q,vec2(-s.y,s.x));
 float lim=uDeck.y-.000042*ac*ac;return al-lim;}
float deckDens(vec3 p,bool fine,out float wall,out float occ,out float so){float lay;float y=p.y+uCam.y;float b=deckBase(p.xz,wall,lay);float d=y-b;occ=1.;so=-d-46.;if(d<-52.)return 0.;
 float e=deckEdge(p.xz);if(e>900.)return 0.;
 vec2 q=mesoRot(p.xz-uMeso.xy,uDeck.z);
 vec4 s=textureLod(uShape,vec3(q.x,y*1.3-TIME*2.,q.y)/520.,0.);d+=(s.r-.55)*95.;
 if(fine){vec4 t=textureLod(uDetail,vec3(q.x,y*1.2-TIME*4.,q.y)/150.,0.);d-=(t.r*.6+t.g*.4)*30.;occ=mix(.45,1.,smoothstep(.85,.2,t.r*.6+t.g*.4));occ*=mix(.6,1.,s.r);}
 float ed=smoothstep(900.,-500.,e+(s.g-.5)*900.)*smoothstep(900.,500.,e);
 return smoothstep(0.,85.,d)*.024*ed*smoothstep(1500.,700.,d);}
// precipitation: heavy core on the anti-sun side plus general rain
float rainDens(vec3 p){float y=p.y+uCam.y;if(y>uDeck.x+60.)return 0.;vec2 q=p.xz-uMeso.xy;vec2 s=normalize(uSunD.xz+1e-5);
 vec2 c=q+s*3300.+vec2(-s.y,s.x)*500.;c=vec2(dot(c,s),dot(c,vec2(-s.y,s.x))*.62);float core=exp(-dot(c,c)/(1700.*1700.));
 float n=textureLod(uShape,vec3((p.xz+uCam.xz-uWind.zw*0.)/1500.,.2+y/9000.),0.).g;float n2=textureLod(uShape,vec3((q-p.y*.12)/430.,.6),0.).r;
 return core*(.35+1.3*n*n2)*.0030*smoothstep(-40.,60.,y+40.)+uWea.x*.00042*(.45+1.1*n);}
`;

G.phase = `
float hg(float m,float g){float g2=g*g;return (1.-g2)/(4.*PI*pow(1.+g2-2.*g*m,1.5));}
// approximate multiple scattering (Wrenninge octaves)
float msPhase(float od,float mu){float s=0.,a=1.,b=1.,c=1.;for(int i=0;i<4;i++){s+=a*exp(-od*b)*mix(hg(mu,.72*c),hg(mu,-.28*c),.38);a*=.62;b*=.42;c*=.55;}return s;}
`;

// ---- PBR
G.brdf = `
float D_GGX(float nh,float a){float a2=a*a,d=nh*nh*(a2-1.)+1.;return a2/(PI*d*d+1e-7);}
float V_Sm(float nv,float nl,float a){float a2=a*a;return .5/(nl*sqrt(nv*nv*(1.-a2)+a2)+nv*sqrt(nl*nl*(1.-a2)+a2)+1e-5);}
vec3 F_S(vec3 f0,float vh){float f=pow(1.-vh,5.);return f0+(1.-f0)*f;}
vec3 envBRDF(vec3 f0,float r,float nv){vec4 c0=vec4(-1.,-.0275,-.572,.022),c1=vec4(1.,.0425,1.04,-.04);vec4 q=r*c0+c1;float a=min(q.x*q.x,exp2(-9.28*nv))*q.x+q.y;vec2 ab=vec2(-1.04,1.04)*a+q.zw;return f0*ab.x+ab.y;}
vec3 specL(vec3 n,vec3 v,vec3 l,vec3 f0,float r){vec3 h=normalize(v+l);float a=max(r*r,.002),nv=abs(dot(n,v))+1e-4,nl=sat(dot(n,l));return D_GGX(sat(dot(n,h)),a)*V_Sm(nv,nl,a)*F_S(f0,sat(dot(v,h)))*nl;}
`;

// ---- G-buffer output. Material ids: 0 standard(metal) 1 foliage(translucency) 2 car paint(clearcoat) 3 wet ground(water film)
G.gout = `
layout(location=0) out vec4 o0;layout(location=1) out vec4 o1;layout(location=2) out vec2 o2;layout(location=3) out vec3 o3;
void gout(vec3 alb,float ao,vec3 n,float rough,float id,float prm,vec2 vel,vec3 emi){o0=vec4(sqrt(max(alb,0.)),ao);o1=vec4(octE(n),rough,id+clamp(prm,0.,.98));o2=vel;o3=emi;}
`;
G.vel = `
in vec4 vCur,vPrv;
vec2 velocity(){return (vCur.xy/vCur.w-vPrv.xy/vPrv.w)*.5;}
`;
G.velV = `
out vec4 vCur,vPrv;
void emitPos(vec3 rel,vec3 prevRel){gl_Position=uVP*vec4(rel,1.);vCur=uVPn*vec4(rel,1.);vPrv=uPVPn*vec4(prevRel,1.);}
`;
