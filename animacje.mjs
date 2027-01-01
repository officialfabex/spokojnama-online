// Użycie (w folderze z grą):  node animacje.mjs index.html
import {readFileSync,writeFileSync,copyFileSync} from 'node:fs';
const path=process.argv[2]||'index.html';
let html=readFileSync(path,'utf8');
if(html.includes('function animateAll('))throw Error('Animacje są już dodane.');

// s: skala, fp: pozycja w 1. osobie, tp: pozycja przy postaci (3. osoba i inni gracze)
const setup=`const FRONT={boxinggloves:{s:.75,fp:[0,-.4,-.8],tp:[0,.8,-.5]},pogo:{s:.75,fp:[0,-.5,-1.05],tp:[0,.6,-.55]},lawnmower:{s:.9,fp:[0,-.58,-1.4],tp:[0,.4,-.95]}};
let attackStart=-1e4,punchSide=0,switchStart=0,shownType='',walkPhase=0,walkAmount=0;
function poseGloves(model,type){if(type==='boxinggloves')for(const g of model.children)g.rotation.x=-1.1}
`;

const anim=`function animateAll(dt){
 const now=performance.now(),type=inventory[selectedSlot]||'',front=FRONT[type];
 const moving=controls.isLocked&&['KeyW','KeyA','KeyS','KeyD'].some(k=>keys.has(k));
 const running=moving&&(keys.has('ShiftLeft')||keys.has('ShiftRight'))&&!sprintExhausted;
 walkAmount+=((moving&&grounded?1:0)-walkAmount)*Math.min(1,dt*10);
 walkPhase+=dt*(running?14:10);
 const step=Math.sin(walkPhase)*walkAmount,hop=Math.abs(step),breathe=Math.sin(t*2)*.008;
 // postać: podskakiwanie i kołysanie przy chodzeniu
 if(localAvatar){localAvatar.position.y+=hop*.09;localAvatar.material.rotation=step*.07}
 for(const r of remotes.values()){
  if(r.x!==r.lx||r.z!==r.lz){r.movingUntil=now+220;r.lx=r.x;r.lz=r.z}
  const s=now<r.movingUntil?Math.sin(t*11):0;
  r.sprite.position.y+=Math.abs(s)*.09;r.sprite.material.rotation=s*.07;
  const f=FRONT[r.heldType];
  if(f&&r.heldModel){
   r.heldModel.position.set(f.tp[0],f.tp[1]*(r.h<1?.6:1),f.tp[2]);
   if(r.heldType==='lawnmower')r.heldModel.position.y+=Math.sin(now*.07)*.008;
   else r.heldModel.position.y+=Math.abs(s)*.06;
  }
 }
 if(type!==shownType){shownType=type;switchStart=now;attackStart=-1e4}
 if(!type)return;
 const first=heldItemRoot,third=thirdPersonHeldRoot;
 if(front){first.position.set(...front.fp);third.position.set(front.tp[0],front.tp[1]*(file==='wiesniak'?.6:1),front.tp[2])}
 if(eating)return;
 // wysuwanie przy zmianie przedmiotu
 const draw=1-Math.min(1,(now-switchStart)/220);
 first.position.y-=draw*draw*.45;
 // oddech i bujanie w rytm kroków
 first.position.x+=step*.018;
 first.position.y+=breathe-hop*.025;
 third.position.y+=breathe+hop*.06;
 // odrzut broni
 first.position.z+=shotRecoil*1.2;first.rotation.x+=shotRecoil*2;
 const a=Math.min(1,(now-attackStart)/300),swing=Math.sin(a*Math.PI);
 for(const root of [first,third]){
  const model=root.children[0];if(!model)continue;
  if(type==='boxinggloves')model.children.forEach((g,i)=>g.position.z=i===punchSide?-swing*.45:0);
  else if(type==='bat'){root.rotation.x-=swing*1.3;root.rotation.z+=swing*.9}
 }
 if(type==='lawnmower'){
  const shake=Math.sin(now*.07)*.007;
  first.position.y+=shake;third.position.y+=shake;first.rotation.z+=shake*.8;
 }
 if(type==='pogo'){
  const air=grounded?0:Math.max(-1,Math.min(1,verticalVelocity/12));
  for(const root of [first,third]){root.scale.y=1+air*.18;root.position.y-=Math.max(0,air)*.12;root.rotation.z+=step*.08}
 }
}
`;

function edit(find,make){
 if(html.split(find).length!==2)throw Error('Nie pasuje fragment (plik się różni): '+find);
 html=html.replace(find,()=>make(find));
}
edit("function makeHeldModel(type){",f=>setup+f);
edit("model.scale.setScalar(type==='glock'?.48:type==='bat'?.58:type==='bottle'?.58:type==='boombox'?.68:.52);",
 f=>f+"if(FRONT[type]){model.scale.setScalar(FRONT[type].s);poseGloves(model,type)}");
edit("r.heldModel.scale.setScalar(held==='bottle'?.58:held==='boombox'?.68:.52);",
 f=>f+"if(FRONT[held]){r.heldModel.scale.setScalar(FRONT[held].s);poseGloves(r.heldModel,held)}");
edit("function useItem(){",f=>anim+f);
edit("function performMelee(weapon){",f=>f+"attackStart=performance.now();punchSide^=1;");
edit("updateEating();heldItemRoot.visible=",()=>"updateEating();animateAll(dt);heldItemRoot.visible=");

copyFileSync(path,path+'.bak');
writeFileSync(path,html);
console.log('Gotowe. Kopia starej wersji: '+path+'.bak');
