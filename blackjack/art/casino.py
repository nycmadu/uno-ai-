import sys,math,random,bpy,numpy as np
from mathutils import Vector,Matrix
bpy.ops.wm.read_factory_settings(use_empty=True);import human
random.seed(11);S=bpy.context.scene;C=S.collection
def mat(n,col=(.5,.5,.5),r=.5,m=0,em=None,es=0,tex=None,scale=None,coat=0):
    M=bpy.data.materials.new(n);M.use_nodes=True;nt=M.node_tree;b=nt.nodes['Principled BSDF'];b.inputs['Base Color'].default_value=(*col,1);b.inputs['Roughness'].default_value=r;b.inputs['Metallic'].default_value=m;b.inputs['Coat Weight'].default_value=coat
    if em:b.inputs['Emission Color'].default_value=(*em,1);b.inputs['Emission Strength'].default_value=es
    if es:b.inputs['Emission Strength'].default_value=es
    if tex:
        t=nt.nodes.new('ShaderNodeTexImage');t.image=bpy.data.images.load('//'+tex if 0 else '/tmp/claude-0/s/763169592980/scratchpad/work/tex/'+tex,check_existing=True)
        if scale:
            tc=nt.nodes.new('ShaderNodeTexCoord');mp=nt.nodes.new('ShaderNodeMapping');mp.inputs['Scale'].default_value=scale;nt.links.new(tc.outputs['Object'],mp.inputs[0]);nt.links.new(mp.outputs[0],t.inputs[0])
        nt.links.new(t.outputs[0],b.inputs['Emission Color' if es else 'Base Color'])
    return M
gold=mat('gold',(.83,.55,.2),.24,1);dark=mat('dark',(.012,.011,.014),.35,coat=.5);wood=mat('wood',(.075,.026,.012),.3,coat=.6);wall=mat('wall',(.05,.018,.022),.75);ceil=mat('ceil',(.09,.06,.045),.8)
warm=(1,.62,.3);glow=mat('glow',em=warm,es=9);cove=mat('cove',em=(1,.5,.2),es=5);bulb=mat('bulb',em=(1,.72,.42),es=60);down=mat('down',em=(1,.78,.52),es=45);carpet=mat('carpet',r=.95,tex='carpet.png',scale=(.62,.62,.62));marble=mat('marble',r=.12,tex='marble.png',scale=(.5,.5,.35),coat=.5)
glass=mat('glass',(1,.95,.88),.03);glass.node_tree.nodes['Principled BSDF'].inputs['Transmission Weight'].default_value=1
felts=[mat('f%d'%i,c,.95) for i,c in enumerate([(.012,.11,.045),(.13,.012,.02),(.012,.035,.13)])]
def add(o,M,par=None,smooth=False):
    o.data.materials.clear();o.data.materials.append(M)
    if smooth:o.data.polygons.foreach_set('use_smooth',[True]*len(o.data.polygons))
    return o
def box(l,s,M,rz=0,bev=0):
    bpy.ops.mesh.primitive_cube_add(size=1,location=l,rotation=(0,0,rz));o=bpy.context.object;o.scale=s
    if bev:
        bpy.ops.object.transform_apply(location=False,rotation=False);x=o.modifiers.new('b','BEVEL');x.width=bev;x.segments=3
    return add(o,M)
def cyl(l,r,h,M,v=48,r2=None):
    bpy.ops.mesh.primitive_cone_add(vertices=v,radius1=r,radius2=r if r2 is None else r2,depth=h,location=l);return add(bpy.context.object,M,smooth=False)
def sph(l,r,M,sub=2):bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=sub,radius=r,location=l);return add(bpy.context.object,M,smooth=True)
def dup(o,l,rz=0):
    n=o.copy();n.location=l;n.rotation_euler=(0,0,rz);C.objects.link(n);return n
def tor(l,R,r,M):bpy.ops.mesh.primitive_torus_add(major_radius=R,minor_radius=r,location=l,major_segments=64,minor_segments=10);return add(bpy.context.object,M,smooth=True)
def area(l,sz,e,c,to=None,spread=2.6):
    d=bpy.data.lights.new('l','AREA');d.shape='DISK';d.size=sz;d.energy=e;d.color=c;d.spread=spread;o=bpy.data.objects.new('l',d);o.location=l
    if to:o.rotation_euler=(Vector(to)-Vector(l)).to_track_quat('-Z','Y').to_euler()
    C.objects.link(o)
H=5.0
bpy.ops.mesh.primitive_plane_add(size=60,location=(0,5,0));add(bpy.context.object,carpet)
box((0,5.5,H+.1),(32,32,.2),ceil)
for x in range(-14,15,4):box((x,5.5,H-.18),(.34,30,.4),wood);box((x,5.5,H-.4),(.4,30,.04),gold)
for y in range(-9,21,4):box((0,y,H-.18),(30,.34,.4),wood);box((0,y,H-.4),(30,.4,.04),gold)
for x in range(-12,13,4):
    for y in range(-7,20,4):
        for a,b,c,d in((x-1.75,y,.05,3.4),(x+1.75,y,.05,3.4),(x,y-1.75,3.4,.05),(x,y+1.75,3.4,.05)):box((a,b,H-.12),(c,d,.05),cove)
        if (x//4+y//4)%2:cyl((x,y,H-.02),.11,.03,down,20);area((x,y,H-.06),.22,70,(1,.75,.48),spread=1.7)
box((0,20.2,H/2),(32,.3,H),wall);box((0,-9,H/2),(32,.3,H),wall);box((-14.6,5,H/2),(.3,32,H),wall);box((14.6,5,H/2),(.3,32,H),wall)
for x in np.arange(-13,14,2.0):box((x,20,2.4),(1.7,.08,4),wood,bev=.02);box((x,-8.8,2.4),(1.7,.08,4),wood,bev=.02)
for x in (-6.6,6.6):
    for y in (4.6,11.4,18):
        cyl((x,y,H/2),.36,H,marble);cyl((x,y,.2),.5,.4,gold);cyl((x,y,H-.5),.52,.28,gold,r2=.62);tor((x,y,.46),.42,.05,gold);tor((x,y,H-.75),.4,.04,glow)
# chandeliers
B=sph((0,0,-50),.035,bulb,1);G=sph((0,0,-50),.035,glass,1)
def chand(x,y,s=1):
    z=H-1.35
    cyl((x,y,H-.5),.02,1,gold,8)
    for R,dz,n in((.95,0,30),(.7,.24,22),(.42,.46,14),(.6,-.24,18),(.3,-.44,10)):
        R*=s;tor((x,y,z+dz*s),R,.018,gold)
        for i in range(n):
            a=i/n*6.283;p=(x+R*math.cos(a),y+R*math.sin(a));dup(B,(*p,z+dz*s+.05))
            for k in range(3):dup(G,(*p,z+dz*s-.06-.075*k))
    area((x,y,z-.7),1.2,260,(1,.72,.42),spread=3.1)
chand(-4,6.2);chand(4.2,6.6);chand(0,12.5,1.35);chand(-10,-2);chand(10,-2)
# slots
def slotmachine(i):
    scr=mat(f'scr{i}',(0,0,0),.2,es=2.6,tex=f'slot{i}.png')
    V=[(-.3,-.26,1.02),(.3,-.26,1.02),(.3,-.16,1.72),(-.3,-.16,1.72),(-.3,-.15,1.78),(.3,-.15,1.78),(.3,-.22,2.3),(-.3,-.22,2.3)]
    me=bpy.data.meshes.new('s');me.from_pydata(V,[],[(0,1,2,3),(4,5,6,7)]);uv=me.uv_layers.new();
    for k,c in enumerate([(0,.02),(1,.02),(1,.64),(0,.64),(0,.64),(1,.64),(1,1),(0,1)]):uv.data[k].uv=c
    o=bpy.data.objects.new('s',me);C.objects.link(o);me.materials.append(scr)
    P=[o];P.append(box((0,.12,.45),(.68,.62,.9),dark,bev=.03));P.append(box((0,-.3,.93),(.68,.34,.07),dark,bev=.02));P.append(box((0,.1,1.65),(.7,.4,1.5),dark,bev=.04))
    ec=mat(f'e{i}',em=[(1,.2,.1),(.1,.4,1),(.7,.1,1),(.1,1,.4),(1,.5,.05),(1,.1,.4),(1,.7,.1),(1,.4,.1)][i],es=14)
    for sx in(-.345,.345):P.append(box((sx,-.13,1.66),(.018,.03,1.36),ec))
    P.append(box((0,-.2,2.36),(.7,.03,.02),ec))
    for k in range(5):P.append(box((-.24+k*.12,-.42,.975),(.08,.06,.02),glow if k==2 else ec))
    bpy.ops.object.select_all(action='DESELECT')
    for p in P:
        for m in list(p.modifiers):bpy.context.view_layer.objects.active=p;bpy.ops.object.modifier_apply(modifier=m.name)
    for p in P:p.select_set(True)
    bpy.context.view_layer.objects.active=P[1];bpy.ops.object.join();o=bpy.context.object;bpy.ops.object.transform_apply(location=True);o.location=(0,0,-60);return o
SL=[slotmachine(i) for i in range(8)]
stool=cyl((0,0,-50),.2,.1,mat('leather',(.06,.008,.012),.35));sl2=cyl((0,0,-50),.03,.6,gold,12)
n=0
for side in(-1,1):
    for row,(x0,rz) in enumerate(((7.9,-1),(11.2,-1))):
        for k in range(16):
            y=-6.5+k*.82+row*.3
            if 4<y<5.2 and row==0:continue
            dup(SL[(n*5+k//2)%8],(side*x0,y+(4 if row else 2.6),0),side*math.pi/2*rz*1.0);n+=1
            if k%2==0:dup(stool,(side*(x0-.95),y+2.6,.62));dup(sl2,(side*(x0-.95),y+2.6,.3))
for k in range(9):
    for q in(-1,1):dup(SL[(k*3+q)%8],(q*(2.2+k*.78) ,17.4,0),0)
for k in range(4):
    for q in(-1,1):dup(SL[(k*5+q+2)%8],(q*(5.3+k*.78),9.6+k*.12,0),q*-.15);dup(stool,(q*(5.3+k*.78),8.75+k*.12,.62));dup(sl2,(q*(5.3+k*.78),8.75+k*.12,.3))
# bar on the far wall with bottles, sign
box((0,19.7,2.1),(9,.16,2.6),mat('back',em=(1,.5,.2),es=1.1));
for z in(1.3,1.95,2.6):box((0,19.45,z),(9,.4,.05),glass if 0 else gold)
bc=[mat(f'bt{i}',c,.05) for i,c in enumerate([(.5,.18,.03),(.05,.3,.08),(.7,.7,.75),(.4,.03,.03),(.1,.15,.5)])]
for m in bc:m.node_tree.nodes['Principled BSDF'].inputs['Transmission Weight'].default_value=.8
bt=[cyl((0,0,-50),.045,.28,m,14) for m in bc]
for z in(1.325,1.975,2.625):
    for k in range(70):dup(random.choice(bt),(-4.3+k*.125,19.4+random.uniform(-.1,.1),z+.14))
sg=mat('sign',em=(1,.6,.22),es=14);nt=sg.node_tree;t=nt.nodes.new('ShaderNodeTexImage');t.image=bpy.data.images.load('/tmp/claude-0/s/763169592980/scratchpad/work/tex/sign.png');nt.links.new(t.outputs[0],nt.nodes['Principled BSDF'].inputs['Alpha'])
bpy.ops.mesh.primitive_plane_add(size=1,location=(0,19.3,3.75),rotation=(math.pi/2,0,0));o=bpy.context.object;o.scale=(8.6,1.24,1);o.data.materials.append(sg)
# people
def rot(ar,bone,axis,deg):
    bpy.context.view_layer.update();pb=ar.pose.bones[bone];h=pb.matrix.translation.copy();pb.matrix=Matrix.Translation(h)@Matrix.Rotation(math.radians(deg),4,axis)@Matrix.Translation(-h)@pb.matrix
def person(spec,sit=False,seed=0,walk=None):
    ar,obs=human.build(spec,low=True);r=random.Random(seed)
    rot(ar,'upperarm01.L','Y',38);rot(ar,'upperarm01.R','Y',-38)
    fw=r.uniform(-60,-20) if not walk else -10
    rot(ar,'lowerarm01.L','X',fw);rot(ar,'lowerarm01.R','X',r.uniform(-60,-20) if not walk else -10)
    if sit:
        for s in'LR':rot(ar,f'upperleg01.{s}','X',-82);rot(ar,f'lowerleg01.{s}','X',82);rot(ar,f'upperarm01.{s}','X',-32)
        rot(ar,'spine04','X',10)
    rot(ar,'neck01','Z',r.uniform(-25,25));bpy.context.view_layer.update();dg=bpy.context.evaluated_depsgraph_get();out=[]
    zmin=min((o.evaluated_get(dg).matrix_world@Vector(c)).z for o in obs for c in o.evaluated_get(dg).bound_box)
    for o in obs:
        me=bpy.data.meshes.new_from_object(o.evaluated_get(dg));x=bpy.data.objects.new('p',me);out.append(x);o.hide_render=True
    ar.hide_render=True;return out,-zmin
def place(pp,x,y,rz,z=0):
    for o in pp[0]:
        n=o.copy();n.location=(x,y,pp[1]+z);n.rotation_euler=(0,0,rz);C.objects.link(n)
R=human.SPECS;va=lambda b,**k:{**R[b],**k}
stand=[person(R['marco'],seed=1),person(va('mei',outfit='toigo_halter_dress_midi',hair='long01',skin='young_caucasian_female',race={'caucasian':1}),seed=2),person(va('dre',outfit='male_casualsuit04'),seed=3),person(va('mei',outfit='aethelraed_flapper_dress',hair='toigo_blunt_bob'),seed=4),person(va('marco',outfit='toigo_male_double-breasted_suit',hair='short03',old=.6),seed=5)]
dl2=person(va('mei'),seed=12)
sits=[person(va('marco',outfit='male_casualsuit04',hair='short01'),True,6),person(va('mei',outfit='toigo_female_double-breasted_suit',hair='ponytail01'),True,7),person(va('dre',outfit='male_elegantsuit01'),True,8)]
def table(x,y,rz,f,seats):
    M=Matrix.Translation((x,y,0))@Matrix.Rotation(rz,4,'Z');pts=[(-1,.28)]+[(math.cos(a)*1.0,-math.sin(a)*.82+.2) for a in np.linspace(math.pi,0,40)]+[(1,.28)]
    for zz,s,h,m in((.86,1.0,.06,f),(.84,1.12,.1,wood)):
        me=bpy.data.meshes.new('t');n=len(pts);v=[tuple(M@Vector((p[0]*s,p[1]*s,zz+dz))) for dz in(0,h) for p in pts];me.from_pydata(v,[],[tuple(range(n)),tuple(range(n,2*n))]+[(i,(i+1)%n,n+(i+1)%n,n+i) for i in range(n)]);o=bpy.data.objects.new('t',me);C.objects.link(o);me.materials.append(m)
    cyl((x,y,.42),.3,.84,wood)
    p=M@Vector((0,-.1,2.25));cyl(p,.42,.22,mat('sh',(.02,.09,.05),.3),r2=.16);cyl((p.x,p.y,(p.z+H)/2),.012,H-p.z,gold,8);cyl((p.x,p.y,p.z-.1),.36,.02,down);area((p.x,p.y,p.z-.14),.6,55,(1,.8,.55),spread=2.2)
    d=M@Vector((0,.62,0));place(stand[0] if seats%2 else dl2,d.x,d.y,rz)
    for i in range(seats):
        a=math.radians([-52,2,48,-25][i]);q=M@Vector((math.sin(a)*1.35,-math.cos(a)*1.2+.1,0));place(sits[(i+seats)%3],q.x,q.y,rz+math.pi+a,.12)
        for k in range(3):
            c=M@Vector((math.sin(a)*(.7)+k*.05,-math.cos(a)*.6+.1,.94));cyl(c,.02,.03+.02*k,[gold,felts[1],felts[2]][k],16)
table(-4.1,6.6,.25,felts[1],3);table(4.3,7,-.3,felts[2],2);table(-.4,10.6,.1,felts[0],3);table(4,13.6,-.2,felts[1],3);table(-4.6,13,.2,felts[2],2)
for i,(x,y,rz) in enumerate([(-2.2,8.4,2.4),(-1.75,8.8,.6),(2.1,8.9,3.4),(2.6,9.2,.9),(-6.9,8.6,1.7),(7.4,9,-1.5),(1.2,14.6,.2),(-1.6,15.2,.4),(-7.6,4.2,-1.6),(7.7,3.6,1.6),(5.6,3.2,2.6),(-5.8,3.4,3.5)]):place(stand[(i*2+1)%5],x,y,rz)
w=bpy.data.worlds.new('w');S.world=w;w.use_nodes=True;w.node_tree.nodes['Background'].inputs[0].default_value=(.5,.3,.18,1);w.node_tree.nodes['Background'].inputs[1].default_value=.03
if 'env' in sys.argv:area((0,-.1,2.7),.8,120,(1,.82,.6));box((0,-.1,2.74),(1.5,.55,.02),mat('lamp',em=(1,.8,.55),es=16))
S.render.engine='CYCLES';cy=S.cycles;cy.use_denoising=True;cy.max_bounces=6;cy.sample_clamp_indirect=6;cy.use_light_tree=True;cy.use_adaptive_sampling=True;cy.adaptive_threshold=.03
c=bpy.data.cameras.new('c');co=bpy.data.objects.new('c',c);C.objects.link(co);S.camera=co;S.render.image_settings.file_format='OPEN_EXR'
mode=sys.argv[1]
if mode=='prev':
    c.lens=24;co.location=(0,-1.3,1.62);co.rotation_euler=(math.radians(86),0,0);S.render.resolution_x=960;S.render.resolution_y=540;cy.samples=24;S.render.image_settings.file_format='PNG';S.view_settings.look='AgX - Medium High Contrast' if 0 else 'None'
else:
    c.type='PANO';c.panorama_type='EQUIRECTANGULAR';co.rotation_euler=(math.pi/2,0,0)
    if mode=='env':co.location=(0,-.2,1.25);S.render.resolution_x=1024;S.render.resolution_y=512;cy.samples=64
    else:
        co.location=(0,-1.3,1.62);c.longitude_min,c.longitude_max=-math.pi/2,math.pi/2;c.latitude_min,c.latitude_max=math.radians(-50),math.radians(45)
        S.render.resolution_x=3072;S.render.resolution_y=1622;cy.samples=30
S.render.filepath=sys.argv[2];bpy.ops.render.render(write_still=True)
