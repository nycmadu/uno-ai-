import bpy, numpy as np, json, mathutils
from mhpack import rd, A
CAT=json.load(open(A+'catalog.json'))
BM,BA,_=rd('base.pack'); TM,TA,_=rd('targets.pack')
SX,SY,SZ=[ (TA[c+'lo'].astype(np.uint16)|(TA[c+'hi'].astype(np.uint16)<<8)).astype(np.int16) for c in 'xyz']
DELTA=True
def target(name,out,w):
    s,n,q=TM['targets'][name]; idx=np.cumsum(TA['idx'][s:s+n].astype(np.uint32)); d=np.stack([SX[s:s+n],SY[s:s+n],SZ[s:s+n]],1).astype(np.float64)
    if DELTA:d=((np.cumsum(d,0)+32768)%65536)-32768
    out[idx]+=d*q*w
def entry(kind,id):
    for e in CAT[kind]:
        if e['id']==id:return e
def shape(spec):
    P=BA['positions'].reshape(-1,3).astype(np.float64).copy(); g=spec['g']; ag=spec.get('age','young')
    old=spec.get('old',0)
    for a,aw in (('young',1-old),('old',old)):
        if not aw:continue
        for r,w in spec['race'].items():target(f'macrodetails/{r}-{g}-{a}',P,w*aw)
        for m,mw in spec.get('mw',{'averagemuscle-averageweight':1}).items():
            target(f'macrodetails/universal-{g}-{a}-{m}',P,mw*aw)
            for k in ('proportions',):
                t=f'macrodetails/{k}/{g}-{a}-{m}-idealproportions'
                if t in TM['targets']:target(t,P,mw*aw*spec.get('ideal',.7))
    for t,w in spec.get('mod',{}).items():target(t,P,w)
    return P
def fit(meta,arr,P):
    r=arr['refs'].reshape(-1,3);w=arr['weights'].reshape(-1,3);o=arr['offsets'].reshape(-1,3); sc=np.ones(3)
    for k,s in enumerate(meta['scale']):
        if s: sc[k]=abs(P[int(s[0])][k]-P[int(s[1])][k])/s[2]
    return (P[r]*w[...,None]).sum(1)+o*sc
def conv(p): return np.stack([p[:,0],-p[:,2],p[:,1]],1)*.1
W0,WB,WV=BA['wOff'],BA['wBone'],BA['wVal'];NB=len(BM['bones'])
WD=np.zeros((19158,NB),np.float32)
for v in range(19158):
    WD[v,WB[W0[v]:W0[v+1]]]+=WV[W0[v]:W0[v+1]]
def mesh(name,pos,faces,uvs,fuv,weights,mat,keys=None,keep=None):
    if keep is not None:
        m=[i for i,f in enumerate(faces) if keep(f)];faces=[faces[i] for i in m];fuv=[fuv[i] for i in m]
    used=np.unique(np.concatenate([np.array(f) for f in faces]));re=-np.ones(len(pos),int);re[used]=np.arange(len(used))
    faces=[[int(re[i]) for i in f] for f in faces]
    me=bpy.data.meshes.new(name);me.from_pydata(conv(pos[used]).tolist(),[],faces);uv=me.uv_layers.new(name='UVMap')
    uv.data.foreach_set('uv',uvs[np.concatenate([np.array(f) for f in fuv])].astype(np.float32).ravel())
    me.polygons.foreach_set('use_smooth',[True]*len(me.polygons));ob=bpy.data.objects.new(name,me);bpy.context.collection.objects.link(ob);me.materials.append(mat)
    ww=weights[used]
    top=np.argsort(-ww,1)[:,:4];gs={}
    for i in range(len(used)):
        s=ww[i,top[i]].sum()
        for b in top[i]:
            x=ww[i,b]/s
            if x>.004:gs.setdefault(int(b),[]).append((i,float(x)))
    for b,l in gs.items():
        g=ob.vertex_groups.new(name=BM['bones'][b]['name'])
        for i,x in l:g.add([i],x,'REPLACE')
    if keys:
        ob.shape_key_add(name='Basis')
        for k,p2 in keys.items():
            d=np.abs(p2[used]-pos[used]).max()
            if d<1e-4:continue
            kb=ob.shape_key_add(name=k,from_mix=False);kb.value=0;kb.data.foreach_set('co',conv(p2[used]).astype(np.float32).ravel())
    me.update();return ob
def split(v,s): 
    o=np.concatenate([[0],np.cumsum(s.astype(int))]).astype(int);v=v.tolist();return [v[o[i]:o[i+1]] for i in range(len(s))]
def material(name,diffuse,normal=None,rough=.8,alpha=False,color=None,spec=.5,sss=0,img=None):
    m=bpy.data.materials.new(name);m.use_nodes=True;nt=m.node_tree;b=nt.nodes['Principled BSDF'];b.inputs['Roughness'].default_value=rough
    b.inputs['Specular IOR Level'].default_value=spec
    t=nt.nodes.new('ShaderNodeTexImage');t.image=img or bpy.data.images.load(A+'textures/'+diffuse,check_existing=True);nt.links.new(t.outputs[0],b.inputs['Base Color'])
    if alpha:nt.links.new(t.outputs[1],b.inputs['Alpha'])
    if normal:
        n=nt.nodes.new('ShaderNodeTexImage');n.image=bpy.data.images.load(A+'textures/'+normal,check_existing=True);n.image.colorspace_settings.name='Non-Color';nm=nt.nodes.new('ShaderNodeNormalMap');nt.links.new(n.outputs[0],nm.inputs[1]);nt.links.new(nm.outputs[0],b.inputs['Normal'])
    if sss:b.inputs['Subsurface Weight'].default_value=sss;b.inputs['Subsurface Radius'].default_value=(.012,.005,.003);b.inputs['Subsurface Scale'].default_value=1
    return m
EXPR={'blinkL':{'eye-left-closure':1},'blinkR':{'eye-right-closure':1},'smile':{'mouth-corner-puller':1},'open':{'mouth-open':1},'part':{'mouth-part-later':1},'round':{'mouth-pursing':1},
 'browUp':{'eyebrows-left-up':1,'eyebrows-right-up':1,'eyebrows-left-inner-up':.6,'eyebrows-right-inner-up':.6},'browDown':{'eyebrows-left-down':1,'eyebrows-right-down':1}}
def build(spec,tint=None,low=False):
    P=shape(spec);race=max(spec['race'],key=spec['race'].get);keysP={}
    if not low:
        for k,u in EXPR.items():
            Q=P.copy()
            for t,w in u.items():target(f'expression/units/{race}/{t}',Q,w)
            keysP[k]=Q
    fv=BA['faceVerts'].reshape(-1,4);fu=BA['faceUVs'].reshape(-1,4)
    def quads(a,b): 
        F=[];U=[]
        for x,y in zip(a.tolist(),b.tolist()):
            n=3 if x[3]==x[0] else 4;F.append(x[:n]);U.append(y[:n])
        return F,U
    out=[];dele=np.zeros(19158,bool);parts=[]
    def proxy(e,kind,**mk):
        m,a,_=rd(e['file'] if isinstance(e,dict) else e);p=fit(m,a,P);r=a['refs'].reshape(-1,3);w=np.abs(a['weights'].reshape(-1,3)) ;W=(WD[r]*w[...,None]).sum(1);W/=np.maximum(W.sum(1,keepdims=True),1e-6)
        if kind=='outfit' and 'deleteVerts' in a:dele[a['deleteVerts']]=True
        ks=None if kind in('outfit','hair','shoes') else {k:fit(m,a,q) for k,q in keysP.items()}
        if 'faceSizes' in a:F,U=split(a['faceVerts'],a['faceSizes']),split(a['faceUVs'],a['faceSizes'])
        else:F,U=quads(a['faceVerts'].reshape(-1,4),a['faceUVs'].reshape(-1,4))
        ob=mesh(kind,p,F,a['uvs'].reshape(-1,2),U,W,mk['mat'],ks);out.append(ob);return ob
    def mat(e,kind,**k):
        q=e['material'];return material(kind,q['diffuse'],q.get('normal'),alpha=q['alpha']!='opaque',**k)
    o=entry('outfits',spec['outfit']);proxy(o,'outfit',mat=mat(o,'cloth',rough=.72,spec=.35))
    h=entry('hair',spec['hair']);hm=mat(h,'hair',rough=.42,spec=.6);proxy(h,'hair',mat=hm)
    if not low:
        for kd,id in (('eyebrows',spec['brows']),('eyelashes',spec.get('lashes','eyelashes01'))):
            e=entry(kd,id);proxy(e,kd,mat=mat(e,kd,rough=.8))
        t=entry('teeth','teeth_base');proxy(t,'teeth',mat=mat(t,'teeth',rough=.25));t=CAT['tongue'];proxy(t,'tongue',mat=mat(t,'tongue',rough=.4))
    e=entry('eyes',spec['eyes']);proxy(CAT['eyeMesh'],'eyes',mat=mat(e,'eyes',rough=.08,alpha=None) if 0 else material('eyes',e['material']['diffuse'],alpha=True,rough=.06))
    sk=entry('skins',spec['skin']);F,U=quads(fv,fu)
    body=mesh('body',P,F,BA['uvs'].reshape(-1,2),U,WD,material('skin',sk['material']['diffuse'],rough=.48,sss=.35,spec=.4),keysP,keep=lambda f:not all(dele[i] for i in f) and max(f)<13380)
    out.append(body)
    J=lambda n:conv(P[BM['joints'][n]].mean(0,keepdims=True))[0]
    ad=bpy.data.armatures.new('rig');ar=bpy.data.objects.new('rig',ad);bpy.context.collection.objects.link(ar);bpy.context.view_layer.objects.active=ar;bpy.ops.object.mode_set(mode='EDIT')
    for b in BM['bones']:
        x=ad.edit_bones.new(b['name']);x.head=J(b['head']);x.tail=J(b['tail'])
        if (x.tail-x.head).length<1e-4:x.tail=x.head+mathutils.Vector((0,0,.01))
    for b in BM['bones']:
        if b['parent']:ad.edit_bones[b['name']].parent=ad.edit_bones[b['parent']]
    bpy.ops.object.mode_set(mode='OBJECT')
    for ob in out:
        ob.parent=ar;md=ob.modifiers.new('a','ARMATURE');md.object=ar
    return ar,out
SPECS={
 'marco':dict(g='male',race={'caucasian':1},old=.18,mw={'averagemuscle-averageweight':1},ideal=.6,outfit='toigo_suit_with_jacket_and_bowtie',hair='short02',brows='eyebrow001',eyes='brown',skin='young_caucasian_male',mod={'chin/chin-width-incr':.35,'chin/chin-prominent-incr':.3,'nose/nose-hump-incr':.25,'head/head-square':.35,'cheek/l-cheek-bones-incr':.3,'cheek/r-cheek-bones-incr':.3}),
 'mei':dict(g='female',race={'asian':.75,'caucasian':.25},old=0,mw={'averagemuscle-averageweight':.7,'averagemuscle-minweight':.3},ideal=1,outfit='toigo_female_suit',hair='elvs_reverse_french_braid_bun',brows='eyebrow006',lashes='eyelashes02',eyes='darkbrown',skin='young_asian_female',mod={'head/head-oval':.5,'mouth/mouth-upperlip-volume-incr':.3,'mouth/mouth-lowerlip-volume-incr':.3}),
 'dre':dict(g='male',race={'african':1},old=.12,mw={'averagemuscle-averageweight':.6,'maxmuscle-averageweight':.4},ideal=.7,outfit='toigo_suit_with_dinner_jacket',hair='short04',brows='eyebrow003',eyes='blackbrown',skin='young_african_male',mod={'chin/chin-width-incr':.3,'head/head-oval':.4}),
}
