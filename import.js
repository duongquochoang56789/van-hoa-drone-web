const assetNames=['pine','reindeer','snowflake','peach','apricot','rice_cake'];
function validatePlan(p){
 if(p.status==='needs_input')throw Error(p.question || 'Kế hoạch cần bổ sung thông tin.');
 if(p.status==='needs_asset')throw Error('Thiếu mẫu: '+(Array.isArray(p.missing)?p.missing.join(', '):'hãy kiểm tra danh mục.'));
 if(p.status!=='ready')throw Error('Kế hoạch cần có status bằng ready.');
 if(p.drone_count!==400)throw Error('Thư viện kế hoạch dùng 400 drone.');
 if(typeof p.title!=='string'||!p.title.trim())throw Error('Cần tên tiết mục trong title.');
 if(!Number.isInteger(p.duration_s)||p.duration_s<1||p.duration_s>180)throw Error('duration_s phải từ 1 đến 180 giây.');
 if(!Array.isArray(p.scenes)||!p.scenes.length||p.scenes.length>12)throw Error('Kế hoạch cần từ 1 đến 12 cảnh.');
 let total=0;
 p.scenes.forEach((s,i)=>{
   const scene='Cảnh '+(i+1);
   if(!s || !assetNames.includes(s.asset))throw Error(scene+' có mã mẫu chưa hỗ trợ. Có thể dùng '+assetNames.join(', ')+'.');
   if(typeof s.name!=='string'||!s.name.trim())throw Error(scene+' thiếu tên.');
   if(!Number.isInteger(s.hold_s)||s.hold_s<1)throw Error(scene+' cần hold_s nguyên, ít nhất 1 giây.');
   if(!Number.isInteger(s.transition_s)||(i===0?s.transition_s!==0:s.transition_s<1))throw Error(scene+' có transition_s sai. Cảnh đầu bằng 0, các cảnh sau từ 1 giây.');
   total+=s.transition_s+s.hold_s;
 });
 if(total!==p.duration_s)throw Error('Các cảnh cộng thành '+total+' giây, trong khi duration_s là '+p.duration_s+'.');
}
async function readAsset(file){
 const res=await fetch(file);
 if(!res.ok)throw Error('Chưa tải được dữ liệu mẫu. Hãy thử lại.');
 return res.json();
}
let library;
async function compilePlan(p){
 validatePlan(p);
 library??=await readAsset('library.json');
 const drones=Array.from({length:400},(_,i)=>({drone_id:i+1,keyframes:[]}));
 let order=drones.map((_,i)=>i),prev=null,clock=0;
 const scenes=[];
 for(const s of p.scenes){
   const clip=library[s.asset];
   if(prev){
     order=order.map(i=>prev.next[s.asset][i]);
     scenes.push({name:'Chuyển sang '+s.name,start_s:clock,end_s:clock+s.transition_s});
   }
   clock+=s.transition_s;
   drones.forEach((d,i)=>{
     for(const k of clip.tracks[order[i]])d.keyframes.push({...k,time_s:Number((clock+k.time_s/clip.duration*s.hold_s).toFixed(6))});
   });
   scenes.push({name:s.name,start_s:clock,end_s:clock+s.hold_s});
   clock+=s.hold_s;prev=clip;
 }
 return {format:'vanhoa.points.v1',name:p.title,units:'m',up_axis:'Z',interpolation:'smoothstep',duration_s:clock,scenes,drones};
}
function enableImporter(){
 const field=el('jsonText'),feedback=el('feedback');
 const fileInput=el('jsonFile');
 let revision=0;
 el('openJson').onclick=()=>fileInput.click();
 el('example').onclick=async()=>{
   const token=++revision;
   try{
     const sample=await readAsset('sample-plan.json');
     if(token===revision){field.value=JSON.stringify(sample,null,2);feedback.textContent='';field.focus()}
   }catch(e){if(token===revision)feedback.textContent=e.message}
 };
 field.oninput=()=>{revision++;feedback.textContent=''};
 fileInput.onchange=()=>{
   const file=fileInput.files[0];
   fileInput.value='';
   if(file)renderInput(file);
 };
 el('jsonForm').onsubmit=e=>{e.preventDefault();renderInput(null)};
 async function renderInput(file){
   const token=++revision;
   feedback.textContent='Đang kiểm tra…';
   try{
     if(file){
       const text=await file.text();
       if(token!==revision)return;
       field.value=text.replace(/^\uFEFF/,'');
     }
     let p;
     try{p=JSON.parse(field.value.trim())}catch{throw Error('JSON chưa đúng cú pháp. Kiểm tra dấu phẩy và dấu ngoặc.')}
     if(!['vanhoa.plan.v1','vanhoa.points.v1'].includes(p?.format))throw Error('Cần JSON vanhoa.plan.v1 hoặc vanhoa.points.v1.');
     const plan=p.format==='vanhoa.plan.v1'?p:null;
     const data=plan?await compilePlan(plan):p;
     if(token!==revision)return;
     const shots=data.scenes?.filter(s=>!s.name?.startsWith('Chuyển sang ')).map(s=>[s.name,s.start_s]);
     loadShow(data,shots,plan);el('preview').hidden=false;el('title').textContent=data.name||'Tiết mục của anh';
     draw();feedback.textContent='Đã dựng '+tracks.length+' drone · '+data.duration_s+' giây.'+(file?' Tệp '+file.name:'');
     el('preview').scrollIntoView({block:'start'});if(!matchMedia('(prefers-reduced-motion: reduce)').matches)play(true);
   }catch(e){if(token===revision)feedback.textContent=e.message}
 }
}
