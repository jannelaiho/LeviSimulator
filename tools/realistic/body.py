from pack import *
_b=None
def base():
    global _b
    if _b is None: _b=load('base.pack')
    return _b
_t=None
def target(name):
    global _t
    if _t is None: _t=load('targets.pack')
    m,a=_t; o,n,s=m['targets'][name]
    idx=np.cumsum(a['idx'][o:o+n].astype(np.int64))
    f=lambda k:((a[k+'lo'][o:o+n].astype(np.uint16)|(a[k+'hi'][o:o+n].astype(np.uint16)<<8)).cumsum(dtype=np.uint16).astype(np.int16))*s
    return idx,np.stack([f('x'),f('y'),f('z')],1)
def shape(mods):
    m,a=base(); P=a['positions'].reshape(-1,3).astype(np.float64).copy()
    for k,w in mods.items():
        i,d=target(k); P[i]+=d*w
    return P
def joint(P,name): return P[base()[0]['joints'][name]].mean(0)
def proxy(P,f,turn=(-1,1,-1.)):
    m,a=load(f); r=a['refs'].reshape(-1,3); w=a['weights'].reshape(-1,3); off=a['offsets'].reshape(-1,3)
    sc=np.array([abs(P[i,k]-P[j,k])/d for k,(i,j,d) in enumerate(m['scale'])])
    V=(P[r]*w[...,None]).sum(1)+off*sc*np.array(turn)
    return m,a,V,r,w
def faces(a):
    fv=a['faceVerts']; fu=a['faceUVs']
    if 'faceSizes' in a:
        s=a['faceSizes']; o=np.concatenate([[0],np.cumsum(s.astype(np.int64))]).astype(np.int64)
        return [fv[o[i]:o[i+1]] for i in range(len(s))],[fu[o[i]:o[i+1]] for i in range(len(s))]
    return list(fv.reshape(-1,4)),list(fu.reshape(-1,4))
def weights(n):
    a=base()[1]; W=np.zeros((n,len(base()[0]['bones'])))
    o=a['wOff']; r=np.repeat(np.arange(n),np.diff(o)); W[r,a['wBone']]=a['wVal']; return W
