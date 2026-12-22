import sys; from pose import *; from look import *
import scipy.sparse as sp
kind=sys.argv[1]; sexname=sys.argv[2]; P,R,A=posed(MALE if sexname=='m' else FEMALE)
F0=[f for f in faces(base()[1])[0] if max(f)<13380]
W13=R
def region(v):
    x,y,z=P[v]; r=R[v]; arm=r[3:7].sum()
    if kind=='jacket':
        if r[2]>.75: return False
        if arm>.5: return y>.905+0   # wrist sits at .895
        return y>.79 and r[7:].sum()<.93 or y>.92
    if kind=='pants': return arm<.35 and y<1.06 and y>.085 and r[11:].sum()<.9
reg=np.array([region(v) for v in range(13380)])
FF=[f for f in F0 if reg[f].all()]
# drop loose islands (tongue, eye sockets...)
par=list(range(13380))
def fd(a):
    while par[a]!=a: par[a]=par[par[a]]; a=par[a]
    return a
for f in FF:
    for q in f[1:]: par[fd(q)]=fd(f[0])
roots=[fd(f[0]) for f in FF]; best=max(set(roots),key=roots.count); FF=[f for f,r in zip(FF,roots) if r==best]
ids=np.unique(np.concatenate(FF)); mp=-np.ones(19158,int); mp[ids]=np.arange(len(ids)); FF=[mp[f] for f in FF]; V=P[ids].copy(); Wv=R[ids].copy()
def adj(n,FF):
    e=np.array([[f[i],f[(i+1)%len(f)]] for f in FF for i in range(len(f))]); M=sp.coo_matrix((np.ones(len(e)*2),(np.r_[e[:,0],e[:,1]],np.r_[e[:,1],e[:,0]])),(n,n)).tocsr(); M.data[:]=1
    ec={}
    for a,b in np.sort(e,1): ec[(a,b)]=ec.get((a,b),0)+1
    bd=np.zeros(n,bool); 
    for (a,b),c in ec.items():
        if c==1: bd[a]=bd[b]=True
    return M,bd
def normals(V,FF):
    N=np.zeros_like(V)
    for f in FF:
        p=V[f]; n=np.cross(p[2%len(f)]-p[0],p[-1]-p[1]); N[f]+=n
    return N/np.maximum(np.linalg.norm(N,axis=1,keepdims=True),1e-9)
M,bd=adj(len(V),FF); D=sp.diags(1/np.maximum(M.sum(1).A1,1))@M
S=V.copy()
for _ in range(14): S=S+.6*(D@S-S)*(~bd)[:,None]
N=normals(S,FF)
if np.mean(np.einsum('ij,ij->i',N,V-V.mean(0)))<0: N=-N
for _ in range(6): N=D@N
N/=np.maximum(np.linalg.norm(N,axis=1,keepdims=True),1e-9)
y=V[:,1]; arm=Wv[:,3:7].sum(1)
inner=np.maximum(0,np.einsum('ij,ij->i',V-S,N))
if kind=='jacket':
    off=.026*(1-arm)+.017*arm; off=np.where(arm<.3,off+.012*np.clip((1.05-y)/.2,0,1),off); off=np.where(y>1.47,.012+ (y-1.47)*.12,off)
else:
    off=.017+.02*np.clip((.5-y)/.4,0,1); off=np.where(y>.95,.012,off)
S=S+N*(inner+off)[:,None]
reset()
o=mesh(kind,S,FF); 
sub=o.modifiers.new('s','SUBSURF'); sub.levels=1 
dg=bpy.context.evaluated_depsgraph_get(); me=bpy.data.meshes.new_from_object(o.evaluated_get(dg)); o.modifiers.clear(); o.data=me
n=len(me.vertices); co=np.zeros(n*3,np.float32); me.vertices.foreach_get('co',co); co=co.reshape(-1,3); rest=np.stack([co[:,0],co[:,2],-co[:,1]],1)
body_f=[f for f in F0 if not(R[f][:,2].min()>.9 and kind=='pants')]
bo=mesh('b',P[:13380],body_f); c=bo.modifiers.new('c','COLLISION'); bo.collision.thickness_outer=.004; bo.collision.cloth_friction=8
FQ=[tuple(p.vertices) for p in me.polygons]; M2,bd2=adj(n,FQ)
D2=sp.diags(1/np.maximum(M2.sum(1).A1,1))@M2
pin=bd2.astype(float)
for _ in range(10 if kind=='jacket' else 6): pin=np.maximum(pin,.86*(D2@pin)) 
if kind=='jacket':
    pin=np.where(rest[:,1]>1.485,1,pin); lowhem=(rest[:,1]<.86)&(np.abs(rest[:,0])<.17+0) 
else: pin=np.where(rest[:,1]>.97,1,pin)
g=o.vertex_groups.new(name='pin')
for i in np.where(pin>.02)[0]: g.add([int(i)],float(min(1,pin[i]**1.5)),'REPLACE')
cl=o.modifiers.new('cl','CLOTH'); s=cl.settings; s.quality=5; s.mass=.18; s.tension_stiffness=s.compression_stiffness=22; s.shear_stiffness=8; s.bending_stiffness=.35 if kind=='jacket' else .5; s.air_damping=2
s.vertex_group_mass='pin'; s.pin_stiffness=1; s.shrink_min=-.085 if kind=='jacket' else -.075
cc=cl.collision_settings; cc.distance_min=.004; cc.use_self_collision=True; cc.self_distance_min=.005; cc.collision_quality=2
sc=bpy.context.scene; sc.frame_start=1; sc.frame_end=36; cl.point_cache.frame_end=36
import time; t=time.time()
for f in range(1,37): sc.frame_set(f)
dg=bpy.context.evaluated_depsgraph_get(); ev=o.evaluated_get(dg).to_mesh(); ev.vertices.foreach_get('co',c3:=np.zeros(n*3,np.float32)); c3=c3.reshape(-1,3)
out=np.stack([c3[:,0],c3[:,2],-c3[:,1]],1)
# keep the rim tidy, then a light smooth to lose simulation grain
for _ in range(2): out=out+.4*(D2@out-out)
print(kind,n,'verts',len(FQ),'quads',round(time.time()-t,1),'s','moved',np.linalg.norm(out-rest,axis=1).mean())
# weights: nearest body vertices
from scipy.spatial import cKDTree
bi=np.array([i for i in range(13380) if R[i,2]<.95]); d,ix=cKDTree(P[bi]).query(rest,k=6); w=1/(d+.004)**2; w/=w.sum(1,keepdims=True); Wn=(R[bi][ix]*w[...,None]).sum(1)
for _ in range(12): Wn=D2@Wn*.5+Wn*.5
np.savez(f'/tmp/rl/{kind}_{sexname}.npz',V=out,rest=rest,F=np.array([list(q) if len(q)==4 else list(q)+[q[-1]] for q in FQ]),W=Wn,bd=bd2)
