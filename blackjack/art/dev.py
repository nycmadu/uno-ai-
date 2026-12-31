import bpy,numpy as np
from PIL import Image
P='/home/user/uno-ai-/blackjack/public/img/'
def rd(f):
    i=bpy.data.images.load(f'/tmp/claude-0/s/763169592980/scratchpad/work/{f}');w,h=i.size;a=np.empty(w*h*4,np.float32);i.pixels.foreach_get(a);return a.reshape(h,w,4)[::-1,:,:3].copy()
def conv(a,k):
    H,W=a.shape[:2];kh,kw=k.shape;p=np.pad(a,((kh,kh),(kw,kw),(0,0)),mode='edge');K=np.zeros(p.shape[:2]);K[:kh,:kw]=k/k.sum();K=np.roll(K,(-(kh//2),-(kw//2)),(0,1));FK=np.fft.rfft2(K)
    return np.stack([np.fft.irfft2(np.fft.rfft2(p[...,c])*FK,p.shape[:2]) for c in range(3)],-1)[kh:-kh,kw:-kw]
def disc(r):n=int(r)+2;y,x=np.mgrid[-n:n+1,-n:n+1];d=np.hypot(x,y);k=np.clip(r+.5-d,0,1);return k*(1+.35*(d/r)**4)
a=rd('pano.exr');print(a.shape,np.percentile(a,[5,50,95,99.9]))
a=np.minimum(a,14)
b=conv(a,disc(5.5));b=np.maximum(b,0)
g=conv(np.maximum(b-1.2,0),(lambda d:np.exp(-d/26)*np.clip(1-d/90,0,1)**2)(np.hypot(*np.mgrid[-90:91,-90:91])));b=b+g*.16
e=.72;b*=e
def aces(x):return np.clip((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0,1)
srgb=lambda x:np.where(x<.0031308,x*12.92,1.055*np.maximum(x,1e-9)**(1/2.4)-.055)
Image.fromarray((srgb(np.clip(b/4,0,1))*255+np.random.rand(*b.shape)-.5).clip(0,255).astype('u1')).save(P+'casino.webp',quality=90)
v=Image.fromarray((srgb(aces(b*.75))*255).astype('u1'));v.save('pano.png');v.resize((1536,811)).save('p.jpg');v.crop((500,250,2572,1300)).resize((1920,973)).save(P+'lobby.webp',quality=80)
h=rd('env.exr');h=h.reshape(256,2,512,2,3).mean((1,3));m=h.max(-1);ex=np.where(m>1e-9,np.ceil(np.log2(np.maximum(m,1e-9))+1e-6),-128);s=np.where(m>1e-9,256/2.0**ex,0)[...,None]
q=np.zeros((256,512,4),'u1');q[...,:3]=np.clip(h*s,0,255);q[...,3]=np.where(m>1e-9,ex+128,0)
out=bytearray(b'#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 256 +X 512\n')
for r in q:
    out+=bytes([2,2,2,0])
    for c in range(4):
        l=r[:,c].tobytes()
        for i in range(0,512,128):out+=bytes([128])+l[i:i+128]
open(P+'casino.hdr','wb').write(out)
