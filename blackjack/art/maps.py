import numpy as np
from PIL import Image
P='/home/user/uno-ai-/blackjack/public/img/';rng=np.random.RandomState(3)
def nrm(h,k,f,q=88):
    dx=(np.roll(h,-1,1)-np.roll(h,1,1))*k;dy=(np.roll(h,-1,0)-np.roll(h,1,0))*k;n=np.stack([-dx,dy,np.ones_like(h)],-1);n/=np.linalg.norm(n,axis=-1,keepdims=True);Image.fromarray(((n*.5+.5)*255).astype('u1')).save(P+f,quality=q)
def blur(a,sx,sy):
    F=np.fft.fft2(a);y=np.fft.fftfreq(a.shape[0])[:,None];x=np.fft.fftfreq(a.shape[1])[None];return np.fft.ifft2(F*np.exp(-2*np.pi**2*((x*sx)**2+(y*sy)**2))).real
N=512
# felt: short fibres in every direction
h=np.zeros((N,N));
for _ in range(16000):
    x,y=rng.rand(2)*N;a=rng.rand()*6.28;L=rng.randint(5,13);v=rng.rand()
    for t in range(L):a+=rng.normal(0,.12);x+=np.cos(a);y+=np.sin(a);i,j=int(y)%N,int(x)%N;h[i,j]=max(h[i,j],v)
h=blur(h,.7,.7);h/=h.std();nrm(h,.42,'felt_n.webp');Image.fromarray(np.clip(205+h*16+blur(rng.randn(N,N),9,9)*60,0,255).astype('u1')).save(P+'felt.webp',quality=80)
# leather: worley cells
pts=rng.rand(1500,2)*N;d1=np.full((N,N),1e9);d2=d1.copy();yy,xx=np.mgrid[:N,:N]
for x,y in pts:
    dx=np.abs(xx-x);dx=np.minimum(dx,N-dx);dy=np.abs(yy-y);dy=np.minimum(dy,N-dy);d=np.hypot(dx,dy);m=d<d1;d2=np.where(m,d1,np.minimum(d2,d));d1=np.where(m,d,d1)
h=1-np.exp(-(d2-d1)*.55);h=blur(h,1,1)+blur(rng.randn(N,N),1.2,1.2)*.25;nrm(h,2.2,'leather_n.webp')
# wood: dark walnut, tiling
W,H=1024,256;w=blur(rng.randn(H,W),90,5);w/=w.std();f=blur(rng.randn(H,W),40,.6);f/=f.std();y=np.arange(H)[:,None]/H
r=np.sin(2*np.pi*(y*6+w*.55))*.5+.5;t=np.clip(.55*r+.2+f*.13,0,1)[...,None];c=np.array([30,12,6])*(1-t)+np.array([112,54,24])*t;Image.fromarray(c.clip(0,255).astype('u1')).save(P+'wood.webp',quality=86)
