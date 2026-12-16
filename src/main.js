import {names,mount,loadImage,fallback} from './engine.js'
import {Sound} from './audio.js'

const $=s=>document.querySelector(s)
const gallery=[
 ['Silk','丝绸','Drag to pull','Metallic silk'],
 ['Mercury','水银','Drag to divide','Ferrofluid'],
 ['Velvet','天鹅绒','Brush the pile','Magnetic pile'],
 ['Ice','薄冰','Press to fracture','Thaw'],
 ['Gold Leaf','金箔','Drag to crease','Liquid gold'],
 ['Sand','细沙','Trace a path','Wet sand']
]
const stage=$('#stage'),touch=$('#touch'),dialog=$('dialog'),panel=$('#panel'),range=$('#range')
const caption=$('#caption'),title=$('h1'),veil=$('#veil'),sound=new Sound()
let canvas=$('canvas')
let gl=canvas.getContext('webgl2',{alpha:false,antialias:false,depth:true,powerPreference:'low-power'})
const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches
let simulation,index=0,target=0,serial=0,loading=false,mode='',toastTimer
let zoom=1,mix=0,toZoom=1,toMix=0,clock=0,last=0,remaining=0
let res=1,slow=0,fast=0,frames=0,finalFrame=false,resize=true,lost=false
const contacts=new Map()
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,reduced?0:ms))
function toast(message){
 $('#toast').textContent=message
 $('#toast').style.opacity=1
 clearTimeout(toastTimer)
 toastTimer=setTimeout(()=>$('#toast').style.opacity=0,1550)
}
const buttons=gallery.map(([name,zh],i)=>{
 const swatch=document.createElement('button')
 swatch.style.setProperty('--sample','url(assets/'+names[i]+'-sm.webp)')
 swatch.dataset.tip=name
 swatch.setAttribute('aria-label',name)
 $('nav').append(swatch)
 const line=document.createElement('button')
 line.innerHTML='0'+(i+1)+'<img src="assets/'+names[i]+'-sm.webp" alt=""><b>'+name+'</b><span lang="zh">'+zh+'</span>'
 $('#list').append(line)
 swatch.onclick=line.onclick=()=>select(i)
 return swatch
})
for(let [i,h] of [5,11,18,10,23,15,8,14,5].entries()){
 const bar=document.createElement('i')
 bar.style.cssText='height:'+h+'px;animation-delay:-'+i*.23+'s'
 $('#wave').append(bar)
}
$('#sound').onclick=async()=>{
 try{
   const on=await sound.toggle()
   $('#sound').setAttribute('aria-pressed',on)
   $('#state').textContent=on?'On':'Off'
 }catch{toast('Sound unavailable')}
}
$('#brand').onclick=$('#menu').onclick=()=>{
 setPanel('');cancel();dialog.showModal();dialog.scrollTop=0
}
$('#close').onclick=()=>dialog.close()
$('#prev').onclick=()=>select((target+5)%6)
$('#next').onclick=()=>select((target+1)%6)
function reset(){
 if(loading)return
 simulation?.reset()
 cancel();setPanel('');toMix=0;toZoom=1;wake()
 $('#reset svg').animate([{transform:'rotate(0)'},{transform:'rotate(-360deg)'}],{duration:460})
 toast('Material reset')
 updateTools()
}
$('#reset').onclick=reset
function updateTools(){
 $('#blend').classList.toggle('used',toMix>0)
 $('#lens').classList.toggle('used',toZoom>1)
 if(mode){
   range.value=mode==='lens'?(toZoom-1)*25:toMix*100
   $('output').textContent=mode==='lens'?toZoom.toFixed(1)+'×':Math.round(toMix*100)+'%'
 }
}
function setPanel(next){
 mode=next
 for(let id of ['lens','blend'])$('#'+id).setAttribute('aria-expanded',next===id)
 panel.hidden=!mode
 $('label').textContent=mode==='lens'?'Magnify':gallery[index][3]
 updateTools()
}
for(let id of ['lens','blend'])$('#'+id).onclick=()=>setPanel(mode===id?'':id)
range.oninput=()=>{
 if(mode==='lens')toZoom=1+range.value/25
 else toMix=range.value/100
 updateTools();wake()
}
function zoomBy(change){
 toZoom=Math.min(5,Math.max(1,toZoom+change))
 wake();updateTools()
}
stage.addEventListener('wheel',e=>{
 e.preventDefault()
 zoomBy(-Math.max(-1,Math.min(1,e.deltaY*(e.deltaMode? .14:.004))))
},{passive:false})
window.addEventListener('keydown',e=>{
 if(dialog.open)return
 if(e.key==='Escape')setPanel('')
 if(e.target===range)return
 if(e.key==='ArrowLeft')$('#prev').click()
 if(e.key==='ArrowRight')$('#next').click()
 if(e.key==='+'||e.key==='=')zoomBy(.5)
 if(e.key==='-')zoomBy(-.5)
})
function cancel(){
 contacts.clear()
 sound.stop()
 touch.classList.remove('active')
}
function hint(){
 touch.style.left=touch.style.top=''
 touch.className=''
 $(' #touch span').textContent=gallery[index][2]
 canvas.setAttribute('aria-label',gallery[index][0]+'. '+gallery[index][2])
}
function wake(){remaining=[2.2,4,.65,1.65,1.9,2.5][index];finalFrame=false}
async function select(next,force=false){
 if(dialog.open)dialog.close()
 if(!force&&index===next&&!loading&&simulation)return
 const id=++serial
 target=next;loading=true
 setPanel('');cancel()
 const first=!simulation
 if(!first){
   veil.style.transitionDuration='.23s'
   veil.style.opacity=1;touch.classList.add('away')
   caption.style.opacity=0
 }
 try{
   const [image]=await Promise.all([!gl||next%2===0?loadImage(next):null,first?null:sleep(240)])
   if(id!==serial||lost)return
   simulation?.save()
   simulation?.dispose()
   simulation=null
   index=next
   zoom=toZoom=1;mix=toMix=0
   frames=slow=fast=clock=0;res=1;resize=true
   updateTools()
   simulation=gl?mount(gl,index,image):fallback(canvas,image)
   $('#number').textContent='0'+(index+1)
   title.textContent=gallery[index][0]
   title.classList.toggle('long',index===1||index===4)
   buttons.forEach((b,i)=>b.setAttribute('aria-current',index===i))
   hint()
   wake();loading=false
   render(performance.now(),true)
   requestAnimationFrame(()=>{
     if(id!==serial)return
     veil.style.transitionDuration='.52s'
     veil.style.opacity=0
     caption.style.opacity=1
     if(!reduced)caption.animate([{transform:'translateY(13px)',opacity:0},{transform:'none',opacity:1}],{duration:610,easing:'cubic-bezier(.22,.72,.22,1)'})
   })
 }catch(error){
   if(id!==serial)return
   console.error(error)
   loading=false;veil.style.opacity=0;caption.style.opacity=1
   if(gl&&!simulation){
     gl=null
     const other=document.createElement('canvas')
     canvas.replaceWith(other)
     canvas=other
     lite();select(next,true)
   }else{target=index;toast('Unable to load material');hint()}
 }
}
function lite(){
 $('#blend').hidden=true
 $('#guide').textContent='Still gallery · WebGL 2 is unavailable. Touch any material to inspect it through a magnifying lens.'
 $('#reset').setAttribute('aria-label','Reset magnification')
 gallery.forEach(g=>g[2]='Touch to inspect')
 toast('Still gallery · WebGL 2 unavailable')
}
if(!gl)lite()
function follow(e){
 touch.style.left=e.clientX+'px';touch.style.top=e.clientY+'px'
 touch.classList.remove('away')
}
stage.oncontextmenu=e=>e.preventDefault()
stage.onpointerdown=e=>{
 if(e.button!==0||loading||contacts.size>=5)return
 setPanel('')
 stage.setPointerCapture(e.pointerId)
 follow(e);touch.classList.add('active')
 contacts.set(e.pointerId,{id:e.pointerId,x:e.clientX,y:e.clientY,px:e.clientX,py:e.clientY,pressure:e.pressure||.5,start:performance.now()})
 wake()
}
stage.onpointermove=e=>{
 if(loading)return
 const c=contacts.get(e.pointerId)
 if(c){
   c.x=e.clientX;c.y=e.clientY;c.pressure=e.pressure||.5
   follow(e)
 }else if(!contacts.size&&e.pointerType==='mouse'){
   if(!touch.classList.contains('active'))return
   follow(e)
 }
}
stage.onpointerleave=()=>{if(!contacts.size&&touch.classList.contains('active'))touch.classList.add('away')}
stage.onpointerup=e=>{
 const c=contacts.get(e.pointerId)
 if(c){c.up=true;c.x=e.clientX;c.y=e.clientY;wake()}
 if(e.pointerType!=='mouse')touch.classList.add('away')
}
stage.onpointercancel=stage.onlostpointercapture=e=>{
 const c=contacts.get(e.pointerId)
 if(!c?.up)contacts.delete(e.pointerId)
 if(!contacts.size)touch.classList.add('away')
}
function pause(){
 cancel()
 simulation?.save()
}
window.addEventListener('blur',pause)
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause();else wake()})
window.addEventListener('pagehide',pause)
window.onresize=()=>{resize=true;cancel();wake()}
canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();lost=true;pause()})
canvas.addEventListener('webglcontextrestored',()=>{lost=false;simulation=null;select(target,true)})

function render(now,initial=false){
 if(!simulation||loading||lost||document.hidden)return
 const w=innerWidth,h=innerHeight
 if(!w||!h)return
 const elapsed=initial?16:Math.max(1,now-last)
 last=now
 const dt=Math.min(.04,elapsed/1000)
 clock+=dt
 const approach=(a,b)=>Math.abs(a-b)<.001||reduced?b:a+(b-a)*(1-Math.exp(-dt*13))
 zoom=approach(zoom,toZoom)
 mix=approach(mix,toMix)
 const points=[]
 for(const [id,c] of contacts){
   points.push({id,x:(w/2+(c.x-w/2)/zoom)/h,y:.5+(c.y-h/2)/zoom/h,dx:(c.x-c.px)/zoom/h,dy:(c.y-c.py)/zoom/h,
    pressure:c.pressure,age:Math.max(0,(now-c.start)/1000)})
   c.px=c.x;c.py=c.y
   if(c.up)contacts.delete(id)
 }
 if(points.length||zoom!==toZoom||mix!==toMix)wake()
 if(!resize&&remaining<=0&&finalFrame)return
 remaining-=elapsed/1000
 // Use fewer fragments in motion on slow devices. Restore detail once at rest.
 if(frames++>2&&remaining>0){
   slow=elapsed>32?slow+1:0;fast=elapsed<20?fast+1:0
   if(slow>=3){res=Math.max(.22,res*.73);slow=0}
   if(fast>=50){res=Math.min(1,res*1.12);fast=0}
 }
 finalFrame=remaining<=0
 const dpr=Math.min(devicePixelRatio,2,Math.sqrt(2650000/(w*h)))
 const scale=finalFrame?dpr:Math.min(dpr,Math.max(dpr*res,Math.sqrt(115000/(w*h))))
 const W=Math.max(1,Math.round(w*scale)),H=Math.max(1,Math.round(h*scale))
 if(resize||W!==canvas.width||H!==canvas.height){
   canvas.width=W;canvas.height=H;resize=false
 }
 const frame={aspect:w/h,dt,time:clock,points,zoom,mix}
 simulation.draw(frame)
 sound.update(frame,index)
}
function loop(t){render(t);requestAnimationFrame(loop)}
select(0)
requestAnimationFrame(loop)
