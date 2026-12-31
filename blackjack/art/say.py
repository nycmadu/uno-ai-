import numpy as np,json,subprocess,sys,os,imageio_ffmpeg
from kokoro_onnx import Kokoro
V={'marco':('am_michael',1.0),'mei':('af_heart',1.0),'dre':('bm_george',.98)}
np.savez('v.npz',**{v:np.fromfile(f'kokoro-js/package/voices/{v}.bin','<f4').reshape(-1,1,256) for v,_ in V.values()})
k=Kokoro('k.onnx','v.npz')
N='zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty twenty-one'.split()
L={'welcome':"Good evening, and welcome to the table.",'welcome2':"Welcome! Have a seat, and good luck.",'bets':"Place your bets, please.",'bets2':"Bets, please, everyone.",'last':"Last call for bets.",'nomore':"No more bets.",'luck':"Good luck, everybody.",
'insurance':"Insurance?",'nobj':"No blackjack. Let's play.",'dbj':"Dealer has blackjack.",'bj':"Blackjack!",'bj2':"Blackjack! Beautiful.",'bust':"Too many.",'bust2':"Bust. Sorry about that.",'dbust':"Dealer busts!",'dbust2':"Too many! Dealer busts.",
'hitstand':"Hit, or stand?",'yours':"Your turn.",'win':"Winner! Nicely done.",'win2':"Congratulations.",'push':"It's a push.",'lose':"House wins.",'lose2':"Better luck next hand.",'double':"Doubling down.",'split':"Splitting the pair.",'surrender':"Surrender.",'shuffle':"New shoe. Shuffling the cards.",'side':"Side bet pays!",'big':"Wow! What a hand!",'bye':"Thank you for playing.",'thanks':"Thank you very much!",'yours2':"What would you like to do?"}
for i in range(4,22):L[f'n{i}']=N[i].capitalize()+'.'
for i in range(13,21):L[f's{i}']=f'Soft {N[i]}.'
for i in range(17,22):L[f'd{i}']=f'Dealer has {N[i]}.'
who=sys.argv[1];v,sp=V[who];out=[];idx={};t=0;SR=24000
for key,s in L.items():
    a,sr=k.create(s,voice=v,speed=sp,lang='en-gb' if v[0]=='b' else 'en-us');a=np.asarray(a,np.float32).ravel()
    m=np.where(np.abs(a)>.012)[0];a=a[max(0,m[0]-600):m[-1]+2400];a=a/np.abs(a).max()*.85;f=min(600,len(a));a[-f:]*=np.linspace(1,0,f)
    idx[key]=[round(t,3),round(len(a)/SR,3)];p=np.concatenate([a,np.zeros(int(SR*.12),np.float32)]);out.append(p);t+=len(p)/SR
a=np.concatenate(out);(a*32767).astype('<i2').tofile(who+'.raw')
subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(),'-y','-loglevel','error','-f','s16le','-ar','24000','-ac','1','-i',who+'.raw','-b:a','56k',who+'.mp3'],check=True)
json.dump(idx,open(who+'.json','w'));print(who,round(t),os.path.getsize(who+'.mp3'),{k:idx[k] for k in('bets','n16','d20','bj')})
