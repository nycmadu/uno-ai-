import numpy as np,subprocess,imageio_ffmpeg,sys
sys.path.insert(0,'.');from kokoro_onnx import Kokoro
SR=24000;rng=np.random.RandomState(8);D='/home/user/uno-ai-/blackjack/public/audio/'
def bp(a,lo,hi):F=np.fft.rfft(a);f=np.fft.rfftfreq(len(a),1/SR);return np.fft.irfft(F/(1+(f/hi)**4)*(f**2/(f**2+lo**2)),len(a))
def verb(a,sec,wet,seed,hi=5000):
    n=len(a);r=np.random.RandomState(seed);t=np.arange(int(sec*SR*1.4))/SR;ir=np.zeros(n);ir[:len(t)]=r.randn(len(t))*np.exp(-t*6.9/sec);ir=bp(ir,120,hi);ir/=np.sqrt((ir**2).sum());return a*(1-wet)+wet*np.fft.irfft(np.fft.rfft(a)*np.fft.rfft(ir),n)
def put(b,s,at,g=1):
    i=(int(at*SR)+np.arange(len(s)))%len(b);np.add.at(b,i,s*g)
def save(name,L,R,peak):
    x=np.stack([L,R],1);x=x/np.abs(x).max()*peak;p=int(.2*SR);x=np.concatenate([x[-p:],x,x[:p]]);x=(x*32767).astype('<i2').tobytes()
    subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(),'-y','-loglevel','error','-f','s16le','-ar',str(SR),'-ac','2','-i','-','-b:a','80k',D+name],input=x,check=True)
if sys.argv[1]=='room':
    import glob,os
    vs=['am_adam','af_bella','am_onyx','af_nova','bm_lewis','bf_emma','am_puck','af_sarah'];np.savez('w.npz',**{v:np.fromfile(f'../voice/kokoro-js/package/voices/{v}.bin','<f4').reshape(-1,1,256) for v in vs});k=Kokoro('../voice/k.onnx','w.npz')
    T=["So I told him, you never split tens, not at that table, and he just laughed.","Did you see that? Three in a row! I can't believe it, that's incredible!","We should get dinner after this, the place upstairs is supposed to be lovely.","No, no, the show starts at nine, we still have plenty of time for another drink.","Come on, one more, one more, come on! Yes! There it is!","I was up two hundred an hour ago, and now look at me.","Excuse me, could I get another round for the table, please? Thank you so much.","Oh my goodness, look at the chandeliers in here, it is absolutely beautiful."]
    clips=[np.asarray(k.create(t,voice=v,speed=1.05,lang='en-us')[0]).ravel() for t,v in zip(T,vs)]
    n=36*SR;L,R=np.zeros(n),np.zeros(n)
    for i in range(95):
        c=clips[rng.randint(8)];r=rng.uniform(.84,1.18);c=np.interp(np.arange(0,len(c)-1,r),np.arange(len(c)),c)
        if rng.rand()<.5:c=c[len(c)//3:]
        c=c.copy();f=2400;c[:f]*=np.linspace(0,1,f);c[-f:]*=np.linspace(1,0,f);p=rng.rand();at=rng.rand()*36;g=rng.uniform(.3,1)**2;put(L,c,at,g*np.cos(p*1.57));put(R,c,at,g*np.sin(p*1.57))
    L,R=[verb(bp(x,180,1700),1.7,.8,s) for x,s in((L,1),(R,2))];s=max(L.std(),R.std());L/=s;R/=s
    a,b=np.zeros(n),np.zeros(n);sc=[523,587,659,784,880,1047,1175,1319,1568]
    for i in range(17):
        at=rng.rand()*36;p=rng.rand();st=rng.randint(0,4);kind=rng.randint(3)
        for q in range(rng.randint(5,14)):
            f=sc[[(st+q)%9,(st+[0,2,4,2][q%4])%9,(st+8-q%5)%9][kind]];t=np.arange(int(.5*SR))/SR;s1=(np.sin(6.283*f*t)+.35*np.sin(6.283*f*2.01*t)+.15*np.sin(6.283*f*3.9*t))*np.exp(-t*9);put(a,s1,at+q*.105,np.cos(p*1.57));put(b,s1,at+q*.105,np.sin(p*1.57))
    a,b=[verb(bp(x,300,2600),2.0,.85,s) for x,s in((a,3),(b,4))];s=max(a.std(),b.std());a/=s;b/=s
    c,d=np.zeros(n),np.zeros(n)
    for i in range(60):
        at=rng.rand()*36;p=rng.rand()
        for q in range(rng.randint(1,6)):
            t=np.arange(int(.05*SR))/SR;s1=sum(np.sin(6.283*f*t)*np.exp(-t*w) for f,w in((3400+rng.rand()*500,120),(5200,160),(7100,220)));put(c,s1,at+q*rng.uniform(.05,.1),np.cos(p*1.57));put(d,s1,at+q*.07,np.sin(p*1.57))
    c,d=[verb(x,1.2,.6,s,8000) for x,s in((c,5),(d,6))];s=max(c.std(),d.std());c/=s;d/=s
    save('room.mp3',L+.3*a+.16*c,R+.3*b+.16*d,.8)
else:
    bpm=104;beat=60/bpm;prog=[('D',[2,5,9,12,16]),('G',[7,11,14,17,21]),('C',[0,4,7,11,14]),('A',[9,13,16,19,22]),('D',[2,5,9,12,16]),('G',[7,11,14,16,21]),('E',[4,7,11,14,18]),('A',[9,13,16,19,24]),('F',[5,9,12,16,19]),('Bb',[10,14,17,20,24]),('E',[4,7,11,14,19]),('A',[9,13,16,19,22]),('D',[2,5,9,12,16]),('G',[7,11,14,17,21]),('C',[0,4,7,9,14]),('G',[7,11,14,17,20])]
    n=int(len(prog)*4*beat*SR);K,B,Dr=np.zeros(n),np.zeros(n),np.zeros(n);hz=lambda m:440*2**((m-69)/12)
    def ep(m,dur,v):
        t=np.arange(int((dur+.6)*SR))/SR;f=hz(m);e=np.exp(-t*(1.1+m/90))*np.minimum(1,t*300);e*=np.where(t>dur,np.exp(-(t-dur)*11),1);return v*e*(np.sin(6.283*f*t+1.1*v*np.exp(-t*3)*np.sin(6.283*f*t))+.12*np.exp(-t*14)*np.sin(6.283*f*14*t))
    def ba(m,dur,v):t=np.arange(int(dur*SR))/SR;f=hz(m);return v*np.exp(-t*2.6)*np.minimum(1,t*180)*np.minimum(1,(dur-t)*40)*(np.sin(6.283*f*t)+.45*np.sin(12.566*f*t)*np.exp(-t*5)+.2*np.sin(18.85*f*t)*np.exp(-t*9))
    def br(dur,v,lo):t=np.arange(int(dur*SR))/SR;x=bp(np.r_[rng.randn(len(t))],lo,9500);return v*x*np.exp(-t*7/dur)*np.minimum(1,t*150)
    sw=lambda b:(int(b)+(.64 if b%1 else 0))*beat+rng.normal(0,.006)
    for i,(nm,ch) in enumerate(prog):
        o=i*4*beat;nx=prog[(i+1)%len(prog)][1][0]%12+36;r=ch[0]%12+36
        for q,m in enumerate([r,r+[7,4,10,5][i%4],r+12-[0,5,2,0][(i//2)%4],nx+(1 if rng.rand()<.5 else -1)]):put(B,ba(m if m>33 else m+12,beat*.95,.9+.1*rng.rand()),o+sw(q))
        for b in[[0,1.5],[.5,2.5],[0,2.5,3.5],[1.5,3]][rng.randint(4)]:
            v=rng.uniform(.3,.5)
            for m in ch[1:]:put(K,ep(48+m%24+(12 if m%24<4 else 0),beat*rng.choice([.5,1.6]),v*rng.uniform(.8,1)),o+sw(b)+rng.rand()*.01)
        if i%4!=3 or 1:
            last=72+ch[2]%12
            for b in np.arange(0,4,.5):
                if rng.rand()<.42:
                    c=[72+(m%12)+d for m in ch[1:] for d in(0,12)];c=sorted(c,key=lambda m:abs(m-last-rng.choice([-3,-2,2,3])))[:2];last=c[rng.randint(2)];last=min(last,88);put(K,ep(last,beat*rng.choice([.4,.9]),rng.uniform(.42,.7)),o+sw(b))
        for b in range(4):
            put(Dr,br(.28,.16,2500),o+sw(b));
            if b%2:put(Dr,br(.1,.22,5000),o+sw(b));put(Dr,br(.12,.12,4000),o+sw(b+.5))
    B/=B.std();K/=K.std();Dr/=Dr.std();m=bp(K,120,4200)
    save('jazz.mp3',verb(m,1.5,.3,1)+.75*bp(B,45,1400)+.22*Dr,verb(m,1.5,.3,2)*.95+.75*bp(B,45,1400)+.2*np.roll(Dr,140),.8);print('jazz loop',n/SR)
