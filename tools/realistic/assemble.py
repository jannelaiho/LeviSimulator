"""Everything the realistic person wears, joined, with ambient occlusion baked per vertex. Writes human_<sex>.bin + .json"""
import sys; from pose import *; from look import *
import bmesh,json
from scipy.spatial import ConvexHull,cKDTree
from scipy.ndimage import gaussian_filter,gaussian_filter1d
sx=sys.argv[1]; import os; LV=int(os.environ.get('LV','1')); P,R,A=posed(MALE if sx=='m' else FEMALE); a0=base()[1]; F0,FU0=faces(a0); UV0=a0['uvs'].reshape(-1,2)
jk=dict(np.load('/tmp/rl/jacket_m.npz')) if sx=='m' else dict(np.load(f'/tmp/rl/jacket_{sx}.npz')); pt=dict(np.load(f'/tmp/rl/pants_{sx}.npz'))
# kinds: 0 shell fabric jacket,1 trousers,2 knit hat,3 glove,4 boot leather,5 rubber,6 goggle lens,7 goggle frame,8 strap,9 zip,10 plastic ski boot,11 metal,12 fleece collar lining
# variants: 0 always,1 on foot,2 on skis
parts=[]; MECH=os.environ.get('WHO')=='mech'; GUIDE=os.environ.get('WHO')=='guide'
def one(b): w=np.zeros(13); w[BN.index(b)]=1; return w
def add(V,F,W,uv,kind,var=0,lap=0,flat=False):
    W=np.asarray(W); W=np.repeat(W[None],len(V),0) if W.ndim==1 else W
    parts.append(dict(V=np.asarray(V,float),F=[list(f) for f in F],W=W,uv=np.asarray(uv,float),kind=np.full(len(V),kind) if np.isscalar(kind) else kind,var=var,flat=flat))
def grid(nu,nv,wrap=False):
    F=[]
    for i in range(nv-1):
        for k in range(nu if wrap else nu-1): k2=(k+1)%nu; F.append([i*nu+k,i*nu+k2,(i+1)*nu+k2,(i+1)*nu+k])
    return F
def subdiv(V,F,W,uv,lv=1):
    m=bpy.data.meshes.new('t'); m.from_pydata(V.tolist(),[],[list(map(int,f)) for f in F]); m.update(); o=bpy.data.objects.new('t',m); bpy.context.scene.collection.objects.link(o)
    ats=np.concatenate([W,uv],1)
    for i in range(ats.shape[1]): at=m.attributes.new(f'a{i}','FLOAT','POINT'); at.data.foreach_set('value',ats[:,i].astype(np.float32))
    s=o.modifiers.new('s','SUBSURF') if lv else None
    if lv: s.levels=lv
    e=o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh(); n=len(e.vertices); c=np.zeros(n*3,np.float32); e.vertices.foreach_get('co',c); A_=np.zeros((n,ats.shape[1]),np.float32)
    for i in range(ats.shape[1]): b=np.zeros(n,np.float32); e.attributes[f'a{i}'].data.foreach_get('value',b); A_[:,i]=b
    Fq=[list(p.vertices) for p in e.polygons]; bpy.data.objects.remove(o); return c.reshape(-1,3),Fq,A_[:,:13],A_[:,13:]
reset()
# ---- jacket
r=jk['rest']; W=jk['W']; OUT=.75
arm=W[:,3:7].sum(1); uv=np.stack([np.arctan2(r[:,0],-(r[:,2]-.0))*.17,r[:,1]],1)
for i,s in enumerate((-1,1)):
    d=np.array([s*np.sin(OUT),-np.cos(OUT),0]); sh=rigj('uarmL' if s<0 else 'uarmR'); q=r-sh; t=q@d; e1=np.cross(d,[0,0,1.]); u=np.arctan2(q@e1,-q[:,2])*.06; m=(W[:,3+i]+W[:,5+i])>.5
    uv[m]=np.stack([u,2+t],1)[m]
JV,JF,JW,Juv=jk['V'],[list(f) for f in jk['F']],W,uv
JV,JF,JW,Juv=subdiv(JV,JF,JW,Juv,LV); add(JV,JF,JW,Juv,0)
bvh=__import__('mathutils').bvhtree.BVHTree.FromPolygons(JV.tolist(),JF)
def ribbon(pts,w,kind,lift=.0015,ny=None,up=(0,0,-1)):
    """a strip draped on the front of the jacket along x,y points"""
    pts=np.array(pts,float); n=int(max(2,np.linalg.norm(np.diff(pts,axis=0),axis=1).sum()/.008)); t=np.linspace(0,len(pts)-1,n); c=np.stack([np.interp(t,range(len(pts)),pts[:,k]) for k in(0,1)],1)
    d=np.gradient(c,axis=0); d/=np.linalg.norm(d,axis=1,keepdims=True); nn=np.stack([-d[:,1],d[:,0]],1); V=[];uv=[];W_=[]; L=np.r_[0,np.cumsum(np.linalg.norm(np.diff(c,axis=0),axis=1))]; tr=cKDTree(JV)
    prof=[(-1,-.0015),(-.72,lift),(0,lift*1.3),(.72,lift),(1,-.0015)]
    for k in range(n):
        for a,h in prof:
            q=c[k]+nn[k]*a*w; hit=bvh.ray_cast((q[0],q[1],-1),(0,0,1))
            p=np.array(hit[0]) if hit[0] else np.array([q[0],q[1],-.2]); V.append(p+[0,0,-h]); uv.append([a*w,L[k]]); W_.append(JW[tr.query(p)[1]])
    Vv=np.array(V).reshape(n,5,3); Vv[:,:,2]=gaussian_filter1d(Vv[:,:,2],1.2,axis=0)
    add(Vv.reshape(-1,3),grid(5,n),np.array(W_),uv,kind)
for s in(-1,1): 
    ribbon([(s*.075,1.045),(s*.125,.885)],.008,0,.003); ribbon([(s*.075,1.04),(s*.125,.89)],.0032,9,.0045)
ribbon([(-.055,1.30),(-.105,1.31)],.0032,9,.003)
# collar: a padded stand-up tube, open a little under the chin
nk=np.concatenate([P[:13380][(np.abs(P[:13380,1]-yy)<.015)&(R[:13380,3:].sum(1)<.1)&(np.abs(P[:13380,0])<.1)][:,[0,2]] for yy in(1.49,1.51,1.53)]); H=ConvexHull(nk); c=np.array([0,(nk[:,1].min()+nk[:,1].max())/2]); na=64; th=np.linspace(0,2*np.pi,na,endpoint=False); dd=np.stack([np.sin(th),-np.cos(th)],1)
rad=[]
for d in dd: den=H.equations[:,:2]@d; num=-(H.equations[:,2]+H.equations[:,:2]@c); rad.append((num[den>1e-6]/den[den>1e-6]).min())
rad=gaussian_filter1d(np.array(rad),2,mode='wrap'); prof=([(1.418,.062),(1.436,.044)] if GUIDE else [(1.436,.039)] if MECH else [])+[(1.456,.033 if MECH else .031),(1.468,.027),(1.485,.023),(1.505,.019),(1.524,.0185),(1.534,.0175),(1.538,.0145),(1.534,.011),(1.52,.009),(1.49,.008),(1.465,.008)]
V=[];uv=[];kd=[]
for i,(yy,o) in enumerate(prof):
    for k in range(na):
        fr=max(0,np.cos(th[k]))**6; rr=rad[k]+(o-(.05*max(0,np.cos(th[k]))**2 if GUIDE and i<2 else 0))+.012*fr*(yy-1.45)/.1; dy=-.012*fr+.006*max(0,-np.cos(th[k])); V.append([np.sin(th[k])*rr,yy+dy*(yy-1.45)/.1,c[1]-np.cos(th[k])*rr-.004*(yy-1.47)/.1]); uv.append([th[k]*.09,3+i*.013]); kd.append(0 if i<6+MECH+2*GUIDE else 12)
Wc=np.zeros((len(V),13)); 
for k,v in enumerate(V): hh=np.clip((v[1]-1.50)/.12,0,.35); Wc[k,1]=1-hh; Wc[k,2]=hh
add(V,grid(na,len(prof),True),Wc,uv,np.array(kd))
CF=grid(na,len(prof),True); off=len(JV); bvh=__import__('mathutils').bvhtree.BVHTree.FromPolygons(np.concatenate([JV,np.array(V)]).tolist(),JF+[[q+off for q in f] for f in CF])
JV=np.concatenate([JV,np.array(V)]); JW=np.concatenate([JW,Wc])
ribbon([(0,.812),(0,1.518)],.011,0,.0035); ribbon([(0,.812),(0,1.516)],.0042,9,.0055)
# ---- trousers
Q,QF,QW=pt['V'],[list(f) for f in pt['F']],pt['W']; pr=pt['rest']; kp=pr[:,1]<.93; QF=[f for f in QF if kp[f].all()]
side=np.where(pr[:,0]<0,-1,1); uv=np.stack([np.arctan2(pr[:,0]-side*.1,-(pr[:,2]))*.085,4+pr[:,1]],1)
ax=side*.1; dx=Q[:,0]-ax; dz=Q[:,2]-.008; rr=np.hypot(dx,dz); tg=np.maximum(rr,.076+.35*(rr-rr.mean())*(rr>.076)); k=np.clip((.33-Q[:,1])/.14,0,1); g=1+(tg/np.maximum(rr,1e-4)-1)*k; Q[:,0]=ax+dx*g; Q[:,2]=.008+dz*g
Q,QF,QW,uv=subdiv(Q,QF,QW,uv,LV); u=np.unique(np.concatenate(QF)); mp=-np.ones(len(Q),int); mp[u]=np.arange(len(u)); add(Q[u],[mp[f] for f in QF],QW[u],uv[u],1)
# ---- gloves from the hand itself
hw=R[:13380,5:7].sum(1); hs=np.array([hw[f].min()>.5 and P[f][:,1].max()<.945 for f in F0[:]]) if False else [max(f)<13380 and hw[f].min()>.5 and P[f][:,1].max()<.94 for f in F0]
GF=[f for f,k in zip(F0,hs) if k]; ids=np.unique(np.concatenate(GF)); mp=-np.ones(19158,int); mp[ids]=np.arange(len(ids)); GF=[mp[f] for f in GF]; GV=P[ids]
m=bpy.data.meshes.new('g'); m.from_pydata(GV.tolist(),[],[list(map(int,f)) for f in GF]); m.update(); N=np.zeros(len(GV)*3,np.float32); m.vertices.foreach_get('normal',N); N=N.reshape(-1,3)
E_=np.array([[f[i],f[(i+1)%len(f)]] for f in GF for i in range(len(f))]); 
def lap(V,k,n):
    for _ in range(n):
        S=np.zeros_like(V); c_=np.zeros(len(V)); np.add.at(S,E_[:,0],V[E_[:,1]]); np.add.at(c_,E_[:,0],1); V=V+k*(S/np.maximum(c_,1)[:,None]-V)
    return V
GV=lap(GV,.5,4)+lap(N,.5,2)*.0072
GV,GF,GW,guv=subdiv(GV,GF,R[ids],np.stack([GV[:,2],5+GV[:,1]],1),LV); add(GV,GF,GW,guv,3)
for i,s in enumerate((-1,1)):
    cx=GV[(GV[:,0]*s>0)&(GV[:,1]>.90)]; c_=cx.mean(0); V=[];uv=[]; pr_=[(.872,.040),(.882,.048),(.90,.055),(.93,.0605),(.955,.063),(.963,.0615),(.958,.055),(.92,.046)]
    for k,(yy,rr) in enumerate(pr_):
        for j in range(28): t=2*np.pi*j/28; V.append([c_[0]+np.cos(t)*rr*.86,yy,c_[2]+np.sin(t)*rr]); uv.append([t*.05,5+yy])
    add(V,grid(28,len(pr_),True),one('farmL' if s<0 else 'farmR'),uv,3)
MECH=os.environ.get('WHO')=='mech'
# ---- hat and goggles, wrapped round the convex hull of the skull
hd=P[:13380][(R[:13380,2]>.9)&(P[:13380,1]>1.60)]; ear=np.abs(hd[:,0])>.079
hd=hd[~ear]; H=ConvexHull(hd); hc=np.array([0,1.665,(hd[:,2].min()+hd[:,2].max())/2+.004])
def cast(D): den=H.equations[:,:3]@D.T; num=-(H.equations[:,3]+H.equations[:,:3]@hc)[:,None]; t=np.where(den>1e-6,num/np.where(den>1e-6,den,1),9); return t.min(0)
na=96; th=np.linspace(0,2*np.pi,na,endpoint=False)
def low(t,front,back): return front+(back-front)*(1-np.cos(t))/2   # elevation of the brim, front to back
ne=22; EL=np.linspace(0,1,ne); D=np.zeros((ne,na,3)); 
for i,e in enumerate(EL):
    el=low(th,*((.62,.02) if MECH else (.36,-.30)))+(np.pi/2-low(th,*((.62,.02) if MECH else (.36,-.30))))*e; D[i]=np.stack([np.sin(th)*np.cos(el),np.sin(el),-np.cos(th)*np.cos(el)],1)
RR=cast(D.reshape(-1,3)).reshape(ne,na); RR=gaussian_filter(RR,(1.2,2),mode=('nearest','wrap')); 
RR=RR+.0095+.010*np.clip((EL-.75)/.25,0,1)[:,None]**1.5
V=(hc+D*RR[...,None]).reshape(-1,3); uv=np.stack([np.tile(th,ne)/(2*np.pi),6+np.repeat(EL,na)*.2],1); add(V,grid(na,ne,True),one('head'),uv,2) if not GUIDE else 0
# folded cuff
V=[];uv=[]; cp=[(-.012,.006),(-.02,.0125),(-.005,.0165),(.10,.0175),(.20,.0165),(.225,.013),(.215,.008)]
for i,(e,o) in enumerate(cp):
    el=low(th,*((.62,.02) if MECH else (.36,-.30)))+e*1.35; d=np.stack([np.sin(th)*np.cos(el),np.sin(el),-np.cos(th)*np.cos(el)],1); rr=gaussian_filter1d(cast(d),2,mode='wrap')+o+.002; V.append(hc+d*rr[:,None]); uv.append(np.stack([th/(2*np.pi),7+np.full(na,e*.13)],1))
add(np.concatenate(V),grid(na,len(cp),True),one('head'),np.concatenate(uv),2) if not GUIDE else 0
def goggles(var,elc,extra,strap_el):
    nu,nv=49,13; A_=np.linspace(-1,1,nu); E2=np.linspace(-1,1,nv); wa,he=1.18,.30
    def surf(a,e,o):
        nose=np.exp(-(a/.16)**2)*(e<0)*(.45 if var==2 else .25); el=elc+e*he*(1-nose)*(1-.25*np.abs(a)**3); t=a*wa; d=np.stack([np.sin(t)*np.cos(el),np.sin(el),-np.cos(t)*np.cos(el)],-1); rr=cast(d.reshape(-1,3)).reshape(a.shape); rr=gaussian_filter(rr,(2,3),mode='nearest'); rr=np.maximum(rr,rr.max(0,keepdims=True)*.955); return hc+d*(rr+o)[...,None]
    sq=lambda e,a:e*np.sqrt(np.clip(1-np.abs(a)**5*.75,0,1))
    a,e=np.meshgrid(A_,E2); L=surf(a*.93,sq(e*.84,a),extra+.030-.006*np.abs(a)**2); add(L.reshape(-1,3),grid(nu,nv),one('head'),np.stack([a.ravel()*.09,8+e.ravel()*.045],1),6,var)
    # frame: a rounded tube round the lens outline
    n=120; t=np.linspace(0,2*np.pi,n,endpoint=False); ca=np.sign(np.cos(t))*np.abs(np.cos(t))**.55; ce=np.sign(np.sin(t))*np.abs(np.sin(t))**.62
    pr_=[(1.00,.004),(1.055,.012),(1.05,.026),(1.0,.0335),(.955,.033),(.90,.029)]; V=[];uv=[]
    for k,(q,o) in enumerate(pr_):
        aa=(ca*q)[None]; ee=sq((ce*q)[None],np.clip(aa,-1,1)); 
        nose=np.exp(-(aa/.16)**2)*(ee<0)*(.45 if var==2 else .25); el=elc+ee*he*(1-nose)*(1-.25*np.abs(aa)**3); tt=aa*wa; d=np.stack([np.sin(tt)*np.cos(el),np.sin(el),-np.cos(tt)*np.cos(el)],-1)[0]; rr=cast(d); 
        rr=gaussian_filter1d(rr,3,mode='wrap'); V.append(hc+d*(rr+extra+o-.006*np.abs(aa[0])**2)[:,None]); uv.append(np.stack([t*.05,8.2+np.full(n,k*.01)],1))
    add(np.concatenate(V),grid(n,len(pr_),True),one('head'),np.concatenate(uv),7,var)
    ts=np.linspace(wa*.97,2*np.pi-wa*.97,70); V=[];uv=[]
    for e,o in((-.105,.002),(-.10,.0045),(.10,.0045),(.105,.002)):
        k=(1-np.cos(ts))/2; el=elc+(strap_el-elc)*(k-k[0])/(1-k[0])+e; d=np.stack([np.sin(ts)*np.cos(el),np.sin(el),-np.cos(ts)*np.cos(el)],1); rr=gaussian_filter1d(cast(d),3)+.0195+o; V.append(hc+d*rr[:,None]); uv.append(np.stack([ts*.1,9+np.full(70,e*.1)],1))
    add(np.concatenate(V),grid(70,4),one('head'),np.concatenate(uv),8,var)
0 if MECH or GUIDE else goggles(1,.74,.004,.06)
if not GUIDE: goggles(2,-.02,.004,.10)
else:
    # an open-face snowmobile helmet: worn when riding, hanging from the right hand on foot
    def helmet(place,W,var):
        nu,nv=112,26; t=np.linspace(0,2*np.pi,nu,endpoint=False); a=np.minimum(t,2*np.pi-t)
        op=1/(1+np.exp((a-1.12)/.045)); edge=-.70+(.50+.70)*op+.16*np.clip((a-2.2)/.9,0,1)
        def shell(o,e0):
            E=e0[None]+(np.pi/2-e0[None])*np.linspace(0,1,nv)[:,None]**1.1; T=np.repeat(t[None],nv,0); d=np.stack([np.sin(T)*np.cos(E),np.sin(E),-np.cos(T)*np.cos(E)],-1)
            r=np.maximum(gaussian_filter(cast(d.reshape(-1,3)).reshape(nv,nu),(2,3),mode=('nearest','wrap')),.098); return hc+d*(r+o)[...,None],T,E
        for o,k,e0 in((.036,14,edge),(.016,15,edge+.015)):
            V,T,E=shell(o,e0); g=grid(nu,nv,True); g=[q[::-1] for q in g] if k==15 else g; add(place(V.reshape(-1,3)),g,W,np.stack([T.ravel()*.13,20+E.ravel()*.13],1),k,var)
        Vo,_,_=shell(.036,edge); Vi,_,_=shell(.016,edge+.015); mid=(Vo[0]+Vi[0])/2+(Vo[0]-Vo[2])*.25
        ring=np.concatenate([Vo[0],mid,Vi[0]]); add(place(ring),grid(nu,3,True),W,np.stack([np.tile(t,3)*.13,np.repeat([21,21.01,21.02],nu)],1),5,var)
        n,m=41,9; A_=np.linspace(-1.2,1.2,n); Ev=np.linspace(-.42,.62,m); T,E=np.meshgrid(A_,Ev); d=np.stack([np.sin(T)*np.cos(E),np.sin(E),-np.cos(T)*np.cos(E)],-1); add(place((hc+d*(.150-.012*np.abs(T/1.2)**3)[...,None]).reshape(-1,3)),grid(n,m),W,np.stack([T.ravel()*.1,8+E.ravel()*.05],1),6,var)
        for s in(-1,1):
            c0=hc+np.array([s*.128,.012,-.035]); q=np.linspace(0,2*np.pi,20,endpoint=False); V=[]
            for rr,x in((.023,-.014),(.023,.008),(.019,.012),(.001,.012)): V.append(np.stack([np.full(20,c0[0]+s*x),c0[1]+np.sin(q)*rr,c0[2]+np.cos(q)*rr],1))
            add(place(np.concatenate(V)),grid(20,4,True),W,np.zeros((80,2)),5,var)
    helmet(lambda V:V,one('head'),2)
    rx,rz=axis_rot(np.array([1.,0,0]),-2.45),axis_rot(np.array([0,0,1.]),-.22); hand=GV[(GV[:,0]>0)&(GV[:,1]<.80)].mean(0); C=hand+np.array([.055,-.185,-.02])
    helmet(lambda V:(V-hc)@rx.T@rz.T+C,one('farmR'),1)
    for s in(-1,1):
        p0=(np.array([s*.118,-.05,.0])@rx.T@rz.T)+C; q=np.linspace(0,1,10)[:,None]; c=p0+(hand+np.array([0,-.012,0])-p0)*q; c[:,1]-=.02*np.sin(np.pi*q[:,0]); add(np.concatenate([c+[0,0,-.009],c+[0,0,.009]]),grid(10,2),one('farmR'),np.stack([np.tile(q[:,0]*.2,2),np.repeat([0,.018],10)],1),8,1)
# ---- boots, voxel-blended from the foot's hull
def boot(kind,var):
    for i,s in enumerate((-1,1)):
        ft=P[:13380][(R[:13380,11+i]>.5)&(P[:13380,1]<.12)]; gy=ft[:,1].min(); q=ft-[0,gy,0]; c_=q.mean(0); ski=kind==10
        obs=[]
        def ob(V,F): m=bpy.data.meshes.new('b'); m.from_pydata(np.asarray(V).tolist(),[],[list(map(int,f)) for f in F]); m.update(); o=bpy.data.objects.new('b',m); bpy.context.scene.collection.objects.link(o); obs.append(o)
        g=.017 if ski else .010; q2=(q-c_)*[1+2*g/.09,1+1.5*g/.08,1+2*g/.25]+c_; q2=np.concatenate([q2,q2+[0,.012,0]]); h=ConvexHull(q2); ob(q2[h.vertices],[[int(np.where(h.vertices==v)[0][0]) for v in (f if np.dot(np.cross(q2[f[1]]-q2[f[0]],q2[f[2]]-q2[f[0]]),q2[f].mean(0)-c_)>0 else f[::-1])] for f in h.simplices])
        an=np.array([s*.1,0,.012]); top=.24 if ski else .15; V=[]
        for k,yy in enumerate(np.linspace(.03,top,9)):
            r_=(.056+.004*k/8) if ski else (.049+.006*k/8); lean=-(yy-.08)*.22 if ski else -(yy-.08)*.05
            for j in range(24): t=2*np.pi*j/24; V.append([an[0]+np.cos(t)*r_*.92,yy,an[2]+lean+np.sin(t)*r_*1.12])
        ob(V,[f[::-1] for f in grid(24,9,True)]+[list(range(24)),[8*24+k for k in range(24)][::-1]])
        bpy.ops.object.select_all(action='DESELECT'); [o.select_set(True) for o in obs]; bpy.context.view_layer.objects.active=obs[0]; bpy.ops.object.join(); o=obs[0]
        bm=bmesh.new(); bm.from_mesh(o.data); bmesh.ops.recalc_face_normals(bm,faces=bm.faces); bm.to_mesh(o.data); bm.free()
        m=o.modifiers.new('r','REMESH'); m.mode='VOXEL'; m.voxel_size=.0065 if LV else .011; m=o.modifiers.new('s','SMOOTH'); m.factor=.5; m.iterations=8 if not ski else 5
        e=o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh(); n=len(e.vertices); co=np.zeros(n*3,np.float32); e.vertices.foreach_get('co',co); V=co.reshape(-1,3).astype(float); F=[list(p.vertices) for p in e.polygons]; bpy.data.objects.remove(o)
        base_=.024 if ski else .02; V[:,1]=np.maximum(V[:,1],.004); V[:,1]+=base_-.004+.0
        if not ski: # creases across the instep and a lace channel
            zf=V[:,2]-c_[2]; V[:,1]+=np.where((zf<-.02)&(V[:,1]>.06),.0016*np.sin(zf*330),0)
        w=np.zeros((n,13)); k=np.clip((V[:,1]-.10)/.12,0,1)*(.35 if ski else 1); w[:,11+i]=1-k; w[:,9+i]=k; add(V,F,w,np.stack([V[:,0]-an[0],V[:,2]],1)+[0,10],kind,var)
        # sole
        fp=(q2-c_)[:,[0,2]]*[1.03,1.02]+c_[[0,2]]; hh=fp[ConvexHull(fp).vertices]; m_=hh.mean(0); H2=ConvexHull(hh); t=np.linspace(0,2*np.pi,64,endpoint=False); d=np.stack([np.cos(t),np.sin(t)],1); den=H2.equations[:,:2]@d.T; num=-(H2.equations[:,2]+H2.equations[:,:2]@m_)[:,None]; rr=np.where(den>1e-6,num/np.where(den>1e-6,den,1),9).min(0); rr=gaussian_filter1d(rr,1.5,mode='wrap'); V=[];uv=[]
        for yy,o in((0,.0-.004),(.002,.002),(.012,.004),(.022,.003),(.031,.0005),(.034,-.006)):
            lug=.0025*(np.sin(t*26)>0)*(yy<.02)*(not ski); V.append(np.stack([m_[0]+d[:,0]*(rr+o-lug),np.full(64,yy+(.0 if ski else 0)),m_[1]+d[:,1]*(rr+o-lug)],1)); uv.append(np.stack([t*.1,11+np.full(64,yy)],1))
        F=grid(64,6,True)+[list(range(64))[::-1]]; add(np.concatenate(V),F,one('footL' if s<0 else 'footR'),np.concatenate(uv),5,var)
        if ski:
            for zz,yy,rx in((-.115,.098,.047),(-.06,.128,.052)):
                V=[];uv=[]; 
                for zo,o in((-.011,.0),(-.009,.004),(.009,.004),(.011,.0)):
                    for j in range(20): t_=np.pi*(j/19)*1.0; V.append([an[0]+np.cos(t_)*(rx+o),yy-.055+np.sin(t_)*(.058+o),zz+zo+.0]); uv.append([j*.01,12+zo])
                add(V,grid(20,4),one('footL' if s<0 else 'footR'),uv,11,var)
        else:
            for k in range(5):
                zz=-.088+k*.021; yy=.088+k*.0085; V=[];uv=[]
                for zo,o in((-.0024,0),(0,.003),(.0024,0)):
                    for j in range(9): x_=(j/8-.5)*.052; V.append([an[0]+x_,yy+base_+.004+o-(x_/.03)**2*.007,zz+zo+x_*.35*(1 if k%2 else -1)]); uv.append([x_,13])
                add(V,grid(9,3),one('footL' if s<0 else 'footR'),uv,8,var)
boot(4,1); boot(10,2)
if MECH:
    HF=[f for f in F0 if max(f)<13380 and P[f][:,1].min()>1.5]; hb=__import__('mathutils').bvhtree.BVHTree.FromPolygons(P.tolist(),[list(map(int,f)) for f in HF]); rn=np.random.RandomState(4)
    lip=P[[i for i in range(13380) if R[i,2]>.9 and abs(P[i,0])<.004 and P[i,1]<1.62]]; tip=P[:13380][(R[:13380,2]>.9)&(np.abs(P[:13380,0])<.006)&(P[:13380,1]>1.58)&(P[:13380,1]<1.66)]; nt=tip[tip[:,2].argmin()]; print('nose tip',nt); V=[];F=[];uv=[]
    for _ in range(1500):
        x=rn.uniform(-1,1); x=np.sign(x)*abs(x)**.85*.031; y=nt[1]-.0155-.10*abs(x)-rn.uniform(0,.0085); h=hb.ray_cast((x,y,-1),(0,0,1))
        if h[0] is None: continue
        p=np.array(h[0]); n=np.array(h[1]); n=n if n[2]<0 else -n; L=rn.uniform(.008,.013); d=np.array([np.sign(x)*(.25+abs(x)*22)+rn.normal(0,.2),-1,0]); d/=np.linalg.norm(d); w=np.cross(d,n); w/=np.linalg.norm(w); w*=.00038; b=len(V); sd=rn.rand()
        q1=p+d*L*.5+n*rn.uniform(.0018,.0036); q2=p+d*L+n*rn.uniform(.0004,.002)
        V+=[p-w,p+w,q1-w,q1+w,q2]; F+=[[b,b+1,b+3,b+2],[b+2,b+3,b+4]]; uv+=[[sd,20]]*5
    add(V,F,one('head'),uv,13)
np.save(f'/tmp/rl/parts_{sx}{"_mech" if MECH else "_guide" if GUIDE else ""}.npy',np.array(parts,dtype=object),allow_pickle=True)
print('parts',len(parts),'verts',sum(len(p['V']) for p in parts),'tris',sum((len(f)-2) for p in parts for f in p['F']))
if len(sys.argv)<3: exec(open('/tmp/a/py/export.py').read()); sys.exit()
COL={0:(.72,.17,.04),1:(.03,.045,.09),2:(.03,.25,.24),3:(.03,.03,.035),4:(.35,.2,.09),5:(.02,.02,.02),6:(.3,.12,.03),7:(.04,.04,.04),8:(.1,.1,.1),9:(.02,.02,.02),10:(.75,.75,.73),11:(.4,.4,.4),12:(.08,.08,.09),13:(.4,.38,.35)}
if GUIDE: COL.update({0:(.24,.06,.05),1:(.05,.05,.055),14:(.55,.52,.45),15:(.03,.03,.03)})
if MECH: COL.update({0:(.06,.09,.13),2:(.12,.12,.12)})
T='/tmp/a/ara/package/assets/textures/'
if len(sys.argv)>2:
    reset(); k=[i for i,f in enumerate(F0) if max(f)<13380 and P[f][:,1].min()>1.4]; mesh('body',P,[F0[i] for i in k],uv=np.concatenate([UV0[FU0[i]] for i in k]),tex=T+('skin_old_caucasian_male.jpg' if MECH else 'skin_young_caucasian_male2.jpg' if sx=='m' else 'skin_middleage_caucasian_female.jpg'),rough=.5)
    for f,tx,al in((f'proxies/eyes_high-poly.pack','eyes_grey.png',False),('proxies/eyebrows_eyebrow001.pack','eyebrows_eyebrow001.png',True),('proxies/eyelashes_eyelashes02.pack','eyelashes_eyelashes02.png',True))+((('proxies/hair_ponytail01.pack','hair_ponytail01.png',True),) if GUIDE else ()):
        m,a,V,r_,w=proxy(P,f); f_,fu=faces(a); u=a['uvs'].reshape(-1,2); mesh(f,V,f_,uv=np.concatenate([u[q] for q in fu]),tex=T+tx,alpha=al,rough=.2)
    v=int(sys.argv[2])
    for i,p in enumerate(parts):
        if p['var'] in(0,v): mesh(f'p{i}',p['V'],p['F'],col=COL[int(np.bincount(p['kind'].astype(int)).argmax())],rough=.15 if p['kind'][0]==6 else .6)
    render('/tmp/rl/t3',[((1.1,1.3,-3.),(0,.9,0),35),((.45,1.68,-1.1),(0,1.55,0),30),((.5,.45,-1.2),(0,.1,0),28),((-1.2,1.4,2.6),(0,1.1,0),30)],res=(420,620))
