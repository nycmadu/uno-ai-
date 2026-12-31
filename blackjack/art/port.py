import sys,bpy,math,random;bpy.ops.wm.read_factory_settings(use_empty=True)
who=sys.argv[1];src=open('dealer.py').read().split("ar,obs=human.build(sp)")[0].split("import human;",1)[1] if 0 else None
import human,os,numpy as np;from mathutils import Vector,Matrix
from PIL import Image
sp=human.SPECS[who];ar,obs=human.build(sp)
for ob in obs:
    for k in (ob.data.shape_keys.key_blocks if ob.data.shape_keys else []):
        if k.name=='smile':k.value=.6
    for n in ob.data.materials[0].node_tree.nodes:
        if n.type=='TEX_IMAGE' and n.image and n.image.colorspace_settings.name!='Non-Color':
            f=os.path.abspath(f'ed/{who}_'+os.path.basename(n.image.filepath).rsplit('.',1)[0]+'.png')
            if os.path.exists(f):n.image=bpy.data.images.load(f)
def rot(b,ax,d):
    bpy.context.view_layer.update();pb=ar.pose.bones[b];h=pb.matrix.translation.copy();pb.matrix=Matrix.Translation(h)@Matrix.Rotation(math.radians(d),4,ax)@Matrix.Translation(-h)@pb.matrix
rot('upperarm01.L','Y',40);rot('upperarm01.R','Y',-40);rot('neck01','Z',{'marco':-10,'mei':12,'dre':-6}[who]);rot('neck02','Y',4)
s=bpy.context.scene;s.render.engine='CYCLES';s.cycles.samples=32;s.cycles.use_denoising=True;s.render.resolution_x=640;s.render.resolution_y=720;s.render.film_transparent=True;s.render.image_settings.color_mode='RGBA'
w=bpy.data.worlds.new('w');s.world=w;w.use_nodes=True;b=w.node_tree.nodes['Background'];b.inputs[0].default_value=(.5,.32,.2,1);b.inputs[1].default_value=.35
z=(ar.matrix_world@ar.data.bones['head'].head_local).z
def area(l,sz,e,c):
    d=bpy.data.lights.new('l','AREA');d.size=sz;d.energy=e;d.color=c;o=bpy.data.objects.new('l',d);o.location=l;o.rotation_euler=(Vector((0,0,z))-Vector(l)).to_track_quat('-Z','Y').to_euler();s.collection.objects.link(o)
area((.7,-1.5,z+.6),1.1,30,(1,.86,.7));area((-1.2,-1.0,z+.2),.9,9,(1,.75,.55));area((-1.1,1.0,z+1.1),.5,16,(1,.65,.35));area((1.2,.9,z+1.0),.5,12,(.6,.75,1))
c=bpy.data.cameras.new('c');co=bpy.data.objects.new('c',c);s.collection.objects.link(co);s.camera=co;c.lens=70;co.location=(.1,-1.55,z+.02);co.rotation_euler=(Vector((0,0,z-.045))-co.location).to_track_quat('-Z','Y').to_euler()
s.render.filepath=f'port_{who}.png';bpy.ops.render.render(write_still=True)
f=Image.open(f'port_{who}.png');bg=Image.open('pano.png').crop({'marco':(1180,560,1540,965),'mei':(560,520,920,925),'dre':(2120,520,2480,925)}[who]).resize((640,720),Image.BICUBIC)
from PIL import ImageFilter,ImageEnhance
bg=ImageEnhance.Brightness(bg.filter(ImageFilter.GaussianBlur(7))).enhance(.6);bg.paste(f,(0,0),f);bg.save(f'/home/user/uno-ai-/blackjack/public/img/{who}.webp',quality=84)
