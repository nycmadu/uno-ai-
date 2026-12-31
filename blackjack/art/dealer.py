import sys,bpy,numpy as np,os
from PIL import Image,ImageEnhance
bpy.ops.wm.read_factory_settings(use_empty=True);import human
who=sys.argv[1];sp=dict(human.SPECS[who]);T=human.A+'textures/';os.makedirs('ed',exist_ok=True)
def edit(f,sat=1,mul=1,con=1,size=None):
    im=Image.open(T+f);im=im.convert('RGBA') if im.mode=='P' else im;a=im.getchannel('A') if im.mode=='RGBA' else None;im=im.convert('RGB');im=ImageEnhance.Color(im).enhance(sat);im=ImageEnhance.Contrast(im).enhance(con);im=im.point(lambda v:int(min(255,v*mul)))
    if a:
        x=np.asarray(im).copy();m=np.asarray(a)
        if (m<90).any() and (m>200).any():x[m<90]=np.median(x[m>200],0).astype('u1')
        im=Image.fromarray(x);im.putalpha(a)
    if size and im.width>size:im=im.resize((size,int(im.height*size/im.width)),Image.LANCZOS)
    p=os.path.abspath(f'ed/{who}_{f.rsplit(".",1)[0]}.png');im.save(p);return p
E={'marco':{'cloth':(0,.62,1.25),'hair':(.9,.8,1),'skin':(1,1,1)},'mei':{'cloth':(.4,.75,1.1),'hair':(.08,.9,1),'skin':(1,1,1)},'dre':{'cloth':(0,1,1),'hair':(0,.7,1),'skin':(1,1.05,1)}}[who]
def fix(nm,ob):
    for n in ob.data.materials[0].node_tree.nodes:
        if n.type=='TEX_IMAGE' and n.image and n.image.colorspace_settings.name!='Non-Color':
            f=os.path.basename(n.image.filepath);s,m,c=E.get(nm,(1,1,1));n.image=bpy.data.images.load(edit(f,s,m,c,2048 if nm in('skin','cloth') else 1024))
        elif n.type=='TEX_IMAGE' and n.image and n.image.size[0]>1024:n.image.scale(1024,1024)
ar,obs=human.build(sp)
low=set();
for ob in obs:
    nm=ob.data.materials[0].name.split('.')[0];fix(nm,ob);gi={g.index:g.name for g in ob.vertex_groups}
    if nm in('cloth','skin'):
        import bmesh
        leg=[False]*len(ob.data.vertices)
        for v in ob.data.vertices:
            w=sum(g.weight for g in v.groups if any(k in gi[g.group] for k in('leg','foot','toe')));leg[v.index]=w>.55
        bm=bmesh.new();bm.from_mesh(ob.data);bm.verts.ensure_lookup_table()
        if nm=='cloth':
            # The suit has a lining a hair inside it, and lapels that face inwards.
            # Keep what can be seen from outside, and turn it to face outwards.
            from mathutils.bvhtree import BVHTree;from mathutils import Vector
            bm.normal_update();bv=BVHTree.FromBMesh(bm);k=26;G=2.399963
            D=[Vector((np.cos(i*G)*np.sqrt(1-z*z),np.sin(i*G)*np.sqrt(1-z*z),z)) for i in range(k) for z in [1-(i+.5)*2/k]]
            dd=[];fl=[];seen=set();twin=[];tuck=[]
            for f0 in bm.faces:
                if f0 in seen:continue
                seen.add(f0);st=[f0];isl=[]
                while st:
                    f=st.pop();isl.append(f)
                    for e in f.edges:
                        if len(e.link_faces)==2 and e.is_contiguous:
                            for g in e.link_faces:
                                if g not in seen:seen.add(g);st.append(g)
                vis=[0,0]
                for f in isl[::max(1,len(isl)//300)]:
                    c=f.calc_center_median();n=f.normal
                    for d in D:
                        q=d.dot(n)
                        if abs(q)<.2:continue
                        if bv.ray_cast(c+n*(.0006 if q>0 else -.0006),d)[0] is None:vis[0 if q>0 else 1]+=1
                if len(isl)>20:print('hidden? island',len(isl),vis)
                if vis[1]>1.5*vis[0]:fl+=isl
                elif len(isl)<=600 and who!='dre':twin+=isl     # shirt, tie, buttons: give them a back as well
                if len(isl)==404:
                    vs={v for f in isl for v in f.verts};z0=min(v.co.z for v in vs)
                    print('hidden shirt y',min(v.co.y for v in vs),max(v.co.y for v in vs),len(vs))
                    tuck=[(v,max(0,1-(v.co.z-z0)/.12)) for v in vs]
            for v,t in tuck:v.co.y+=.045*min(1,t*1.6)
            print('cloth hidden',len(dd),'turned',len(fl),'of',len(bm.faces));bmesh.ops.reverse_faces(bm,faces=fl)
            bmesh.ops.delete(bm,geom=dd,context='FACES');bm.verts.ensure_lookup_table()
        bmesh.ops.delete(bm,geom=[f for f in bm.faces if all(leg[v.index] for v in f.verts)],context='FACES');bmesh.ops.delete(bm,geom=[v for v in bm.verts if not v.link_faces],context='VERTS');
        if nm=='cloth':bmesh.ops.split_edges(bm,edges=[e for e in bm.edges if len(e.link_faces)==2 and not e.is_contiguous])
        if nm=='cloth':
            tw=[f for f in twin if f.is_valid]
            if tw:bmesh.ops.reverse_faces(bm,faces=[g for g in bmesh.ops.duplicate(bm,geom=tw)['geom'] if isinstance(g,bmesh.types.BMFace)])
        bm.to_mesh(ob.data);bm.free()
    if nm in ('cloth','hair','eyes','teeth','tongue','eyebrows') and ob.data.shape_keys and nm in('cloth','hair'):ob.shape_key_clear()
    print(nm,len(ob.data.vertices),len(ob.data.polygons),[k.name for k in (ob.data.shape_keys.key_blocks if ob.data.shape_keys else [])])
z=min(float(human.conv(human.shape(sp)[:13380])[:,2].min()),9);ar.location.z=-z;bpy.context.view_layer.update()
print('height',max((ar.matrix_world@b.tail_local).z for b in ar.data.bones))
bpy.ops.export_scene.gltf(filepath=f'{who}.glb',export_format='GLB',export_image_format='WEBP',export_image_quality=82,export_morph_normal=False,export_animations=False,export_yup=True,export_skins=True,export_all_influences=False,export_extras=False,export_cameras=False,export_lights=False)
print(os.path.getsize(f'{who}.glb')//1024,'KB')
