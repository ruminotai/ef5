'use strict';
// ================================================================= ground: camera-centred height/type maps, clipmap mesh, road ribbon
const MAPN = 1024, MAP_T = [.5, 4, 16];
const VS_RFIELD = `layout(location=0) in vec3 aP;layout(location=1) in vec2 aU;uniform vec3 uO;out vec4 v;void main(){vec2 q=(aP.xz-uO.xy)*uO.z;v=vec4(aU,aP.y,1.);gl_Position=vec4(q*2.-1.,abs(aU.x)/200.*2.-1.,1.);}`;
const FS_RFIELD = `in vec4 v;out vec4 o;void main(){o=v;}`;
const FS_MAP = G.util + G.lattice + G.ground + `
in vec2 vUV;layout(location=0) out float oH;layout(location=1) out vec4 oT;uniform sampler2D uRF;uniform vec4 uO;uniform vec4 uFlat[8];uniform int uNF;uniform vec4 uSide[8];uniform vec4 uMnd;uniform float uMnY;uniform vec4 uPad[4]; // side roads: point xz, dir xz scaled by length | shelter bank: xz, sin, cos
void main(){ivec2 px=ivec2(gl_FragCoord.xy);vec2 w=uO.xy+(vec2(px))*uO.z;vec4 rf=texelFetch(uRF,px,0);float a=rf.w>.5?abs(rf.x):400.;
 float bh=baseH(w),bp=bumpH(w);float h=bh+bp;float yard=0.;for(int i=0;i<uNF;i++){float d=length(w-uFlat[i].xy);float k=smoothstep(uFlat[i].z,uFlat[i].z*1.7,d);h=mix(uFlat[i].w,h,k);yard=max(yard,1.-smoothstep(uFlat[i].z*.55,uFlat[i].z*1.05,d+(vnoise(w/9.)-.5)*16.));}
 if(rf.w>.5){float rp=rf.z+roadProf(a);h=a<5.7?rp-.10-.35*uO.w:mix(rp+bp*smoothstep(7.,14.,a),h,smoothstep(12.,34.,a));}
 float pad=0.;if(rf.w>.5&&a>=5.7)for(int i=0;i<4;i++){vec4 P=uPad[i];if(P.y<=P.x)continue;float k=smoothstep(P.x-6.,P.x,rf.y)*(1.-smoothstep(P.y,P.y+6.,rf.y))*smoothstep(P.z-5.,P.z,rf.x)*(1.-smoothstep(P.w,P.w+5.,rf.x));h=mix(h,rf.z-.17,k);pad=max(pad,k);}
 // ground cover: r tall-grass height, g wheat, b bare soil/gravel, a green
 vec2 f=fieldAt(w+vec2(vnoise(w/31.)-.5,vnoise(w/27.+5.)-.5)*3.);float n=vfbm(w/46.),n2=vfbm(w/11.+31.);float r=f.x;float gh,wh,ba,gr;
 if(r<.44){gh=.80+.12*n;wh=1.;ba=0.;gr=.10+.25*smoothstep(.55,.8,n);float lodge=smoothstep(.66,.78,n);gh*=1.-.45*lodge;} // ripe wheat, some of it lodged
 else if(r<.74){gh=.26+.55*n*n2*1.6;wh=0.;ba=smoothstep(.70,.82,n2)*.5;gr=.35+.55*n;}
 else if(r<.88){gh=.16+.10*n2;wh=.55;ba=.18+.3*smoothstep(.55,.75,n2);gr=.12;}
 else{gh=.05*n2;wh=0.;ba=.94;gr=.2;}
 float edge=smoothstep(7.,3.4,f.y);gh=mix(gh,.30+.35*n2,edge);wh*=1.-edge;ba=mix(ba,smoothstep(1.8,1.,abs(f.y-2.6))*.75,edge);gr=mix(gr,.45,edge);
 // right of way beside the highway: mown strip, ditch weeds, fence line
 float row=1.-smoothstep(14.2,15.4,a);float mown=1.-smoothstep(7.2,9.6,a);gh=mix(gh,mix(.42+.62*n2*n*1.7,.13+.09*n2,mown),row);wh*=1.-row;gr=mix(gr,.32+.5*n,row);ba=mix(ba,smoothstep(.74,.88,n2)*.35,row);
 float sh=1.-smoothstep(5.5,6.7,a+(n2-.5)*1.5);ba=max(ba,sh);gh*=1.-sh;
 ba=max(ba,yard*.85);gh*=1.-yard*.92;wh*=1.-yard;{float k=smoothstep(.45,.8,pad);ba=max(ba,k);gh*=1.-k;wh*=1.-k;}
 for(int i=0;i<8;i++){vec4 s=uSide[i];float L2=dot(s.zw,s.zw);if(L2==0.)continue;vec2 q=w-s.xy;float t=dot(q,s.zw)/L2;if(t<0.||t>1.)continue;float d=abs(dot(q,vec2(-s.w,s.z)))/sqrt(L2);float k=1.-smoothstep(2.6,3.9,d+(n2-.5)*1.2);float c=smoothstep(.25,.75,abs(d-1.0));ba=max(ba,k*(.55+.45*c));gh=mix(gh,.10*(1.-c),k);wh*=1.-k;}
 if(uMnd.z*uMnd.z+uMnd.w*uMnd.w>.5){vec2 q=w-uMnd.xy;float l=abs(q.x*uMnd.w-q.y*uMnd.z),al=q.x*uMnd.z+q.y*uMnd.w;if(al>1.6&&al<104.&&l<22.){if(l<5.4&&al<62.6){h=uMnY-.4;gh=0.;}else{float p=clamp(5.4-(l-6.8)*.52,0.,5.4)*(1.-smoothstep(65.,102.,al));h=max(h,uMnY-.6+p);gh=.35;ba=0.;gr=.7;wh=0.;}}}
 oH=h;oT=vec4(gh/1.25,wh,ba,gr);}`;

// height / cover lookup shared by terrain, grass, props
G.map = `
uniform sampler2DArray uHM,uGM;uniform vec4 uMO[3]; // (origin.xz relative to camera, 1/size, half texel)
vec3 muv(vec2 rel,int l){return vec3((rel-uMO[l].xy)*uMO[l].z+uMO[l].w,float(l));}
float groundY(vec2 rel){float d=max(abs(rel.x),abs(rel.y));if(d<195.)return textureLod(uHM,muv(rel,0),0.).r;float h1=textureLod(uHM,muv(rel,1),0.).r;if(d<232.)return mix(textureLod(uHM,muv(rel,0),0.).r,h1,(d-195.)/37.);if(d<1500.)return h1;float h2=textureLod(uHM,muv(rel,2),0.).r;return mix(h1,h2,sat((d-1500.)/380.));}
vec4 cover(vec2 rel){float d=max(abs(rel.x),abs(rel.y));if(d<195.)return textureLod(uGM,muv(rel,0),0.);vec4 h1=textureLod(uGM,muv(rel,1),0.);if(d<232.)return mix(textureLod(uGM,muv(rel,0),0.),h1,(d-195.)/37.);if(d<1500.)return h1;return mix(h1,textureLod(uGM,muv(rel,2),0.),sat((d-1500.)/380.));}
`;
// wind field: ambient gusts plus the vortices
G.wind = `
vec2 windAt(vec3 rel,out float gust){vec2 w=rel.xz+uCam.xz;vec2 m=uWind.xy;float sp=length(m)+1e-3;vec2 d=m/sp;float g=textureLod(uShape,vec3((w-uWind.zw)/140.,.35),0.).a*.65+textureLod(uShape,vec3((w-uWind.zw*1.35)/47.,.7),0.).a*.35;gust=g;vec2 v=m*(.35+1.35*g);
 for(int i=0;i<2;i++){float s=uTorC[i].y*uTorD[i].w;if(s<.05)continue;vec2 q=rel.xz-uTorA[i].xz;float r=length(q)+1.,R=uTorA[i].w*1.25;float vt=78.*s*(r<R?r/R:pow(R/r,.72));vec2 n=q/r;v+=vec2(n.y,-n.x)*vt-n*vt*.42;}
 return v;}
`;
G.fieldcol = `
vec3 wheatCol(float r,float green){return mix(mix(vec3(.50,.345,.135),vec3(.64,.475,.215),r),vec3(.30,.31,.10),green*.55);}
vec3 grassCol(float r,float green){return mix(mix(vec3(.40,.315,.155),vec3(.52,.435,.24),r),mix(vec3(.100,.140,.040),vec3(.215,.235,.088),r),clamp(green*1.35-.12+(r-.5)*.35,0.,1.));}
`;
const VS_TER = G.frame + G.util + `uniform sampler2D uDummy;` + G.map + G.velV + `
layout(location=0) in vec2 aP;uniform vec4 uL; // snapped centre rel xz, spacing, half count
out vec3 vR;void main(){vec2 p=uL.xy+aP*uL.z;vec2 d=abs(p)/(uL.z*uL.w);float k=sat((max(d.x,d.y)-.72)/.2);p-=mod(aP,2.)*uL.z*k;float y=groundY(p);vec3 r=vec3(p.x,y-uCam.y,p.y);vR=r;emitPos(r,r+uDCam.xyz);}`;
const FS_TER = G.frame + G.util + G.vel + G.map + G.mats + G.fieldcol + G.gout + `
in vec3 vR;uniform sampler3D uShape;
void main(){vec2 rel=vR.xz;float dist=length(vR);vec2 w=vR.xz+uCam.xz;vec2 ww=rel+uCamW.xz;
 float e=max(.5,dist*.006);float hl=groundY(rel-vec2(e,0)),hr=groundY(rel+vec2(e,0)),hd=groundY(rel-vec2(0,e)),hu=groundY(rel+vec2(0,e));vec3 N=normalize(vec3(hl-hr,2.*e,hd-hu));
 vec4 c=cover(rel);float gh=c.r*1.25,wh=c.g,ba=c.b,gr=c.a;float mac=texture(uShape,vec3(w/310.,.3)).a,mac2=texture(uShape,vec3(w/53.,.6)).a,mic=texture(uShape,vec3(w/9.,.8)).a;
 vec3 a0,n0,a1,n1;float h0,r0,o0,h1,r1,o1;float L0=ba>.5&&gh<.02?1.:2.;
 matS(ww/2.0,3.,a0,h0,n0,r0,o0);matS(ww/2.56,ba>.55&&c.r<.06?1.:2.,a1,h1,n1,r1,o1);
 vec3 grc=grassCol(sat(mac2*1.3-.1),gr),whc=wheatCol(sat(mac2*1.2-.05),gr);vec3 cov=mix(grc,whc,wh);
 float far=smoothstep(28.,120.,dist);
 vec3 thatch=a0*mix(vec3(1),cov/vec3(.30,.27,.13),.65);
 // seen from afar the sward is its blades, not the mat beneath them
 float rows=.5+.5*sin((wh>.5?w.x*.9+w.y*.35:w.x*.5-w.y*.8)*TAU/1.1);
 vec3 canopy=cov*(.62+.42*mac+.30*(mic-.5))*mix(1.,.82+.3*rows,wh*smoothstep(260.,40.,dist)*.6);
 float tall=smoothstep(.05,.32,gh);float ao=mix(o0,mix(.30,.9,far),tall);
 vec3 al=mix(thatch*mix(1.,.55,tall*(1.-far)),canopy,max(far,.25)*tall);al=mix(al,canopy*.8,far*(1.-tall)*.7);
 float bk=smoothstep(.30,.62,ba+(h1-h0)*.30);vec3 soil=a1*mix(.75,1.25,mac)*mix(1.,.72,uWea.y);al=mix(al,soil,bk);ao=mix(ao,o1,bk);
 vec3 dn=mix(n0,n1,bk);float nk=1./(1.+dist*.02);vec3 n=normalize(N+vec3(dn.x,0.,dn.y)*nk*1.1);
 // lit like standing stalks: normal leans to the viewer
 vec3 vd=-vR/dist;vec3 st=normalize(vec3(vd.x,.42,vd.z)+vec3(mic-.5,0.,mac2-.5)*1.2);float up=tall*(1.-bk);n=normalize(mix(n,st,up*mix(.45,.82,far)));
 float wet=uWea.y*bk;float ro=mix(.92,mix(r1,.55,wet),bk);
 gout(al,ao,n,ro,bk>.6?0.:1.,bk>.6?0.:.55*up,velocity(),vec3(0));}`;

const VS_ROAD = G.frame + G.velV + `layout(location=0) in vec3 aP;layout(location=1) in vec2 aU;layout(location=2) in vec3 aT;uniform vec3 uO;out vec3 vR;out vec2 vU;out vec3 vT;void main(){vec3 r=aP+uO;vR=r;vU=aU;vT=aT;emitPos(r,r+uDCam.xyz);}`;
const FS_ROAD = G.frame + G.util + G.vel + G.mats + G.gout + `
in vec3 vR;in vec2 vU;in vec3 vT;uniform sampler3D uShape;uniform float uRipT;
float ln(float x,float c,float hw,float fw){return smoothstep(hw+fw,hw-fw,abs(x-c));}
vec3 ripple(vec2 p,float t){vec2 n=vec2(0);for(int k=0;k<3;k++){vec2 q=p*(5.5+float(k)*2.7)+float(k)*17.3;vec2 i=floor(q);vec2 h=hash22(i+float(k)*7.);float f=fract(t*(1.1+.5*h.y)+h.x);vec2 d=fract(q)-.5-(h-.5)*.5;float l=length(d);float w=sin((l-f*.45)*46.)*smoothstep(.09,.0,abs(l-f*.45))*(1.-f);n+=d/(l+.01)*w;}return vec3(n,0.);}
void main(){float u=vU.x,v=vU.y,a=abs(u),dist=length(vR);float fw=max(fwidth(u)*.7,.004),fv=max(fwidth(v)*.7,.01);vec2 w=vR.xz+uCam.xz;
 vec3 T=normalize(vT),N0=normalize(vec3(-T.z,0.,T.x)*0.+cross(T,normalize(cross(vec3(0,1,0),T))));vec3 S=normalize(cross(N0,T));N0=normalize(N0+S*.018*sign(u)*step(a,3.95)+S*.055*sign(u)*step(3.95,a));
 vec3 al,n,ag,ng;float h,r,ao,hg,rg,og;vec2 tuv=vec2(u,v)/2.5;matS(tuv,0.,al,h,n,r,ao);
 float m1=textureLod(uShape,vec3(w/60.,.2),0.).a,m2=texture(uShape,vec3(u/7.,v/26.,.4)).a,m3=texture(uShape,vec3(u/2.3,v/4.1,.7)).a;
 al*=1.35;                                                     // sun-bleached surface
 float lane=a-1.85;float tr=exp(-sq((abs(lane)-.82)/.30));al*=1.-tr*.20*(.6+.8*m3);r-=tr*.10;  // polished wheel tracks
 float oil=exp(-sq(lane/.26))*.26*m2;al*=1.-oil;
 // re-laid patches
 vec2 pc=vec2(step(0.,u),floor(v/23.));float pr=hash12(pc*3.1+7.);float pv=fract(v/23.)*23.,pl=3.+9.*hash12(pc+31.),ps=2.+6.*hash12(pc+51.);float pin=pr>.72?smoothstep(0.,fv+.03,pv-ps)*smoothstep(0.,fv+.03,ps+pl-pv)*step(.12,a)*step(a,3.6):0.;al=mix(al,al*.52,pin);r=mix(r,.78,pin);
 // bitumen crack sealing: transverse and wandering longitudinal snakes
 float wob=(texture(uShape,vec3(u/5.,v/40.,.9)).a-.5)*1.7;float cv=v+wob;float cid=floor(cv/9.);float cx=abs(fract(cv/9.)-.5)*9.;float ch=hash11(cid*1.7+3.);float t1=ch>.35?ln(cx,0.,.034,fv):0.;float lw=(texture(uShape,vec3(.3,v/33.,.1)).a-.5)*2.4;float t2=ln(u,lw+.25,.03,fw)*smoothstep(.45,.55,texture(uShape,vec3(.7,v/160.,.5)).a);float tar=max(t1,t2)*step(a,3.9);al=mix(al,vec3(.014),tar*.9);r=mix(r,.62,tar);h=mix(h,.8,tar);n=mix(n,vec3(0,0,1),tar*.8);
 // paint
 float wear=smoothstep(.28,.62,m3*.6+h*.55+m2*.18);float ed=ln(a,3.55,.058,fw);float dash=step(fract(v/12.2),.25);float zone=step(.5,fract(floor(v/420.)*.618));float cen=max(ln(u,-.10,.052,fw)*max(dash,zone),ln(u,.10,.052,fw)*max(dash,1.-zone*0.)*step(.01,zone));cen=max(cen,ln(u,0.,.055,fw)*dash*(1.-zone));if(zone<.5)cen=ln(u,0.,.055,fw)*dash;
 al=mix(al,vec3(.62,.60,.56),ed*wear*.92);al=mix(al,vec3(.62,.375,.045),cen*wear*.95);r=mix(r,.62,max(ed,cen)*wear*.8);
 // shoulder
 matS(vec2(u,v)/2.2,1.,ag,hg,ng,rg,og);float sh=smoothstep(3.86,4.02,a+(m3-.5)*.34+(hg-.5)*.10);al=mix(al,ag*1.05,sh);n=mix(n,ng,sh);r=mix(r,rg,sh);ao=mix(ao,og,sh);h=mix(h,hg,sh);
 // scattered grit and straw
 float dirt=smoothstep(.55,.85,m3+smoothstep(2.7,3.9,a)*.25)*(1.-sh);al=mix(al,vec3(.21,.165,.115),dirt*.42);
 // water: film everywhere, standing water in ruts and dips
 float wet=uWea.y;float rut=tr*.42+smoothstep(2.9,3.85,a)*.35;float pud=smoothstep(.0,.16,wet*1.02+rut*.33+(m1*.55+m2*.45-.62)*.95-h*.30-.42)*(1.-sh*.75);pud*=smoothstep(.12,.45,wet);
 float film=wet*(1.-sh*.4);al*=mix(1.,.46,film*(1.-pud*.3));r=mix(r,mix(.34,.20,wet),film);r=mix(r,.035,pud);
 float nk=1./(1.+dist*.035);vec3 dn=n*(1.-pud*.96)*mix(1.,.55,film);
 if(uWea.x>.02&&dist<40.){vec3 rp=ripple(w,TIME)*uWea.x*(1.-dist/40.);dn+=rp*(.22*pud+.08*film);
  for(int k=0;k<2;k++){vec2 q=w*(3.2+float(k)*2.1)+float(k)*9.7,i=floor(q);vec2 hh2=hash22(i+floor(TIME*6.+hash12(i)*9.)*vec2(3.1,7.7));float f=fract(TIME*6.+hash12(i)*9.);vec2 d=fract(q)-.25-hh2*.5;float l=length(d*vec2(1.,.8));al+=vec3(.42)*smoothstep(.07+f*.10,.0,abs(l-f*.12))*(1.-f)*step(.35,hh2.y)*uWea.x*(1.-dist/40.);}}
 if(uWea.x>.02)al=mix(al,vec3(.17,.18,.19),uWea.x*.17*smoothstep(4.,45.,dist));
 vec3 nn=normalize(N0+(S*dn.x+T*dn.y)*nk*1.0);ao=mix(ao,1.,pud);
 gout(al,ao,nn,r,3.,pud,velocity(),vec3(0));}`;

const TER = {
  N: 128, compile() { this.P = new Prog('ter', VS_TER, FS_TER); this.PR = new Prog('road', VS_ROAD, FS_ROAD); this.Pm = new Prog('map', VS_FS, FS_MAP); this.Pf = new Prog('rfield', VS_RFIELD, FS_RFIELD); }, init() {
    TEX.hm = mkTex({ type: 'arr', w: MAPN, h: MAPN, d: 3, fmt: 'r32f' }); TEX.gm = mkTex({ type: 'arr', w: MAPN, h: MAPN, d: 3, fmt: 'rgba8' });
    this.rf = mkTex({ w: MAPN, h: MAPN, fmt: 'rgba32f', filter: 'nearest' }); this.rd = mkTex({ w: MAPN, h: MAPN, fmt: 'depth24', filter: 'nearest' }); this.fR = mkFBO(this.rf, this.rd);
    this.fM = [0, 1, 2].map(l => mkFBO([{ t: TEX.hm, layer: l }, { t: TEX.gm, layer: l }])); this.org = [0, 1, 2].map(() => [1e9, 1e9]); this.mo = new Float32Array(12); this.sides = new Float32Array(32); this.flats = new Float32Array(32); this.pads = new Float32Array(16); this.nf = 0;
    const N = this.N, h = N / 2, v = []; for (let z = -h; z <= h; z++) for (let x = -h; x <= h; x++) v.push(x, z); const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
    const mk = (ox, oz) => { const ix = [], q = N / 4; for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) { const X = x - h - ox, Z = z - h - oz; if (ox !== null && X >= -q && X < q && Z >= -q && Z < q) continue; const i = z * (N + 1) + x; (x + z) & 1 ? ix.push(i, i + N + 1, i + 1, i + 1, i + N + 1, i + N + 2) : ix.push(i, i + N + 1, i + N + 2, i, i + N + 2, i + 1); } return mkGeo([{ loc: 0, size: 2, buf: vb }], new Uint32Array(ix)); };
    this.full = mk(null, null); this.ring = [mk(0, 0), mk(1, 0), mk(0, 1), mk(1, 1)];
    if (!this.P) this.compile();
  },
  // wide ribbon used only to rasterise road coordinates, plus the drivable ribbon in 256 m chunks
  buildRoad() {
    if (this.chunks) for (const c of [...this.chunks.map(c => c.g), this.field]) { gl.deleteVertexArray(c.vao); for (const k in c.bufs) gl.deleteBuffer(c.bufs[k]); if (c.ib) gl.deleteBuffer(c.ib); }
    const n = RD.n, st = 2, m = Math.floor((n - 1) / st) + 1; const P = new Float32Array(m * 3 * 3), U = new Float32Array(m * 3 * 2), ix = []; const HW = 44;
    for (let j = 0; j < m; j++) { const i = j * st, c = Math.cos(RD.h[i]), s = Math.sin(RD.h[i]);[HW, 0, -HW].forEach((u, k) => { const o = j * 3 + k; P[o * 3] = RD.x[i] + c * u; P[o * 3 + 1] = RD.y[i]; P[o * 3 + 2] = RD.z[i] - s * u; U[o * 2] = u; U[o * 2 + 1] = i * RD.DS; }); if (j < m - 1) for (let k = 0; k < 2; k++) { const a = j * 3 + k; ix.push(a, a + 3, a + 1, a + 1, a + 3, a + 4); } }
    this.field = mkGeo([{ loc: 0, size: 3, data: P }, { loc: 1, size: 2, data: U }], new Uint32Array(ix)); this.chunks = []; const CL = 128, XS = [-6.6, -5.7, -3.95, -2, 0, 2, 3.95, 5.7, 6.6], W = XS.length;
    for (let a = 0; a < n - 1; a += CL) { const b = Math.min(a + CL, n - 1), k = b - a + 1; const o = [RD.x[a], RD.y[a], RD.z[a]], p = new Float32Array(k * W * 3), uu = new Float32Array(k * W * 2), t = new Float32Array(k * W * 3), id = []; let ymn = 1e9;
      for (let j = 0; j < k; j++) { const i = a + j, c = Math.cos(RD.h[i]), s = Math.sin(RD.h[i]), g = (RD.y[Math.min(i + 1, n - 1)] - RD.y[Math.max(i - 1, 0)]) / (2 * RD.DS); for (let q = 0; q < W; q++) { const e = j * W + q, u = XS[q], y = RD.y[i] + roadProf(u) - (q === 0 || q === W - 1 ? .16 : 0); p.set([RD.x[i] + c * u - o[0], y - o[1], RD.z[i] - s * u - o[2]], e * 3); uu.set([u, i * RD.DS % 12000], e * 2); t.set([s, g, c], e * 3); if (j < k - 1 && q < W - 1) id.push(e, e + W, e + 1, e + 1, e + W, e + W + 1); } }
      this.chunks.push({ g: mkGeo([{ loc: 0, size: 3, data: p }, { loc: 1, size: 2, data: uu }, { loc: 2, size: 3, data: t }], new Uint32Array(id)), o, a: a * RD.DS, b: b * RD.DS }); }
  },
  update(cam) { // refresh map levels when the camera has moved far enough
    const px = cam.pos[0], pz = cam.pos[2]; let nr = 0; for (let l = 0; l < 3; l++) { const t = MAP_T[l], sn = t * 32, cx = Math.round(px / sn) * sn, cz = Math.round(pz / sn) * sn; const ox = cx - MAPN / 2 * t, oz = cz - MAPN / 2 * t;
      if (this.org[l][0] !== ox || this.org[l][1] !== oz || this.dirty) { if (!nr) { nr = 1; WORLD.near(px, pz); } this.org[l] = [ox, oz]; gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.depthFunc(gl.LEQUAL); bindFBO(this.fR); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); this.Pf.use().f('uO', ox - t * .5, oz - t * .5, 1 / (MAPN * t)); drawGeo(this.field); gl.disable(gl.DEPTH_TEST);
        bindFBO(this.fM[l]); this.Pm.use().t('uRF', this.rf).t('uRand', TEX.rand).f('uO', ox, oz, t, l).i('uNF', this.nf).v4('uFlat', this.flats).v4('uSide', this.sides).f('uMnd', ...(MOUND ? [MOUND.x, MOUND.z, MOUND.s, MOUND.c] : [0, 0, 0, 0])).f('uMnY', MOUND ? MOUND.y : 0).v4('uPad', this.pads); drawFS(); } } this.dirty = false; },
  bindMap(p, cam) { for (let l = 0; l < 3; l++) { const t = MAP_T[l]; this.mo.set([this.org[l][0] - cam.pos[0], this.org[l][1] - cam.pos[2], 1 / (MAPN * t), .5 / MAPN], l * 4); } return p.t('uHM', TEX.hm).t('uGM', TEX.gm).v4('uMO', this.mo); },
  draw(v, cam) {
    gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); const p = this.PR.use().t('uMatA', TEX.matA).t('uMatB', TEX.matB).t('uShape', TEX.shape); const L = roadLocate(cam.pos[0], cam.pos[2]).s;
    for (const c of this.chunks) { if (c.b < L - 1500 || c.a > L + 5000) continue; p.f('uO', c.o[0] - cam.pos[0], c.o[1] - cam.pos[1], c.o[2] - cam.pos[2]); drawGeo(c.g); }
    const q = this.bindMap(this.P.use(), cam).t('uMatA', TEX.matA).t('uMatB', TEX.matB).t('uShape', TEX.shape); const N = this.N; let pc = null; const lv = v.o.final ? 8 : 7;
    for (let l = 0; l < lv; l++) { const s = 1 << l, cx = Math.floor(cam.pos[0] / (2 * s)) * 2 * s, cz = Math.floor(cam.pos[2] / (2 * s)) * 2 * s; q.f('uL', cx - cam.pos[0], cz - cam.pos[2], s, N / 2); if (!pc) drawGeo(this.full); else drawGeo(this.ring[(pc[0] !== cx ? 1 : 0) + (pc[1] !== cz ? 2 : 0)]); pc = [cx, cz]; }
    gl.disable(gl.CULL_FACE); },
};
