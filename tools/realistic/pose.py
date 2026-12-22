"""Posed body in rig space: metres, y up, facing -z, arms and legs straight down, joints on the rig's pivots."""
from body import *
BN=['pelvis','torso','head','uarmL','uarmR','farmL','farmR','thighL','thighR','shinL','shinR','footL','footR']
HIPX,SHX=.1,.178
J={'pelvis':(0,.92,0),'torso':(0,.97,0),'head':(0,1.53,0),
 'uarm':(SHX,1.42,0),'farm':(SHX,1.14,0),'thigh':(HIPX,.92,0),'shin':(HIPX,.50,0),'foot':(HIPX,.08,0)}
def rigj(b):
    if b[-1] in 'LR' : x,y,z=J[b[:-1]]; return np.array([-x if b[-1]=='L' else x,y,z])
    return np.array(J[b],float)
def grp(n):
    s=n[-1] if n[-2:] in('.L','.R') else ''
    k=n.split('.')[0]
    if k.startswith(('root','pelvis')): return {'pelvis':1}
    if k=='spine05': return {'pelvis':.75,'torso':.25}
    if k=='spine04': return {'pelvis':.3,'torso':.7}
    if k.startswith(('spine','breast','clavicle','shoulder','neck01')): return {'torso':1}
    if k=='neck02': return {'torso':.6,'head':.4}
    if k=='neck03': return {'torso':.2,'head':.8}
    if k.startswith('upperarm'): return {'uarm'+s:1}
    if k.startswith(('lowerarm','wrist','finger','metacarpal')): return {'farm'+s:1}
    if k.startswith('upperleg'): return {'thigh'+s:1}
    if k.startswith('lowerleg'): return {'shin'+s:1}
    if k.startswith(('foot','toe')): return {'foot'+s:1}
    return {'head':1}
def rot_between(a,b):
    a=a/np.linalg.norm(a); b=b/np.linalg.norm(b); v=np.cross(a,b); c=a@b
    K=np.array([[0,-v[2],v[1]],[v[2],0,-v[0]],[-v[1],v[0],0]]); return np.eye(3)+K+K@K/(1+c)
def axis_rot(ax,t):
    ax=ax/np.linalg.norm(ax); K=np.array([[0,-ax[2],ax[1]],[ax[2],0,-ax[0]],[-ax[1],ax[0],0]]); return np.eye(3)+np.sin(t)*K+(1-np.cos(t))*K@K
def rig_weights():
    B=[b['name'] for b in base()[0]['bones']]; W=weights(19158); R=np.zeros((19158,13))
    for i,n in enumerate(B):
        for k,w in grp(n).items(): R[:,BN.index(k)]+=W[:,i]*w
    return R/np.maximum(R.sum(1,keepdims=True),1e-9),W,B
def posed(mods,S=.1,curl=(32,38,26),out_a=0.):
    P=shape(mods); R,W,B=rig_weights()
    P0=P.copy()
    # fingers first, in the model's own pose
    for s in 'LR':
        palm=np.cross(joint(P0,f'finger2-1.{s}____head')-joint(P0,f'wrist.{s}____head'),joint(P0,f'finger5-1.{s}____head')-joint(P0,f'wrist.{s}____head'))
        if s=='R': palm=-palm
        thumb=joint(P0,f'finger1-3.{s}____head')-joint(P0,f'finger2-1.{s}____head')
        for f in range(1,6):
            T=np.eye(4)
            fd=joint(P0,f'finger{f}-3.{s}____tail')-joint(P0,f'finger{f}-1.{s}____head')
            ax=np.cross(palm,fd)
            for k in range(3):
                h=joint(P0,f'finger{f}-{k+1}.{s}____head'); a=np.radians(curl[k]*(.45 if f==1 else 1))
                M=np.eye(4); r=axis_rot(ax,a); M[:3,:3]=r; M[:3,3]=h-r@h; T=T@M
                w=W[:,B.index(f'finger{f}-{k+1}.{s}')][:,None]
                P+=w*((P0@T[:3,:3].T+T[:3,3])-P0)
    P=P@np.diag([-1,1,-1.]); jn=lambda n:joint(P0,n)*np.array([-1,1,-1.])
    out=np.zeros_like(P); gy=P0[:13380,1].min()
    A={}
    def seg(b,h,t,rh,rt,s):
        # rotate h->t onto rh->rt; stretch along the bone, scale s across
        d=t-h; r=rot_between(d,rt-rh); L=np.linalg.norm(rt-rh)/np.linalg.norm(d); ax=(rt-rh)/np.linalg.norm(rt-rh)
        Sm=np.eye(3)*s+np.outer(ax,ax)*(L-s); A[b]=(Sm@r,rh-Sm@r@h)
    for s in 'LR':
        sh,el,wr=[jn(f'{n}.{s}____head') for n in('upperarm01','lowerarm01','wrist')]
        dr=np.array([(-1 if s=='L' else 1)*np.sin(out_a),-np.cos(out_a),0]); e1=rigj('uarm'+s)+.28*dr
        seg('uarm'+s,sh,el,rigj('uarm'+s),e1,S)
        seg('farm'+s,el,wr,e1,e1+.245*dr,S*.99)
        hp,kn,ft=[jn(f'{n}.{s}____head') for n in('upperleg01','lowerleg01','foot')]
        ank=ft.copy(); ank[1]=gy+.62
        seg('thigh'+s,hp,kn,rigj('thigh'+s),rigj('shin'+s),S)
        seg('shin'+s,kn,ank,rigj('shin'+s),rigj('foot'+s),S)
        yaw=axis_rot(np.array([0,1.,0]),(-1 if s=='L' else 1)*-.08)
        A['foot'+s]=(yaw*S,rigj('foot'+s)-yaw@ank*S)
    hp=(jn('upperleg01.L____head')+jn('upperleg01.R____head'))/2; sh=(jn('upperarm01.L____head')+jn('upperarm01.R____head'))/2
    ky=(1.42-.92)/(sh[1]-hp[1]); D=np.diag([S,ky,S])
    A['pelvis']=A['torso']=(D,np.array([0,.92-ky*hp[1],-S*(hp[2]*.5+sh[2]*.5)]))
    nk=jn('neck02____head'); y1=(D@nk+A['torso'][1])
    A['head']=(np.eye(3)*S,y1-S*nk)
    for i,b in enumerate(BN):
        if R[:,i].any(): M,t=A[b]; out+=R[:,i:i+1]*(P@M.T+t)
    return out,R,A
MALE={'macrodetails/caucasian-male-young':1,'macrodetails/universal-male-young-averagemuscle-averageweight':1,'macrodetails/proportions/male-young-averagemuscle-averageweight-idealproportions':.4,'expression/units/caucasian/mouth-corner-puller':.3,'expression/units/caucasian/eye-left-slit':.25,'expression/units/caucasian/eye-right-slit':.25}
FEMALE={'macrodetails/caucasian-female-young':1,'macrodetails/universal-female-young-averagemuscle-averageweight':1,'macrodetails/proportions/female-young-averagemuscle-averageweight-idealproportions':.4,'expression/units/caucasian/mouth-corner-puller':.35}

import os
if os.environ.get('WHO')=='mech':
    MALE={'macrodetails/caucasian-male-old':.85,'macrodetails/caucasian-male-young':.15,'macrodetails/universal-male-old-averagemuscle-averageweight':.45,'macrodetails/universal-male-old-averagemuscle-maxweight':.55,
      'head/head-age-incr':.35,'eyes/l-eye-bag-incr':.6,'eyes/r-eye-bag-incr':.45,'ears/l-ear-scale-incr':.5,'ears/r-ear-scale-incr':.5,'ears/r-ear-wing-incr':.45,'ears/l-ear-wing-incr':.3,'cheek/l-cheek-volume-incr':.3,'cheek/r-cheek-volume-incr':.15,
      'expression/units/caucasian/eye-left-slit':.45,'expression/units/caucasian/eye-right-slit':.3}

if os.environ.get('WHO')=='guide':
    FEMALE={'macrodetails/caucasian-female-young':.8,'macrodetails/caucasian-female-old':.2,'macrodetails/universal-female-young-averagemuscle-averageweight':1,
      'head/head-square':.35,'chin/chin-width-incr':.25,'chin/chin-prominent-incr':.25,'nose/nose-hump-incr':.45,'nose/nose-scale-vert-incr':.3,'nose/nose-width2-incr':.25,'nose/nose-trans-in':.3,
      'eyes/l-eye-bag-incr':.45,'eyes/r-eye-bag-incr':.35,'cheek/l-cheek-bones-incr':.3,'cheek/r-cheek-bones-incr':.3,'cheek/r-cheek-volume-incr':.15,'ears/l-ear-wing-incr':.25,
      'expression/units/caucasian/eye-left-slit':.05,'expression/units/caucasian/eye-right-slit':.15,'expression/units/caucasian/mouth-compression':.25,'expression/units/caucasian/eyebrows-right-inner-up':.15}
