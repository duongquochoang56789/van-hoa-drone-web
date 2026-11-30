'use strict';
const catalog=[
 ['pine','Cây thông lên đèn','cay thong(?: len den)?|thong len den'],
 ['reindeer','Tuần lộc chạy','tuan loc(?: sai buoc| chay)?'],
 ['snowflake','Bông tuyết xoay','bong tuyet(?: xoay)?|tuyet xoay'],
 ['peach','Đào hồng hé nở','(?:canh dao|hoa dao|dao hong|dao)(?: he no| no)?'],
 ['apricot','Mai vàng nở','(?:hoa mai|mai vang|mai)(?: no ro| no)?'],
 ['rice_cake','Bánh chưng xoay','banh chung(?: xanh)?(?: xoay)?']
];
const themes=[
 ['tu dong sang xuan',['snowflake','peach','apricot'],'Từ đông sang xuân'],
 ['noel|giang sinh',['pine','reindeer','snowflake'],'Đêm Giáng sinh'],
 ['tet(?: nguyen dan)?',['peach','apricot','rice_cake'],'Sắc xuân']
];
function plain(s){return s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/gi,'d').toLowerCase().trim()}
function findShapes(text){
 const found=[];
 for(const [asset,name,pattern] of catalog){
   for(const hit of text.matchAll(new RegExp('\\b(?:'+pattern+')\\b','g')))found.push({asset,name,index:hit.index,length:hit[0].length});
 }
 return found.sort((a,b)=>a.index-b.index);
}
function newStoryboard(brief){
 const original=brief.normalize('NFC').trim();
 // Distinguish the action “rơi” from the sequencing word “rồi”.
 let words=plain(original.toLowerCase().replace(/rơi/g,'r0i'));
 const blank=match=>' '.repeat(match.length);
 const count=words.match(/\b(\d+)\s*(?:drone|diem sang|diem)\b/);
 if(count && +count[1]!==400)throw Error('Thư viện hiện dựng 400 drone. Anh có thể sửa yêu cầu hoặc nhập JSON tọa độ riêng.');
 const durations=[...words.matchAll(/\b(\d+)\s*(?:giay|s)\b/g)];
 if(durations.length>1)throw Error('Hãy ghi một tổng thời lượng khi tạo. Sau khi dựng, anh có thể chỉnh riêng từng cảnh.');
 const duration=durations.length?Number(durations[0][1]):30;
 const found=findShapes(words);
 for(const hit of [...found].reverse())words=words.slice(0,hit.index)+' '.repeat(hit.length)+words.slice(hit.index+hit.length);
 const theme=themes.find(([pattern])=>new RegExp('\\b(?:'+pattern+')\\b').test(words));
 if(theme)words=words.replace(new RegExp('\\b(?:'+theme[0]+')\\b','g'),blank);
 let assets=found.length?found.map(h=>h.asset):theme?theme[1]:[];
 // Strip only presentation language. Unrecognised nouns and actions remain visible for review.
 const remaining=words.replace(/\b\d+\s*(?:drone|diem sang|diem|giay|s)\b/g,blank)
   .replace(/\b(?:tao|lam|dung|mot|cho|toi|anh|em|xin|muon|show|tiet muc|chuong trinh|keo dai|tong cong|tong|thoi luong|chu de|gom|bat dau|mo dau|bang|roi|sau do|tiep theo|chuyen thanh|chuyen sang|den|thanh|ket thuc|ket|voi|va|trong|canh|3d|nhe)\b/g,blank)
    .replace(/[^a-z0-9 ]/g,' ');
 const missing=Array.from(remaining.matchAll(/[a-z0-9]+(?: [a-z0-9]+)*/g),m=>original.slice(m.index,m.index+m[0].length)).join(' · ');
 if(!assets.length && !missing)assets=themes[0][1];
 if(!assets.length)throw Error('Chưa tìm được mẫu phù hợp. Hãy đổi ý tưởng hoặc dùng Nhập JSON cho tác phẩm tự do.');
 const transitions=assets.length-1;
 if(duration<assets.length+transitions || duration>180 || assets.length>12)throw Error('Cần đủ ít nhất 1 giây mỗi cảnh và mỗi lần chuyển, tối đa 180 giây và 12 cảnh.');
 const blend=transitions?Math.min(2,Math.floor((duration-assets.length)/transitions)):0;
 const available=duration-transitions*blend;
 const scenes=assets.map((asset,i)=>({asset,name:catalog.find(c=>c[0]===asset)[1],transition_s:i?blend:0,hold_s:Math.floor(available/assets.length)+(i<available%assets.length?1:0)}));
 return {plan:{format:'vanhoa.plan.v1',status:'ready',title:theme?.[2]||scenes.map(s=>s.name).join(' · '),drone_count:400,duration_s:duration,scenes},missing};
}
function editStoryboard(brief,current,last){
 const plan=structuredClone(current),words=plain(brief);
 const fixed=words.match(/\bgiu\s+(?:nguyen\s+)?tong(?:\s+(?:thoi luong|van|la|o|muc))*\s*(?:(\d+)\s*(?:giay|s))?/);
 const rest=fixed?words.replace(fixed[0],''):words;
 const change=rest.match(/\b(them|tang|bot|giam|tong cong|ve|thanh|con|bang|dung)\s*(\d+)\s*(?:giay|s)\b/);
 let index=-1;
 if(change){
   const extras=rest.replace(change[0],'').replace(/\bcanh\s+\d+\b/g,' ');
   let unmatched=extras;
   for(const hit of findShapes(extras).reverse())unmatched=unmatched.slice(0,hit.index)+' '+unmatched.slice(hit.index+hit.length);
   unmatched=unmatched.replace(/\b(?:hay|cho|toi|anh|em|xin|van|canh|ve|keo dai|thoi luong|chay|lau|no|quay|xoay|bay|va|nhe|giup|sua|chinh)\b/g,' ').replace(/[^a-z0-9]/g,'').trim();
   if(unmatched)throw Error('Chưa hiểu toàn bộ yêu cầu sửa. Hãy nhập một thay đổi thời lượng cho một cảnh mỗi lượt.');
   const number=words.match(/\bcanh\s+(\d+)\b/);
   if(number)index=Number(number[1])-1;
   else{
     const names=findShapes(rest);
     const matches=plan.scenes.map((s,i)=>names.some(n=>s.asset===n.asset)?i:-1).filter(i=>i>=0);
     if(matches.length===1)index=matches[0];
   }
   if(!plan.scenes[index])throw Error('Hãy chỉ rõ cảnh, ví dụ “Cho cảnh 2 thêm 4 giây”.');
   const s=plan.scenes[index],n=Number(change[2]);
   if(['them','tang'].includes(change[1]))s.hold_s+=n;
   else if(['bot','giam'].includes(change[1]))s.hold_s-=n;
   else s.hold_s=n;
   if(s.hold_s<1)throw Error('Mỗi cảnh cần ít nhất 1 giây.');
 }else if(!fixed)throw Error('Chưa hiểu cách sửa. Thử “Cho mai nở thêm 4 giây” hoặc “Cho cảnh 2 tổng cộng 10 giây”.');
 else if(last && last.scenes.length===plan.scenes.length){
   index=plan.scenes.findIndex((s,i)=>s.hold_s!==last.scenes[i].hold_s);
 }
 const sum=()=>plan.scenes.reduce((n,s)=>n+s.transition_s+s.hold_s,0);
 let note='';
 if(fixed){
   const target=fixed[1]?Number(fixed[1]):current.duration_s;
   let delta=target-sum();
   for(const {s,i} of plan.scenes.map((s,i)=>({s,i})).sort((a,b)=>b.s.hold_s-a.s.hold_s)){
     if(i===index || !delta)continue;
     const shift=delta>0?delta:-Math.min(-delta,s.hold_s-1);
     if(shift){s.hold_s+=shift;delta-=shift;note+='Cảnh '+(i+1)+' '+(shift>0?'tăng ':'giảm ')+Math.abs(shift)+' giây. ';}
   }
   if(delta)throw Error('Các cảnh còn lại không đủ thời gian để bù. Hãy chọn tổng dài hơn.');
 }
 plan.duration_s=sum();validatePlan(plan);
 return {plan,missing:'',note};
}
function enableStudio(){
 let pending=null,versions=[];
 const brief=el('brief'),panel=el('draft'),msg=el('studioStatus');
 function clear(){pending=null;panel.hidden=true;msg.textContent=''}
 function mode(edit){
   el('editMode').checked=edit;el('newMode').checked=!edit;
   brief.placeholder=edit?'Cho mai nở thêm 4 giây, giữ tổng 30 giây':'400 drone, từ đông sang xuân trong 30 giây';
   clear();
 }
 function review(){
   clear();
   try{
     if(!brief.value.trim())throw Error('Nhập ý tưởng hoặc chọn một ví dụ.');
     pending=el('editMode').checked?editStoryboard(brief.value,currentPlan,versions.at(-1)):newStoryboard(brief.value);
     validatePlan(pending.plan);
     const {plan,missing,note}=pending;
     el('draftTitle').textContent=plan.title+' · '+plan.duration_s+' giây';
     el('draftList').replaceChildren(...plan.scenes.map(s=>{
       const li=document.createElement('li');li.textContent=s.name+' · '+s.hold_s+' giây'+(s.transition_s?' (chuyển vào '+s.transition_s+' giây)':'');return li;
     }));
     el('draftNote').textContent=missing?'Phần chưa nhận diện trong yêu cầu: “'+missing+'”. Chỉ các cảnh liệt kê sẽ được dựng.':note||'';
     el('accept').textContent=missing?'Dựng phần đã có':'Duyệt và dựng';panel.hidden=false;
   }catch(e){clear();msg.textContent=e.message}
 }
 async function render(plan){
   const data=await compilePlan(plan);
   loadShow(data,data.scenes.filter(s=>!s.name.startsWith('Chuyển sang ')).map(s=>[s.name,s.start_s]),plan);
   el('preview').hidden=false;draw();if(!matchMedia('(prefers-reduced-motion: reduce)').matches)play(true);
 }
 async function commit(undo){
   const old=currentPlan,target=undo?versions.at(-1):pending?.plan;
   if(!target)return;
   el('studioFields').disabled=true;
   try{
     await render(target);
     if(undo)versions.pop();else if(old)versions.push(old);
     el('undo').disabled=!versions.length;el('editMode').disabled=false;
     brief.value='';mode(true);msg.textContent=(undo?'Đã hoàn tác. ':'Đã dựng. ')+target.title+' · '+target.duration_s+' giây.';
   }catch(e){msg.textContent=e.message}
   finally{el('studioFields').disabled=false}
 }
 el('studioForm').hidden=false;el('preview').hidden=true;el('facts').textContent='';el('share').textContent='Chia sẻ trang tạo';
 el('studioForm').onsubmit=e=>{e.preventDefault();review()};
 brief.oninput=clear;el('newMode').onchange=()=>mode(false);el('editMode').onchange=()=>mode(true);
 el('accept').onclick=()=>commit(false);el('undo').onclick=()=>commit(true);el('revise').onclick=()=>{clear();brief.focus()};
 el('fillBrief').onclick=()=>{brief.value=el('editMode').checked?'Cho cảnh 3 thêm 4 giây, giữ tổng 30 giây':'400 drone, từ đông sang xuân trong 30 giây';review()};
}
