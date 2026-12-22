import sys; from pose import *; from look import *
import scipy.sparse as sp, time
from scipy.spatial import ConvexHull,cKDTree
sx=sys.argv[1]; MOD=MALE if sx=='m' else FEMALE; OUT=.75
Pa,R,_=posed(MOD,out_a=OUT); P,_,_=posed(MOD)
F0=[f for f in faces(base()[1])[0] if max(f)<13380]
reset()
b=mesh('b',Pa[:13380],F0); N=np.zeros(13380*3); b.data.vertices.foreach_get('normal',N); 
arm=R[:13380,3:7].sum(1); y=Pa[:13380,1]
sel=(R[:13380,2]<.97)&(y>.95)|(arm>.3)
off=.030*(1-arm)+.019*arm+.004*np.clip((1.14-P[:13380,1])/.2,0,1)*arm
off=np.where((y>1.45)&(arm<.3),.013,off)
co=B(Pa[:13380])+N.reshape(-1,3)*off[:,None]; b.data.vertices.foreach_set('co',co.ravel())
# torso: convex slices
rings=[];na=72; T=(arm<.35)&(R[:13380,2]<.3)
ys=np.linspace(.70,1.33,26)
for yy in ys:
    q=Pa[:13380][T&(np.abs(y-yy)<.03)][:,[0,2]]; h=q[ConvexHull(q).vertices]; c=np.array([0,(h[:,1].max()+h[:,1].min())/2]); a=np.linspace(0,2*np.pi,na,endpoint=False); d=np.stack([np.cos(a),np.sin(a)],1)
    r=[]
    H=ConvexHull(q)
    for dd in d:
        den=H.equations[:,:2]@dd; num=-(H.equations[:,2]+H.equations[:,:2]@c); r.append((num[den>1e-6]/den[den>1e-6]).min())
    rings.append((c,np.array(r)))
Rr=np.array([r for _,r in rings]); 
from scipy.ndimage import gaussian_filter
Rr=gaussian_filter(Rr,(2,1.5),mode=('nearest','wrap')); cz=gaussian_filter(np.array([c[1] for c,_ in rings]),2)
ease=np.interp(ys,[.7,.95,1.1,1.33],[.034,.036,.034,.010]); 
LV=[];LF=[]
for i,yy in enumerate(ys):
    for k in range(na): t=2*np.pi*k/na; LV.append([(Rr[i,k]+ease[i])*np.cos(t),yy,cz[i]+(Rr[i,k]+ease[i])*np.sin(t)])
for i in range(len(ys)-1):
    for k in range(na): k2=(k+1)%na; LF.append([i*na+k,i*na+k2,(i+1)*na+k2,(i+1)*na+k])
LF+= [list(range(na))[::-1],[ (len(ys)-1)*na+k for k in range(na)]]
l=mesh('l',LV,LF)
bpy.ops.object.select_all(action='DESELECT'); b.select_set(True); l.select_set(True); bpy.context.view_layer.objects.active=b; bpy.ops.object.join()
m=b.modifiers.new('r','REMESH'); m.mode='VOXEL'; m.voxel_size=.0115; m.use_smooth_shade=True
m=b.modifiers.new('s','SMOOTH'); m.factor=.5; m.iterations=9
dg=bpy.context.evaluated_depsgraph_get(); me=b.evaluated_get(dg).to_mesh(); n=len(me.vertices); co=np.zeros(n*3,np.float32); me.vertices.foreach_get('co',co); co=co.reshape(-1,3); V=np.stack([co[:,0],co[:,2],-co[:,1]],1); FQ=[tuple(p.vertices) for p in me.polygons]
bi=np.array([i for i in range(13380) if R[i,2]<.98]); 
def wts(Q,src,k=6):
    d,ix=cKDTree(src[bi]).query(Q,k=k); w=1/(d+.004)**2; w/=w.sum(1,keepdims=True); return (R[bi][ix]*w[...,None]).sum(1)
W=wts(V,Pa)
def adj(n,FF):
    e=np.array([[f[i],f[(i+1)%len(f)]] for f in FF for i in range(len(f))]); M=sp.coo_matrix((np.ones(len(e)*2),(np.r_[e[:,0],e[:,1]],np.r_[e[:,1],e[:,0]])),(n,n)).tocsr(); M.data[:]=1
    k=np.sort(e,1); u,c=np.unique(k,axis=0,return_counts=True); bd=np.zeros(n,bool); bd[u[c==1].ravel()]=True; return M,bd
def keep(fn):
    global V,W,FQ
    f=np.array(fn); fq=[q for q in FQ if f[list(q)].all()]
    M,_=adj(len(V),fq); nc,lab=sp.csgraph.connected_components(M); u=np.concatenate([list(q) for q in fq]); big=np.bincount(lab[u]).argmax(); fq=[q for q in fq if lab[q[0]]==big]
    ids=np.unique(np.concatenate([list(q) for q in fq])); mp=-np.ones(len(V),int); mp[ids]=np.arange(len(ids)); V=V[ids];W=W[ids];FQ=[tuple(mp[list(q)]) for q in fq]
D=lambda W,s:W[:,3+s]+W[:,5+s]
for _ in range(10): pass
M,_=adj(len(V),FQ); Dm=sp.diags(1/np.maximum(M.sum(1).A1,1))@M
for _ in range(8): W=.5*W+.5*(Dm@W)
sh=[rigj('uarmL'),rigj('uarmR')]; dirs=[np.array([-np.sin(OUT),-np.cos(OUT),0]),np.array([np.sin(OUT),-np.cos(OUT),0])]
wl=np.max([np.where(W[:,3+i]+W[:,5+i]>.6,(V-sh[i])@dirs[i],-1) for i in(0,1)],0)
A_=W[:,3:7].sum(1)
keep(np.where(A_>.6,wl<.515,(V[:,1]>.79)&~((V[:,1]>1.475)&(np.hypot(V[:,0]*.9,V[:,2]-.01)<.084))&(V[:,1]<1.53)))
# lower the arms
Vn=np.zeros_like(V); arms=[W[:,3]+W[:,5],W[:,4]+W[:,6]]; rest=1-arms[0]-arms[1]
Vn=V*rest[:,None]
for i in(0,1):
    r=axis_rot(np.array([0,0,1.]),OUT if i==0 else -OUT); Vn+=arms[i][:,None]*((V-sh[i])@r.T+sh[i])
restV=V.copy(); V=Vn; n=len(V)
M,bd=adj(n,FQ); Dm=sp.diags(1/np.maximum(M.sum(1).A1,1))@M
for _ in range(4): V=np.where(bd[:,None],V,V+.4*(Dm@V-V))
print('verts',n,flush=True)
reset(); o=mesh('j',restV,FQ); k0=o.shape_key_add(name='rest'); k1=o.shape_key_add(name='start')
# simulate from the lowered pose, with the arms-out shape as the cloth's rest shape
o.shape_key_clear(); o.data.vertices.foreach_set('co',B(V).astype(np.float32).ravel())
rk=o.shape_key_add(name='Basis'); r2=o.shape_key_add(name='restshape'); r2.data.foreach_set('co',B(restV).astype(np.float32).ravel()); r2.value=0
bo=mesh('b',P[:13380],F0); bo.modifiers.new('c','COLLISION'); bo.collision.thickness_outer=.012; bo.collision.cloth_friction=6
pin=bd.astype(float)
for _ in range(5): pin=np.maximum(pin,.8*(Dm@pin))
hem=(V[:,1]<.83)&(W[:,3:7].sum(1)<.5); pin=np.where(hem,pin*.55,pin); pin=np.where((V[:,1]>1.46)&(np.abs(V[:,0])<.11)&(W[:,3:7].sum(1)<.5),1,pin)
g=o.vertex_groups.new(name='pin')
for i in np.where(pin>.02)[0]: g.add([int(i)],float(min(1,pin[i]**1.5)),'REPLACE')
cl=o.modifiers.new('cl','CLOTH'); s=cl.settings; s.quality=6; s.mass=.16; s.tension_stiffness=s.compression_stiffness=25; s.shear_stiffness=10; s.bending_stiffness=.6; s.air_damping=2
s.vertex_group_mass='pin'; s.pin_stiffness=1; s.shrink_min=-.05; s.rest_shape_key=r2; s.use_dynamic_mesh=False
cc=cl.collision_settings; cc.distance_min=.006; cc.use_self_collision=True; cc.self_distance_min=.006; cc.collision_quality=2
sc=bpy.context.scene; N_=30; sc.frame_start=1; sc.frame_end=N_; cl.point_cache.frame_end=N_; t=time.time()
for f in range(1,N_+1):
    sc.frame_set(f)
    if time.time()-t>75: print('cut at',f); break
dg=bpy.context.evaluated_depsgraph_get(); ev=o.evaluated_get(dg).to_mesh(); c3=np.zeros(n*3,np.float32); ev.vertices.foreach_get('co',c3); c3=c3.reshape(-1,3); out=np.stack([c3[:,0],c3[:,2],-c3[:,1]],1)
for _ in range(2): out=out+.35*(Dm@out-out)
print('sim',round(time.time()-t,1),'moved',np.linalg.norm(out-V,axis=1).mean())
np.savez(f'/tmp/rl/jacket_{sx}.npz',V=out,rest=restV,F=np.array([list(q) if len(q)==4 else list(q)+[q[-1]] for q in FQ]),W=W,bd=bd)
