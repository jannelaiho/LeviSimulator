from PIL import Image
OUTD='/home/user/LeviSimulator/game/public/realistic/'; os.makedirs(OUTD,exist_ok=True)
T='/tmp/a/ara/package/assets/textures/'
def tri(F): return np.array([[f[0],f[i],f[i+1]] for f in F for i in range(1,len(f)-1)],np.uint32)
G={}
if not LV:
    def thin(p):
        n=len(p['F']); r=(.045 if n>2500 else (.12 if n>700 else (.35 if n>150 else 1))) if os.environ.get('FAR') else (.2 if n>2500 else (.35 if n>700 else 1))
        if r==1: return p
        m=bpy.data.meshes.new('d'); m.from_pydata(p['V'].tolist(),[],[list(map(int,f)) for f in p['F']]); m.update(); o=bpy.data.objects.new('d',m); bpy.context.scene.collection.objects.link(o); d=o.modifiers.new('d','DECIMATE'); d.ratio=r; e=o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh(); k=len(e.vertices); c=np.zeros(k*3,np.float32); e.vertices.foreach_get('co',c); c=c.reshape(-1,3).astype(float); _,ix=cKDTree(p['V']).query(c); F=[list(q.vertices) for q in e.polygons]; bpy.data.objects.remove(o)
        return dict(V=c,F=F,W=p['W'][ix],uv=p['uv'][ix],kind=p['kind'][ix],var=p['var'],flat=False)
    parts=[thin(p) for p in parts if not (p['kind'][0]==8 and len(p['V'])<40)]
# gear
V=np.concatenate([p['V'] for p in parts]); W=np.concatenate([p['W'] for p in parts]); uv=np.concatenate([p['uv'] for p in parts]); kind=np.concatenate([p['kind'] for p in parts]).astype(int); var=np.concatenate([np.full(len(p['V']),p['var']) for p in parts]); F=[];o=0
for p in parts: F+=[[int(q)+o for q in f] for f in p['F']]; o+=len(p['V'])
G['gear']=dict(V=V,W=W,uv=uv,kind=kind,var=var,F=F)
# head: everything above the collar, seams split by uv
hf=[i for i,f in enumerate(F0) if max(f)<13380 and P[f][:,1].max()>1.45 and R[f][:,3:7].max()<.05 and np.abs(P[f][:,0]).max()<.12]
def flat(P_,FL,FU,U,Wx,lv):
    key={};V=[];W=[];uv=[];F=[]
    for f,fu in zip(FL,FU):
        g=[]
        for a_,b_ in zip(f,fu):
            k=(int(a_),int(b_))
            if k not in key: key[k]=len(V); V.append(P_[a_]); W.append(Wx[a_]); uv.append(U[b_])
            g.append(key[k])
        F.append(g)
    return np.array(V),F,np.array(W),np.array(uv)
u0,v0=1270/2048,1-1750/2048; su,sv=778/2048,1400/2048
def head_mesh(lv):
    ids=np.unique(np.concatenate([F0[i] for i in hf])); mp=-np.ones(19158,int); mp[ids]=np.arange(len(ids)); V=P[ids]; FL=[mp[F0[i]] for i in hf]; W=R[ids]
    if not lv: return flat(V,FL,[FU0[i] for i in hf],UV0,W,0)
    m=bpy.data.meshes.new('h'); m.from_pydata(V.tolist(),[],[list(map(int,f)) for f in FL]); m.update(); l=m.uv_layers.new(name='u'); l.data.foreach_set('uv',np.concatenate([UV0[FU0[i]] for i in hf]).astype(np.float32).ravel()); o=bpy.data.objects.new('h',m); bpy.context.scene.collection.objects.link(o)
    for i in range(3): at=m.attributes.new(f'a{i}','FLOAT','POINT'); at.data.foreach_set('value',W[:,i].astype(np.float32))
    s=o.modifiers.new('s','SUBSURF'); s.levels=1; e=o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh(); n=len(e.vertices); c=np.zeros(n*3,np.float32); e.vertices.foreach_get('co',c); WW=np.zeros((n,13))
    for i in range(3): b=np.zeros(n,np.float32); e.attributes[f'a{i}'].data.foreach_get('value',b); WW[:,i]=b
    lu=np.zeros(len(e.loops)*2,np.float32); e.uv_layers[0].data.foreach_get('uv',lu); lu=lu.reshape(-1,2); FL=[];FU=[];U=[]; q={}
    for p in e.polygons:
        FL.append(list(p.vertices)); g=[]
        for li in p.loop_indices:
            k=(round(float(lu[li,0]),5),round(float(lu[li,1]),5)); 
            if k not in q: q[k]=len(U); U.append(k)
            g.append(q[k])
        FU.append(g)
    return flat(c.reshape(-1,3),FL,FU,np.array(U),WW,0)
V,F,W,uv=head_mesh(LV); uv=(uv-[u0,v0])/[su,sv]
G['skin']=dict(V=V,W=W,uv=uv,kind=np.zeros(len(V),int),var=np.zeros(len(V),int),F=F)
def prox(f,uvf):
    # unturned offsets tuck the eye's clear outer shell behind the iris; the game has no see-through cornea
    m,a,V,r_,w=proxy(P,f,(1,1,1.)) if 'eyes_' in f else proxy(P,f); f_,fu=faces(a); u=a['uvs'].reshape(-1,2); V,F,W,uv=flat(V,f_,fu,u,np.repeat(one('head')[None],len(V),0),0); return dict(V=V,W=W,uv=uvf(uv),kind=np.zeros(len(V),int),var=np.zeros(len(V),int),F=F)
G['eye']=prox('proxies/eyes_high-poly.pack' if LV else 'proxies/eyes_low-poly.pack',lambda u:u)
GUIDE=os.environ.get('WHO')=='guide'; at_=(lambda u,s,o:u*np.array(s)*[1,1/3]+np.array(o)*[1,1/3]+[0,2/3]) if GUIDE else (lambda u,s,o:u*np.array(s)+np.array(o))
br=prox('proxies/eyebrows_eyebrow001.pack' if sx=='m' else 'proxies/eyebrows_eyebrow006.pack',lambda u:at_(u,[.5,1],[0,0])); la=prox('proxies/eyelashes_eyelashes02.pack',lambda u:at_(u,[.5,1],[.5,0])); la['kind'][:]=1
n=len(br['V']); G['hair']={k:(np.concatenate([br[k],la[k]]) if k!='F' else br['F']+[[q+n for q in f] for f in la['F']]) for k in br}
if GUIDE:
    h=prox('proxies/hair_ponytail01.pack',lambda u:u*[1,2/3]); h['kind'][:]=2; h['V'][:,2]+=.03*np.clip((1.52-h['V'][:,1])/.06,0,1); k=np.clip((1.50-h['V'][:,1])/.06,0,1)[:,None]; h['W']=h['W']*(1-k)+one('torso')*k; g=G['hair']; n=len(g['V']); G['hair']={q:(np.concatenate([g[q],h[q]]) if q!='F' else g['F']+[[int(i)+n for i in f] for f in h['F']]) for q in g}
# occlusion, one bake with the walking set, one with the skiing set
def bake(var):
    reset(); obs=[]
    for k,g in G.items():
        if k in('eye','hair'): continue
        keep=(g['var']==0)|(g['var']==var); F=[f for f in g['F'] if keep[f].all()]; obs.append((k,keep,mesh(k,g['V'],F)))
    bpy.context.scene.world=bpy.data.worlds.new('w'); bpy.context.scene.world.light_settings.distance=.35
    sc=bpy.context.scene; sc.render.engine='CYCLES'; sc.cycles.samples=48; sc.render.bake.target='VERTEX_COLORS'; res={}
    for k,keep,o in obs:
        at=o.data.color_attributes.new('ao','FLOAT_COLOR','POINT'); o.data.color_attributes.active_color=at
        bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active=o; bpy.ops.object.bake(type='AO')
        c=np.zeros(len(g_:=o.data.vertices)*4,np.float32); at.data.foreach_get('color',c); res[k]=(keep,c.reshape(-1,4)[:,0])
    return res
b1,b2=bake(1),bake(2)
head=dict(groups={}); buf=b''
def put(a):
    global buf; o=len(buf); buf+=a.tobytes(); buf+=b'\0'*(-len(buf)%4); return o
for k,g in G.items():
    n=len(g['V']); t=tri(g['F']); fn=np.cross(g['V'][t[:,1]]-g['V'][t[:,0]],g['V'][t[:,2]]-g['V'][t[:,0]]); N=np.zeros((n,3)); [np.add.at(N,t[:,i],fn) for i in range(3)]
    # weld normals across uv seams
    ky=np.unique(np.round(g['V'],5),axis=0,return_inverse=True)[1].ravel() if k in('skin','eye') else np.arange(n); S=np.zeros((ky.max()+1,3)); np.add.at(S,ky,N); N=S[ky]; N/=np.maximum(np.linalg.norm(N,axis=1,keepdims=True),1e-9)
    if k=='eye' and np.einsum('ij,ij->i',N,g['V']-np.where(g['V'][:,:1]<0,g['V'][g['V'][:,0]<0].mean(0),g['V'][g['V'][:,0]>=0].mean(0))).mean()<0: N=-N; t=t[:,::-1]
    ao=np.ones(n)
    if k in b1: ao=np.where(g['var']==2,b2[k][1],b1[k][1])
    ix=np.argsort(-g['W'],1)[:,:4]; w=np.take_along_axis(g['W'],ix,1); w/=np.maximum(w.sum(1,keepdims=True),1e-9); wb=np.round(w*255).astype(np.uint8)
    q=np.round(np.clip(g['V'],-3,3)/3*32767).astype('<i2'); q=np.concatenate([q,np.zeros((n,1),'<i2')],1)
    head['groups'][k]=dict(n=n,i=int(t.size),pos=put(q),nor=put(np.concatenate([np.round(N*127).astype(np.int8),np.zeros((n,1),np.int8)],1)),uv=put(g['uv'].astype('<f4')),bi=put(ix.astype(np.uint8)),bw=put(wb),tag=put(np.stack([g['kind'],g['var'],np.round(np.clip(ao,0,1)*255),np.zeros(n)],1).astype(np.uint8)),idx=put(t.astype('<u4').ravel()))
name="person-mech" if MECH else "person-guide" if GUIDE else f"person-{sx}{'' if LV else '-far' if os.environ.get('FAR') else '-lite'}"
open(OUTD+name+'.bin','wb').write(buf); json.dump(head,open(OUTD+name+'.json','w'))
if MECH: Image.open(T+'skin_old_caucasian_male.jpg').convert('RGB').crop((1270,350,2048,1750)).resize((768,1024),Image.LANCZOS).save(OUTD+'skin-mech.jpg',quality=90)
elif GUIDE:
    a_,b_=[Image.open(T+f'skin_{q}_caucasian_female{e}.jpg').convert('RGB').crop((1270,350,2048,1750)).resize((768,1024),Image.LANCZOS) for q,e in(('young','2_bare'),('middleage','_bare'))]; Image.blend(a_,b_,.8).save(OUTD+'skin-guide.jpg',quality=90)
    at=Image.new('RGBA',(1024,1536)); at.paste(Image.open(T+'eyebrows_eyebrow006.png').convert('RGBA').resize((512,512)),(0,0)); at.paste(Image.open(T+'eyelashes_eyelashes02.png').convert('RGBA').resize((512,512)),(512,0)); at.paste(Image.open(T+'hair_ponytail01.png').convert('RGBA').resize((1024,1024),Image.LANCZOS),(0,512)); at.save(OUTD+'hair-guide.png')
elif LV or sx=='f':
    sk='young_caucasian_male2' if sx=='m' else 'young_caucasian_female2'
    Image.open(T+f'skin_{sk}.jpg').convert('RGB').crop((1270,350,2048,1750)).resize((768,1024),Image.LANCZOS).save(OUTD+f'skin-{sx}.jpg',quality=88)
    if sx=='m':
        Image.open(T+'eyes_grey.png').convert('RGB').resize((512,512),Image.LANCZOS).save(OUTD+'eye.jpg',quality=90)
        at=Image.new('RGBA',(1024,512)); at.paste(Image.open(T+'eyebrows_eyebrow001.png').convert('RGBA'),(0,0)); at.paste(Image.open(T+'eyelashes_eyelashes02.png').convert('RGBA'),(512,0)); at.save(OUTD+'brow.png')
print(name,len(buf)/1e6,'MB',{k:(g['n'],g['i']//3) for k,g in head['groups'].items()})
