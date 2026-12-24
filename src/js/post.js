'use strict';
// ================================================================= deferred lighting and screen-space passes
const FS_LINZ = G.frame + G.view + `in vec2 vUV;out float o;uniform sampler2D uDepth;void main(){float d=texelFetch(uDepth,ivec2(gl_FragCoord.xy),0).r;o=d>=1.?uProj.y:linZ(d);}`;

// horizon-search ambient occlusion, half resolution
const FS_AO = G.frame + G.util + G.view + `
in vec2 vUV;out vec2 o;uniform sampler2D uZ,uG1,uBlue;
vec3 vp(vec2 uv,float z){return vec3((uv*2.-1.-uJit.xy)*uProj.zw,-1.)*z;}
void main(){ivec2 px=ivec2(vUV*uRes.xy);float z=texelFetch(uZ,px,0).r;if(z>900.){o=vec2(1.,z);return;}
 vec3 P=vp(vUV,z),Vw=normalize(-P);vec3 n=mat3(uView)*octD(texelFetch(uG1,px,0).xy);
 vec2 bl=texelFetch(uBlue,ivec2(gl_FragCoord.xy)&63,0).rg;float ph=fract(bl.r+uCamW.w*.618)*PI;float js=fract(bl.g+uCamW.w*.754);
 float rad=clamp(1.7+z*.018,1.7,6.);float pr=clamp(rad/(z*uProj.w)*.5,.004,.16);float occ=0.;
 for(int d=0;d<3;d++){float a=ph+float(d)*PI/3.;vec2 dir=vec2(cos(a),sin(a))*vec2(uProj.w/uProj.z,1.);
  vec3 sdir=vec3(cos(a),sin(a),0.);vec3 ortho=sdir-dot(sdir,Vw)*Vw;vec3 ax=normalize(cross(ortho,Vw));vec3 pn=n-ax*dot(n,ax);float pl=length(pn)+1e-5;float cn=clamp(dot(pn,Vw)/pl,-1.,1.);float gm=sign(dot(ortho,pn))*acos(cn);
  float h0=-1.,h1=-1.;
  for(int s=0;s<5;s++){float t=(float(s)+js+.15)/5.;t*=t;vec2 o2=dir*t*pr;
   vec2 u=vUV+o2;float zz=textureLod(uZ,u,0.).r;vec3 q=vp(u,zz)-P;float l=length(q);h0=max(h0,mix(-1.,dot(q,Vw)/l,sat(1.8-l/rad*1.8)));
   u=vUV-o2;zz=textureLod(uZ,u,0.).r;q=vp(u,zz)-P;l=length(q);h1=max(h1,mix(-1.,dot(q,Vw)/l,sat(1.8-l/rad*1.8)));}
  float a1=-acos(clamp(h1,-1.,1.)),a0=acos(clamp(h0,-1.,1.));a1=gm+clamp(a1-gm,-PI*.5,PI*.5);a0=gm+clamp(a0-gm,-PI*.5,PI*.5);
  occ+=pl*.25*((cn+2.*a0*sin(gm)-cos(2.*a0-gm))+(cn+2.*a1*sin(gm)-cos(2.*a1-gm)));}
 o=vec2(sat(occ/3.),z);}`;
const FS_AOB = `in vec2 vUV;out vec2 o;uniform sampler2D uSrc;uniform vec2 uDir;void main(){ivec2 p=ivec2(gl_FragCoord.xy),mx=textureSize(uSrc,0)-1;vec2 c=texelFetch(uSrc,p,0).rg;float s=c.r,w=1.;for(int i=-3;i<=3;i++){if(i==0)continue;vec2 q=texelFetch(uSrc,clamp(p+ivec2(uDir)*i,ivec2(0),mx),0).rg;float k=exp(-abs(q.g-c.g)*18./(c.g+.2))*(1.-abs(float(i))/4.5);s+=q.r*k;w+=k;}o=vec2(s/w,c.g);}`;

// screen-space reflections from last frame's resolved colour (sees the sky and the storm too)
const FS_SSR = G.frame + G.util + G.view + `
in vec2 vUV;out vec4 o;uniform sampler2D uZ,uG1,uHist,uBlue;
void main(){ivec2 px=ivec2(vUV*uRes.xy);float z=texelFetch(uZ,px,0).r;vec4 g=texelFetch(uG1,px,0);o=vec4(0);float ro=g.z;if(z>260.||ro>.46)return;
 vec3 r=rayDir(vUV);vec3 P=r*z;vec3 V=normalize(-P),n=octD(g.xy);
 vec2 b=texelFetch(uBlue,ivec2(gl_FragCoord.xy)&63,0).rg;b=fract(b+uCamW.w*vec2(.618034,.754878));
 float a=ro*ro;float ct=sqrt((1.-b.x*.82)/(1.+(a*a-1.)*b.x*.82)),st=sqrt(1.-ct*ct);vec3 up=abs(n.y)<.95?vec3(0,1,0):vec3(1,0,0),tx=normalize(cross(up,n)),ty=cross(n,tx);
 vec3 h=normalize(tx*cos(b.y*TAU)*st+ty*sin(b.y*TAU)*st+n*ct);vec3 R=reflect(-V,h);if(dot(R,n)<=0.02)R=reflect(-V,n);
 vec3 Rv=mat3(uView)*R,Pv=mat3(uView)*P;Pv+=mat3(uView)*n*(.01+z*.0015);
 float L=min(90.,z*2.5+12.);if(Rv.z>0.)L=min(L,(-Pv.z-uProj.x)/Rv.z*.95);
 vec3 E=Pv+Rv*L;vec2 s0=(Pv.xy/-Pv.z)/uProj.zw*.5+.5+uJit.xy*.5,s1=(E.xy/-E.z)/uProj.zw*.5+.5+uJit.xy*.5;float iz0=1./-Pv.z,iz1=1./-E.z;
 const int N=30;float t=0.,pt=0.,hit=-1.;float jj=fract(b.x*7.13+b.y);
 for(int i=0;i<N;i++){float f=(float(i)+jj)/float(N);t=f*f*.75+f*.25;vec2 u=mix(s0,s1,t);if(u.x<0.||u.y<0.||u.x>1.||u.y>1.)break;float rz=1./mix(iz0,iz1,t);float sz=textureLod(uZ,u,0.).r;float th=.18+rz*.035+abs(rz-1./mix(iz0,iz1,pt))*1.1;
  if(rz>sz+.012*sz*.2&&rz<sz+th){hit=t;break;}pt=t;}
 vec3 c;float cf=0.;vec2 hu;
 if(hit>=0.){float lo=pt,hi=hit;for(int k=0;k<5;k++){float m=(lo+hi)*.5;vec2 u=mix(s0,s1,m);float rz=1./mix(iz0,iz1,m);float sz=textureLod(uZ,u,0.).r;if(rz>sz)hi=m;else lo=m;}
  hu=mix(s0,s1,hi);float hz=1./mix(iz0,iz1,hi);vec3 rel=rayDir(hu)*hz;vec4 pc=uPVPn*vec4(rel+uDCam.xyz,1.);hu=pc.xy/pc.w*.5+.5;cf=1.;}
 else{vec4 pc=uPVPn*vec4(R*9000.,1.);if(pc.w>0.){vec2 u=pc.xy/pc.w*.5+.5;float sz=textureLod(uZ,clamp(u,0.,1.),0.).r;if(sz>700.&&R.y>.0){hu=u;cf=1.;}}}
 if(cf>0.){vec2 e=smoothstep(vec2(0.),vec2(.07),hu)*smoothstep(vec2(1.),vec2(.93),hu);cf*=e.x*e.y;c=min(textureLod(uHist,clamp(hu,0.,1.),0.).rgb,vec3(24.));o=vec4(c*cf,cf);}
}`;
const FS_SSRB = G.util + `in vec2 vUV;out vec4 o;uniform sampler2D uSrc,uG1,uZ;uniform vec2 uFull;void main(){ivec2 p=ivec2(gl_FragCoord.xy),mx=textureSize(uSrc,0)-1;ivec2 fp=ivec2(vUV*uFull);float ro=texelFetch(uG1,fp,0).z;float z0=texelFetch(uZ,fp,0).r;vec4 s=vec4(0);float w=0.;float R=1.+smoothstep(.02,.3,ro)*2.2;
 for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++){vec2 q=vec2(x,y)*R*.5;ivec2 t=clamp(p+ivec2(q),ivec2(0),mx);float zz=texelFetch(uZ,ivec2((vec2(t)+.5)/vec2(mx+1)*uFull),0).r;vec4 c=texelFetch(uSrc,t,0);float k=exp(-dot(q,q)/(R*R*.7+.05))*exp(-abs(zz-z0)/(z0*.03+.05));k/=1.+lum(c.rgb)*.35;s+=c*k;w+=k;}o=s/max(w,1e-4);}`;

G.shadowf = `
uniform sampler2DArrayShadow uShadow;
float csm(vec3 rel,vec3 n,float z,float nz){int c=z<uSMc.x?0:z<uSMc.y?1:z<uSMc.z?2:3;if(c==3)return 1.;
 float f=c==0?1.:c==1?3.:9.;float nl=sat(dot(n,uSunD.xyz));vec4 s=uSM[c]*vec4(rel+n*(.018*f+.03*f*(1.-nl)),1.);if(abs(s.x-.5)>.499||abs(s.y-.5)>.499)return 1.;
 float r=0.;float rad=(c==0?2.6:c==1?1.9:1.3)*uSMc.w;float ph=nz*TAU;const int N=12;
 for(int i=0;i<N;i++){float q=sqrt((float(i)+.5)/float(N));float a=float(i)*2.39996+ph;r+=textureGrad(uShadow,vec4(s.xy+vec2(cos(a),sin(a))*q*rad,float(c),s.z-.00035*f),vec2(0),vec2(0));}
 r/=float(N);if(c==2)r=mix(r,1.,smoothstep(uSMc.z*.8,uSMc.z,z));return r;}
`;
// sunlight reaching the ground: drifting cloud gaps + the long shadow of the tornado itself
G.gsun = `
float groundSun(vec3 rel){vec2 w=rel.xz+uCam.xz;float n=textureLod(uShape,vec3((w-uWind.zw*.15)/2300.,.9),0.).a;float v=mix(.25,1.,smoothstep(.34,.58,n));
 vec2 s=uSunD.xz;float sl=dot(s,s);for(int i=0;i<2;i++){if(uTorC[i].y<.3)continue;vec2 d=uTorA[i].xz-rel.xz;float t=dot(d,s)/sl;if(t<=0.)continue;float h=t*uSunD.y+rel.y-uTorA[i].y;if(h>uTorB[i].y)continue;d-=s*t;d+=(torAxis(i,h)-uTorA[i].xz);float R=torR(i,h)*1.05+(h<uTorD[i].y?uTorD[i].x*.35:0.);v*=mix(1.,smoothstep(R*.55,R*1.35,length(d)),.93*uTorD[i].w);}
 return v;}
`;
G.lights = `
uniform int uNL;uniform vec4 uPL[16],uPC[16],uPD[16]; // pos+radius, colour, dir+cos(outer) (w<-1.5 = point)
vec2 beam(vec3 l,vec3 f){ // dipped headlamp pattern: sharp horizontal cut-off, wide spread, hot core
 vec3 u=vec3(0,1,0),r=normalize(cross(f,u));u=cross(r,f);float fz=dot(l,f);if(fz<=.05)return vec2(0);float x=dot(l,r)/fz,y=dot(l,u)/fz;
 float cut=smoothstep(.020,-.022,y-max(x,0.)*.045);float core=exp(-sq(x/.20)-sq((y+.028)/.045));float wide=exp(-sq(x/.62)-sq((y+.09)/.13));float hi=exp(-sq(x/.26)-sq(y/.12))*.10;return vec2(cut*(core*1.0+wide*.34)+hi,1.);}
`;

const FS_LIGHT = G.frame + G.util + G.view + G.skymap + G.storm + G.skyfull + G.brdf + G.shadowf + G.gsun + G.lights + G.fog + `
in vec2 vUV;out vec4 o;uniform sampler2D uG0,uG1,uG3,uZ,uAO,uSSR,uVolC,uVolZ,uBlue;uniform samplerCube uIrr;uniform float uHasSS,uDbg;
void main(){
 vec3 r=rayDir(vUV);float len=length(r);vec3 rd=r/len;ivec2 px=ivec2(gl_FragCoord.xy);float z=texelFetch(uZ,px,0).r;
 // depth-aware upsample of the storm volume
 ivec2 vs=textureSize(uVolC,0);vec2 vp=vUV*vec2(vs)-.5;ivec2 vi=ivec2(floor(vp));vec2 vf=vp-vec2(vi);vec4 vol=vec4(0);float vz=0.,vw=0.;
 for(int i=0;i<4;i++){ivec2 q=clamp(vi+ivec2(i&1,i>>1),ivec2(0),vs-1);vec2 zz=texelFetch(uVolZ,q,0).rg;float b=((i&1)==1?vf.x:1.-vf.x)*((i>>1)==1?vf.y:1.-vf.y);vec4 vc=texelFetch(uVolC,q,0);float w=b+.004;if(zz.g<z*.9)w*=.01;else if(zz.g>z*1.12){vc=mix(vec4(0,0,0,1),vc,smoothstep(.45,1.05,z*len/max(zz.r,1.)));w*=.25;}vol+=vc*w;vz+=zz.r*w;vw+=w;}vol/=vw;vz/=vw;
 vec3 c;float dist=z*len;
 if(z>=uProj.y*.999){c=vol.a>.002?skyFull(rd,true):vec3(0);dist=1e6;}
 else{
  vec4 a=texelFetch(uG0,px,0),g=texelFetch(uG1,px,0);vec3 alb=a.rgb*a.rgb,n=octD(g.xy);float ro=clamp(g.z,.03,1.);int id=int(g.w);float pm=fract(g.w)/.98;
  vec3 P=r*z,Vd=-rd;float nz=fract(texelFetch(uBlue,px&63,0).r+uCamW.w*.618034);
  float ssao=1.;if(uHasSS>.5){ssao=textureLod(uAO,vUV,0.).r;}float ao=a.a*ssao;
  float metal=id==0?pm:0.;vec3 f0=mix(vec3(.04),alb,metal);vec3 dif=alb*(1.-metal);
  vec3 cc=vec3(0);float ccF=0.;
  if(id==2){f0=alb*.62+.02;dif=alb*.38;ccF=.04+.96*pow(1.-sat(dot(n,Vd)),5.);}
  float sh=csm(P,n,z,nz);float gs=groundSun(P);vec3 E=uSunC.rgb*uSunD.w*sh*gs;vec3 L=uSunD.xyz;float nl=dot(n,L);
  vec3 diff=vec3(0),spec=vec3(0);
  float baseR=id==2?max(ro,.32):ro;
  if(id==1){float w=sat((nl+.35)/1.35);float tr=pow(sat(dot(rd,L)*.5+.5),3.)*.9+.25*sat(-nl);diff+=E*(w*.85+tr*pm*vec3(1.05,1.,.55))/PI;spec+=specL(nl<0.?-n:n,Vd,L,vec3(.03),max(ro,.35))*E*.7;}
  else{diff+=E*sat(nl)/PI;spec+=specL(n,Vd,L,f0,baseR)*E;if(id==2){spec*=1.-ccF;diff*=1.-ccF;cc+=specL(n,Vd,L,vec3(.04),ro)*E;}}
  // headlights of the player's truck
  if(uHLd.w>0.){vec3 rt=normalize(vec3(-uHLd.z,0.,uHLd.x));for(int i=0;i<2;i++){vec3 lp=uCarP.xyz+rt*(i==0?-.74:.74);vec3 l=lp-P;float d2=dot(l,l);vec3 ld=l/sqrt(d2);float b=beam(-ld,uHLd.xyz).x;if(b>.0005){vec3 e=vec3(1.,.95,.86)*uHLd.w*b/(1.+d2);float k=sat(dot(n,ld));if(id==1)k=k*.6+.4;diff+=e*k/PI;spec+=specL(n,Vd,ld,f0,max(baseR,.05))*e;}}}
  for(int i=0;i<uNL;i++){vec3 l=uPL[i].xyz-P;float d2=dot(l,l),R=uPL[i].w;if(d2>R*R)continue;float d=sqrt(d2);vec3 ld=l/d;float at=sq(sat(1.-sq(d2/(R*R))))/(d2+.15);if(uPD[i].w>-1.5)at*=smoothstep(uPD[i].w,mix(uPD[i].w,1.,.5),dot(-ld,uPD[i].xyz));vec3 e=uPC[i].rgb*at;float k=sat(dot(n,ld));if(id==1)k=k*.6+.4;diff+=e*k/PI;spec+=specL(n,Vd,ld,f0,max(baseR,.06))*e;}
  // lightning
  vec3 fl=vec3(0);for(int i=0;i<3;i++){if(uFlash[i].w<=0.)continue;vec3 l=uFlash[i].xyz-P;float d2=dot(l,l);vec3 ld=l/sqrt(d2);vec3 e=uFlashC.rgb*uFlash[i].w*2.6/(1.+d2/1.4e6);float k=sat(dot(n,ld));if(id==1)k=k*.6+.3;diff+=e*k/PI*mix(.5,1.,ssao);vec3 sl=specL(n,Vd,ld,f0,max(baseR,id==1?.72:.24));sl/=1.+sl*9.;spec+=sl*e*(id==1?.35:.5);}
  diff+=uFlashC.rgb*uFlashC.w*(.35+.65*sat(n.y))*ao/PI;
  // image-based ambient
  vec3 nb=n;vec3 iv=textureLod(uIrr,nb,0.).rgb;if(id==1)iv=mix(iv,textureLod(uIrr,-nb,0.).rgb,.35);
  diff+=iv*ao;vec3 R=reflect(-Vd,n);float nv=sat(dot(n,Vd));float so=sat(pow(nv+ao,exp2(-16.*ro-1.))-1.+ao);
  vec4 ss=uHasSS>.5?textureLod(uSSR,vUV,0.):vec4(0);
  vec3 en=(textureLod(uEnv,R,sqrt(baseR)*4.6*step(.02,baseR)).rgb+uFlashC.rgb*uFlashC.w*.45*smoothstep(-.02,.30,R.y))*so;if(id!=2)en=en*(1.-ss.a*smoothstep(.46,.36,ro))+ss.rgb*smoothstep(.46,.36,ro);
  vec3 si=en*envBRDF(f0,baseR,nv);
  if(id==2){vec3 ec=textureLod(uEnv,R,sqrt(ro)*4.6).rgb*mix(so,1.,.35);ec=ec*(1.-ss.a)+ss.rgb;si=si*(1.-ccF)+ec*ccF;cc+=uFlashC.rgb*uFlashC.w*ccF*sat(R.y)*.6;}
  c=dif*diff+spec+si+cc+texelFetch(uG3,px,0).rgb;
  if(uDbg>.5){if(uDbg<1.5)c=alb;else if(uDbg<2.5)c=n*.5+.5;else if(uDbg<3.5)c=vec3(ao);else if(uDbg<4.5)c=vec3(sh*gs);else if(uDbg<5.5)c=ss.rgb;else if(uDbg<6.5)c=vec3(ro);else if(uDbg<7.5)c=iv;o=vec4(c,1.);return;}
 }
 // atmosphere: the volume was marched up to the surface, haze is analytic
 if(dist<1e5){float t=fogT(dist,rd);c=mix(fogCol(rd),c,t);}
 float ft=fogT(min(vz,dist),rd);vec3 fc=fogCol(rd);vec3 vs_=vol.rgb*ft+fc*(1.-ft)*(1.-vol.a);
 c=c*vol.a+vs_;
 o=vec4(max(c,vec3(0)),1.);}`;

// temporal anti-aliasing: variance clipping in YCoCg with a Catmull-Rom history fetch
const FS_TAA = G.frame + G.util + G.view + `
in vec2 vUV;out vec4 o;uniform sampler2D uCur,uHist,uVel,uZ;uniform float uReset;
vec3 Y(vec3 c){return vec3(dot(c,vec3(.25,.5,.25)),dot(c,vec3(.5,0.,-.5)),dot(c,vec3(-.25,.5,-.25)));}vec3 R(vec3 c){float t=c.x-c.z;return vec3(t+c.y,c.x+c.z,t-c.y);}
vec3 tm(vec3 c){return c/(1.+max(c.r,max(c.g,c.b)));}vec3 itm(vec3 c){return c/max(1.-max(c.r,max(c.g,c.b)),1e-3);}
vec3 cr(vec2 uv){vec2 s=uv*uRes.xy,p=floor(s-.5)+.5,f=s-p,w0=f*(-.5+f*(1.-.5*f)),w1=1.+f*f*(-2.5+1.5*f),w2=f*(.5+f*(2.-1.5*f)),w3=f*f*(-.5+.5*f),w12=w1+w2,o12=w2/w12;vec2 p0=(p-1.)*uRes.zw,p3=(p+2.)*uRes.zw,p12=(p+o12)*uRes.zw;
 vec4 r=vec4(0);r+=vec4(textureLod(uHist,vec2(p12.x,p0.y),0.).rgb,1.)*w12.x*w0.y;r+=vec4(textureLod(uHist,vec2(p0.x,p12.y),0.).rgb,1.)*w0.x*w12.y;r+=vec4(textureLod(uHist,p12,0.).rgb,1.)*w12.x*w12.y;r+=vec4(textureLod(uHist,vec2(p3.x,p12.y),0.).rgb,1.)*w3.x*w12.y;r+=vec4(textureLod(uHist,vec2(p12.x,p3.y),0.).rgb,1.)*w12.x*w3.y;return max(r.rgb/r.a,0.);}
void main(){ivec2 p=ivec2(gl_FragCoord.xy),mx=ivec2(uRes.xy)-1;float zc=1e9;ivec2 zp=p;vec3 m1=vec3(0),m2=vec3(0),c0=vec3(0);
 for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ivec2 q=clamp(p+ivec2(x,y),ivec2(0),mx);float z=texelFetch(uZ,q,0).r;if(z<zc){zc=z;zp=q;}vec3 c=Y(tm(texelFetch(uCur,q,0).rgb));if(x==0&&y==0)c0=c;m1+=c;m2+=c*c;}
 m1/=9.;m2=sqrt(max(m2/9.-m1*m1,0.));vec2 v;
 if(zc>=uProj.y*.999){vec3 r=rayDir(vUV);vec4 a=uPVPn*vec4(r*9000.+uDCam.xyz,1.);v=vUV-(a.xy/a.w*.5+.5);v-=uJit.xy*0.;}else v=texelFetch(uVel,zp,0).rg;
 vec2 hu=vUV-v;float a=.075;if(uReset>.5||hu.x<0.||hu.y<0.||hu.x>1.||hu.y>1.)a=1.;
 vec3 h=Y(tm(cr(hu)));float gm=mix(1.35,.85,sat(length(v*uRes.xy)/24.));vec3 e=m2*gm+1e-4,d=h-m1;vec3 u=abs(d/e);float k=max(u.x,max(u.y,u.z));if(k>1.)h=m1+d/k;
 a=mix(a,.16,sat(length(v*uRes.xy)/40.));vec3 c=mix(h,c0,a);o=vec4(max(itm(R(c)),0.),1.);}`;

// McGuire-style motion blur
const FS_TMAX = G.frame + G.view + `in vec2 vUV;out vec2 o;uniform sampler2D uVel,uZ;uniform float uK;void main(){ivec2 b=ivec2(gl_FragCoord.xy)*20,mx=ivec2(uRes.xy)-1;vec2 m=vec2(0);float l=-1.;for(int y=0;y<20;y+=3)for(int x=0;x<20;x+=3){ivec2 q=min(b+ivec2(x,y),mx);vec2 v=texelFetch(uVel,q,0).rg;if(texelFetch(uZ,q,0).r>=uProj.y*.999){vec2 uv=(vec2(q)+.5)*uRes.zw;vec4 a=uPVPn*vec4(rayDir(uv)*9000.+uDCam.xyz,1.);v=uv-(a.xy/a.w*.5+.5);}float d=dot(v,v);if(d>l){l=d;m=v;}}m*=uK*uRes.xy;float n=length(m);if(n>38.)m*=38./n;o=m;}`;
const FS_NMAX = `in vec2 vUV;out vec2 o;uniform sampler2D uT;void main(){ivec2 p=ivec2(gl_FragCoord.xy),mx=textureSize(uT,0)-1;vec2 m=vec2(0);float l=-1.;for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 v=texelFetch(uT,clamp(p+ivec2(x,y),ivec2(0),mx),0).rg;float d=dot(v,v);if(d>l){l=d;m=v;}}o=m;}`;
const FS_MB = G.frame + G.util + G.view + `in vec2 vUV;out vec4 o;uniform sampler2D uCol,uVel,uZ,uN,uBlue;uniform float uK;
vec2 vel(ivec2 q){vec2 v;if(texelFetch(uZ,q,0).r>=uProj.y*.999){vec2 uv=(vec2(q)+.5)*uRes.zw;vec4 a=uPVPn*vec4(rayDir(uv)*9000.+uDCam.xyz,1.);v=uv-(a.xy/a.w*.5+.5);}else v=texelFetch(uVel,q,0).rg;v*=uK*uRes.xy;float n=length(v);return n>38.?v*38./n:v;}
float cone(float d,float v){return sat(1.-d/max(v,1e-3));}float cyl(float d,float v){return 1.-smoothstep(.95*v,1.05*v+.01,d);}
void main(){ivec2 p=ivec2(gl_FragCoord.xy),mx=ivec2(uRes.xy)-1;vec4 c0=texelFetch(uCol,p,0);vec2 bl=texelFetch(uBlue,p&63,0).rg;ivec2 tm=textureSize(uN,0)-1;vec2 jt=(bl-.5)*.7;vec2 vn=texelFetch(uN,clamp(ivec2(vec2(p)/20.+jt),ivec2(0),tm),0).rg;float ln=length(vn);if(ln<.6){o=c0;return;}
 vec2 vc=vel(p);float lc=max(length(vc),.5);float z=texelFetch(uZ,p,0).r;float w=1./lc;vec3 s=c0.rgb*w;int N=ln>14.?19:11;
 for(int i=0;i<N;i++){float t=mix(-1.,1.,(float(i)+.5+(bl.r-.5)*.8)/float(N));vec2 dv=(i&1)==1&&lc>1.5?vc:vn;ivec2 q=clamp(p+ivec2(round(dv*t)),ivec2(0),mx);float d=length(dv*t);float zq=texelFetch(uZ,q,0).r;float vq=max(length(vel(q)),.5);float f=sat(1.+(z-zq)/(.04*min(z,zq)+.05)),b=sat(1.+(zq-z)/(.04*min(z,zq)+.05));
  float k=f*cone(d,vq)+b*cone(d,lc)+cyl(d,vq)*cyl(d,lc)*2.;s+=texelFetch(uCol,q,0).rgb*k;w+=k;}
 o=vec4(s/w,1.);}`;

const FS_DOWN = `in vec2 vUV;out vec4 o;uniform sampler2D uSrc;uniform vec2 uPx;uniform float uFirst;float L(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}vec3 k(vec2 a){return min(textureLod(uSrc,vUV+a*uPx,0.).rgb,vec3(400.));}
void main(){vec3 a=k(vec2(-2,-2)),b=k(vec2(0,-2)),c=k(vec2(2,-2)),d=k(vec2(-2,0)),e=k(vec2(0)),f=k(vec2(2,0)),g=k(vec2(-2,2)),h=k(vec2(0,2)),i=k(vec2(2,2)),j=k(vec2(-1,-1)),l=k(vec2(1,-1)),m=k(vec2(-1,1)),n=k(vec2(1,1));
 if(uFirst>.5){vec3 g0=(j+l+m+n)*.25,g1=(a+b+d+e)*.25,g2=(b+c+e+f)*.25,g3=(d+e+g+h)*.25,g4=(e+f+h+i)*.25;float w0=.5/(1.+L(g0)*.4),w1=.125/(1.+L(g1)*.4),w2=.125/(1.+L(g2)*.4),w3=.125/(1.+L(g3)*.4),w4=.125/(1.+L(g4)*.4);o=vec4((g0*w0+g1*w1+g2*w2+g3*w3+g4*w4)/(w0+w1+w2+w3+w4),1.);}
 else o=vec4(e*.125+(a+c+g+i)*.03125+(b+d+f+h)*.0625+(j+l+m+n)*.125,1.);}`;
const FS_UP = `in vec2 vUV;out vec4 o;uniform sampler2D uSrc;uniform vec2 uPx;uniform float uW;void main(){vec3 s=textureLod(uSrc,vUV,0.).rgb*4.;s+=(textureLod(uSrc,vUV+uPx*vec2(1,0),0.).rgb+textureLod(uSrc,vUV-uPx*vec2(1,0),0.).rgb+textureLod(uSrc,vUV+uPx*vec2(0,1),0.).rgb+textureLod(uSrc,vUV-uPx*vec2(0,1),0.).rgb)*2.;s+=textureLod(uSrc,vUV+uPx,0.).rgb+textureLod(uSrc,vUV-uPx,0.).rgb+textureLod(uSrc,vUV+uPx*vec2(1,-1),0.).rgb+textureLod(uSrc,vUV+uPx*vec2(-1,1),0.).rgb;o=vec4(s/16.*uW,1.);}`;
const FS_EXPO = `in vec2 vUV;out vec4 o;uniform sampler2D uSrc,uPrev;uniform float uDt,uReset,uKey;void main(){float s=0.,w=0.;for(int y=0;y<12;y++)for(int x=0;x<16;x++){vec2 u=(vec2(x,y)+.5)/vec2(16.,12.);float k=exp(-dot(u-vec2(.5,.45),u-vec2(.5,.45))*3.5);vec3 c=textureLod(uSrc,u,0.).rgb;s+=log(max(dot(c,vec3(.2126,.7152,.0722)),1e-4))*k;w+=k;}float t=clamp(uKey/pow(exp(s/w),.78),.12,6.);float p=texelFetch(uPrev,ivec2(0),0).r;float r=t<p?1.5:1.7;o=vec4(uReset>.5?t:mix(p,t,1.-exp(-uDt*r)),0,0,1);}`;

const FS_FINAL = G.frame + G.util + `
in vec2 vUV;out vec4 o;uniform sampler2D uCol,uBloom,uExp,uBlue,uMir;uniform vec2 uOut;uniform float uLens,uFade,uDmg,uSharp,uGrain,uMirOn,uHeat,uSat;uniform vec4 uMirR;
// ACES fitted (Hill)
vec3 aces(vec3 c){const mat3 a=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777),b=mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602);c=a*c;c=(c*(c+.0245786)-.000090537)/(c*(.983729*c+.4329510)+.238081);return clamp(b*c,0.,1.);}
vec3 toS(vec3 c){return mix(c*12.92,1.055*pow(max(c,0.),vec3(1./2.4))-.055,step(.0031308,c));}
vec3 tx(vec2 u){return textureLod(uCol,u,0.).rgb;}
vec3 bic(vec2 uv){vec2 s=uv*uRes.xy,p=floor(s-.5)+.5,f=s-p,w0=f*(-.5+f*(1.-.5*f)),w1=1.+f*f*(-2.5+1.5*f),w2=f*(.5+f*(2.-1.5*f)),w3=f*f*(-.5+.5*f),w12=w1+w2,o12=w2/w12;vec2 p0=(p-1.)*uRes.zw,p3=(p+2.)*uRes.zw,q=(p+o12)*uRes.zw;vec4 r=vec4(tx(vec2(q.x,p0.y)),1.)*w12.x*w0.y+vec4(tx(vec2(p0.x,q.y)),1.)*w0.x*w12.y+vec4(tx(q),1.)*w12.x*w12.y+vec4(tx(vec2(p3.x,q.y)),1.)*w3.x*w12.y+vec4(tx(vec2(q.x,p3.y)),1.)*w12.x*w3.y;return max(r.rgb/r.a,0.);}
vec3 tl(vec3 c){return c/(1.+lum(c));}vec3 itl(vec3 c){return c/max(1.-lum(c),.02);}
// water on the lens: refracting beads with a dark rim that creep outwards in the airstream
vec3 drops(vec2 uv,float t){vec2 as=vec2(uOut.x/uOut.y,1.);vec3 r=vec3(0);vec2 out_=(uv-vec2(.5,.42))*as;float ol=length(out_)+1e-3;out_/=ol;
 for(int k=0;k<3;k++){float sc=k==0?6.5:k==1?12.:23.;vec2 q=uv*as*sc;vec2 id=floor(q);vec2 h=hash22(id+float(k)*31.);float rt=.16+.22*h.x;float cyc=floor(t*rt+h.y);float life=fract(t*rt+h.y);float on=step(1.-uLens*(k==0?.17:k==1?.30:.42),hash12(id*1.7+cyc*7.3+float(k)*3.1));if(on<.5)continue;
  vec2 c=.5+(h-.5)*.5+out_*smoothstep(.35,1.,life)*.28;vec2 d=fract(q)-c;float al=dot(d,out_);vec2 pd=d-out_*al;float st=1.+.9*smoothstep(.3,1.,life);d=pd*1.12+out_*al/st;float wob=1.+.16*sin(atan(d.y,d.x)*3.+h.x*17.);float rad=(.085+.15*h.y*h.y)*wob*smoothstep(0.,.03,life)*smoothstep(1.,.72,life);float l=length(d)/max(rad,1e-3);if(l>1.)continue;
  float m=smoothstep(1.,.82,l);r.xy+=d/sc/as*m*-3.4*(.35+.65*l*l);r.z=max(r.z,m*(.25+.75*l*l*l));}return r;}
void main(){vec2 uv=vUV;float wet=0.;if(uLens>.01){vec3 d=drops(uv,TIME);uv+=d.xy;wet=d.z;}
 vec2 cc=uv-.5;float r2=dot(cc,cc);
 if(uHeat>0.)uv+=vec2(sin(uv.y*60.+TIME*19.),cos(uv.x*50.-TIME*16.))*.0011*uHeat;
 vec3 c=bic(uv);
 {vec2 px=uRes.zw;vec3 n=tl(tx(uv+vec2(0,px.y))),s=tl(tx(uv-vec2(0,px.y))),e=tl(tx(uv+vec2(px.x,0))),w=tl(tx(uv-vec2(px.x,0)));vec3 m=tl(c);vec3 mn=min(m,min(min(n,s),min(e,w))),mxx=max(m,max(max(n,s),max(e,w)));vec3 am=sqrt(sat(min(mn,1.-mxx)/max(mxx,1e-3)));vec3 k=-am*uSharp*.2;c=itl(clamp((m+(n+s+e+w)*k)/(1.+4.*k),0.,.985));}
 float ca=r2*.0035;c.r=mix(c.r,tx(uv+cc*ca).r,.8);c.b=mix(c.b,tx(uv-cc*ca).b,.8);
 vec3 b=textureLod(uBloom,uv,0.).rgb;c=mix(c,b,.055+wet*.05);c*=1.-wet*.34;
 float ex=texelFetch(uExp,ivec2(0),0).r;c*=ex;
 c*=1.-r2*.62;
 // grade: cool shadows, warm highlights, slight bleach
 float l=lum(c);c=mix(vec3(l),c,uSat);c*=mix(vec3(.93,1.0,1.075),vec3(1.035,1.,.955),smoothstep(.02,.9,l));
 c=aces(c*1.18);
 c=toS(c);c=mix(c,c*c*(3.-2.*c),.16);
 float glw=hash12(gl_FragCoord.xy+fract(TIME*7.)*311.)-.5;c+=glw*uGrain*(1.-.6*lum(c));
 c=mix(c,vec3(.45,.02,0.)*(.3+c.r),uDmg*smoothstep(.08,.5,r2)*.75);
 if(uMirOn>.5){vec2 q=(gl_FragCoord.xy-uMirR.xy)/uMirR.zw;vec2 a=abs(q-.5)*uMirR.zw-uMirR.zw*.5+uMirR.w*.16;float d=length(max(a,0.))-uMirR.w*.16;float px=1.5;
  float fr=smoothstep(px,-px,d-uMirR.w*.045);float in_=smoothstep(px,-px,d);if(fr>0.){vec3 m=textureLod(uMir,vec2(1.-q.x,q.y),0.).rgb;vec3 f=vec3(.018)+.05*smoothstep(-.02*uMirR.w,.045*uMirR.w,d)*sat(q.y);c=mix(c,mix(f,m,in_),fr);}}
 c*=uFade;c+=(texelFetch(uBlue,ivec2(gl_FragCoord.xy)&63,0).g-.5)/255.;
 o=vec4(c,1.);}`;
const FS_MIR = G.frame + G.util + `in vec2 vUV;out vec4 o;uniform sampler2D uCol,uExp;vec3 aces(vec3 c){const mat3 a=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777),b=mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602);c=a*c;c=(c*(c+.0245786)-.000090537)/(c*(.983729*c+.4329510)+.238081);return clamp(b*c,0.,1.);}
void main(){vec3 c=textureLod(uCol,vUV,0.).rgb*texelFetch(uExp,ivec2(0),0).r*.62;c=aces(c);c=mix(c*12.92,1.055*pow(max(c,0.),vec3(1./2.4))-.055,step(.0031308,c));o=vec4(c,1.);}`;
