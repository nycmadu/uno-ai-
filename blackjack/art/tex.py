import numpy as np,math,random
from PIL import Image,ImageDraw,ImageFont,ImageFilter
random.seed(4);np.random.seed(4)
FT='/home/user/uno-ai-/node_modules/x'
def font(s):
    import glob
    for p in glob.glob('/usr/share/fonts/**/*.ttf',recursive=True):
        if 'Bold' in p and 'Serif' in p and 'Italic' not in p:return ImageFont.truetype(p,s)
    return ImageFont.load_default(s)
# carpet: art-deco medallions
S=1024;im=Image.new('RGB',(S,S),(62,10,18));d=ImageDraw.Draw(im)
def med(cx,cy,R):
    for i,(r,c) in enumerate([(1,(150,104,42)),(.94,(38,6,14)),(.72,(140,96,38)),(.68,(86,14,24)),(.4,(160,112,48)),(.35,(24,12,30))]):d.ellipse([cx-R*r,cy-R*r,cx+R*r,cy+R*r],fill=c)
    for k in range(16):
        a=k*math.pi/8;d.polygon([(cx+math.cos(a)*R*.42,cy+math.sin(a)*R*.42),(cx+math.cos(a+.13)*R*.6,cy+math.sin(a+.13)*R*.6),(cx+math.cos(a)*R*.9,cy+math.sin(a)*R*.9),(cx+math.cos(a-.13)*R*.6,cy+math.sin(a-.13)*R*.6)],fill=(158,112,46) if k%2 else (28,50,62))
for x in (0,S):
    for y in (0,S):med(x,y,360)
med(S//2,S//2,360)
for cx,cy in((S//2,0),(S//2,S),(0,S//2),(S,S//2)):med(cx,cy,130)
a=np.asarray(im).astype(float);a*=(1+np.random.normal(0,.13,(S,S,1)));Image.fromarray(a.clip(0,255).astype('u1')).save('tex/carpet.png')
# slot screens
pal=[((255,60,40),(255,200,40)),((40,120,255),(120,255,255)),((180,40,255),(255,90,200)),((20,200,110),(230,255,90)),((255,140,20),(255,240,140)),((230,20,90),(255,170,210)),((20,60,160),(255,200,60)),((120,10,30),(255,190,70))]
names=['DRAGON','LUCKY 7','GEMS','GOLD RUSH','FORTUNE','CHERRY','JACKPOT','PHARAOH']
for i,(c1,c2) in enumerate(pal):
    W,H=384,768;y=np.linspace(0,1,H)[:,None,None];g=(np.array(c1)*(1-y)*.55+np.array(c2)*y*.35);im=Image.fromarray(np.broadcast_to(g,(H,W,3)).astype('u1').copy());d=ImageDraw.Draw(im)
    cx,cy=W//2,170
    for k in range(0,360,12):d.pieslice([cx-420,cy-420,cx+420,cy+420],k,k+6,fill=tuple(int(v*.8) for v in c1))
    f=font(62);t=names[i];w=d.textlength(t,font=f);d.text((cx-w/2+3,63),t,font=f,fill=(30,0,10));d.text((cx-w/2,60),t,font=f,fill=(255,245,200))
    f=font(44);t='$%d,%03d.%02d'%(random.randint(2,96),random.randint(0,999),random.randint(0,99));w=d.textlength(t,font=f);d.rounded_rectangle([40,160,W-40,230],14,fill=(10,8,20),outline=c2,width=5);d.text((cx-w/2,168),t,font=f,fill=(255,220,80))
    d.rounded_rectangle([18,290,W-18,650],18,fill=(245,240,230),outline=(230,180,60),width=8)
    for r in range(3):
        for q in range(4):
            x,yy=30+q*82,305+r*113;d.rectangle([x,yy,x+76,yy+106],fill=(252,250,244) if (q+r)%2 else (240,232,215))
            s=random.randint(0,4);col=random.choice([(220,20,40),(250,170,20),(30,120,220),(20,160,80),(150,40,200)]);b=[x+12,yy+22,x+64,yy+84]
            if s==0:d.ellipse(b,fill=col)
            elif s==1:d.polygon([(x+38,yy+16),(x+66,yy+53),(x+38,yy+90),(x+10,yy+53)],fill=col)
            elif s==2:d.text((x+16,yy+8),'7',font=font(76),fill=(220,10,30))
            elif s==3:d.rounded_rectangle([x+8,yy+34,x+68,yy+72],6,fill=(20,20,30));d.text((x+14,yy+38),'BAR',font=font(26),fill=(255,220,90))
            else:d.regular_polygon((x+38,yy+53,34),5,fill=col)
    d.rectangle([0,672,W,H],fill=tuple(v//4 for v in c1))
    for q in range(5):d.rounded_rectangle([14+q*73,690,76+q*73,748],8,fill=c2)
    im.save(f'tex/slot{i}.png')
# marble
def fbm(n,o,seed):
    r=np.random.RandomState(seed);out=np.zeros((n,n));amp=1
    for k in range(o):
        s=4*2**k
        if s>n:break
        t=r.rand(s,s);t=np.pad(t,((0,1),(0,1)),mode='wrap');out+=amp*np.asarray(Image.fromarray(t.astype('f4')).resize((n,n),Image.BICUBIC));amp*=.55
    return (out-out.min())/(out.max()-out.min())
f=fbm(1024,7,1);g=fbm(1024,7,2);v=np.exp(-np.abs(np.sin((f*3+g*2)*6))*9)[...,None];m=np.array([34,30,30])*(1+f[...,None]*.5)*(1-v)+np.array([200,165,110])*v;Image.fromarray(m.clip(0,255).astype('u1')).save('tex/marble.png')
f=font(150);im=Image.new('L',(1800,260));d=ImageDraw.Draw(im);t='THE GOTHAM ROOM';w=d.textlength(t,font=f);d.text((900-w/2,40),t,font=f,fill=255);im.save('tex/sign.png')
