import fs from 'fs';import {createRequire} from 'module';import {pathToFileURL} from 'url';
fs.writeFileSync('d.mjs',fs.readFileSync('package/dist/index.esm.js','utf8').replace(/import _extends from .*/,'const _extends=Object.assign;'));
const D=await import('./d.mjs');const {renderToStaticMarkup:R}=await import('react-dom/server');const React=(await import('react')).default;
const svgs={};for(const s of 'shdc')for(const r of ['A','2','3','4','5','6','7','8','9','T','J','Q','K']){const k=s.toUpperCase()+(r==='T'?'10':r.toLowerCase());svgs[r+s]=R(React.createElement(D[k]))}
const W=310,H=434,html=`<canvas id=c width=${13*W} height=${5*H}></canvas>`;
const {chromium}=createRequire('/')('playwright');const b=await chromium.launch();const p=await b.newPage();await p.setContent(html);
const out=await p.evaluate(async({svgs,W,H})=>{const g=c.getContext('2d');const RK='A23456789TJQK';
const pip=(s,x,y,h,flip)=>{g.save();g.translate(x,y);if(flip)g.rotate(Math.PI);g.scale(h/100,h/100);g.beginPath();
 if(s==='d'){g.moveTo(0,-52);g.quadraticCurveTo(16,-22,38,0);g.quadraticCurveTo(16,22,0,52);g.quadraticCurveTo(-16,22,-38,0);g.quadraticCurveTo(-16,-22,0,-52)}
 if(s==='h'){g.moveTo(0,50);g.bezierCurveTo(-14,22,-48,4,-48,-22);g.bezierCurveTo(-48,-54,-8,-58,0,-26);g.bezierCurveTo(8,-58,48,-54,48,-22);g.bezierCurveTo(48,4,14,22,0,50)}
 if(s==='s'){g.moveTo(0,-52);g.bezierCurveTo(12,-24,48,-8,48,18);g.bezierCurveTo(48,42,18,44,6,24);g.quadraticCurveTo(8,42,20,50);g.lineTo(-20,50);g.quadraticCurveTo(-8,42,-6,24);g.bezierCurveTo(-18,44,-48,42,-48,18);g.bezierCurveTo(-48,-8,-12,-24,0,-52)}
 if(s==='c'){g.arc(0,-27,23,0,7);g.closePath();g.moveTo(-2,10);g.arc(-25,10,23,0,7);g.moveTo(48,10);g.arc(25,10,23,0,7);g.moveTo(-10,-10);g.lineTo(10,-10);g.lineTo(6,16);g.quadraticCurveTo(8,42,20,50);g.lineTo(-20,50);g.quadraticCurveTo(-8,42,-6,16);g.closePath()}
 g.fill();g.restore()};
const P={2:[[1,0],[1,1]],3:[[1,0],[1,.5],[1,1]],4:[[0,0],[2,0],[0,1],[2,1]],5:[[0,0],[2,0],[1,.5],[0,1],[2,1]],6:[[0,0],[2,0],[0,.5],[2,.5],[0,1],[2,1]],7:[[0,0],[2,0],[1,.25],[0,.5],[2,.5],[0,1],[2,1]],8:[[0,0],[2,0],[1,.25],[0,.5],[2,.5],[1,.75],[0,1],[2,1]],9:[[0,0],[2,0],[0,.333],[2,.333],[1,.5],[0,.667],[2,.667],[0,1],[2,1]],T:[[0,0],[2,0],[1,.167],[0,.333],[2,.333],[0,.667],[2,.667],[1,.833],[0,1],[2,1]]};
let j=0;for(const s of 'shdc'){for(let i=0;i<13;i++){const r=RK[i],x=i*W,y=j*H;g.save();g.translate(x,y);g.fillStyle='#fdfcf8';g.fillRect(0,0,W,H);const col='hd'.includes(s)?'#c4101f':'#14141a';
 if('JQK'.includes(r)){const im=new Image();im.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svgs[r+s].replace(/<svg(?![^>]*xmlns:xlink)/,'<svg xmlns:xlink="http://www.w3.org/1999/xlink"'));await im.decode();
  const t=document.createElement('canvas');t.width=960;t.height=1344;t.getContext('2d').drawImage(im,0,0,960,1344);
  g.imageSmoothingQuality='high';const sx=(120-79)/240*960,sy=(168-131)/336*1344,sw=158/240*960,sh=262/336*1344;const dx=74,dw=W-148,dh=dw*sh/sw*1.12;g.drawImage(t,sx,sy,sw,sh,dx,(H-dh)/2,dw,dh);g.strokeStyle='#2a3b7a';g.lineWidth=2;g.strokeRect(dx,(H-dh)/2,dw,dh)}
 g.fillStyle=col;for(let q=0;q<2;q++){g.save();if(q){g.translate(W,H);g.rotate(Math.PI)}g.textAlign='center';g.font='700 82px Georgia, "Liberation Serif", serif';const t=r==='T'?'10':r;g.save();g.translate(39,78);if(r==='T')g.scale(.72,1);g.fillText(t,0,0);g.restore();pip(s,39,116,46);g.restore()}
 if(r==='A')pip(s,W/2,H/2,150);
 if(P[r])for(const[a,v]of P[r])pip(s,[108,W/2,W-108][a],78+v*(H-156),r==='9'?52:r==='T'?58:66,v>.5);
 g.restore()}j++}
// back
const x0=0,y0=4*H;g.save();g.translate(x0,y0);g.fillStyle='#fbf8f0';g.fillRect(0,0,W,H);const gr=g.createLinearGradient(0,0,W,H);gr.addColorStop(0,'#7d0f1e');gr.addColorStop(.5,'#5a0815');gr.addColorStop(1,'#7d0f1e');g.fillStyle=gr;g.beginPath();g.roundRect(16,16,W-32,H-32,12);g.fill();g.save();g.clip();g.strokeStyle='rgba(236,196,120,.55)';g.lineWidth=1.6;for(let k=-H;k<W+H;k+=17){g.beginPath();g.moveTo(k,0);g.lineTo(k+H,H);g.moveTo(k,H);g.lineTo(k+H,0);g.stroke()}g.restore();
g.strokeStyle='#e6c27a';g.lineWidth=3;g.beginPath();g.roundRect(25,25,W-50,H-50,8);g.stroke();g.fillStyle='#4c0611';g.beginPath();g.ellipse(W/2,H/2,72,98,0,0,7);g.fill();g.lineWidth=3;g.stroke();g.beginPath();g.ellipse(W/2,H/2,62,88,0,0,7);g.lineWidth=1.2;g.stroke();g.fillStyle='#f0d08a';g.textAlign='center';g.font='700 92px Georgia, "Liberation Serif", serif';g.fillText('G',W/2,H/2+32);g.restore();
return c.toDataURL('image/webp',.9)},{svgs,W,H});
fs.writeFileSync('/home/user/uno-ai-/blackjack/public/img/cards.webp',Buffer.from(out.split(',')[1],'base64'));await b.close()
