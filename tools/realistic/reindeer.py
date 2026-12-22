import numpy as np, base64, bpy
from skimage.measure import marching_cubes
from scipy.ndimage import map_coordinates, gaussian_filter
rs=np.random.RandomState(3); d=.055
lo=np.array([-3.5,-.1,-4.5]); hi=np.array([3.5,9.6,5.4]); n=((hi-lo)/d).astype(int)
g=np.stack(np.meshgrid(*[lo[i]+d*np.arange(n[i]) for i in range(3)],indexing='ij'),-1).astype(np.float32)
def cap(a,b,ra,rb):
    a,b=np.array(a,np.float32),np.array(b,np.float32); ab=b-a; t=np.clip(((g-a)@ab)/(ab@ab),0,1); return np.linalg.norm(g-a-t[...,None]*ab,axis=-1)-(ra+(rb-ra)*t)
def ell(c,r): r=np.array(r,np.float32); q=(g-np.array(c,np.float32))/r; k=np.linalg.norm(q,axis=-1); return (k-1)*r.min()
def sm(a,b,k): h=np.clip(.5+.5*(b-a)/k,0,1); return b*(1-h)+a*h-k*h*(1-h)
f=ell((0,3.45,-.1),(1.12,1.05,2.3))
f=sm(f,ell((0,3.55,1.35),(1.05,1.25,1.15)),.5); f=sm(f,ell((0,3.6,-1.6),(1.05,1.05,1.0)),.5)
f=sm(f,cap((0,3.9,1.7),(0,5.4,3.05),.82,.46),.5); f=sm(f,cap((0,3.3,2.2),(0,4.6,2.95),.42,.3),.4)
f=sm(f,cap((0,5.75,3.05),(0,5.6,3.75),.47,.42),.25); f=sm(f,cap((0,5.6,3.7),(0,5.35,4.6),.36,.25),.2)
f=sm(f,cap((0,3.9,-2.45),(0,3.5,-2.8),.24,.12),.2)
for s in(-1,1):
    f=sm(f,cap((s*.35,5.95,2.95),(s*.95,6.1,2.7),.16,.05),.1)
    f=sm(f,cap((s*.62,3.1,1.5),(s*.72,2.0,1.65),.5,.27),.3); f=sm(f,cap((s*.72,2.0,1.65),(s*.72,.95,1.55),.26,.25),.12)
    f=sm(f,cap((s*.62,3.2,-1.6),(s*.75,2.15,-1.35),.62,.32),.3); f=sm(f,cap((s*.75,2.15,-1.35),(s*.75,.95,-1.75),.28,.26),.12)
    B=[(.22,6.1,2.95),(.6,6.7,2.5),(1.15,7.3,2.1),(1.6,8.0,2.1),(1.75,8.75,2.5),(1.55,9.2,2.95)]
    for a,b,r0,r1 in zip(B,B[1:],[.21,.2,.19,.17,.15],[.2,.19,.17,.15,.1]): f=sm(f,cap((s*a[0],*a[1:]),(s*b[0],*b[1:]),r0,r1),.08)
    for a,b in[((.6,6.7,2.5),(.7,6.95,3.35)),((.4,6.4,2.7),(.25,6.6,3.6)),((1.6,8.0,2.1),(1.9,8.45,1.45)),((1.75,8.75,2.5),(2.15,9.2,2.35)),((1.72,8.5,2.35),(1.95,9.1,2.9))]: f=sm(f,cap((s*a[0],*a[1:]),(s*b[0],*b[1:]),.16,.1),.08)
q=np.abs(g-np.array([0,.4,0],np.float32))-np.array([3.0,.42,4.0],np.float32); base=np.linalg.norm(np.maximum(q,0),axis=-1)+np.minimum(q.max(-1),0)-.14
f=sm(f,base,.35)
for sg,am in((14,.55),(5,.10),(2,.028)): z=gaussian_filter(rs.randn(*n).astype(np.float32),sg); f+=z/z.std()*am*.13*(1 if sg<14 else .35)
V,F,_,_=marching_cubes(f,0); W=V*d+lo
m=bpy.data.meshes.new('r'); m.from_pydata(W.tolist(),[],F.tolist()); m.update(); o=bpy.data.objects.new('r',m); bpy.context.scene.collection.objects.link(o)
D=o.modifiers.new('d','DECIMATE'); D.ratio=16000/len(F); e=o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh(); k=len(e.vertices); c=np.zeros(k*3,np.float32); e.vertices.foreach_get('co',c); c=c.reshape(-1,3); e.calc_loop_triangles(); T=np.array([t.vertices[:] for t in e.loop_triangles])
S=lambda p: map_coordinates(f,((p-lo)/d).T,order=1,mode='nearest')
gr=np.stack([S(c+np.eye(3)[i]*.05)-S(c-np.eye(3)[i]*.05) for i in range(3)],-1); gr/=np.linalg.norm(gr,axis=-1,keepdims=True)+1e-9
ao=np.clip(np.mean([S(c+gr*h)/h for h in(.15,.35,.7)],0),.25,1)
a,b,cc=[c[T[:,i]] for i in range(3)]; nn=np.cross(b-a,cc-a)
if (nn*gr[T[:,0]]).sum()<0: T=T[:,::-1]
P=np.round(c/12*32767).astype('<i2'); buf=np.array([k,len(T)],'<u4').tobytes()+P.tobytes()+(ao*255).astype('u1').tobytes()+b'\0'*((-(8+k*7))%2)+T.astype('<u2').tobytes()
print(k,len(T),len(buf),c.min(0),c.max(0))
open('/home/user/LeviSimulator/game/src/realistic/reindeerMesh.ts','w').write('export const REINDEER_MESH =\n  "'+base64.b64encode(buf).decode()+'";\n')
