'use strict';
// ================================================================= sky, storm ray-march, environment probes
G.skyfull = `
// clear-air sky seen beyond / beneath the storm: scattering LUT + sunset cirrus + distant towers
vec3 skyFull(vec3 d,bool disc){
 vec3 c=skyBase(d);float mu=dot(d,uSunD.xyz);
 float el=d.y;vec3 warm=uSunC.rgb;
 if(el>.004){
  // high cirrus streaks catching the light from below
  vec2 u=d.xz/(el+.10);u=u*.9;vec2 st=vec2(dot(u,vec2(.83,.55)),dot(u,vec2(-.55,.83)));
  float n=textureLod(uShape,vec3(st*vec2(.055,.21)+.2,.4),0.).a*.6+textureLod(uShape,vec3(st*vec2(.16,.52),.8),0.).a*.4;
  float ci=smoothstep(.50,.80,n)*smoothstep(.0,.10,el)*.85;
  vec3 cc=skyBase(normalize(vec3(uSunD.x,.05,uSunD.z)))*(.32+.5*pow(sat(mu),3.))+warm*.045*(.3+sat(mu));
  c=mix(c,cc,ci*.8);
  // far cumulus line
  float az=atan(d.z,d.x);vec3 q=vec3(cos(az),sin(az),0.)*1.6;
  float b=textureLod(uShape,vec3(q.xy*.9,.13),0.).a;float hgt=.012+.105*smoothstep(.38,.72,b);
  float n2=textureLod(uShape,vec3(q.xy*2.7,el*5.5),0.).r*.65+textureLod(uShape,vec3(q.xy*7.9,el*15.),0.).g*.35;
  float cu=smoothstep(-.02,.028,(hgt-el)+(n2-.55)*.055);
  float n3=textureLod(uShape,vec3((q.xy+uSunD.xz*.012)*2.7,(el+.006)*5.5),0.).r*.65+textureLod(uShape,vec3((q.xy+uSunD.xz*.008)*7.9,(el+.003)*15.),0.).g*.35;
  float lit=sat(.5+(n2-n3)*4.)*(.35+.65*smoothstep(-.4,.7,mu));
  vec3 hz=skyBase(normalize(vec3(d.x,.02,d.z)));
  vec3 cuC=mix(hz*.42,hz*.55+warm*.115,lit);cuC=mix(cuC,hz,.42);
  c=mix(c,cuC,cu*.92);
 }
 if(disc){float s=smoothstep(.99990,.99996,mu);c+=warm*s*900.*uSunD.w;c+=warm*uSunD.w*(pow(sat(mu),900.)*2.2+pow(sat(mu),90.)*.10);}
 return c;}
`;

// ---- the storm marcher, shared by the screen pass and the reflection probe
G.march = `
#define LITE 1
uniform samplerCube uIrr;
vec3 irr(vec3 n){return textureLod(uIrr,n,0.).rgb;}
float stormSun(vec3 p){ // sunlight that slips under the storm's edge
 float e=-deckEdge(p.xz);float tn=uSunD.y/length(uSunD.xz);float gap=(uDeck.x-(p.y+uCam.y))-max(e,0.)*tn;
 return mix(.0,1.,smoothstep(-190.,260.,gap));}
#ifndef LSTEPS
#define LSTEPS 5
#endif
float torShadow(int i,vec3 p,vec3 l){float od=0.,s=7.,t=3.;vec3 n;float o,di,so;for(int k=0;k<LSTEPS;k++){t+=s;od+=torDens(i,p+l*(t-s*.4),false,n,o,di,so)*s;s*=1.9;}return od;}
float gT0=0.; // air closer than this is indoors
vec4 march(vec3 rd,float tmax,float jit,const int N,bool fine,out float zm){
 vec3 L=uSunD.xyz;float mu=dot(rd,L);vec3 S=vec3(0);float T=1.,t=max(2.+jit*10.,gT0);float zw=0.,zs=0.;
 vec3 Lg=normalize(vec3(L.x,-.10,L.z)); // horizon glow that rakes the underside of the deck
 vec3 glw=uSunC.rgb*.55;vec3 sunE=uSunC.rgb;
 vec3 up=irr(vec3(0,-1,0));
 // rain is lit the same way all along a ray apart from the storm's own shadow
 vec3 rA=(irr(vec3(0,1,0))+irr(vec3(-rd.x,0.,-rd.z))+irr(vec3(rd.x,0.,rd.z)))*.24*vec3(.29,.41,.55),rB;
 {float ang=acos(clamp(dot(rd,-L),-1.,1.))*57.2958;vec3 bow=vec3(0);float x=(ang-40.7)/1.55; // rainbow around the antisolar point
  if(x>-.4&&x<1.5){bow=vec3(smoothstep(.35,.95,x)*smoothstep(1.35,1.,x),smoothstep(.12,.52,x)*smoothstep(1.,.62,x),smoothstep(-.3,.12,x)*smoothstep(.62,.3,x));}
  float in_=(smoothstep(40.8,38.6,ang)*.35+.65*smoothstep(41.,24.,ang))*.05*(.22+.78*uCamW.y);rB=sunE*(hg(mu,.45)*.30*vec3(.70,.86,1.12)+(bow*.034*uCamW.y+in_*.5*vec3(.8,.95,1.15))*uSunD.w);}
 vec3 dkA=mix(up*.55,irr(normalize(vec3(L.x,-.35,L.z)))*.60,.45);
 float lOd=0.,lDk=0.;int lT=-9,lD=-9; // light found by an earlier sample, reused where the air is thin
 bool two=uTorC[1].y>.01&&uTorD[1].w>.01,one=uTorC[0].y>.01&&uTorD[0].w>.01;
 for(int i=0;i<N;i++){
  if(t>tmax||T<.02||t>16000.)break;
  vec3 p=rd*t;float y=p.y+uCam.y;
  float sd=1e5;int who=-1;
  if(one){float h=p.y-uTorA[0].y;float r=length(p.xz-torAxis(0,h));float a=r-(torR(0,h)*1.36+16.),b=(h<uTorD[0].y*1.6)?r-uTorD[0].x*1.1:1e5;b=max(b,h-uTorD[0].y*1.6);a=min(a,max(b,-1.));sd=a;who=0;}
  if(two){float h=p.y-uTorA[1].y;float r=length(p.xz-torAxis(1,h));float a=r-(torR(1,h)*1.36+16.),b=(h<uTorD[1].y*1.6)?r-uTorD[1].x*1.1:1e5;b=max(b,h-uTorD[1].y*1.6);a=min(a,max(b,-1.));if(a<sd){sd=a;who=1;}}
  vec2 q=p.xz-uMeso.xy;float rm=length(q);
  float low=uDeck.x-215.-uMeso.w*(1.34*smoothstep(uMeso.z*2.3+260.,uMeso.z*1.5,rm)+.34*exp(-sq(max(rm-300.,0.)/(uMeso.z*2.6))));
  float g=low-y; // clearance below the cloud base
  float dmT=3.2+t*.0062,dmD=9.+t*.011;
  float dt=320.+t*.05,ds=0.,dd=0.,oc,di,w,oD,so;vec3 n;
  if(rd.y<=0.&&p.y<uTorA[0].y-60.)break;
  if(who>=0&&y<uDeck.x+260.){if(sd<dmT){ds=torDens(who,p,fine,n,oc,di,so);
#if LITE
   float st=dmT*mix(2.3,1.,smoothstep(.004,.05,ds*dmT));
#else
   float st=dmT;
#endif
   dt=min(dt,ds>1e-5?st:max(dmT,so*.6));}else dt=min(dt,max(sd*.82,dmT));}
  if(g<0.){dd=deckDens(p,fine,w,oD,so);dt=min(dt,dd>1e-5?dmD:max(dmD,min(so/max(rd.y,.05)*.62,420.)));}else if(rd.y>1e-3)dt=min(dt,g/rd.y*.92+dmD*.6);else if(who<0)dt=min(dt,400.);
  dt=min(dt,tmax-t+.5);
  float sig=0.;vec3 src=vec3(0);
  // --- rain and haze curtains
  float rn=rainDens(p+rd*dt*.5);
  if(rn>1e-6){sig+=rn;src+=rn*(rA+rB*stormSun(p));}
  // --- funnel
  if(ds>1e-5){{
#if LITE
    if(i-lT>2||ds*dt*T>.035){lOd=torShadow(who,p,L);lT=i;}float od=lOd;
#else
    float od=torShadow(who,p,L);
#endif
    float sv=stormSun(p);
    vec3 alb=mix(vec3(.90,.925,.96),vec3(.46,.372,.283),di);
    vec3 nn=normalize(vec3(n.x,-.12,n.z));
    float hh=sat((p.y-uTorA[who].y)/uTorB[who].y);
    vec3 am=irr(nn)*mix(.85,.50,hh)*vec3(.86,.96,1.08)+up*.14;am*=mix(.16,1.,oc);
    vec3 sl=sunE*sv*msPhase(od,mu)*mix(.55,1.,oc)*1.9;
    vec3 e=vec3(0);
#ifndef NOFLASH
    for(int k=0;k<3;k++){vec3 f=uFlash[k].xyz-p;float d2=dot(f,f);e+=uFlashC.rgb*uFlash[k].w*(.10+.9*sat(dot(n,normalize(f))*.6+.4))/(1.+d2/2.2e5)*.45;}
#endif
    src+=ds*alb*(am+sl+e*mix(.4,1.,oc));sig+=ds;}
  }
  // --- cloud deck
  if(dd>1e-5){{ds=dd;oc=oD;float od=lDk;
#if LITE
    if(i-lD>2||dd*dt*T>.05)
#endif
    {od=0.;float s=45.,x=20.;for(int k=0;k<3;k++){float w2,o2,s2;od+=deckDens(p+Lg*x,false,w2,o2,s2)*s;x+=s;s*=2.;}lDk=od;lD=i;}
    float ed=smoothstep(-900.,300.,deckEdge(p.xz));
    vec3 hz=normalize(vec3(rd.x,.0,rd.z));
    vec3 am=dkA;
    float depth=sat((y-low)/260.);
    am*=mix(1.,.30,depth)*mix(.30,1.,oc)*vec3(.40,.58,.76);
    vec3 sl=glw*exp(-od*1.0)*(.030+.055*w+.12*ed)*mix(.5,1.,oc);
    sl+=sunE*stormSun(p)*msPhase(od*1.2,mu)*(.10+.5*w);if(uDeck.y<0.)sl+=sunE*smoothstep(-500.,300.,deckEdge(p.xz))*msPhase(od*.35,mu)*1.5; // a departing storm shows its sunlit face
    vec3 e=vec3(0);
#ifndef NOFLASH
    for(int k=0;k<3;k++){vec3 f=uFlash[k].xyz-p;float d2=dot(f,f);e+=uFlashC.rgb*uFlash[k].w*(exp(-sqrt(d2)/420.)*1.5+.05/(1.+d2/8e5));}
#endif
    src+=ds*(am*.92+sl+e*mix(.5,1.,oc));sig+=ds;}
  }
  if(sig>1e-7){float tr=exp(-sig*dt);vec3 si=src/sig*(1.-tr);S+=T*si;float wt=T*(1.-tr);zs+=wt*t;zw+=wt;T*=tr;}
  t+=dt;
 }
 zm=zw>1e-4?zs/zw:min(tmax,9000.);if(T<.02)T=0.;
 return vec4(S,T);}
`;

// for things drawn over the finished scene: what the storm in front of them adds (rgb) and lets through (a)
G.front = `
uniform sampler2D uVolC,uVolZ;
vec4 front(float dd){vec2 uv=gl_FragCoord.xy*uRes.zw;vec4 v=textureLod(uVolC,uv,0.);return mix(vec4(0,0,0,1),v,smoothstep(.5,1.3,dd/max(textureLod(uVolZ,uv,0.).r,1.)));}
`;
G.fog = `
uniform samplerCube uEnv;
vec3 fogCol(vec3 d){vec3 e=normalize(vec3(d.x,max(d.y,.0)*.5+.035,d.z));return textureLod(uEnv,e,3.2).rgb;}
float fogT(float dist,vec3 d){float hm=d.y>0.?(1.-exp(-d.y*dist/420.))/(d.y*dist/420.+1e-4):1.;return exp(-dist*uWea.w*clamp(hm,.0,1.));}
`;

const FS_SKYLUT = G.frame + G.util + G.atmo + `
in vec2 vUV;out vec4 o;
void main(){float az=vUV.x*vUV.x*PI;float e=(vUV.y-.5)*2.;float el=sign(e)*e*e*.5*PI;vec2 s=normalize(uSunD.xz);vec2 h=rot2(az)*s;vec3 d=vec3(h.x*cos(el),sin(el),h.y*cos(el));
 vec3 c=atmosphere(d,uSunD.xyz)*22.;o=vec4(c,1.);}`;

const CUBE_DIR = `vec3 cubeDir(int f,vec2 uv){vec2 p=uv*2.-1.;return normalize(f==0?vec3(1,-p.y,-p.x):f==1?vec3(-1,-p.y,p.x):f==2?vec3(p.x,1,p.y):f==3?vec3(p.x,-1,-p.y):f==4?vec3(p.x,-p.y,1):vec3(-p.x,-p.y,-1));}`;
const FS_ENV = G.frame + G.util + G.skymap + G.storm + G.phase + '#define LSTEPS 3\n#define NOFLASH\n' + G.march + G.skyfull + CUBE_DIR + `
in vec2 vUV;out vec4 o;uniform int uFace;uniform float uGndK;
void main(){vec3 d=cubeDir(uFace,vUV);vec3 u=normalize(vec3(d.x,max(d.y,.0),d.z));float zm;
 vec4 v=march(u,1e6,.5,46,false,zm);vec3 c=skyFull(u,false)*v.a+v.rgb;
 float fT=exp(-zm*uWea.w*.6);vec3 hz=skyBase(normalize(vec3(d.x,.03,d.z)));c=mix(c,c*fT+hz*.35*(1.-fT)*(1.-v.a),.5);
 if(d.y<.02){vec3 g=vec3(.105,.095,.058)*uGndK;vec3 glw=g*(irr(vec3(0,1,0))+uSunC.rgb*(.10+max(uSunD.y,0.))*.32*uSunD.w);float k=smoothstep(.02,-.10,d.y);c=mix(c,glw,k*.96);}
 o=vec4(min(c,vec3(60.)),1.);}`;
const FS_PREF = G.util + CUBE_DIR + `
in vec2 vUV;out vec4 o;uniform samplerCube uSrc;uniform int uFace;uniform float uRough,uIrrM;
const float PI=3.14159265;
float rad(uint b){b=(b<<16u)|(b>>16u);b=((b&0x55555555u)<<1u)|((b&0xAAAAAAAAu)>>1u);b=((b&0x33333333u)<<2u)|((b&0xCCCCCCCCu)>>2u);b=((b&0x0F0F0F0Fu)<<4u)|((b&0xF0F0F0F0u)>>4u);b=((b&0x00FF00FFu)<<8u)|((b&0xFF00FF00u)>>8u);return float(b)*2.3283064365386963e-10;}
void main(){vec3 n=cubeDir(uFace,vUV);vec3 up=abs(n.y)<.9?vec3(0,1,0):vec3(1,0,0),tx=normalize(cross(up,n)),ty=cross(n,tx);vec3 s=vec3(0);float w=0.;const int N=64;
 for(int i=0;i<N;i++){vec2 x=vec2((float(i)+.5)/float(N),rad(uint(i)));float ph=x.y*2.*PI;
  if(uIrrM>.5){float r=sqrt(x.x);vec3 l=tx*cos(ph)*r+ty*sin(ph)*r+n*sqrt(1.-x.x);s+=min(textureLod(uSrc,l,3.5).rgb,vec3(30.));w+=1.;}
  else{float a=uRough*uRough;float ct=sqrt((1.-x.x)/(1.+(a*a-1.)*x.x)),st=sqrt(1.-ct*ct);vec3 h=tx*cos(ph)*st+ty*sin(ph)*st+n*ct;vec3 l=2.*dot(n,h)*h-n;float nl=dot(n,l);if(nl>0.){s+=min(textureLod(uSrc,l,1.+uRough*3.2).rgb,vec3(40.))*nl;w+=nl;}}}
 o=vec4(s/max(w,1e-4),1.);}`;

const FS_VOL = G.frame + G.util + G.view + G.storm + G.phase + G.march + `
in vec2 vUV;layout(location=0) out vec4 oC;layout(location=1) out vec2 oZ;uniform sampler2D uDepth,uBlue;uniform vec2 uVRes;uniform vec4 uIn;
void main(){vec3 r=rayDir(vUV);float len=length(r);vec3 rd=r/len;ivec2 px=ivec2(gl_FragCoord.xy);
 vec2 vs=uRes.xy/ceil(gl_FragCoord.xy/vUV-.5);ivec2 q0=ivec2((gl_FragCoord.xy-.5)*vs),q1=min(ivec2((gl_FragCoord.xy+.5)*vs)-1,ivec2(uRes.xy)-1);float d=max(max(texelFetch(uDepth,q0,0).r,texelFetch(uDepth,q1,0).r),max(texelFetch(uDepth,ivec2(q0.x,q1.y),0).r,texelFetch(uDepth,ivec2(q1.x,q0.y),0).r));float z=linZ(d);float tm=d>=1.?1e6:z*len;
 float b=texelFetch(uBlue,px&63,0).r;float j=fract(b+uCamW.w*.61803399);
 if(uIn.w>1.5)gT0=uIn.x;else if(uIn.w>.5){float k=-dot(rd.xz,uIn.yz);gT0=k>1e-3?uIn.x/k:1e6;}
 float zm;vec4 v=march(rd,tm,j,112,true,zm);oC=v;oZ=vec2(zm,d>=1.?uProj.y:z);}`;
// temporal accumulation at volume resolution
const FS_VOLT = G.frame + G.util + G.view + G.storm + `uniform vec4 uTorV[2];
in vec2 vUV;layout(location=0) out vec4 oC;layout(location=1) out vec2 oZ;uniform sampler2D uCur,uCurZ,uHist,uHistZ;uniform float uReset;
void main(){ivec2 p=ivec2(gl_FragCoord.xy);vec4 c=texelFetch(uCur,p,0);vec2 z=texelFetch(uCurZ,p,0).rg;ivec2 mx=textureSize(uCur,0)-1;
 vec4 m1=c,m2=c*c;float n=1.;for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){if(x==0&&y==0)continue;ivec2 pq=clamp(p+ivec2(x,y),ivec2(0),mx);float zq=texelFetch(uCurZ,pq,0).g;if(abs(zq-z.g)>.12*min(zq,z.g))continue;vec4 q=texelFetch(uCur,pq,0);m1+=q;m2+=q*q;n+=1.;}m1/=n;m2=sqrt(max(m2/n-m1*m1,0.));
 vec3 r=normalize(rayDir(vUV));vec3 rel=r*z.x;for(int i=0;i<2;i++){if(uTorC[i].y<.01||uTorD[i].w<.01)continue;float h=rel.y-uTorA[i].y;if(h>uTorB[i].y*1.02)continue;vec2 ax=torAxis(i,h),q=rel.xz-ax;float rr=length(q),R=torR(i,h);float lim=max(R*1.5+30.,h<uTorD[i].y*1.4?uTorD[i].x:0.);if(rr<lim){float w=uTorV[i].x*mix(1.,.55,smoothstep(R,lim,rr));rel.xz=ax+rot2(w)*q-uTorV[i].yz;rel.y-=uTorV[i].w;break;}}vec4 pc=uPVPn*vec4(rel+uDCam.xyz,1.);vec2 pu=pc.xy/pc.w*.5+.5;
 float a=.09;if(pc.w<=0.||pu.x<0.||pu.y<0.||pu.x>1.||pu.y>1.||uReset>.5)a=1.;
 vec2 hs=vec2(mx+1),fp=pu*hs-.5;ivec2 hi=ivec2(floor(fp));vec2 ff=fp-vec2(hi);vec4 h=vec4(0);vec2 hz=vec2(0);float hw=0.;for(int k=0;k<4;k++){ivec2 q=clamp(hi+ivec2(k&1,k>>1),ivec2(0),mx);vec2 zz=texelFetch(uHistZ,q,0).rg;float b=((k&1)==1?ff.x:1.-ff.x)*((k>>1)==1?ff.y:1.-ff.y);if(abs(zz.g-z.g)>.12*min(zz.g,z.g))continue;h+=texelFetch(uHist,q,0)*b;hz+=zz*b;hw+=b;}
 // newly uncovered: no usable past, so lean on the neighbours instead of dragging the old silhouette along
 if(hw<.08||a>.9){oC=uReset>.5?c:mix(c,m1,.7);oZ=z;return;}h/=hw;hz/=hw;a=mix(.34,a,smoothstep(.08,.7,hw));
 h=clamp(h,m1-m2*1.6-.002,m1+m2*1.6+.002);oC=mix(h,c,a);oZ=vec2(mix(hz.r,z.r,max(a,.2)),z.g);}`;
