import sys, collections
from glbio import *
src, dst = sys.argv[1], sys.argv[2]
g=GLB(src); j=g.j
p=j['meshes'][0]['primitives'][0]
P=g.read(p['attributes']['POSITION']); J=g.read(p['attributes']['JOINTS_0']).astype(int); W=g.read(p['attributes']['WEIGHTS_0'])
IDX=g.read(p['indices']).astype(int).reshape(-1,3)
skin=j['skins'][0]; joints=skin['joints']
names=[j['nodes'][k]['name'].replace('mixamorig:','') for k in joints]; idx={n:i for i,n in enumerate(names)}
NB=len(names)
IBM=g.read(skin['inverseBindMatrices']).reshape(-1,4,4)
world={names[i]:np.linalg.inv(IBM[i].T) for i in range(NB)}
parent={}
for i,k in enumerate(joints):
    for c in j['nodes'][k].get('children',[]):
        if c in joints: parent[names[joints.index(c)]]=names[i]
newW=dict(world)
def unit(v): return v/np.linalg.norm(v)
def swing(a,b):
    a=unit(a); b=unit(b); v=np.cross(a,b); c=np.dot(a,b)
    if c<-0.9999: return -np.eye(3)
    vx=np.array([[0,-v[2],v[1]],[v[2],0,-v[0]],[-v[1],v[0],0]])
    return np.eye(3)+vx+vx@vx/(1+c)
def setBone(n,pos,newDir=None):
    M=newW[n].copy(); R=M[:3,:3]
    if newDir is not None: R=swing(R[:,1],newDir)@R
    M[:3,:3]=R; M[:3,3]=pos; newW[n]=M
def children(n): return [c for c,pp in parent.items() if pp==n]

full=np.zeros((len(P),NB))
for k in range(4): full[np.arange(len(P)),J[:,k]]+=W[:,k]
dom=full.argmax(1); dn=np.array(names)[dom]
report=[]
for side in ['Left','Right']:
    reg=np.isin(dn,[n for n in names if n.startswith(side+'Arm') or n.startswith(side+'ForeArm') or n.startswith(side+'Hand')])
    A=world[side+'Arm'][:3,3]
    ax=unit(world[side+'HandMiddle3'][:3,3]-A)
    for _ in range(2):
        s=(P[reg]-A)@ax; T=P[reg][s.argmax()]; ax=unit(T-A)
    s=(P[reg]-A)@ax; L=s.max(); sn=s/L
    bins=np.linspace(0,1,51); cen=[]; rad=[]
    for b0,b1 in zip(bins[:-1],bins[1:]):
        m=(sn>=b0)&(sn<b1); pts=P[reg][m]
        if len(pts)<3: cen.append(cen[-1] if cen else A); rad.append(rad[-1] if rad else 0); continue
        c=pts.mean(0); cen.append(c); rad.append(np.linalg.norm(pts-c,axis=1).mean())
    cen=np.array(cen); rad=np.array(rad); mids=(bins[:-1]+bins[1:])/2
    win=(mids>0.6)&(mids<0.85); sw=mids[win][rad[win].argmin()]
    at=lambda s_: cen[min(49,int(s_*50))]
    E=at(0.55*sw); H=at(sw); END=at(0.96)
    oldLenArm=np.linalg.norm(world[side+'ForeArm'][:3,3]-A)
    report.append(f"{side}: L={L:.3f} wrist s={sw:.2f} upper {oldLenArm:.3f}->{np.linalg.norm(E-A):.3f} fore {np.linalg.norm(world[side+'Hand'][:3,3]-world[side+'ForeArm'][:3,3]):.3f}->{np.linalg.norm(H-E):.3f}")
    oldHand=world[side+'Hand'].copy()
    m3=world[side+'HandMiddle3'][:3,3]; m2=world[side+'HandMiddle2'][:3,3]
    oldHandLen=np.linalg.norm(m3+(m3-m2)-oldHand[:3,3]); newHandLen=np.linalg.norm(END-H)
    sc=newHandLen/oldHandLen
    report.append(f"   hand {oldHandLen:.3f}->{newHandLen:.3f} scale {sc:.2f}")
    setBone(side+'Arm',A,E-A); setBone(side+'ForeArm',E,H-E); setBone(side+'Hand',H,END-H)
    # fingers: keep relative layout to the hand, scaled
    def redo(n):
        for c in children(n):
            rel=np.linalg.inv(world[n])@world[c]; rel[:3,3]*=sc
            newW[c]=newW[n]@rel; redo(c)
    redo(side+'Hand')

# write node TRS + IBM
from math import sqrt
def mat2quat(R):
    t=np.trace(R)
    if t>0:
        s=sqrt(t+1)*2; w=0.25*s; x=(R[2,1]-R[1,2])/s; y=(R[0,2]-R[2,0])/s; z=(R[1,0]-R[0,1])/s
    elif R[0,0]>R[1,1] and R[0,0]>R[2,2]:
        s=sqrt(1+R[0,0]-R[1,1]-R[2,2])*2; w=(R[2,1]-R[1,2])/s; x=0.25*s; y=(R[0,1]+R[1,0])/s; z=(R[0,2]+R[2,0])/s
    elif R[1,1]>R[2,2]:
        s=sqrt(1+R[1,1]-R[0,0]-R[2,2])*2; w=(R[0,2]-R[2,0])/s; x=(R[0,1]+R[1,0])/s; y=0.25*s; z=(R[1,2]+R[2,1])/s
    else:
        s=sqrt(1+R[2,2]-R[0,0]-R[1,1])*2; w=(R[1,0]-R[0,1])/s; x=(R[0,2]+R[2,0])/s; y=(R[1,2]+R[2,1])/s; z=0.25*s
    q=np.array([x,y,z,w]); return q/np.linalg.norm(q)
changed=[n for n in names if not np.allclose(newW[n],world[n],atol=1e-7)]
for n in changed:
    pw=newW[parent[n]] if n in parent else np.eye(4)
    loc=np.linalg.inv(pw)@newW[n]
    R=loc[:3,:3]; S=np.linalg.norm(R,axis=0); R=R/S
    node=j['nodes'][joints[idx[n]]]
    node['translation']=[float(v) for v in loc[:3,3]]; node['rotation']=[float(v) for v in mat2quat(R)]
    if np.allclose(S,1,atol=1e-4): node.pop('scale',None)
    else: node['scale']=[float(v) for v in S]
g.write(skin['inverseBindMatrices'], np.array([np.linalg.inv(newW[n]).T.reshape(-1) for n in names]))

# ── weights: arm regions recomputed from distance to the refitted bone segments
def seg(n):
    a=newW[n][:3,3]; ch=children(n)
    if n.endswith('Hand'): b=newW[n.replace('Hand','HandMiddle1')][:3,3]
    elif ch: b=newW[ch[0]][:3,3]
    else:
        pa=newW[parent[n]][:3,3]; b=a+(a-pa)
    return a,b
def dseg(Pts,a,b):
    ab=b-a; t=np.clip(((Pts-a)@ab)/max(ab@ab,1e-12),0,1); return np.linalg.norm(Pts-(a+t[:,None]*ab),axis=1)
welded_key=np.round(P,5); _,wid=np.unique(welded_key,axis=0,return_inverse=True)
for side in ['Left','Right']:
    reg=np.isin(dn,[n for n in names if n.startswith(side+'Arm') or n.startswith(side+'ForeArm') or n.startswith(side+'Hand')])
    cands=[side+'Shoulder',side+'Arm',side+'ForeArm',side+'Hand']+[n for n in names if n.startswith(side+'Hand') and n!=side+'Hand']
    D=np.stack([dseg(P[reg],*seg(n)) for n in cands],1)
    # fingers only win close to their own segment (keeps palm on the hand bone)
    fing=np.array([n.startswith(side+'Hand') and n!=side+'Hand' for n in cands])
    D[:,fing]*=1.35
    w=1/(D**6+1e-14)
    top=np.argsort(-w,1)[:,:4]; wt=np.take_along_axis(w,top,1); wt/=wt.sum(1,keepdims=True)
    rows=np.where(reg)[0]; full[rows]=0
    ci=np.array([idx[n] for n in cands])
    for k in range(4): full[rows,ci[top[:,k]]]+=wt[:,k]
# smooth arm regions a little over welded mesh edges
armMask=np.isin(dn,[n for n in names if any(n.startswith(s+x) for s in ['Left','Right'] for x in ['Arm','ForeArm','Hand'])])
nW=wid.max()+1
E=np.concatenate([IDX[:,[0,1]],IDX[:,[1,2]],IDX[:,[2,0]]]); E=wid[E]; E=E[E[:,0]!=E[:,1]]
for it in range(2):
    Wg=np.zeros((nW,NB)); cnt=np.zeros(nW)
    np.add.at(Wg,wid,full); np.add.at(cnt,wid,1); Wg/=cnt[:,None]
    acc=np.zeros((nW,NB)); deg=np.zeros(nW)
    np.add.at(acc,E[:,0],Wg[E[:,1]]); np.add.at(acc,E[:,1],Wg[E[:,0]]); np.add.at(deg,E[:,0],1); np.add.at(deg,E[:,1],1)
    sm=0.5*Wg+0.5*acc/np.maximum(deg,1)[:,None]
    full[armMask]=sm[wid[armMask]]
# weld every seam (all vertices sharing a position get identical weights)
Wg=np.zeros((nW,NB)); cnt=np.zeros(nW); np.add.at(Wg,wid,full); np.add.at(cnt,wid,1); full=Wg[wid]/cnt[wid][:,None]
top=np.argsort(-full,1)[:,:4]; wt=np.take_along_axis(full,top,1); wt/=wt.sum(1,keepdims=True)
g.write(p['attributes']['JOINTS_0'], top); g.write(p['attributes']['WEIGHTS_0'], wt)
g.save(dst)
print('\n'.join(report)); print('changed bones',len(changed))
