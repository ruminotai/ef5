'use strict';
// ================================================================= vehicle meshes and shading
async function inflateB64(s) { const u = Uint8Array.from(atob(s), c => c.charCodeAt(0)); return new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer(); }
// distant version of a mesh: vertices snapped together on a coarse grid (kept apart by material and facing)
function clusterMesh(vb, v, ib, parts, cell) {
  const P = new Int16Array(vb.buffer.slice(vb.byteOffset, vb.byteOffset + v * 12)), B = new Uint8Array(P.buffer), id = new Uint32Array(v), M = new Map(), A = []; const c = cell * 8000;
  for (let i = 0; i < v; i++) { const x = P[i * 6], y = P[i * 6 + 1], z = P[i * 6 + 2], m = B[i * 12 + 6]; const ex = P[i * 6 + 4] / 32767, ez = P[i * 6 + 5] / 32767; let ny = 1 - Math.abs(ex) - Math.abs(ez), nx = ex, nz = ez; if (ny < 0) { nx = (1 - Math.abs(ez)) * (ex >= 0 ? 1 : -1); nz = (1 - Math.abs(ex)) * (ez >= 0 ? 1 : -1); } const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l; const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz), f = ax > ay && ax > az ? (nx > 0 ? 0 : 1) : ay > az ? (ny > 0 ? 2 : 3) : nz > 0 ? 4 : 5;
    const k = ((Math.floor(x / c) + 64) * 128 + Math.floor(y / c) + 64) * 128 + Math.floor(z / c) + 64 + (m * 6 + f) * 2097152; let q = M.get(k); if (q === undefined) { q = A.length; M.set(k, q); A.push([0, 0, 0, 0, 0, 0, 0, 0, m]); } const a = A[q]; a[0] += x; a[1] += y; a[2] += z; a[3] += nx; a[4] += ny; a[5] += nz; a[6] += B[i * 12 + 7]; a[7]++; id[i] = q; }
  const n = A.length, D = new Int16Array(n * 6), U = new Uint8Array(D.buffer); A.forEach((a, i) => { const k = 1 / a[7]; D[i * 6] = a[0] * k; D[i * 6 + 1] = a[1] * k; D[i * 6 + 2] = a[2] * k; U[i * 12 + 6] = a[8]; U[i * 12 + 7] = a[6] * k; const s = 1 / (Math.abs(a[3]) + Math.abs(a[4]) + Math.abs(a[5]) + 1e-6); let ex = a[3] * s, ez = a[5] * s; if (a[4] < 0) { const t = ex; ex = (1 - Math.abs(ez)) * (t >= 0 ? 1 : -1); ez = (1 - Math.abs(t)) * (ez >= 0 ? 1 : -1); } D[i * 6 + 4] = ex * 32767; D[i * 6 + 5] = ez * 32767; });
  const I = [], out = [], seen = new Set(); for (const p of parts) { const s0 = I.length; for (let i = p.start; i < p.start + p.count; i += 3) { const a = id[ib[i]], b = id[ib[i + 1]], d = id[ib[i + 2]]; if (a === b || b === d || a === d) continue; const lo = Math.min(a, b, d), r = lo === a ? [a, b, d] : lo === b ? [b, d, a] : [d, a, b], k = (r[0] * n + r[1]) * n + r[2]; if (seen.has(k)) continue; seen.add(k); I.push(a, b, d); } out.push({ mat: p.mat, start: s0, count: I.length - s0 }); }
  return { vb: U, ib: new Uint16Array(I), parts: out, n };
}
function gpuMesh(vb, ib, parts, isz) {
  const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, vb, gl.STATIC_DRAW);
  const g = mkGeo([{ loc: 0, size: 3, type: gl.SHORT, buf: b, stride: 12, off: 0 }, { loc: 1, size: 2, type: gl.UNSIGNED_BYTE, buf: b, stride: 12, off: 6 }, { loc: 2, size: 2, type: gl.SHORT, norm: true, buf: b, stride: 12, off: 8 }], ib);
  g.isz = isz; g.opaque = []; for (const p of parts) { if (!p.count) continue; if (p.mat === 1) { g.glass = [p.start, p.count]; continue; } const l = g.opaque[g.opaque.length - 1]; if (l && l[0] + l[1] === p.start) l[1] += p.count; else g.opaque.push([p.start, p.count]); }
  return g;
}
function parseMesh(ab, off, cell) {
  const [v, n, isz, np] = new Uint32Array(ab, off, 4); let o = off + 16; const parts = []; for (let i = 0; i < np; i++) { const q = new Uint32Array(ab, o, 3); parts.push({ mat: q[0], start: q[1], count: q[2] }); o += 12; }
  const vb = new Uint8Array(ab, o, v * 12); o += v * 12; const ib = isz === 4 ? new Uint32Array(ab, o, n) : new Uint16Array(ab, o, n); o = (o + n * isz + 3) & ~3;
  const g = gpuMesh(vb, ib, parts, isz); if (cell) { const l = clusterMesh(vb, v, ib, parts, cell); g.lo = gpuMesh(l.vb, l.ib, l.parts, 2); g.info = [v, n / 3, l.n, l.ib.length / 3]; }
  return { g, end: o };
}
function drawRange(g, r) { gl.bindVertexArray(g.vao); gl.drawElements(gl.TRIANGLES, r[1], g.itype, r[0] * g.isz); }

// loose bodywork: leaning instrument mast, bumpers hanging from one bracket, a mirror torn off
G.crumple = `
uniform vec2 uX;uniform vec4 uSt2;
vec3 crumple(vec3 p,int m){float k=uX.y;if(k<.25||uSt2.x>.5||uX.x>.5)return p;float a=smoothstep(.30,.40,k),b=smoothstep(.52,.60,k),c=smoothstep(.76,.82,k);
 if((m==5||m==20||m==2)&&p.y>1.02&&abs(p.x+.56)<.26&&abs(p.z+1.87)<.25&&(p.z<-1.82||p.y>1.6)){float s=p.y-1.02;p+=vec3(-.30,-.10,-.42)*s*a+vec3(-.42,-.42,-.55)*s*c;}
 if(p.z<-2.88&&p.y<.88&&(m==24||m==18||m==4)){float s=p.x+1.;p.y-=s*(.075*b+.035*c);p.z-=s*s*.022*b;}
 if(p.z>2.60&&p.y<.88&&(m==24||m==19||m==8||m==5||m==4)){float s=max(0.,.75-p.x);p.y-=s*.075*b;p.z+=s*s*.020*b;}
 if(p.x>1.0&&p.y>1.2&&p.y<1.75&&p.z>.5&&c>.5)p=vec3(.80,1.25,.95);
 return p;}`;
const VS_CAR = G.frame + G.util + G.velV + G.crumple + `layout(location=0) in vec3 aP;layout(location=1) in vec2 aM;layout(location=2) in vec2 aN;uniform mat4 uM,uPM;out vec3 vL,vR,vLN;out float vAO;flat out int vMat;
void main(){vec3 p=aP/8000.;vL=p;p=crumple(p,int(aM.x+.5));vLN=octD(aN);vec3 r=(uM*vec4(p,1.)).xyz;vR=r;vAO=aM.y/255.;vMat=int(aM.x+.5);emitPos(r,(uPM*vec4(p,1.)).xyz);}`;
const VS_CARS = G.crumple + `layout(location=0) in vec3 aP;layout(location=1) in vec2 aM;uniform mat4 uM;void main(){gl_Position=uM*vec4(crumple(aP/8000.,int(aM.x+.5)),1.);}`;

// rain beads on bodywork: sitting drops plus runs pushed back by the airflow. xy = slope, z = coverage
G.beads = `
vec3 beads(vec2 p,float amt,float flow){vec2 n=vec2(0);float m=0.;for(int k=0;k<2;k++){float s=k==0?95.:52.;vec2 q=p*s;if(k==1)q.x+=flow;vec2 i=floor(q);vec2 h=hash22(i+float(k)*17.);vec2 d=fract(q)-.5-(h-.5)*.55;if(k==1)d.x*=.5;float r=.12+.24*h.x;float on=step(1.-amt*.72,hash12(i*1.31+float(k)*3.));float l=length(d);float w=smoothstep(r,r*.6,l)*on;n+=d/r*w;m=max(m,w);}return vec3(n,m);}
// planar atlas for panel gaps and lettering. returns uv, tangent axes
vec2 carUV(vec3 L,vec3 ln,out vec3 tu,out vec3 tv){vec3 a=abs(ln);const float S=1./6.2,V=1./7.8;
 if(a.x>a.y*.72&&a.x>a.z){tu=vec3(0,0,1);tv=vec3(0,1,0);return vec2((L.z+3.1)*S,((L.x>0.?1.9:0.)+L.y-.35)*V);}
 if(a.y>a.z){tu=vec3(0,0,1);tv=vec3(1,0,0);return vec2((L.z+3.1)*S,(3.8+L.x+1.1)*V);}
 tu=vec3(1,0,0);tv=vec3(0,1,0);return vec2((L.x+1.1)*S+(ln.z>0.?.38:0.),(6.0+L.y-.35)*V);}
`;
const FS_CAR = G.frame + G.util + G.vel + G.gout + G.beads + `
in vec3 vL,vR,vLN;in float vAO;flat in int vMat;uniform mat4 uM;uniform sampler3D uShape;uniform sampler2D uDet;
uniform vec2 uX;uniform vec4 uPaint,uSt,uSt2; // uX: civilian, damage | paint rgb, dirt | brake, lights, reverse, light bar | is wheel, wet, bead flow, damage
vec4 h43(vec3 p){vec4 q=fract(p.xyzx*vec4(.1031,.1030,.0973,.1099));q+=dot(q,q.wzxy+33.33);return fract((q.xxyz+q.yzzw)*q.zywx);}
// impacts scattered over the panels: shallow bowls, the larger ones folded along a crease. xyz slope, w depth; cr = crease line
vec4 dents(vec3 p,float k,out float cr){vec4 o=vec4(0);cr=0.;vec3 wb=(textureLod(uShape,p*.75,3.2).rgb-.5)*.85;
 for(int l=0;l<2;l++){float s=l==0?1.65:3.9;vec3 q=p*s+float(l)*7.3+31.+wb*(l==0?1.:.6);vec3 i=floor(q-.5);
  for(int j=0;j<8;j++){vec3 c=i+vec3(j&1,(j>>1)&1,j>>2);vec4 h=h43(c+float(l)*57.);if(h.w>k*(l==0?.62:.46))continue;vec4 g=h43(c*1.7+91.);
   float R=.26+.24*g.w;vec3 d=q-(c+.5+(h.xyz-.5)*.5);float r2=dot(d,d)/(R*R);if(r2>=1.)continue;float w=1.-r2;o.xyz+=d/R*w*(.80+.5*g.x);o.w=max(o.w,w*w);
   if(g.y<.6){vec3 f=normalize(g.zxy-.5);float t=dot(d,f)/R;o.xyz+=f*(smoothstep(-.05,.05,t)*2.-1.)*w*.17;cr=max(cr,smoothstep(.045,.0,abs(t))*w);}}}
 return o;}
// thin gouges in three directions, kept at least a pixel wide
float gouge(vec2 p,float k){float m=0.;float den=smoothstep(.40,.66,texture(uShape,vec3(p*vec2(.33,.8),.62)).a);for(int i=0;i<3;i++){float a=i==0?.05:i==1?-.13:.42;vec2 q=mat2(cos(a),sin(a),-sin(a),cos(a))*p;q.y*=i==0?11.:i==1?19.:27.;float f=fwidth(q.y),row=floor(q.y);vec2 h=hash22(vec2(row,float(i)*9.1+3.));
  float x=q.x*(.8+1.3*h.x)+h.y*17.,sg=floor(x),fx=x-sg;float e=hash12(vec2(sg*1.7,row+float(i)*31.)),on=step(e,k*(i==2?.05:.30)*den)*(.45+.55*fract(e*97.));float l=abs(q.y-row-.5-(h.x-.5)*.45-(fx-.5)*.3*(h.y-.5));
  m=max(m,on*smoothstep(0.,.10,fx)*smoothstep(1.,.55,fx)*smoothstep(.035+.04*h.y+f,.012,l)*min(1.,.08/(f+.04)));}return m;}
void main(){vec3 L=vL,ln=normalize(vLN);float ao=vAO,r=.5,id=0.,pm=0.,dist=length(vR);vec3 a=vec3(.5),e=vec3(0);bool wheel=uSt2.x>.5;
 float n1=texture(uShape,L*.9+.3).a,n2=texture(uShape,L*4.3).r,n3=texture(uShape,L*17.).g;
 // road film: heavier low down, behind each wheel and across the tail
 float back=max(smoothstep(1.35,1.0,L.z)*smoothstep(.1,1.,L.z),smoothstep(-2.2,-2.5,L.z));
 float dirt=wheel?.5:.85*sat((.80-L.y)*1.5+back*.55*smoothstep(1.15,.5,L.y)+smoothstep(-2.75,-2.95,L.z)*.35*smoothstep(1.35,.6,L.y)+(n1-.5)*1.1);dirt=sat(dirt*(.5+.85*n2))*uPaint.w;
 vec3 mud=mix(vec3(.092,.066,.043),vec3(.185,.140,.095),n3);
 if(vMat==0){ // clear-coated metallic with drawn shut-lines and lettering
  vec3 tu,tv;vec2 uv=carUV(L,ln,tu,tv);vec4 t=texture(uDet,uv);vec2 px=1./vec2(textureSize(uDet,0));float px2=length(fwidth(L));
  float dx=texture(uDet,uv+vec2(px.x,0.)).r-texture(uDet,uv-vec2(px.x,0.)).r,dy=texture(uDet,uv+vec2(0.,px.y)).r-texture(uDet,uv-vec2(0.,px.y)).r;
  float ex=texture(uDet,uv+vec2(px.x,0.)).b-texture(uDet,uv-vec2(px.x,0.)).b,ey=texture(uDet,uv+vec2(0.,px.y)).b-texture(uDet,uv-vec2(0.,px.y)).b;
  float d=(1.-t.r)*.026;float gap=smoothstep(.0026+px2*.7,.0026-px2*.4,d)*step(.02,t.r)*min(1.,.0055/px2);
  float lip=smoothstep(.0085,.0025,d)*(1.-gap);vec2 gd=vec2(dx,dy)/(length(vec2(dx,dy))+1e-4);ln=normalize(ln+(tu*gd.x+tv*gd.y)*lip*.55*step(.05,length(vec2(dx,dy)))-(tu*ex+tv*ey)*1.6);
  id=2.;a=uPaint.rgb*(.9+.2*n1);r=.05;t.g*=1.-uX.x;a=mix(a,vec3(.70,.70,.68),t.g);float fl=texture(uShape,L*63.).g;a*=1.+(fl-.5)*.35*smoothstep(9.,2.,dist)*(1.-t.g);
  a*=1.-gap*.95;ao*=1.-gap*.85;if(gap>.5){id=0.;r=.85;}
  if(uX.y>.01){ // dents and folds, chipped paint where they are deepest, gouges along the panels
   float cr;vec4 D=dents(L,uX.y,cr);D.xyz-=ln*dot(D.xyz,ln);ln=normalize(ln+D.xyz);ao*=1.-.35*D.w;vec3 q=abs(ln);vec2 sp=q.x>max(q.y,q.z)?L.zy:q.y>q.z?L.zx:L.xy;
   float chip=smoothstep(.60,.64,n3*.55+n2*.30+D.w*.26+cr*.30+.10*smoothstep(2.2,2.95,abs(L.z))-.06*(1.-uX.y))*smoothstep(.0,.2,D.w+cr+.25*uX.y*smoothstep(1.0,.6,L.y));float sk=gouge(sp,uX.y);
   vec3 prim=vec3(.30,.295,.285)*(.6+.8*n3);a=mix(a,prim,chip*.92);a=mix(a,vec3(.46,.44,.42),sk*.80*(1.-chip));r=mix(r,.60,max(chip,sk*.7));if(chip>.5){id=0.;pm=.35;}}
 }
 else if(vMat==2){a=vec3(.028)*(.8+.5*n3);r=.60;}
 else if(vMat==24){a=vec3(.024)*(.85+.4*n3);r=.36;}
 else if(vMat==3){a=vec3(.012);r=.20;}
 else if(vMat==4){a=vec3(.86,.87,.88);r=.10;pm=1.;}
 else if(vMat==5){a=vec3(.52,.53,.54)*(.75+.4*n2);r=.34+.2*n3;pm=1.;
  if(L.z<-1.3&&L.z>-1.8&&L.y>1.15){vec2 q=vec2(L.x+L.z,L.x-L.z)*17.,c=floor(q),f=fract(q)-.5;bool odd=mod(c.x+c.y,2.)>.5;vec2 g=odd?f:f.yx;float dm=smoothstep(1.,.7,length(g*vec2(2.3,6.5)));a*=.82+.35*dm;r=mix(.40,.24,dm);if(abs(ln.y)>.8)ln=normalize(ln+vec3(g.x+(odd?0.:g.y),0.,g.y)*dm*.5);}
  else if(L.x>.05&&L.z<-1.95&&L.y<1.36){a=vec3(.060,.080,.048)*(.8+.4*n2);r=.55;pm=0.;}}
 else if(vMat==6){a=vec3(.115,.004,.0035)*(.6+.8*step(.5,fract(L.y*46.)));r=.07;float ax=abs(L.x)-.925,y=L.y-1.160;
  float rim=max(abs(ax)-.062,abs(y)-.160);float led=smoothstep(.011,.004,abs(rim+.010))*step(-.10,y);
  float core=step(max(abs(ax)-.034,abs(y-.045)-.078),0.);vec2 cell=fract(vec2(ax,y)*58.)-.5;core*=.25+.9*smoothstep(.45,.1,length(cell));
  float rev=step(max(abs(ax)-.050,abs(y+.130)-.020),0.);if(rev>.5)a=vec3(.45);
  e=vec3(1.,.030,.016)*(led*(uSt.y*3.2+uSt.x*16.)+core*(uSt.x*26.+uSt.y*.25))+vec3(1.,.96,.9)*rev*uSt.z*16.+vec3(1.,.045,.025)*(uSt.x*1.3+uSt.y*.10);
  if(uX.y>.42&&L.x<0.){float sh=texture(uShape,vec3(L.yz*3.1,.4)).a*.6+texture(uShape,vec3(L.yx*7.,.7)).r*.4;float br=smoothstep(.40,.43,sh+(uX.y-.42)*.35);a=mix(a,vec3(.045)*(.5+n3),br);r=mix(r,.5,br);e*=1.-br;}}
 else if(vMat==7){a=vec3(.25);r=.05;e=vec3(1.,.95,.86)*uSt.y*70.*sat(ln.z*1.3-.1)*(uX.y>.55&&L.x<0.?.02:1.);}
 else if(vMat==8){a=vec3(.60);r=.14;bool bar=L.y>1.9,low=L.y<.8;e=bar?vec3(1.,.80,.50)*26.*uSt.w*step(.16,fract(L.x*17.)):vec3(1.,.96,.90)*(low?8.:14.)*uSt.y*(uX.y>.55&&L.x<0.?.05:1.);}
 else if(vMat==10){a=vec3(.032,.030,.029)*(.7+.6*n3);r=.88;}
 else if(vMat==11){a=vec3(.008);r=.2;vec2 q=vec2(L.x+.02,L.y-1.335)/vec2(.12,.078);float g=texture(uShape,vec3(q*.35+uCam.w*.002,.2)).a;vec3 rc=g>.60?vec3(.9,.08,.05):g>.55?vec3(.9,.55,.05):g>.48?vec3(.1,.6,.12):vec3(.01,.03,.06);e=rc*.9*step(max(abs(q.x),abs(q.y)),.92);}
 else if(vMat==12){a=vec3(.42,.25,.175);r=.6;}
 else if(vMat==13){a=L.y>1.72?vec3(.030,.032,.036):L.y<1.2?vec3(.045,.065,.115):vec3(.085,.105,.095);r=.88;}
 else if(vMat==14){float rr=length(L.yz);a=vec3(.020)*(.7+.6*n2);r=.88;a=mix(a,mud*.8,sat((rr-.37)*4.5+(n1-.5)*2.2)*.7*uPaint.w);dirt=0.;}
 else if(vMat==15){float rr=length(L.yz);a=vec3(.040,.041,.043);r=.30;pm=.85;if(rr>.236&&L.x>.11){a=vec3(.60);r=.24;pm=1.;}float g=sat(n1*1.3-.35)*uPaint.w;a=mix(a,mud,g*.55);r=mix(r,.8,g*.6);dirt=0.;}
 else if(vMat==16){a=vec3(.36,.34,.32);r=.38;pm=1.;dirt*=.4;}
 else if(vMat==23){a=vec3(.42,.02,.015);r=.35;}
 else if(vMat==17){a=vec3(.030,.028,.026);r=.8;dirt=sat(dirt*1.4+.25);}
 else if(vMat==18){vec2 q=vec2(.5-L.x/.305,(L.y-.655)/.1524+.5);a=texture(uDet,vec2(.80+q.x*.18,.80+q.y*.075)).rgb;a*=a;r=.42;}
 else if(vMat==19){a=vec3(.55,.035,.018);r=.35;}
 else if(vMat==20){a=vec3(.68,.68,.66);r=.42;}
 else if(vMat==21){a=vec3(.024)*(.8+.5*n3);r=.74;}
 else if(vMat==22){a=vec3(.012);r=.55;}
 if(id<2.){a=mix(a,mud,dirt*.75);r=mix(r,.92,dirt*.8);pm*=1.-dirt*.8;}
 else{float dd=smoothstep(.30,.75,dirt);a=mix(a,mud,dd*.94);r=mix(r,.55,smoothstep(.08,.5,dirt));if(dd>.6){id=0.;pm=0.;r=.9;}}
 float wet=uSt2.y;
 if(wet>.02&&!wheel&&vMat!=10&&vMat!=12&&vMat!=13&&vMat!=17&&dist<22.){vec3 q=abs(ln);bool top=q.y>max(q.x,q.z),side=q.x>q.z;vec3 b=beads(top?L.zx:side?L.zy:L.yx,wet,top?uSt2.z*.4:uSt2.z);vec3 t1=top||side?vec3(0,0,1):vec3(0,1,0),t2=top?vec3(1,0,0):side?vec3(0,1,0):vec3(1,0,0);ln=normalize(ln+(t1*b.x+t2*b.y)*.42*b.z*smoothstep(22.,8.,dist));r=mix(r,min(r,.09),max(b.z,wet*.55));a*=mix(1.,.75,wet*step(id,1.));}
 gout(a,ao,normalize(mat3(uM)*ln),r,id,pm,velocity(),e);}`;
// window glass, blended over the lit scene (premultiplied)
const FS_GLASS = G.frame + G.util + G.brdf + G.fog + G.front + G.beads + `
in vec4 vCur,vPrv;in vec3 vL,vR,vLN;in float vAO;flat in int vMat;out vec4 o;uniform mat4 uM;uniform vec4 uSt2;uniform vec2 uX;uniform vec3 uTint;
// star break: uneven rays joined by short arcs
float star(vec2 d,float sz){float l=length(d),a=atan(d.y,d.x)/TAU*13.,m=0.,f=fwidth(l)*.8+.0006;for(int k=-1;k<=1;k++){float i=mod(floor(a)+float(k),13.);vec2 h=hash22(vec2(i,sz*91.));float c=floor(a)+float(k)+.5+(h.x-.5)*.8,w=abs(a-c-sin(l*23.+i)*.10)*l*TAU/13.;m=max(m,smoothstep(f+.0010,f*.2,w)*step(l,sz*(.35+.65*h.y)));}
 for(int k=0;k<4;k++){float R=sz*(.07+.075*float(k)*(1.+.35*float(k)));float s=floor(a);float h=hash12(vec2(s,float(k)+sz*7.));float ar=abs(l-R*(.86+.28*h));m=max(m,smoothstep(f+.0008,f*.2,ar)*step(h,.50)*.8);}return m*smoothstep(sz,sz*.35,l)*min(1.,.0017/f)+smoothstep(.016,.0,l)*.8;}
void main(){vec3 ln=normalize(vLN),n=normalize(mat3(uM)*ln),v=normalize(-vR);vec3 q=abs(ln);float wet=uSt2.y,w=0.,dist=length(vR);if(dot(n,v)<0.)n=-n;
 if(wet>.02&&dist<22.){bool side=q.x>q.z;vec3 b=beads(side?vL.zy:vL.yx,wet,uSt2.z);w=b.z*smoothstep(22.,8.,dist);n=normalize(n+mat3(uM)*(side?vec3(0,b.y,b.x):vec3(b.y,b.x,0.))*.5*w);}
 float nv=sat(dot(n,v));float F=.045+.955*pow(1.-nv,5.);F=min(F*1.75,1.);vec3 R=reflect(-v,n);vec3 c=textureLod(uEnv,R,.3).rgb*F*mix(.55,1.,vAO);c+=specL(n,v,uSunD.xyz,vec3(.05),.07)*uSunC.rgb*uSunD.w*.5;c+=uFlashC.rgb*uFlashC.w*F*.6;
 float a=1.-(1.-F)*(q.x>q.z||vL.z<0.?uTint.x:uTint.y);
 float dk=uX.y*step(uX.x,.5);if(dk>.28&&dist<40.){float cr=0.;if(q.x<q.z&&vL.z<0.){if(dk>.60){vec2 e=vec2(.60-abs(vL.x),.205-abs(vL.y-1.625));bool sx=e.x<e.y;float s=(sx?vL.y+3.:vL.x)*(sx?17.:11.)+step(0.,sx?vL.x:vL.y-1.625)*37.,i=floor(s),t=fract(s);vec2 h=hash22(vec2(i,5.));float sh=(.012+.10*h.x*h.x)*min(t/(.2+.6*h.y),(1.-t)/(.8-.6*h.y));if(min(e.x,e.y)>sh)discard;cr=smoothstep(.006,.0,abs(min(e.x,e.y)-sh))*.7;}else cr=star(vL.xy-vec2(-.21,1.67),.34);}
  else if(q.x<q.z&&vL.z>0.){cr=star(vec2(vL.x,length(vL.yz-vec2(1.38,1.39)))-vec2(-.34,.36),.42);if(dk>.62)cr=max(cr,star(vec2(vL.x,length(vL.yz-vec2(1.38,1.39)))-vec2(.42,.55),.5));}
  else if(dk>.72&&vL.x<0.&&vL.z<.1)cr=star(vL.zy-vec2(-.42,1.60),.3);
  c+=cr*(textureLod(uEnv,n,4.).rgb*.55+uSunC.rgb*uSunD.w*.045);a=max(a,cr*.65);}
float ft=fogT(dist,-v);c=mix(fogCol(-v),c,ft);vec4 F0=front(dist);o=vec4(c*mix(1.,a,1.-ft)*F0.a+F0.rgb*a,a);}`;

// ---- shut-lines and lettering drawn once into an atlas; red channel holds a distance ramp so edges stay crisp up close
function drawCarAtlas() {
  const W = 2048, S = W / 6.2, H = Math.round(7.8 * S), c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d', { willReadFrequently: false }); x.fillStyle = '#000'; x.fillRect(0, 0, W, H); x.lineJoin = x.lineCap = 'round';
  const RAMP = .026 * S, at = (ox, oy, sx = 1) => { x.setTransform(S * sx, 0, 0, S, ox * S, oy * S); };
  const gap = path => { x.globalCompositeOperation = 'lighten'; const n = 14; for (let i = 0; i < n; i++) { const k = (i + 1) / n; x.strokeStyle = `rgb(${Math.round(k * 255)},0,0)`; x.lineWidth = Math.max(2 * .026 * (1 - (i + .5) / n), .0008); x.stroke(path); } x.globalCompositeOperation = 'source-over'; };
  const P = (pts, close, r = .03) => { const p = new Path2D(), n = pts.length; if (close) { const m = [(pts[0][0] + pts[n - 1][0]) / 2, (pts[0][1] + pts[n - 1][1]) / 2]; p.moveTo(...m); for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; p.arcTo(a[0], a[1], b[0], b[1], a[2] ?? r); } p.closePath(); } else { p.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < n - 1; i++) p.arcTo(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], pts[i][2] ?? r); p.lineTo(pts[n - 1][0], pts[n - 1][1]); } return p; };
  const text = (s, px, py, h, font, col, flipX, al = 'center', ls = '0px') => { x.save(); x.translate(px, py); x.scale(flipX ? -1 : 1, -1); const k = h / 100; x.scale(k, k); x.font = `${font} 100px "Arial Narrow","Roboto Condensed",Arial,sans-serif`; x.textAlign = al; x.textBaseline = 'middle'; x.letterSpacing = ls; x.fillStyle = col; x.globalCompositeOperation = 'lighten'; x.fillText(s, 0, 0); x.restore(); };
  for (const left of [0, 1]) { at(3.1, left * 1.9 - .35); // side: x=z, y=y (down in canvas = up on the car)
    gap(P([[1.145, 1.44], [1.165, 1.20, .3], [1.150, .92, .25], [1.10, .70, .05], [1.06, .655, .05], [.0, .655], [-.022, .655, .02], [-.022, 1.44]]));        // front door
    gap(P([[-.022, .655], [-1.02, .655, .06], [-1.115, .80, .10], [-1.155, 1.10, .3], [-1.150, 1.44]]));                                                      // rear door
    gap(P([[-1.332, .80], [-1.332, 1.43]])); gap(P([[2.62, .955], [2.50, .925, .05], [2.44, .86]])); gap(P([[1.165, 1.300], [1.5, 1.318], [2.2, 1.300], [2.64, 1.258]]));
    if (left) gap(P([[-2.52, 1.02], [-2.52, 1.20], [-2.33, 1.20], [-2.33, 1.02]], true, .035));
    // team lettering
    const f = left === 1; const zc = -.0; text('STORM INTERCEPT', .56, 1.020, .105, 'italic 900', '#00ff00', f, 'center', '1px'); text('RESEARCH UNIT 07', .56, .930, .050, '600', '#00c000', f, 'center', '7px');
    x.globalCompositeOperation = 'lighten'; x.fillStyle = '#00e000'; }
  // bed side number
  for (const left of [0, 1]) { at(3.1, left * 1.9 - .35); text('07', -2.62, 1.255, .13, 'italic 900', '#00ff00', left === 1); }
  at(3.1, 3.8 + 1.1); // top: x=z, y=x
  for (const s of [-1, 1]) { gap(P([[1.19, .845 * s], [1.6, .852 * s], [2.35, .840 * s], [2.66, .82 * s], [2.79, .70 * s, .1], [2.815, 0]])); gap(P([[.42, .600 * s], [-1.24, .612 * s]])); }
  at(1.1, 6.0 - .35); // rear: x=x, y=y
  gap(P([[-.805, .80], [-.805, 1.44]])); gap(P([[.805, .80], [.805, 1.44]])); gap(P([[-.805, .80, .01], [.805, .80]])); gap(P([[-.13, 1.305], [.13, 1.305], [.13, 1.360], [-.13, 1.360]], true, .02));
  text('TEMPEST', 0, 1.165, .155, '900', 'rgb(0,0,190)', true, 'center', '26px');
  at(0, 0); // licence plate
  { const px = .80 * W, py = .80 * H, pw = .18 * W, ph = .075 * H; x.setTransform(1, 0, 0, 1, 0, 0); x.globalCompositeOperation = 'source-over'; x.save(); x.translate(px, py + ph); x.scale(1, -1); const g = x.createLinearGradient(0, 0, 0, ph); g.addColorStop(0, '#9fb4c8'); g.addColorStop(.35, '#d9dcd8'); g.addColorStop(1, '#dcd8c8'); x.fillStyle = g; x.fillRect(0, 0, pw, ph); x.fillStyle = '#1b2f52'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = `700 ${ph * .15}px Arial`; x.letterSpacing = '3px'; x.fillText('TORNADO ALLEY', pw / 2, ph * .13); x.letterSpacing = '0px'; x.font = `700 ${ph * .50}px "Arial Narrow",Arial`; x.fillText('EF5 107', pw / 2, ph * .53, pw * .86); x.font = `600 ${ph * .10}px Arial`; x.fillText('SEVERE WEATHER RESEARCH', pw / 2, ph * .87, pw * .8); x.strokeStyle = '#1b2f52'; x.lineWidth = 4; x.strokeRect(5, 5, pw - 10, ph - 10); x.restore(); }
  const t = mkTex({ w: W, h: H, fmt: 'rgba8', mips: true, aniso: 8 }); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, c); gl.generateMipmap(gl.TEXTURE_2D); t.canvas = c; return t;
}

// ---- one drawable vehicle: world transform + four wheels
class CarViz {
  constructor(o = {}) { this.p = [0, 0, 0]; this.q = [0, 0, 0, 1]; this.pp = null; this.pq = null; this.wh = [0, 1, 2, 3].map(() => ({ y: 0, steer: 0, spin: 0, on: 1 })); this.pw = null; this.paint = o.paint || [.32, .02, .015]; this.dirt = o.dirt ?? .8; this.st = [0, 0, 0, 0]; this.wet = 0; this.flow = 0; this.tint = o.tint || [.22, .72, 0]; this.mesh = o.mesh || 'truck'; this.vis = true; }
  // call once per simulated frame before moving
  latch() { this.pp = [...this.p]; this.pq = [...this.q]; this.pw = this.wh.map(w => ({ ...w })); }
}
const WHEEL_POS = [[.865, .435, 1.90], [-.865, .435, 1.90], [.865, .435, -1.80], [-.865, .435, -1.80]]; // FL FR RL RR
const CAR = {
  list: [], mesh: {}, async load() { const [t, u, c] = await Promise.all([TRUCK_B64, SUV_B64, CIV_B64].map(inflateB64)); const a = parseMesh(t, 0, .105), b = parseMesh(t, a.end, .075); this.mesh.truck = a.g; this.wheel = b.g; this.mesh.suv = parseMesh(u, 0, .105).g; this.mesh.civ = parseMesh(c, 0, .105).g; },
  // in front of the camera and inside its cone?
  seen(k, cam, r = 3.4) { const f = cam.fwd, c = cam.pos, dx = k.p[0] - c[0], dy = k.p[1] + .8 - c[1], dz = k.p[2] - c[2], z = dx * f[0] + dy * f[1] + dz * f[2]; if (z < -r) return false; const l = Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - z * z)), t = Math.hypot(cam.tx, cam.ty); return l - Math.max(0, z) * t < r * Math.sqrt(1 + t * t); },
  compile() { this.P = new Prog('car', VS_CAR, FS_CAR); this.PS = new Prog('carS', VS_CARS, 'void main(){}'); this.PG = new Prog('carG', VS_CAR, FS_GLASS); },
  init() { this.det = drawCarAtlas(); },
  wm(p, q, w, i, off, o) { const c = WHEEL_POS[i], r = Q.rot(q, [c[0], c[1] + w.y, c[2]]); let k = Q.mul(q, Q.axis([0, 1, 0], w.steer + (i & 1 ? PI : 0))); k = Q.mul(k, Q.axis([1, 0, 0], (i & 1 ? -1 : 1) * w.spin)); return Q.mat(k, [p[0] + r[0] - off[0], p[1] + r[1] - off[1], p[2] + r[2] - off[2]], [1, 1, 1], o); },
  draw(v, cam) {
    const P = this.P.use().t('uShape', TEX.shape).t('uDet', this.det); gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); const m = this._m || (this._m = new Float32Array(16)), pm = this._pm || (this._pm = new Float32Array(16)); const c = cam.pos, pc = cam.ppos || c;
    const mir = !v.o.final; for (const k of this.list) { if (!k.vis || mir && k.mesh === 'truck' && k === GAME.viz || !this.seen(k, cam)) continue; const d = Math.hypot(k.p[0] - c[0], k.p[2] - c[2]); if (d > 900) continue; const pp = k.pp || k.p, pq = k.pq || k.q, pw = k.pw || k.wh; const far = d * cam.ty > (mir ? 1.6 : 22), g = far ? this.mesh[k.mesh].lo : this.mesh[k.mesh], wg = far ? this.wheel.lo : this.wheel;
      Q.mat(k.q, V.sub(k.p, c), [1, 1, 1], m); Q.mat(pq, V.sub(pp, pc), [1, 1, 1], pm); P.m4('uM', m).m4('uPM', pm).f('uPaint', ...k.paint, k.dirt).v4('uSt', k.st).f('uSt2', 0, k.wet, k.flow, 0).f('uX', k.civ || 0, k.dmg || 0); for (const r of g.opaque) drawRange(g, r);
      P.f('uSt2', 1, k.wet, 0, 0); for (let i = 0; i < 4; i++) { if (!k.wh[i].on) continue; this.wm(k.p, k.q, k.wh[i], i, c, m); this.wm(pp, pq, pw[i], i, pc, pm); P.m4('uM', m).m4('uPM', pm); drawGeo(wg); } }
    gl.disable(gl.CULL_FACE); },
  shadow(sm, cam) { if (sm.c > 1) return; const P = this.PS.use(), R0 = GRASS.relM(sm, cam), m = new Float32Array(16), c = cam.pos; for (const k of this.list) { if (!k.vis || Math.hypot(k.p[0] - c[0], k.p[2] - c[2]) > (sm.c ? 100 : 42)) continue; const g = sm.c ? this.mesh[k.mesh].lo : this.mesh[k.mesh], wg = sm.c ? this.wheel.lo : this.wheel; Q.mat(k.q, V.sub(k.p, c), [1, 1, 1], m); P.m4('uM', M4.mul(R0, m)).f('uX', k.civ || 0, k.dmg || 0).f('uSt2', 0, 0, 0, 0); for (const r of g.opaque) drawRange(g, r); P.f('uSt2', 1, 0, 0, 0); for (let i = 0; i < 4; i++) if (k.wh[i].on) { this.wm(k.p, k.q, k.wh[i], i, c, m); P.m4('uM', M4.mul(R0, m)); drawGeo(wg); } } },
  glass(v, cam) { const P = this.PG.use().t('uEnv', TEX.env).t('uVolC', v.front.c).t('uVolZ', v.front.z); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); const m = new Float32Array(16), c = cam.pos; for (const k of this.list) { if (!k.vis || k.noGlass || !v.o.final && k === GAME.viz || !this.seen(k, cam)) continue; const g = this.mesh[k.mesh]; if (!g.glass || Math.hypot(k.p[0] - c[0], k.p[2] - c[2]) > 260) continue; Q.mat(k.q, V.sub(k.p, c), [1, 1, 1], m); P.m4('uM', m).m4('uPM', m).f('uSt2', 0, k.wet, k.flow, 0).f('uX', k.civ || 0, k.dmg || 0).v3('uTint', k.tint); drawRange(g, g.glass); } gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND); },
};
