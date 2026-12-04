'use strict';
const el=id=>document.getElementById(id),canvas=el('sky'),ctx=canvas.getContext('2d'),glHost=el('skyGlHost'),stageBox=canvas.closest('section');
let yaw=0,pitch=.06,zoom=1,focusId=null,selected=null,anchor=[.5,.5],screenDots=[];
let show,tracks=[],time=0,playing=false,previous=null,request=0,speed=1;
let showGrid=true,showTrails=false,showNeon=new URLSearchParams(location.search).get('neon')!=='0',lastAudit=null,auditToken=0;
let stageMode='bay',audienceMode=false,glStage=null,glReady=false,glFailed=false,glIdleReq=0;
let cinemaFull=false,autoFrameActive=false,camAnimReq=0,hudIdleTimer=0,glCustomFocus=null;
const storyUrlOn=new URLSearchParams(location.search).get('story')==='1';
let storiesCatalog=null,activeStory=null,storySubEnabled=storyUrlOn,autoDirectorEnabled=storyUrlOn,lastBeatIdx=-1,activeInspectorTab=storyUrlOn?'story':'visual';
const glStartTime=performance.now();
let glPosBuf=null,glColBuf=null,glTrailPosBuf=null,glTrailColBuf=null,glPickIdx=-1,glShowBounds=null;

const OPTICS_STORAGE_KEY='skyair_optics_v1';
const OPTICS_DEFAULTS={mode:'powerlaw',powerExp:0.40,corePx:5.0,haloPx:18.0,glowPower:0.32,splitCompare:false,splitRatio:0.5};
const OPTICS_PRESETS={
 balanced:{mode:'powerlaw',powerExp:0.40,corePx:5.0,haloPx:18.0,glowPower:0.32},
 gallery:{mode:'gallery',powerExp:0.00,corePx:5.0,haloPx:18.0,glowPower:0.30},
 audience:{mode:'powerlaw',powerExp:0.68,corePx:4.6,haloPx:14.0,glowPower:0.24},
 bright:{mode:'powerlaw',powerExp:0.25,corePx:5.8,haloPx:22.0,glowPower:0.42},
};
const opticsState=(()=>{
 let st={...OPTICS_DEFAULTS};
 try{
   const saved=JSON.parse(localStorage.getItem(OPTICS_STORAGE_KEY)||'null');
   if(saved&&typeof saved==='object')st={...st,...saved,splitCompare:false};
 }catch(_){}
 const sp=new URLSearchParams(location.search);
 const om=sp.get('optics');
 if(om&&['powerlaw','gallery','classic'].includes(om))st.mode=om;
 if(sp.get('compare')==='1')st.splitCompare=true;
 return st;
})();
let opticsLabOpen=Boolean(opticsState.splitCompare);
function zoomToSliderVal(z){
 const lo=Math.log(0.18),hi=Math.log(6.0);
 return Math.max(0,Math.min(100,((Math.log(Math.max(0.18,Math.min(6.0,z)))-lo)/(hi-lo))*100));
}
function sliderValToZoom(v){
 const lo=Math.log(0.18),hi=Math.log(6.0);
 return Math.exp(lo+(Math.max(0,Math.min(100,v))/100)*(hi-lo));
}
function updateOpticsTelemetry(){
 const tel=el('opticsTelemetry');
 if(!tel)return;
 const showTel=usingWebGL()&&(opticsState.splitCompare||opticsLabOpen);
 tel.hidden=!showTel;
 if(!showTel||!glStage?.getOpticsTelemetry)return;
 const t=glStage.getOpticsTelemetry();
 const zTxt=(zoom<1?zoom.toFixed(2):zoom.toFixed(1))+'×';
 if(opticsState.splitCompare){
   const autoTxt=t.autoGlowFactor<0.98?` · Auto-Hãm ${Math.round(t.autoGlowFactor*100)}% (@${t.nnPx.toFixed(1)}px)`:'';
   tel.textContent=`Cự ly ~${Math.round(t.cameraDist)}m (${zTxt}) · Trái Fixed: ${t.leftCorePx.toFixed(1)}/${t.leftHaloPx.toFixed(1)}px · Phải Power-Law: ${t.rightCorePx.toFixed(1)}/${t.rightHaloPx.toFixed(1)}px${autoTxt}`;
 }else{
   const lbl=t.mode==='gallery'?'Fixed-Pixel':t.mode==='classic'?'Linear 1/d':'Power-Law';
   const autoTxt=(t.mode==='powerlaw'&&t.autoGlowFactor<0.98)?` · Mật độ ${t.nnPx.toFixed(1)}px (Auto-Hãm ${Math.round(t.autoGlowFactor*100)}%)`:'';
   tel.textContent=`${lbl} · Cự ly ~${Math.round(t.cameraDist)}m (${zTxt}) · Core ${t.rightCorePx.toFixed(1)}px / Halo ${t.rightHaloPx.toFixed(1)}px · ${t.droneCount} drone${autoTxt}`;
 }
}
function syncOpticsUi(){
 const bar=el('opticsToolbar'),lab=el('opticsLab'),splitOv=el('splitCompareOverlay');
 const useGl=usingWebGL();
 if(bar)bar.hidden=flat||programKey==='gallery'||programKey==='story'||!useGl;
 if(lab)lab.hidden=flat||programKey==='gallery'||programKey==='story'||!useGl||!opticsLabOpen;
 if(splitOv)splitOv.hidden=!useGl||!opticsState.splitCompare;
 if(el('splitDivider'))el('splitDivider').style.left=(opticsState.splitRatio*100).toFixed(2)+'%';
 if(el('splitLabelRight'))el('splitLabelRight').textContent=(opticsState.mode==='classic'?'Linear 1/d · Sky Air ▶':'Soft Power-Law + ACES · Sky Air ▶');
 document.querySelectorAll('#opticsModes button[data-optics]').forEach(b=>{
   b.setAttribute('aria-pressed',String(b.dataset.optics===opticsState.mode));
 });
 if(el('toggleSplitCompare')){
   el('toggleSplitCompare').setAttribute('aria-pressed',String(opticsState.splitCompare));
   el('toggleSplitCompare').textContent=opticsState.splitCompare?'⇄ So sánh: Bật':'⇄ So sánh Song Song';
 }
 if(el('toggleOpticsLab'))el('toggleOpticsLab').setAttribute('aria-pressed',String(opticsLabOpen));
 if(el('hudCompare')){
   el('hudCompare').setAttribute('aria-pressed',String(opticsState.splitCompare));
   el('hudCompare').textContent=opticsState.splitCompare?'So sánh: Bật':'So sánh: Tắt';
 }
 if(el('optPowerExp')){el('optPowerExp').value=opticsState.powerExp;el('optPowerExpVal').textContent=opticsState.powerExp.toFixed(2)}
 if(el('optCorePx')){el('optCorePx').value=opticsState.corePx;el('optCorePxVal').textContent=opticsState.corePx.toFixed(1)+' px'}
 if(el('optHaloPx')){el('optHaloPx').value=opticsState.haloPx;el('optHaloPxVal').textContent=opticsState.haloPx.toFixed(1)+' px'}
 if(el('optGlowPower')){el('optGlowPower').value=opticsState.glowPower;el('optGlowPowerVal').textContent=opticsState.glowPower.toFixed(2)}
 document.querySelectorAll('#opticsLab .optics-presets button[data-preset]').forEach(b=>{
   const p=OPTICS_PRESETS[b.dataset.preset];
   const active=Boolean(p&&p.mode===opticsState.mode&&Math.abs(p.powerExp-opticsState.powerExp)<0.015&&Math.abs(p.corePx-opticsState.corePx)<0.15&&Math.abs(p.haloPx-opticsState.haloPx)<0.3);
   b.setAttribute('aria-pressed',String(active));
 });
 if(useGl&&glStage?.setOptics)glStage.setOptics(opticsState);
 updateOpticsTelemetry();
}
const noelScenes=[['Cây thông',0],['Tuần lộc',12],['Bông tuyết',28]];
const programs={
 gallery:{title:'Sky Air Studio — Thư Viện Show & Kể Chuyện',synopsis:'Khám phá trực quan 17 tiết mục drone 2.5D/3D, kể chuyện truyền cảm hứng bằng ánh sáng và kiểm định an toàn bay Skybrush ngay trên trình duyệt.',shots:[]},
 story:{title:'Sky Air Storytelling — Kể Chuyện Bằng Ánh Sáng',synopsis:'Biến đội hình drone thật thành tác phẩm truyền cảm hứng với kịch bản lời dẫn đồng bộ, góc máy Auto-Director và nhạc nền Ambient.',shots:[]},
 sketch:{title:'Phác Thảo Nét → Đội Hình Drone (Line-Art Studio)',synopsis:'Vẽ nét đơn hoặc tự tách đường tâm ảnh để rải 400 drone chuẩn tỉ lệ đường cong, khóa đều bước nhảy và triệt tiêu điểm thừa trước khi bay.',autoFit:true,defaultSpeed:1,shots:[]},
 studio:{title:'Tạo tiết mục bằng lời',synopsis:'Chọn chủ đề Tết, Noel, từ đông sang xuân hoặc kể tên các mẫu theo thứ tự. Duyệt phương án để xem 400 điểm sáng chuyển cảnh.',shots:[]},
 'proposal-500':{file:'proposal-500.json',autoFit:true,defaultSpeed:4,title:'Marry Me · Lời Cầu Hôn Ánh Sáng 2.5D (500 Drone · 5 Hồi Cảm Động)',synopsis:'Show cầu hôn 500 Drone 2.5D với 5 hồi hoạt ảnh động nội bộ lấy cảm hứng từ Bo0rIKtGPeg: Trái Tim & Quỹ Đạo xoay ngược chiều → Đôi Tay Chạm Nhau & MARRY ME → Mở Hộp Nâng Nhẫn Kim Cương → Nhẫn Trượt Vào Ngón Áp Út & I ♥ DO → Vũ Điệu Dưới Pháo Hoa (min 2.18 m · Đạt 100% Skybrush Outdoor).',shots:[]},
 'ironman-ai-400':{file:'ironman-ai-400.json',autoFit:true,defaultSpeed:5,title:'Iron Man AI · 4-Hồi Line-Art 2.5D (400 Drone · Skybrush)',synopsis:'Phương án tối ưu 400 Drone gom trọn 4 Hồi AI (khóa màu mắt/lõi cyan & gộp viền thoáng · step 3.3–3.6 m): Lò Phản Ứng Mark 85 → Bàn Tay Nạp Lõi → Bắn Tia Repulsor → Cú Tiếp Đất Siêu Anh Hùng (CV 0.15–0.18 · min 2.28 m · Auto Density-Aware WebGL · Đạt 100% Skybrush).',shots:[]},
 'ironman-ai':{file:'ironman-ai-700.json',autoFit:true,defaultSpeed:5,title:'Iron Man AI · 4-Hồi Line-Art 2.5D (700 Drone · Skybrush)',synopsis:'Show trình diễn liên hoàn 4 hồi 700 Drone từ 4 tác phẩm AI Line-Art (khử watermark + Skeleton 1-px + tách màu cục bộ chống lem + nổi khối 2.5D): Lò Phản Ứng Hồ Quang → Bàn Tay Nạp Lõi → Cú Bắn Tia Repulsor → Cú Tiếp Đất Siêu Anh Hùng (CV 0.13–0.17 · min 2.18m · Đạt 100% Skybrush Outdoor).',shots:[]},
 ironman:{file:'ironman-500.json',autoFit:true,defaultSpeed:5,title:'Iron Man Mark 85 · Line-Art 3D (500 Drone · Skybrush)',synopsis:'Thiết kế theo chuẩn Line-Art + Equal Arc-Length (CV 0.09–0.14 · 0% điểm thừa): Lò Phản Ứng Hồ Quang 3D → Mặt Nạ Chiến Giáp Mark 85 uốn khối 3D → Tư Thế Bắn Tia Repulsor → Chuyến Bay Siêu Thanh (500 Drone · Đạt chuẩn Skybrush Outdoor).',shots:[]},
 entrepreneur:{file:'entrepreneur-700.json',autoFit:true,defaultSpeed:5,title:'Nhật Ký Người Khởi Nghiệp 2.5D (700 Drone · Skybrush)',synopsis:'Hành trình 6 hồi cảm xúc từ nợ nần đến lòng biết ơn bằng 700 Drone 2.5D: Khởi Nghiệp & Máy Bay Giấy (2700K) → Xiềng Xích Nợ Nần (5600K) → Những Bàn Tay Trong Bóng Tối (2800K) → Ngày Đêm Gây Dựng (3000K) → Phá Tan Xiềng Xích & Đô Thị (3200K) → Vòng Tay Biết Ơn & Đèn Trời (2600K).',shots:[]},
 humanity:{file:'humanity-700.json',autoFit:true,defaultSpeed:5,title:'Hành Trình Nhân Loại 2.5D (700 Drone · Skybrush)',synopsis:'Hành trình tiến bộ của nhân loại qua 6 thời kỳ bằng 700 Drone 2.5D Smart Sampler: Ngọn Lửa Khởi Nguyên → Kim Tự Tháp Cổ Đại → Đầu Máy Công Nghiệp → Bóng Đèn Kỷ Nguyên Điện → Tên Lửa Vũ Trụ → Kết Nối Nhân Loại & AI.',shots:[]},
 halloween:{file:'halloween-500.json',autoFit:true,defaultSpeed:5,title:'Đêm Hội Halloween 2.5D (500 Drone · Skybrush)',synopsis:'Thiết kế theo chuẩn 2.5D nổi khối bằng Smart Sampler Blue-Noise: Bí Ngô Jack-o’-Lantern → Phù Thủy Cưỡi Chổi → Lâu Đài Ma & Đàn Dơi → Đầu Lâu Hồn Ma (500 Drone · Đạt chuẩn Skybrush Outdoor).',shots:[]},
 vietnam800:{file:'vietnam-800.json',autoFit:true,defaultSpeed:5,title:'Tinh Hoa Việt Nam — Smart Sampler GĐ 3 (800 Drone · Skybrush)',synopsis:'Chuyển đổi trực tiếp từ 3D Mesh (.obj), Vector (.svg) và Concept Art 2.5D bằng Contour Edge Weighting + Blue Noise Poisson Disk: Khuê Văn Các → Rồng Hoàng Kim → Trống Đồng Chim Lạc → Phượng Hoàng Lửa (800 Drone · Đạt chuẩn Skybrush Outdoor).',shots:[]},
 halong:{file:'halong-400.json',autoFit:true,defaultSpeed:5,title:'Vịnh Hạ Long — Huyền Thoại Rồng Việt (400 Drone · Auto-N)',synopsis:'Auto-N chọn tối ưu 400 drone · 7 cảnh chuẩn Outdoor Skybrush: Cất cánh lưới mặt đất → Hòn Trống Mái → Thuyền Buồm Cánh Nâu → Rồng Lạc Việt → Hoa Sen Vàng → Pháo Hoa Vịnh Ngọc → Hạ cánh an toàn.',shots:[]},
 gaoking:{file:'gaoking-500.json',autoFit:true,defaultSpeed:5,title:'Siêu Nhân Gao · Bách Thú Vương 2.5D (500 Drone · Skybrush)',synopsis:'Nâng cấp toàn diện chuẩn 2.5D bằng Smart Sampler Blue-Noise: Cất cánh → 5 Siêu Thú (Gao Lion, Gao Eagle, Gao Shark, Gao Bison, Gao Tiger) → Hợp thể GaoKing cầm Kiếm Cá Mập sắc nét → Hạ cánh an toàn Skybrush.',shots:[]},
 paris:{file:'paris-500.json',autoFit:true,defaultSpeed:5,title:'Paris — Kinh Đô Ánh Sáng (500 Drone · Skybrush)',synopsis:'7 cảnh chuẩn an toàn bay ngoài trời: Cất cánh lưới mặt đất → Tháp Eiffel → Khải Hoàn Môn → Kim Tự Tháp Louvre → Khinh Khí Cầu sông Seine → Pháo Hoa Tam Sắc → Hạ cánh an toàn.',shots:[]},
 tokyo:{file:'tokyo-500.json',autoFit:true,defaultSpeed:5,title:'Tokyo — Sắc Hoa Anh Đào & Núi Phú Sĩ (500 Drone · Skybrush)',synopsis:'7 cảnh chuẩn an toàn bay ngoài trời: Cất cánh lưới mặt đất → Cổng Torii → Núi Phú Sĩ & Mặt Trời mọc → Hoa Anh Đào Sakura → Cá Chép Koi → Pháo Hoa Hanabi → Hạ cánh an toàn.',shots:[]},
 world:{file:'world-500.json',autoFit:true,defaultSpeed:5,title:'Kỳ Quan Thế Giới — World Wonders (500 Drone · Skybrush)',synopsis:'7 cảnh chuẩn an toàn bay ngoài trời: Cất cánh lưới mặt đất → Nhà Hát Con Sò Sydney → Kim Tự Tháp Giza → Tượng Nữ Thần Tự Do → Địa Cầu xoay 3D → Bồ Câu Hòa Bình → Hạ cánh an toàn.',shots:[]},
 spring:{file:'spring.json',title:'Từ đông sang xuân',synopsis:'Bông tuyết cuối đông nhường chỗ cho đào hồng và mai vàng.',shots:[['Tuyết rơi cuối đông',0],['Đào hồng báo xuân',10],['Mai vàng rực nở',19]]},
 import:{title:'Nhập JSON',synopsis:'Mở tệp hoặc dán kế hoạch vanhoa.plan.v1 hoặc dữ liệu điểm vanhoa.points.v1 để xem mô phỏng, kiểm định an toàn Skybrush và xuất tệp .skyc ngay trong trình duyệt.',shots:[]},
 tet:{file:'tet.json',title:'Tết kết đoàn',synopsis:'Từ cành đào phương Bắc, sắc xuân theo mai vàng vào Nam rồi về bên chiếc bánh chưng xanh.',shots:[['Cành đào',0],['Mai vàng',14],['Bánh chưng',29]]},
 'noel-3d':{file:'noel-3d.json',title:'Đêm sao phương Bắc · 3D',synopsis:'Sao chổi dẫn đường cho tuần lộc sải bước giữa trời đông. Khép màn, sáu cánh tuyết mở ra và xoay chậm.',shots:noelScenes},
 'noel-2d':{file:'noel-2d.json',title:'Đêm sao phương Bắc · 2D',synopsis:'Từ cây thông lên đèn đến tuần lộc và bông tuyết, xem từng đường nét ánh sáng ở góc chính diện.',shots:noelScenes}
};
const choice=new URLSearchParams(location.search).get('show');
const programKey=!choice||choice==='gallery'?'gallery':Object.hasOwn(programs,choice)?choice:'gallery';
const program=programs[programKey];
const flat=programKey==='noel-2d';
function homeAngle(){
 cancelAnimationFrame(camAnimReq);camAnimReq=0;
 glCustomFocus=null;autoFrameActive=false;
 if(glStage)glStage.setFocusFraming(null);
 yaw=programKey==='noel-3d'?.40:0;
 pitch=flat?0:programKey==='tet'?.06:.15;
 audienceMode=false;
 if(el('audience'))el('audience').setAttribute('aria-pressed','false');
}
homeAngle();
el('title').textContent=program.title;
document.title=program.title+' · Sky Air';
el('synopsis').textContent=program.synopsis;
el('facts').textContent=programKey==='gallery'?'Đang tải thư viện…':programKey==='story'?'Đang tải kịch bản…':'Đang tải…';
el('clock').textContent='—';
el('scene').textContent='';
stageBox.setAttribute('aria-label','Trình diễn '+(flat?'2D':'3D'));
document.body.classList.toggle('noel',programKey!=='tet');
const isCreatePage=programKey==='sketch'||programKey==='studio'||programKey==='import';
const navTarget=programKey==='gallery'?'[data-program="gallery"]':programKey==='story'?'[data-program="story"]':isCreatePage?'[data-nav="create"]':'[data-nav="stage"]';
document.querySelector(navTarget)?.setAttribute('aria-current','page');
if(el('createTabs')){
  el('createTabs').hidden=!isCreatePage;
  if(isCreatePage)el('createTabs').querySelector('[data-program="'+programKey+'"]')?.setAttribute('aria-current','page');
}
if(flat){
 stageMode='2d';
 if(el('angles'))el('angles').hidden=true;
 if(el('controlTitle'))el('controlTitle').textContent='Thu phóng';
 if(el('gestures'))el('gestures').textContent='Vuốt hai ngón trên trackpad hoặc tách hai ngón trên điện thoại để phóng sát điểm sáng.';
 if(el('gestures'))canvas.setAttribute('aria-label',el('gestures').textContent);
}
function usingWebGL(){return !flat&&glReady&&stageMode!=='2d'}
function getBackplateUrl(){
 const item=galleryCatalog?.shows?.find(s=>s.slug===programKey);
 if(item?.backplate)return item.backplate;
 return ({halong:'media/backplates/halong_bay_night.jpg',paris:'media/backplates/paris_seine_night.jpg',tokyo:'media/backplates/tokyo_bay_night.jpg'}[programKey]||'media/backplates/festival_waterfront_night.jpg');
}
function syncModeUi(){
 const toolbar=el('stageToolbar'),modesBar=el('stageModes'),neonBtn=el('toggleNeon'),badge=el('renderBadge');
 if(toolbar)toolbar.hidden=(programKey==='gallery'||programKey==='story');
 if(modesBar){
   modesBar.hidden=flat;
   modesBar.querySelectorAll('button[data-mode]').forEach(b=>{
     b.setAttribute('aria-pressed',String(b.dataset.mode===stageMode));
     if(glFailed&&b.dataset.mode!=='2d')b.disabled=true;
   });
 }
 if(neonBtn){
   neonBtn.setAttribute('aria-pressed',String(showNeon));
   neonBtn.textContent=showNeon?'Neon: Bật':'Neon: Tắt';
 }
 const useGl=usingWebGL();
 glHost.hidden=!useGl;
 canvas.hidden=useGl;
 if(useGl){
   glStage.setMode(stageMode,getBackplateUrl());
   glStage.setShowGrid(showGrid);
   glStage.setNeon(showNeon);
   if(glStage.setOptics)glStage.setOptics(opticsState);
   glStage.resize();
 }
 syncOpticsUi();
 if(badge){
   if(flat){
     badge.hidden=showNeon;
     if(!showNeon)badge.textContent='Canvas 2D · Tắt Neon';
   }else{
     badge.hidden=useGl&&opticsState.splitCompare;
     if(useGl&&!opticsState.splitCompare){
       const optTag=opticsState.mode==='gallery'?'Fixed-Pixel':opticsState.mode==='classic'?'Linear 1/d':'Power-Law ACES';
       badge.textContent=(stageMode==='bay'?(showNeon?'WebGL HDR · Bờ Vịnh':'WebGL Sắc Nét · Bờ Vịnh'):stageMode==='tech'?(showNeon?'WebGL · Kỹ Thuật z=0':'WebGL Sắc Nét · z=0'):(showNeon?'WebGL · Thực Địa':'WebGL Sắc Nét · Thực Địa'))+' · '+optTag;
     }else if(!useGl){
       badge.textContent=showNeon?'Canvas 2D':'Canvas 2D · Tắt Neon';
     }
   }
 }
}
function stopIdleLoop(){if(glIdleReq){cancelAnimationFrame(glIdleReq);glIdleReq=0}}
function ensureIdleLoop(){
 if(playing||el('preview').hidden||!usingWebGL()||stageMode!=='bay')return stopIdleLoop();
 if(glIdleReq)return;
 const step=now=>{
   if(playing||el('preview').hidden||!usingWebGL()||stageMode!=='bay'){glIdleReq=0;return}
   glStage.render((now-glStartTime)*0.001);
   glIdleReq=requestAnimationFrame(step);
 };
 glIdleReq=requestAnimationFrame(step);
}
document.querySelectorAll('#stageModes button[data-mode]').forEach(b=>{
 b.onclick=()=>{
   const m=b.dataset.mode;
   if(glFailed&&m!=='2d')return;
   stageMode=m;
   syncModeUi();
   draw();
   ensureIdleLoop();
 };
});
if(el('toggleNeon')){
 el('toggleNeon').onclick=()=>{
   showNeon=!showNeon;
   syncModeUi();
   draw();
   ensureIdleLoop();
 };
}
function isStageFullscreen(){
 return Boolean(document.fullscreenElement===stageBox||cinemaFull);
}
function syncHudState(){
 const hud=el('cinemaHud'),fullNow=isStageFullscreen();
 if(hud)hud.hidden=!fullNow;
 if(el('cinemaFull'))el('cinemaFull').setAttribute('aria-pressed',String(fullNow));
 if(!fullNow)return;
 if(el('hudScene'))el('hudScene').textContent=el('scene').textContent||'';
 if(el('hudMeta'))el('hudMeta').textContent=el('facts').textContent||'';
 if(el('hudPlay'))el('hudPlay').textContent=playing?'Tạm dừng':(show&&time>=show.duration_s?'Phát lại':'Phát');
 if(el('hudTime')&&show){el('hudTime').max=show.duration_s;el('hudTime').value=time;}
 if(el('hudClock')&&show){
   el('hudClock').textContent=isAudioSyncActive()
     ?('🎙 '+fmtStamp(storyAudioEl.currentTime)+' / '+fmtStamp(activeStory.audioSync.duration_s)+' · Sync')
     :fmtClock(time,show.duration_s);
 }
 if(el('hudSpeed'))el('hudSpeed').textContent=speed+'×';
 if(el('hudAudience'))el('hudAudience').setAttribute('aria-pressed',String(audienceMode));
 if(el('hudNeon')){
   el('hudNeon').setAttribute('aria-pressed',String(showNeon));
   el('hudNeon').textContent=showNeon?'Neon: Bật':'Neon: Tắt';
 }
 if(el('hudShots')){
   el('hudShots').querySelectorAll('button').forEach(b=>{
     const st=Number(b.dataset.start),en=Number(b.dataset.end);
     const active=time>=st-0.05 && time<en;
     b.setAttribute('aria-pressed',String(active));
   });
 }
}
function wakeCinemaHud(){
 clearTimeout(hudIdleTimer);
 stageBox.classList.remove('hud-idle');
 if(!isStageFullscreen())return;
 hudIdleTimer=setTimeout(()=>{
   const hud=el('cinemaHud');
   if(isStageFullscreen() && (!hud || !hud.matches(':hover'))){
     stageBox.classList.add('hud-idle');
   }
 },2800);
}
function evalFramePositions(buf){
 const n=tracks.length;
 for(let i=0;i<n;i++){
   const f=frame(tracks[i].keys,time),i3=i*3;
   buf[i3]=f.p[0];buf[i3+1]=f.p[1];buf[i3+2]=f.p[2];
 }
 return n;
}
function applyBestView({animate=true,jumpIfGround=false}={}){
 if(!show||!tracks.length)return false;
 let jumped=false;
 if(jumpIfGround && show.scenes?.length>=3 && time<2.0){
   const s1=show.scenes[1];
   time=Math.max(s1.start_s, s1.end_s-3.0);
   jumped=true;
 }
 cancelAnimationFrame(camAnimReq);camAnimReq=0;
 audienceMode=false;autoFrameActive=true;
 const targetYaw=flat?0:(programKey==='noel-3d'?0.36:-0.14);
 const targetPitch=flat?0:(stageMode==='bay'?0.09:0.06);
 if(usingWebGL() && glStage && glPosBuf){
   glStage.resize();
   const n=evalFramePositions(glPosBuf);
   const fit=glStage.computeBestFraming(glPosBuf,n,stageMode==='bay');
   const startYaw=yaw,startPitch=pitch,startZoom=zoom;
   const startCenter=glCustomFocus?.center?[...glCustomFocus.center]:(glShowBounds?.center?[...glShowBounds.center]:[...fit.center]);
   const startDist=glCustomFocus?.dist||(glShowBounds?Math.max(85,glShowBounds.diameter*1.95):fit.dist);
   const doAnim=animate && !matchMedia('(prefers-reduced-motion: reduce)').matches;
   if(!doAnim){
     yaw=targetYaw;pitch=targetPitch;zoom=1;focusId=null;glPickIdx=-1;anchor=[.5,.5];
     glCustomFocus={center:fit.center,dist:fit.dist};
     glStage.setFocusFraming(fit.center,fit.dist);
     draw();
     return jumped;
   }
   const t0=performance.now(),dur=420;
   const step=now=>{
     const u=Math.min(1,(now-t0)/dur),e=1-Math.pow(1-u,3);
     yaw=startYaw+(targetYaw-startYaw)*e;
     pitch=startPitch+(targetPitch-startPitch)*e;
     zoom=startZoom+(1.0-startZoom)*e;
     const curC=[
       startCenter[0]+(fit.center[0]-startCenter[0])*e,
       startCenter[1]+(fit.center[1]-startCenter[1])*e,
       startCenter[2]+(fit.center[2]-startCenter[2])*e,
     ];
     const curD=startDist+(fit.dist-startDist)*e;
     glCustomFocus={center:curC,dist:curD};
     glStage.setFocusFraming(curC,curD);
     draw();
     if(u<1)camAnimReq=requestAnimationFrame(step);else camAnimReq=0;
   };
   camAnimReq=requestAnimationFrame(step);
   return jumped;
 }
 // Canvas 2D fallback auto-fit
 const n=evalFramePositions(glPosBuf);
 let minX=Infinity,maxX=-Infinity,minZ=Infinity,maxZ=-Infinity,air=0;
 for(let i=0;i<n;i++)if(glPosBuf[i*3+2]>=10)air++;
 const onlyAir=air>=Math.max(10,n*0.2);
 for(let i=0;i<n;i++){
   const x=glPosBuf[i*3],z=glPosBuf[i*3+2];
   if(onlyAir&&z<10)continue;
   if(x<minX)minX=x;if(x>maxX)maxX=x;if(z<minZ)minZ=z;if(z>maxZ)maxZ=z;
 }
 const cw=canvas.clientWidth||960,ch=canvas.clientHeight||540;
 const baseScale=importBounds?Math.min(cw,ch)*.76/importBounds.diameter:programKey==='tet'?Math.min(cw*.87/82,ch*.81/72):Math.min(cw*.87/110,ch*.83/88);
 const sx=Math.max(24,maxX-minX),sz=Math.max(18,maxZ-minZ);
 const targetScale=Math.min((cw*0.80)/sx,(ch*0.76)/sz);
 yaw=targetYaw;pitch=targetPitch;anchor=[.5,.5];focusId=null;
 zoom=Math.max(1.0,Math.min(4.5,targetScale/Math.max(1e-4,baseScale)));
 draw();
 return jumped;
}
function enterCinemaFullscreen(){
 if(!show)return;
 cinemaFull=true;
 stageBox.classList.add('is-cinema-full');
 document.body.style.overflow='hidden';
 if(!document.fullscreenElement){
   try{const p=stageBox.requestFullscreen?.();if(p&&typeof p.catch==='function')p.catch(()=>{})}catch(_){}
 }
 syncModeUi();
 syncHudState();
 wakeCinemaHud();
 const jumped=applyBestView({animate:true,jumpIfGround:true});
 if(jumped && isAudioSyncActive()){storyAudioEl.currentTime=mapShowToAudioTime(time,activeStory.audioSync)}
 if(jumped && !playing && !matchMedia('(prefers-reduced-motion: reduce)').matches)play(true);
 requestAnimationFrame(()=>{if(glStage)glStage.resize()});
 setTimeout(()=>{
   if(isStageFullscreen()&&glStage){
     glStage.resize();
     if(!camAnimReq)applyBestView({animate:false,jumpIfGround:false});
   }
 },160);
}
function exitCinemaFullscreen(){
 cancelAnimationFrame(camAnimReq);camAnimReq=0;
 clearTimeout(hudIdleTimer);
 cinemaFull=false;
 stageBox.classList.remove('is-cinema-full','hud-idle');
 document.body.style.overflow='';
 if(document.fullscreenElement===stageBox){
   try{const p=document.exitFullscreen?.();if(p&&typeof p.catch==='function')p.catch(()=>{})}catch(_){}
 }
 if(glStage)glStage.resize();
 syncModeUi();
 syncHudState();
 draw();
 ensureIdleLoop();
}
function fmtStamp(sec){
 const s=Math.max(0,Math.floor(sec));
 return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');
}
function fmtClock(t,dur){
 if(dur>=120)return fmtStamp(t)+' / '+fmtStamp(dur);
 return Math.floor(t)+' / '+dur+' s';
}
function setSpeed(next){
 speed=next;
 document.querySelectorAll('#speedGroup button').forEach(b=>{
   b.setAttribute('aria-pressed',String(Number(b.dataset.speed)===speed));
 });
 syncHudState();
}
document.querySelectorAll('#speedGroup button').forEach(b=>{
 b.onclick=()=>setSpeed(Number(b.dataset.speed));
});
function setShots(shots){
 el('shots').replaceChildren();
 const hudShots=el('hudShots');
 if(hudShots)hudShots.replaceChildren();
 const nShots=shots.length;
 shots.forEach(([label,sec],idx)=>{
   const b=document.createElement('button'),stamp=document.createElement('small');
   b.dataset.time=sec;b.textContent=label;stamp.textContent=fmtStamp(sec);b.append(stamp);
   b.onclick=()=>{
     time=sec;
     if(isAudioSyncActive()){storyAudioEl.currentTime=mapShowToAudioTime(time,activeStory.audioSync);draw();}
     else{play(false);resetZoom();homeAngle();draw();}
   };el('shots').append(b);

   if(hudShots){
     const sc=show?.scenes?.[idx];
     const peakT=(sc && idx>0 && idx<nShots-1 && (sc.end_s-sc.start_s)>4.5)?Math.max(sc.start_s,sc.end_s-3.2):sec;
     const endT=sc?sc.end_s:(shots[idx+1]?.[1]??show?.duration_s??sec+10);
     const hb=document.createElement('button');
     hb.type='button';
     hb.dataset.start=sc?sc.start_s:sec;
     hb.dataset.end=endT;
     hb.textContent=label;
     hb.onclick=()=>{
       time=peakT;
       if(isAudioSyncActive())storyAudioEl.currentTime=mapShowToAudioTime(time,activeStory.audioSync);
       draw();
       applyBestView({animate:true,jumpIfGround:false});
       wakeCinemaHud();
     };
     hudShots.append(hb);
   }
 });
 syncHudState();
}
let importBounds=null;
const rgb=c=>[1,3,5].map(i=>parseInt(c.slice(i,i+2),16));
function prepare(data){
 if(data?.format!=='vanhoa.points.v1'||data.units!=='m'||data.up_axis!=='Z'||data.interpolation!=='smoothstep')throw Error('Cần JSON vanhoa.points.v1, đơn vị mét, trục Z hướng lên và nội suy smoothstep.');
 if(!Number.isFinite(data.duration_s)||data.duration_s<=0||!Array.isArray(data.drones)||!data.drones.length)throw Error('Kiểm tra thời lượng và danh sách drone.');
 const ids=new Set(),min=[Infinity,Infinity,Infinity],max=min.map(()=>-Infinity);
 const prepared=data.drones.map(d=>{
  if(!Number.isSafeInteger(d.drone_id)||d.drone_id<=0||ids.has(d.drone_id)||!Array.isArray(d.keyframes)||!d.keyframes.length)throw Error('Mỗi drone cần mã riêng và các khung tọa độ.');
  ids.add(d.drone_id);let last=-1;
  const keys=d.keyframes.map(k=>{
   if(!Number.isFinite(k.time_s)||k.time_s<=last||k.time_s<0||k.time_s>data.duration_s||!/^#[0-9a-f]{6}$/i.test(k.color))throw Error('Thời gian hoặc mã màu không hợp lệ.');
   const p=[k.x,k.y,k.z];if(!p.every(Number.isFinite))throw Error('Tọa độ phải là số hữu hạn.');
   p.forEach((v,i)=>{min[i]=Math.min(min[i],v);max[i]=Math.max(max[i],v)});last=k.time_s;
   return {t:k.time_s,p,c:rgb(k.color)};
  });return {id:d.drone_id,keys};
 });
 let end=0;
 if(!Array.isArray(data.scenes)||!data.scenes.length)throw Error('Thiếu bảng phân cảnh.');
 for(const s of data.scenes){if(typeof s.name!=='string'||s.start_s!==end||!Number.isFinite(s.end_s)||s.end_s<=end)throw Error('Mốc phân cảnh phải liên tiếp.');end=s.end_s}
 if(end!==data.duration_s)throw Error('Mốc kết phải bằng thời lượng.');
 return {prepared,center:min.map((v,i)=>(v+max[i])/2),span:min.map((v,i)=>max[i]-v),min,max};
}
function frame(keys,t){
 let lo=0,hi=keys.length-1;
 if(t<=keys[lo].t)return keys[lo];if(t>=keys[hi].t)return keys[hi];
 while(hi-lo>1){const mid=(lo+hi)>>1;if(keys[mid].t<=t)lo=mid;else hi=mid}
 const a=keys[lo],b=keys[hi],u=(t-a.t)/(b.t-a.t),s=u*u*(3-2*u);
 return {p:a.p.map((v,i)=>v+(b.p[i]-v)*s),c:a.c.map((v,i)=>Math.round(v+(b.c[i]-v)*s))};
}

const maxZoom=256;
const views={front:[0,0],oblique:[.48,.19],side:[Math.PI/2,0],back:[Math.PI,0],top:[0,Math.PI/2],below:[0,-Math.PI/2]};
for(const [id,angles] of Object.entries(views)){
  if(el(id))el(id).onclick=()=>{audienceMode=false;[yaw,pitch]=angles;draw()};
}
if(el('angleSelect')){
  el('angleSelect').onchange=e=>{
    const v=e.target.value;
    if(!v||!views[v])return;
    audienceMode=false;[yaw,pitch]=views[v];draw();
  };
}
if(el('audience')){
  el('audience').onclick=()=>{
    audienceMode=!audienceMode;
    resetZoom();
    if(audienceMode){yaw=0;pitch=.06}else homeAngle();
    draw();
  };
}
function orbit(dx,dy){
  if(flat)return;
  yaw+=dx;
  pitch=Math.max(-Math.PI/2,Math.min(Math.PI/2,pitch+dy));
  draw();
}
function resetZoom(){
  zoom=1;focusId=null;glPickIdx=-1;anchor=[.5,.5];
}
function zoomAt(factor,x,y){
  const minZ=usingWebGL()?0.18:1;
  const next=Math.max(minZ,Math.min(maxZoom,zoom*factor));
  if(next===zoom)return;
  if(usingWebGL()){
    zoom=next;
    glPickIdx=(zoom>=3 && glStage)?glStage.pickDroneAt(x,y):-1;
    draw();
    return;
  }
  if(!screenDots.length)return;
  if(next===1){resetZoom();draw();return}
  const w=canvas.clientWidth,h=canvas.clientHeight;
  let target=null,best=Infinity;
  for(const d of screenDots){
    if(d.x<0 || d.x>w || d.y<0 || d.y>h)continue;
    const distance=Math.hypot(d.x-x,d.y-y);
    if(distance<=best){target=d;best=distance}
  }
  if(!target)return;
  focusId=target.id;
  if(next>=8){selected=target.id}
  const approach=next>zoom ? zoom/next : 1;
  anchor=[(x+(target.x-x)*approach)/w,(y+(target.y-y)*approach)/h];
  zoom=next;draw();
}
function localPoint(e){
  const box=stageBox.getBoundingClientRect();return [e.clientX-box.left,e.clientY-box.top];
}
stageBox.addEventListener('wheel',e=>{
  if(!e.deltaY)return;
  e.preventDefault();
  const unit=e.deltaMode===1?16:e.deltaMode===2?stageBox.clientHeight:1;
  const delta=Math.max(-300,Math.min(300,e.deltaY*unit));
  zoomAt(Math.exp(-delta*(e.ctrlKey?.012:.0035)),...localPoint(e));
},{passive:false});
let safariGestureScale=1;
stageBox.addEventListener('gesturestart',e=>{
  e.preventDefault();
  safariGestureScale=e.scale||1;
},{passive:false});
stageBox.addEventListener('gesturechange',e=>{
  e.preventDefault();
  const s=e.scale||1;
  if(safariGestureScale>0&&s>0){
    const factor=s/safariGestureScale;
    safariGestureScale=s;
    const pt=(Number.isFinite(e.clientX)&&Number.isFinite(e.clientY))?localPoint(e):[stageBox.clientWidth*0.5,stageBox.clientHeight*0.5];
    zoomAt(factor,pt[0],pt[1]);
  }
},{passive:false});
function centralZoom(factor){
  zoomAt(factor,stageBox.clientWidth*anchor[0],stageBox.clientHeight*anchor[1]);
}
el('closer').onclick=()=>centralZoom(1.4);
el('farther').onclick=()=>centralZoom(1/1.4);
el('fit').onclick=()=>{resetZoom();draw()};
el('toggleGrid').onclick=()=>{
  showGrid=!showGrid;
  el('toggleGrid').setAttribute('aria-pressed',String(showGrid));
  if(glStage)glStage.setShowGrid(showGrid);
  draw();
};
el('toggleTrails').onclick=()=>{
  showTrails=!showTrails;
  el('toggleTrails').setAttribute('aria-pressed',String(showTrails));
  draw();
};
const pointers=new Map();
function pairGesture(){
  const [[x,y],[u,v]]=Array.from(pointers.values());
  return {x:(x+u)/2,y:(y+v)/2,gap:Math.hypot(x-u,y-v)};
}
stageBox.onpointerdown=e=>{
  if(e.button!==0)return;
  pointers.set(e.pointerId,localPoint(e));stageBox.setPointerCapture(e.pointerId);
};
stageBox.onpointermove=e=>{
  if(!pointers.has(e.pointerId))return;
  const old=pointers.get(e.pointerId),pt=localPoint(e);
  const before=pointers.size===2?pairGesture():null;
  pointers.set(e.pointerId,pt);
  if(before){
    const after=pairGesture();
    if(before.gap>2 && after.gap>2)zoomAt(after.gap/before.gap,after.x,after.y);
  }else if(pointers.size===1){orbit((pt[0]-old[0])*.009,(pt[1]-old[1])*.009)}
};
stageBox.onlostpointercapture=stageBox.onpointerup=stageBox.onpointercancel=e=>pointers.delete(e.pointerId);
stageBox.onkeydown=e=>{
 const step={ArrowLeft:[-.12,0],ArrowRight:[.12,0],ArrowUp:[0,.12],ArrowDown:[0,-.12]}[e.key];
 if(step){e.preventDefault();orbit(...step)}
 if(['+','=','-','0'].includes(e.key)){
   e.preventDefault();if(e.key==='0'){resetZoom();draw()}else centralZoom(e.key==='-'?1/1.4:1.4);
 }
};

function projectPoint(px,py,pz,center,scale,distance){
  const x=px-(center?.[0]??0),y=py-(center?.[1]??0),z=pz-(center?.[2]??70);
  if(flat)return {x:x*scale,y:-z*scale,depth:0,lens:1};
  const across=x*Math.cos(yaw)-y*Math.sin(yaw),away=x*Math.sin(yaw)+y*Math.cos(yaw);
  const depth=away*Math.cos(pitch)-z*Math.sin(pitch),up=z*Math.cos(pitch)+away*Math.sin(pitch);
  const lens=distance/(distance+depth);
  return {x:across*lens*scale,y:-up*lens*scale,depth,lens};
}

function drawGroundGrid(w,h,scale,distance,center,pivotX,pivotY){
  const span=importBounds?Math.max(60,Math.ceil(importBounds.diameter*0.48/20)*20):60;
  const step=span>=100?25:15;
  ctx.strokeStyle='rgba(140,180,210,0.13)';
  ctx.lineWidth=1;
  for(let g=-span;g<=span;g+=step){
    const a=projectPoint(g,-span,0,center,scale,distance);
    const b=projectPoint(g,span,0,center,scale,distance);
    if(a.lens>0 && b.lens>0){
      ctx.beginPath();
      ctx.moveTo(w*anchor[0]+zoom*(a.x-pivotX),h*anchor[1]+zoom*(a.y-pivotY));
      ctx.lineTo(w*anchor[0]+zoom*(b.x-pivotX),h*anchor[1]+zoom*(b.y-pivotY));
      ctx.stroke();
    }
    const c=projectPoint(-span,g,0,center,scale,distance);
    const d=projectPoint(span,g,0,center,scale,distance);
    if(c.lens>0 && d.lens>0){
      ctx.beginPath();
      ctx.moveTo(w*anchor[0]+zoom*(c.x-pivotX),h*anchor[1]+zoom*(c.y-pivotY));
      ctx.lineTo(w*anchor[0]+zoom*(d.x-pivotX),h*anchor[1]+zoom*(d.y-pivotY));
      ctx.stroke();
    }
  }
}

function draw(){
 if(!show)return;
 el('scene').textContent=(show.scenes.find(s=>time<s.end_s)||show.scenes.at(-1)).name;
 if(isAudioSyncActive()){
   el('clock').textContent='🎙 '+fmtStamp(storyAudioEl.currentTime)+' / '+fmtStamp(activeStory.audioSync.duration_s)+' · Sync';
 }else{
   el('clock').textContent=fmtClock(time,show.duration_s);
 }
 el('time').value=time;
 el('zoomValue').textContent=(zoom<1?zoom.toFixed(2):zoom.toFixed(1)).replace('.',',')+'×';el('farther').disabled=zoom<=(usingWebGL()?0.185:1.0);el('closer').disabled=zoom===maxZoom;
 if(el('opticsZoomSlider'))el('opticsZoomSlider').value=zoomToSliderVal(zoom).toFixed(1);
 for(const [id,[a,b]] of Object.entries(views))if(el(id))el(id).setAttribute('aria-pressed',String(!audienceMode&&Math.abs(a-yaw)<.001&&Math.abs(b-pitch)<.001));
 if(el('angleSelect')){
   let matched='';
   if(!audienceMode){
     for(const [id,[a,b]] of Object.entries(views))if(Math.abs(a-yaw)<.001&&Math.abs(b-pitch)<.001){matched=id;break}
   }
   el('angleSelect').value=matched;
 }
 if(el('audience'))el('audience').setAttribute('aria-pressed',String(audienceMode));

 if(usingWebGL() && glPosBuf && glColBuf){
   const n=tracks.length;
   let tVerts=0;
   const doTrails=showTrails && time>0.1;
   const dtT=doTrails?Math.min(2.4,0.35*speed):0;
   for(let i=0;i<n;i++){
     const f=frame(tracks[i].keys,time);
     const i3=i*3;
     glPosBuf[i3]=f.p[0];glPosBuf[i3+1]=f.p[1];glPosBuf[i3+2]=f.p[2];
     const r=f.c[0]/255,g=f.c[1]/255,b=f.c[2]/255;
     glColBuf[i3]=r;glColBuf[i3+1]=g;glColBuf[i3+2]=b;
     if(doTrails){
       const f1=frame(tracks[i].keys,Math.max(0,time-dtT));
       const f2=frame(tracks[i].keys,Math.max(0,time-dtT*2));
       const tv=tVerts*3;
       glTrailPosBuf[tv]=f.p[0];glTrailPosBuf[tv+1]=f.p[1];glTrailPosBuf[tv+2]=f.p[2];
       glTrailPosBuf[tv+3]=f1.p[0];glTrailPosBuf[tv+4]=f1.p[1];glTrailPosBuf[tv+5]=f1.p[2];
       glTrailPosBuf[tv+6]=f1.p[0];glTrailPosBuf[tv+7]=f1.p[1];glTrailPosBuf[tv+8]=f1.p[2];
       glTrailPosBuf[tv+9]=f2.p[0];glTrailPosBuf[tv+10]=f2.p[1];glTrailPosBuf[tv+11]=f2.p[2];
       glTrailColBuf[tv]=r;glTrailColBuf[tv+1]=g;glTrailColBuf[tv+2]=b;
       glTrailColBuf[tv+3]=r*0.55;glTrailColBuf[tv+4]=g*0.55;glTrailColBuf[tv+5]=b*0.55;
       glTrailColBuf[tv+6]=r*0.55;glTrailColBuf[tv+7]=g*0.55;glTrailColBuf[tv+8]=b*0.55;
       glTrailColBuf[tv+9]=r*0.15;glTrailColBuf[tv+10]=g*0.15;glTrailColBuf[tv+11]=b*0.15;
       tVerts+=4;
     }
   }
   glStage.updateFrame(glPosBuf,glColBuf,n,doTrails?glTrailPosBuf:null,doTrails?glTrailColBuf:null,tVerts);
   glStage.setCamera(yaw,pitch,zoom,audienceMode,stageMode==='venue');
   glStage.render((performance.now()-glStartTime)*0.001);
   updateOpticsTelemetry();
   el('focus').textContent=(zoom>=3 && glPickIdx>=0 && tracks[glPickIdx])?'Drone #'+tracks[glPickIdx].id:'';
   updateStoryPlayback();
   syncHudState();
   return;
 }

 const w=canvas.clientWidth,h=canvas.clientHeight,dpr=Math.min(2,devicePixelRatio||1);
 if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr)}
 ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
 const scale=importBounds?Math.min(w,h)*.76/importBounds.diameter:programKey==='tet'?Math.min(w*.87/82,h*.81/72):Math.min(w*.87/110,h*.83/88);
 const center=importBounds?.center;
 const distance=importBounds?importBounds.diameter*3:240;

 const dots=tracks.map(track=>{
   const f=frame(track.keys,time);
   const proj=projectPoint(f.p[0],f.p[1],f.p[2],center,scale,distance);
   let trail=null;
   if(showTrails && time>0.1){
     const dtT=Math.min(2.4,0.35*speed);
     const f1=frame(track.keys,Math.max(0,time-dtT));
     const f2=frame(track.keys,Math.max(0,time-dtT*2));
     trail=[
       projectPoint(f1.p[0],f1.p[1],f1.p[2],center,scale,distance),
       projectPoint(f2.p[0],f2.p[1],f2.p[2],center,scale,distance),
     ];
   }
   return {id:track.id,x:proj.x,y:proj.y,c:f.c,depth:proj.depth,lens:proj.lens,trail};
 }).sort((a,b)=>b.depth-a.depth);

 const pivot=dots.find(d=>d.id===focusId),px=pivot?.x||0,py=pivot?.y||0;
 if(showGrid && !flat)drawGroundGrid(w,h,scale,distance,center,px,py);

 for(const d of dots){
   d.x=w*anchor[0]+zoom*(d.x-px);d.y=h*anchor[1]+zoom*(d.y-py);
   const r=Math.max(1.3,scale*.34)*zoom**.74*d.lens;
   if(d.x < -3*r || d.x>w+3*r || d.y< -3*r || d.y>h+3*r)continue;
   const col=d.c.join(',');
   if(d.trail){
     const p1x=w*anchor[0]+zoom*(d.trail[0].x-px),p1y=h*anchor[1]+zoom*(d.trail[0].y-py);
     const p2x=w*anchor[0]+zoom*(d.trail[1].x-px),p2y=h*anchor[1]+zoom*(d.trail[1].y-py);
     ctx.strokeStyle='rgba('+col+',.32)';ctx.lineWidth=Math.max(1,r*0.75);
     ctx.beginPath();ctx.moveTo(d.x,d.y);ctx.lineTo(p1x,p1y);ctx.lineTo(p2x,p2y);ctx.stroke();
   }
   if(showNeon){ctx.fillStyle='rgba('+col+',.12)';ctx.beginPath();ctx.arc(d.x,d.y,r*2.3,0,Math.PI*2);ctx.fill();}
   ctx.fillStyle='rgb('+col+')';ctx.beginPath();ctx.arc(d.x,d.y,r,0,Math.PI*2);ctx.fill();
 }
 screenDots=dots;el('focus').textContent=zoom>=8 && pivot?'Drone #'+pivot.id:'';
 updateStoryPlayback();
 syncHudState();
}
function smoothStep01(u){const x=Math.max(0,Math.min(1,u));return x*x*(3-2*x)}
function mapAudioToShowTime(tA,sync){
 if(!sync?.segments?.length)return time;
 const segs=sync.segments;
 if(tA<=segs[0].a0)return segs[0].s0;
 for(const g of segs){
   if(tA<=g.a1){
     const u=smoothStep01((tA-g.a0)/Math.max(1e-4,g.a1-g.a0));
     return g.s0+(g.s1-g.s0)*u;
   }
 }
 return segs.at(-1).s1;
}
function mapShowToAudioTime(tS,sync){
 if(!sync?.segments?.length)return 0;
 const segs=sync.segments;
 if(tS<=segs[0].s0)return 0;
 for(const g of segs){
   if(tS<=g.s1){
     const u=Math.max(0,Math.min(1,(tS-g.s0)/Math.max(1e-4,g.s1-g.s0)));
     return g.a0+(g.a1-g.a0)*u;
   }
 }
 return 0;
}
function isAudioSyncActive(){
 return Boolean(audioOn&&storyAudioEl&&activeStory?.audioSync);
}
function play(on){
 cancelAnimationFrame(request);previous=null;playing=on;el('play').textContent=on?'Tạm dừng':time>=show.duration_s?'Phát lại':'Phát';
 if(isAudioSyncActive()){
   if(on){
     if(storyAudioEl.ended||storyAudioEl.currentTime>=activeStory.audioSync.duration_s-0.05)storyAudioEl.currentTime=0;
     storyAudioEl.play().catch(()=>{});
   }else if(!storyAudioEl.paused){
     storyAudioEl.pause();
   }
 }
 syncHudState();
 if(on){stopIdleLoop();if(!isAudioSyncActive()&&time>=show.duration_s)time=0;request=requestAnimationFrame(tick)}
 else{ensureIdleLoop()}
}
function tick(now){
 if(isAudioSyncActive()){
   const ta=storyAudioEl.currentTime;
   time=mapAudioToShowTime(ta,activeStory.audioSync);
   previous=now;draw();
   if(storyAudioEl.ended||ta>=activeStory.audioSync.duration_s-0.04){
     stopAmbientAudio();play(false);
   }else{
     request=requestAnimationFrame(tick);
   }
   return;
 }
 if(previous!==null)time=Math.min(show.duration_s,time+((now-previous)/1000)*speed);
 previous=now;draw();if(time>=show.duration_s)play(false);else request=requestAnimationFrame(tick);
}
el('play').onclick=()=>{if(show)play(!playing)};
el('time').oninput=e=>{
 time=Number(e.target.value);previous=null;
 if(isAudioSyncActive())storyAudioEl.currentTime=mapShowToAudioTime(time,activeStory.audioSync);
 draw();
};

el('share').onclick=async()=>{
 const url=location.href;
 try{if(navigator.share){await navigator.share({title:program.title,url});return}await navigator.clipboard.writeText(url);el('status').textContent='Đã sao chép liên kết.'}
 catch(e){if(e.name!=='AbortError')el('status').textContent=url}
};
const toggleFullFn=()=>{
 if(!isStageFullscreen())enterCinemaFullscreen();
 else exitCinemaFullscreen();
};
if(el('cinemaFull'))el('cinemaFull').onclick=toggleFullFn;
if(el('topCinemaBtn'))el('topCinemaBtn').onclick=toggleFullFn;
if(el('bestViewBtn'))el('bestViewBtn').onclick=()=>applyBestView({animate:true,jumpIfGround:false});
if(el('hudExit'))el('hudExit').onclick=exitCinemaFullscreen;
if(el('hudPlay'))el('hudPlay').onclick=()=>el('play').click();
if(el('hudTime'))el('hudTime').oninput=e=>{
 time=Number(e.target.value);previous=null;
 if(isAudioSyncActive())storyAudioEl.currentTime=mapShowToAudioTime(time,activeStory.audioSync);
 draw();wakeCinemaHud();
};
if(el('hudSpeed'))el('hudSpeed').onclick=()=>{
 const seq=[1,2,5,10];
 setSpeed(seq[(seq.indexOf(speed)+1)%seq.length]);
 wakeCinemaHud();
};
if(el('hudBestView'))el('hudBestView').onclick=()=>{
 applyBestView({animate:true,jumpIfGround:false});
 wakeCinemaHud();
};
if(el('hudAudience'))el('hudAudience').onclick=()=>{el('audience')?.click();wakeCinemaHud()};
if(el('hudNeon'))el('hudNeon').onclick=()=>{el('toggleNeon')?.click();wakeCinemaHud()};
if(el('hudCompare'))el('hudCompare').onclick=()=>{el('toggleSplitCompare')?.click();wakeCinemaHud()};
if(el('cinemaHud')){
 ['pointerdown','mousedown','touchstart','wheel'].forEach(ev=>{
   el('cinemaHud').addEventListener(ev,e=>{e.stopPropagation();wakeCinemaHud()},{passive:true});
 });
}
stageBox.addEventListener('pointermove',wakeCinemaHud);
stageBox.addEventListener('pointerdown',wakeCinemaHud);
document.addEventListener('fullscreenchange',()=>{
 if(document.fullscreenElement!==stageBox && cinemaFull){
   exitCinemaFullscreen();
 }else{
   if(glStage)glStage.resize();
   syncHudState();
   draw();
 }
});
document.addEventListener('keydown',e=>{
 const tag=e.target?.tagName;
 if(e.key==='Escape'&&cinemaFull){e.preventDefault();exitCinemaFullscreen();return}
 if(tag==='INPUT'||tag==='TEXTAREA'||e.target===canvas||e.target===glHost)return;
 if(e.code==='Space'&&show){e.preventDefault();play(!playing)}
 else if(e.key==='v'||e.key==='V'){el('toggleSplitCompare')?.click()}
 else if(e.key==='c'||e.key==='C'){el('cinemaFull')?.click()}
 else if(e.key==='n'||e.key==='N'){el('toggleNeon')?.click()}
 else if(e.key==='r'||e.key==='R'){resetZoom();homeAngle();draw()}
 else if(e.key==='f'||e.key==='F'){el('cinemaFull')?.click()}
});

// Optics Lab, Split-Screen Divider & Preset Bindings
function applyOpticsChange(){
 syncModeUi();
 draw();
 ensureIdleLoop();
}
document.querySelectorAll('#opticsModes button[data-optics]').forEach(b=>{
 b.onclick=()=>{
   opticsState.mode=b.dataset.optics;
   if(opticsState.mode==='gallery'){
     opticsState.powerExp=0;opticsState.corePx=5.0;opticsState.haloPx=18.0;opticsState.glowPower=0.30;
   }else if(opticsState.mode==='powerlaw'&&opticsState.powerExp<0.05){
     opticsState.powerExp=OPTICS_DEFAULTS.powerExp;
   }
   applyOpticsChange();
 };
});
if(el('toggleSplitCompare')){
 el('toggleSplitCompare').onclick=()=>{
   opticsState.splitCompare=!opticsState.splitCompare;
   if(opticsState.splitCompare)opticsLabOpen=true;
   applyOpticsChange();
 };
}
if(el('toggleOpticsLab')){
 el('toggleOpticsLab').onclick=()=>{
   opticsLabOpen=!opticsLabOpen;
   syncOpticsUi();
 };
}
if(el('opticsZoomSlider')){
 el('opticsZoomSlider').oninput=e=>{
   zoom=sliderValToZoom(Number(e.target.value));
   draw();
 };
}
document.querySelectorAll('#opticsLab .optics-zoom-jumps button[data-zoom]').forEach(b=>{
 b.onclick=()=>{
   zoom=Number(b.dataset.zoom)||1;
   draw();
 };
});
document.querySelectorAll('#opticsLab .optics-presets button[data-preset]').forEach(b=>{
 b.onclick=()=>{
   const p=OPTICS_PRESETS[b.dataset.preset];
   if(!p)return;
   Object.assign(opticsState,p);
   applyOpticsChange();
 };
});
[['optPowerExp','powerExp'],['optCorePx','corePx'],['optHaloPx','haloPx'],['optGlowPower','glowPower']].forEach(([id,key])=>{
 if(!el(id))return;
 el(id).oninput=e=>{
   opticsState[key]=Number(e.target.value);
   if(key==='powerExp'&&opticsState.mode==='gallery'&&opticsState.powerExp>0.01)opticsState.mode='powerlaw';
   applyOpticsChange();
 };
});
if(el('saveOpticsDefault')){
 el('saveOpticsDefault').onclick=()=>{
   try{
     localStorage.setItem(OPTICS_STORAGE_KEY,JSON.stringify({
       mode:opticsState.mode,powerExp:opticsState.powerExp,corePx:opticsState.corePx,haloPx:opticsState.haloPx,glowPower:opticsState.glowPower,splitRatio:opticsState.splitRatio
     }));
     if(el('opticsSavedMsg'))el('opticsSavedMsg').textContent='✓ Đã lưu làm mặc định trình duyệt';
   }catch(_){}
 };
}
if(el('resetOpticsDefault')){
 el('resetOpticsDefault').onclick=()=>{
   try{localStorage.removeItem(OPTICS_STORAGE_KEY)}catch(_){}
   Object.assign(opticsState,{...OPTICS_DEFAULTS,splitCompare:opticsState.splitCompare,splitRatio:opticsState.splitRatio});
   if(el('opticsSavedMsg'))el('opticsSavedMsg').textContent='Đã khôi phục thông số chuẩn';
   applyOpticsChange();
 };
}
if(el('copyOpticsJson')){
 el('copyOpticsJson').onclick=async()=>{
   const payload=JSON.stringify({mode:opticsState.mode,powerExp:opticsState.powerExp,corePx:opticsState.corePx,haloPx:opticsState.haloPx,glowPower:opticsState.glowPower},null,2);
   try{await navigator.clipboard.writeText(payload);if(el('opticsSavedMsg'))el('opticsSavedMsg').textContent='✓ Đã copy JSON';}
   catch(_){if(el('opticsSavedMsg'))el('opticsSavedMsg').textContent=payload}
 };
}
if(el('splitDivider')){
 const divEl=el('splitDivider');
 let splitDragId=null;
 const moveSplit=e=>{
   const box=stageBox.getBoundingClientRect();
   if(box.width<=0)return;
   opticsState.splitRatio=Math.max(0.05,Math.min(0.95,(e.clientX-box.left)/box.width));
   divEl.style.left=(opticsState.splitRatio*100).toFixed(2)+'%';
   if(glStage?.setOptics)glStage.setOptics(opticsState);
   draw();
 };
 const startDrag=e=>{
   if(e.button!==0)return;
   e.stopPropagation();e.preventDefault();
   splitDragId=e.pointerId;
   stageBox.classList.add('is-dragging-split');
   divEl.setPointerCapture(e.pointerId);
   moveSplit(e);
 };
 const endDrag=e=>{
   if(splitDragId===null)return;
   e.stopPropagation();
   splitDragId=null;
   stageBox.classList.remove('is-dragging-split');
 };
 divEl.addEventListener('pointerdown',startDrag);
 divEl.addEventListener('pointermove',e=>{if(splitDragId===e.pointerId){e.stopPropagation();moveSplit(e)}});
 divEl.addEventListener('pointerup',endDrag);
 divEl.addEventListener('pointercancel',endDrag);
 divEl.addEventListener('lostpointercapture',endDrag);
}
new ResizeObserver(()=>{if(glStage)glStage.resize();draw()}).observe(stageBox);
document.addEventListener('visibilitychange',()=>{previous=null;if(document.hidden&&audioOn)stopAmbientAudio()});

// Studio Inspector Tabs
function setInspectorTab(name){
 activeInspectorTab=name;
 document.querySelectorAll('#inspectorBar button[data-tab]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.tab===name)));
 document.querySelectorAll('#inspectorPanes .inspector-pane').forEach(p=>p.hidden=p.dataset.pane!==name);
 if(name==='safety' && lastAudit && !el('safetyPanel').hidden){
   requestAnimationFrame(()=>renderSafetyChart(lastAudit));
 }
}
document.querySelectorAll('#inspectorBar button[data-tab]').forEach(b=>{
 b.onclick=()=>setInspectorTab(b.dataset.tab);
});
setInspectorTab(activeInspectorTab);

// Web Audio Ambient Cinema Score (pure client synthesis, zero external audio dependency)
let audioCtx=null,audioMaster=null,audioTimer=0,audioOn=false,audioChordIdx=0;
const scoreChords=[
 [130.81,196.00,246.94,293.66,329.63],
 [110.00,164.81,220.00,246.94,329.63],
 [87.31,174.61,220.00,261.63,329.63],
 [98.00,196.00,246.94,293.66,329.63],
];
function playChordVoice(freqs){
 if(!audioCtx||!audioMaster||!audioOn)return;
 const now=audioCtx.currentTime;
 freqs.forEach((f,idx)=>{
   const osc=audioCtx.createOscillator(),g=audioCtx.createGain();
   osc.type=idx===0?'triangle':'sine';
   osc.frequency.setValueAtTime(f*(1+(idx-2)*0.0018),now);
   g.gain.setValueAtTime(0.0001,now);
   g.gain.linearRampToValueAtTime(idx===0?0.28:0.14,now+1.8);
   g.gain.linearRampToValueAtTime(0.0001,now+6.4);
   osc.connect(g);g.connect(audioMaster);
   osc.start(now);osc.stop(now+6.6);
 });
}
let storyAudioEl=null;
function stopAmbientAudio(){
 clearInterval(audioTimer);audioTimer=0;audioOn=false;
 if(storyAudioEl){
   try{storyAudioEl.pause();storyAudioEl.currentTime=0;}catch(_){}
 }
 if(audioMaster&&audioCtx){
   try{audioMaster.gain.linearRampToValueAtTime(0.0001,audioCtx.currentTime+0.4)}catch(_){}
 }
 syncStoryUi();
 if(show)draw();
}
function toggleAmbientAudio(){
 if(audioOn){stopAmbientAudio();return}
 if(activeStory?.audioSrc){
   try{
     if(!storyAudioEl||storyAudioEl.dataset.src!==activeStory.audioSrc){
       storyAudioEl=new Audio(activeStory.audioSrc);
       storyAudioEl.dataset.src=activeStory.audioSrc;
       storyAudioEl.loop=false;
       storyAudioEl.onended=()=>{stopAmbientAudio();if(playing)play(false)};
     }
     audioOn=true;
     if(activeStory.audioSync){
       const startA=mapShowToAudioTime(time,activeStory.audioSync);
       storyAudioEl.currentTime=startA;
       time=mapAudioToShowTime(startA,activeStory.audioSync);
       storySubEnabled=true;
       storyAudioEl.play().catch(()=>{});
       syncStoryUi();
       if(show&&!playing)play(true);else if(show)draw();
       return;
     }
     storyAudioEl.currentTime=0;
     storyAudioEl.play().catch(()=>{});
     syncStoryUi();
     return;
   }catch(_){}
 }
 try{
   const Ctx=window.AudioContext||window.webkitAudioContext;
   if(!Ctx)return;
   if(!audioCtx){
     audioCtx=new Ctx();
     const filt=audioCtx.createBiquadFilter();
     filt.type='lowpass';filt.frequency.value=540;
     audioMaster=audioCtx.createGain();audioMaster.gain.value=0.055;
     filt.connect(audioMaster);audioMaster.connect(audioCtx.destination);
     audioMaster._filter=filt;
   }
   if(audioCtx.state==='suspended')audioCtx.resume();
   audioMaster.gain.setValueAtTime(0.055,audioCtx.currentTime);
   audioOn=true;
   const trigger=()=>{playChordVoice(scoreChords[audioChordIdx%scoreChords.length]);audioChordIdx++};
   trigger();
   clearInterval(audioTimer);
   audioTimer=setInterval(trigger,5600);
 }catch(_){}
 syncStoryUi();
}

// Sky Air Storytelling Overlay & Auto-Director Engine
function syncStoryUi(){
 if(el('toggleStorySub')){
   el('toggleStorySub').setAttribute('aria-pressed',String(storySubEnabled));
   el('toggleStorySub').textContent='Phụ đề Kể chuyện: '+(storySubEnabled?'Bật':'Tắt');
 }
 if(el('toggleDirector')){
   el('toggleDirector').setAttribute('aria-pressed',String(autoDirectorEnabled));
   el('toggleDirector').textContent='Auto-Director: '+(autoDirectorEnabled?'Bật':'Tắt');
 }
 if(el('toggleAudio')){
   el('toggleAudio').setAttribute('aria-pressed',String(audioOn));
   const audioLbl=activeStory?.audioSrc?'Thuyết minh & Nhạc nền: ':'Nhạc nền Ambient: ';
   el('toggleAudio').textContent=audioLbl+(audioOn?'Bật':'Tắt');
 }
 if(el('quickSyncBtn')){
   const hasSync=Boolean(activeStory?.audioSync);
   el('quickSyncBtn').hidden=!hasSync;
   const syncing=isAudioSyncActive();
   el('quickSyncBtn').setAttribute('aria-pressed',String(syncing));
   el('quickSyncBtn').textContent=syncing
     ?('🎙 Đang Đồng Bộ ('+fmtStamp(storyAudioEl.currentTime)+' / '+fmtStamp(activeStory.audioSync.duration_s)+')')
     :'🎙 Phát Đồng Bộ Giọng Đọc';
 }
 if(el('storyEmptyNote'))el('storyEmptyNote').hidden=Boolean(activeStory);
 if(!storySubEnabled||!activeStory){
   if(el('storySubtitle'))el('storySubtitle').hidden=true;
 }
}
function renderStoryBeats(story){
 const box=el('storyBeatsList');
 if(!box)return;
 if(!story?.beats?.length){box.replaceChildren();syncStoryUi();return}
 box.replaceChildren(...story.beats.map((b,idx)=>{
   const btn=document.createElement('button');
   btn.type='button';btn.className='story-beat';
   btn.dataset.start=b.start_s;btn.dataset.end=b.end_s;
   const badge=typeof b.audio_start_s==='number'?('🎙 '+fmtStamp(b.audio_start_s)):fmtStamp(b.start_s);
   btn.innerHTML=`<div><strong>${b.chapter}</strong><p>${b.quote_vi}</p></div><small>${badge}</small>`;
   btn.onclick=()=>{
     storySubEnabled=true;lastBeatIdx=idx;
     if(isAudioSyncActive()&&typeof b.audio_start_s==='number'){
       storyAudioEl.currentTime=b.audio_start_s;
       time=mapAudioToShowTime(b.audio_start_s,activeStory.audioSync);
     }else{
       time=b.peak_s??b.start_s;
       if(isAudioSyncActive())storyAudioEl.currentTime=mapShowToAudioTime(time,activeStory.audioSync);
     }
     if(!flat&&glReady){
       if(b.stage_mode)stageMode=b.stage_mode;
       if(typeof b.neon==='boolean')showNeon=b.neon;
       syncModeUi();
     }
     draw();
     applyBestView({animate:true,jumpIfGround:false});
   };
   return btn;
 }));
 syncStoryUi();
}
function updateStoryPlayback(){
 const sub=el('storySubtitle');
 if(!activeStory?.beats?.length){if(sub)sub.hidden=true;return}
 const beats=activeStory.beats;
 const syncing=isAudioSyncActive();
 const curAudioT=syncing?storyAudioEl.currentTime:0;
 if(el('quickSyncBtn')&&syncing){
   el('quickSyncBtn').textContent='🎙 Đang Đồng Bộ ('+fmtStamp(curAudioT)+' / '+fmtStamp(activeStory.audioSync.duration_s)+')';
 }
 let curIdx=syncing
   ?beats.findIndex(b=>typeof b.audio_start_s==='number'&&curAudioT>=b.audio_start_s&&curAudioT<(b.audio_end_s??Infinity))
   :beats.findIndex(b=>time>=b.start_s && time<b.end_s);
 if(curIdx<0 && !syncing && time>=(beats.at(-1)?.start_s??0))curIdx=beats.length-1;
 if(sub){
   if(storySubEnabled && curIdx>=0){
     const b=beats[curIdx];
     if(el('storyChapter'))el('storyChapter').textContent=b.chapter;
     if(el('storyQuoteVi'))el('storyQuoteVi').textContent=b.quote_vi;
     if(el('storyQuoteEn'))el('storyQuoteEn').textContent=b.quote_en||'';
     sub.hidden=false;
   }else sub.hidden=true;
 }
 if(el('storyBeatsList')){
   el('storyBeatsList').querySelectorAll('button').forEach((btn,bi)=>btn.setAttribute('aria-pressed',String(bi===curIdx)));
 }
 if(autoDirectorEnabled && playing && curIdx>=0 && curIdx!==lastBeatIdx){
   lastBeatIdx=curIdx;
   const b=beats[curIdx];
   requestAnimationFrame(()=>{
     if(!flat&&glReady){
       if(b.stage_mode)stageMode=b.stage_mode;
       if(typeof b.neon==='boolean')showNeon=b.neon;
       syncModeUi();
     }
     if(!camAnimReq)applyBestView({animate:true,jumpIfGround:false});
   });
 }
}
if(el('toggleStorySub'))el('toggleStorySub').onclick=()=>{storySubEnabled=!storySubEnabled;syncStoryUi();updateStoryPlayback()};
if(el('toggleDirector'))el('toggleDirector').onclick=()=>{autoDirectorEnabled=!autoDirectorEnabled;lastBeatIdx=-1;syncStoryUi();updateStoryPlayback()};
if(el('toggleAudio'))el('toggleAudio').onclick=toggleAmbientAudio;
if(el('quickSyncBtn'))el('quickSyncBtn').onclick=()=>{
 if(audioOn){stopAmbientAudio();if(playing)play(false);}
 else toggleAmbientAudio();
};
if(el('playStoryFull'))el('playStoryFull').onclick=()=>{
 if(!show)return;
 storySubEnabled=true;autoDirectorEnabled=true;lastBeatIdx=-1;
 if(activeStory?.audioSync){
   time=mapAudioToShowTime(0,activeStory.audioSync);
   if(!audioOn)toggleAmbientAudio();
   if(storyAudioEl)storyAudioEl.currentTime=0;
 }else{
   if(!audioOn)toggleAmbientAudio();
   if(activeStory?.beats?.length){time=Math.max(0,(activeStory.beats[0].peak_s??76));}
 }
 syncStoryUi();
 enterCinemaFullscreen();
 if(!playing)play(true);
};

let currentPlan=null;
function safeSlug(data){
 const title=String(data.name||data.title||'Tiet-muc');
 return title.replace(/[^\p{L}\p{N}_-]+/gu,'-').slice(0,80).replace(/^-+|-+$/g,'')||'Tiet-muc';
}
function triggerDownload(blob,filename){
 const url=URL.createObjectURL(blob);
 const link=document.createElement('a');
 link.download=filename;link.href=url;
 document.body.append(link);link.click();link.remove();
 setTimeout(()=>URL.revokeObjectURL(url),30000);
}
function downloadJson(data,suffix){
 triggerDownload(new Blob([JSON.stringify(data)],{type:'application/json;charset=utf-8'}),safeSlug(data)+'-'+suffix+'.json');
}
el('savePoints').onclick=()=>{if(show)downloadJson(show,'toa-do')};
el('savePlan').onclick=()=>{if(currentPlan)downloadJson(currentPlan,'ke-hoach')};

el('saveSkyc').onclick=async()=>{
 if(!show || !window.VanHoaSkybrush)return;
 const btn=el('saveSkyc'),prev=btn.textContent;
 btn.disabled=true;btn.textContent='Đang đóng gói .skyc…';
 try{
   const res=await window.VanHoaSkybrush.buildSkycFromPoints(show);
   triggerDownload(new Blob([res.bytes],{type:'application/zip'}),safeSlug(show)+'.skyc');
   el('status').textContent=`Đã xuất ${safeSlug(show)}.skyc (${(res.bytes.length/1024).toFixed(0)} KB · ${res.pointsPerDrone} mốc/drone). Có thể mở trực tiếp tại share.skybrush.io.`;
 }catch(e){
   el('status').textContent='Lỗi xuất .skyc: '+(e?.message||e);
 }finally{
   btn.disabled=false;btn.textContent=prev;
 }
};

function renderSafetyChart(audit){
 const ch=el('safetyChart');
 const box=ch.getBoundingClientRect();
 const w=Math.max(300,Math.round(box.width||(ch.parentElement?ch.parentElement.clientWidth-32:900)));
 const h=150,dpr=Math.min(2,devicePixelRatio||1);
 ch.width=Math.round(w*dpr);ch.height=Math.round(h*dpr);
 const c=ch.getContext('2d');
 c.setTransform(dpr,0,0,dpr,0,0);
 c.fillStyle='#0a1218';c.fillRect(0,0,w,h);

 const ts=audit.series.ts,n=ts.length,dur=ts[n-1]||1;
 const padL=44,padR=16,padT=20,padB=22,pw=w-padL-padR,ph=h-padT-padB;
 const yMax=Math.max(4.2,audit.limits.limVxy+1.0);

 const px=t=>padL+(t/dur)*pw;
 const py=v=>padT+(1-Math.min(yMax,Math.max(0,v))/yMax)*ph;

 // Dashed limit lines (Min Euclid 2.0m, Max V_xy 8.0m/s)
 c.setLineDash([5,4]);
 c.strokeStyle='rgba(255,105,105,0.65)';c.lineWidth=1;
 for(const lim of [audit.limits.rXy,audit.limits.limVxy]){
   const y=py(lim);c.beginPath();c.moveTo(padL,y);c.lineTo(padL+pw,y);c.stroke();
 }
 c.setLineDash([]);

 // Plot Min Euclid (cyan) & Max V_xy (gold)
 const drawLine=(arr,col)=>{
   c.strokeStyle=col;c.lineWidth=1.7;c.beginPath();
   const step=Math.max(1,Math.floor(n/450));
   for(let i=0;i<n;i+=step){
     const x=px(ts[i]),y=py(arr[i]);
     if(i===0)c.moveTo(x,y);else c.lineTo(x,y);
   }
   c.stroke();
 };
 drawLine(audit.series.euclidSeries,'#45d9ff');
 drawLine(audit.series.speedSeries,'#ffd25a');

 c.fillStyle='#a8c2cb';c.font='11px system-ui,sans-serif';
 c.fillText('0m',8,padT+ph);c.fillText(yMax.toFixed(0),8,padT+10);
 c.fillStyle='#45d9ff';c.fillText('— Khoảng cách min (≥2.0m)',padL+6,13);
 c.fillStyle='#ffd25a';c.fillText('— Vận tốc ngang (≤8.0m/s)',padL+190,13);
}

function renderAuditReport(audit){
 lastAudit=audit;
 el('safetyPanel').hidden=false;
 if(el('safetyEmptyNote'))el('safetyEmptyNote').hidden=true;
 const pill=el('safetyTabPill');
 if(pill){pill.textContent=audit.passed?'✓ Đạt':'! Lỗi';pill.className='tab-pill '+(audit.passed?'ok':'bad');}
 const badge=el('safetyBadge');
 badge.textContent=audit.passed?'ĐẠT CHUẨN SKYBRUSH':'CẦN CHỈNH SỬA';
 badge.className='safety-badge '+(audit.passed?'badge-pass':'badge-fail');

 const cards=[
   ['Khoảng cách Euclid min',audit.minEuclid.toFixed(2)+' m','≥ '+audit.limits.rXy.toFixed(1)+' m',audit.minEuclid>=audit.limits.rXy],
   ['Tỉ lệ Ellipsoid (gió Z)',audit.minEllip.toFixed(2)+'×','≥ 1.00×',audit.minEllip>=1.0],
   ['Vận tốc ngang max',audit.maxVxy.toFixed(2)+' m/s','≤ '+audit.limits.limVxy.toFixed(1)+' m/s',audit.maxVxy<=audit.limits.limVxy],
   ['Bay lên (+Z) / Hạ (-Z)',audit.maxVup.toFixed(2)+' / '+audit.maxVdn.toFixed(2)+' m/s','≤ 3.0 / 2.0 m/s',audit.maxVup<=audit.limits.limVup&&audit.maxVdn<=audit.limits.limVdn],
   ['Gia tốc tối đa',audit.maxAcc.toFixed(2)+' m/s²','≤ '+audit.limits.limAcc.toFixed(1)+' m/s²',audit.maxAcc<=audit.limits.limAcc],
   ['Cất & hạ cánh (z=0)',audit.groundTakeoffLanding?'Có (z=0 m)':'Lơ lửng',audit.sampleCount+' mẫu @ '+audit.dt+'s',audit.groundTakeoffLanding],
 ];
 el('safetyGrid').replaceChildren(...cards.map(([lbl,val,lim,ok])=>{
   const d=document.createElement('div');d.className='kpi-card '+(ok?'kpi-ok':'kpi-bad');
   d.innerHTML=`<span>${lbl}</span><strong>${val}</strong><small>Chuẩn: ${lim}</small>`;
   return d;
 }));

 const jumps=[
   ['Tới điểm gần nhất ('+fmtStamp(audit.worstEuclidT)+')',audit.worstEuclidT],
   ['Tới điểm nhanh nhất ('+fmtStamp(audit.worstVxyT)+')',audit.worstVxyT],
   ['Tới gia tốc đỉnh ('+fmtStamp(audit.worstAccT)+')',audit.worstAccT],
 ];
 el('safetyJumps').replaceChildren(...jumps.map(([txt,sec])=>{
   const b=document.createElement('button');b.type='button';b.textContent=txt;
   b.onclick=()=>{time=sec;play(false);draw();el('sky').scrollIntoView({behavior:'smooth',block:'center'})};
   return b;
 }));
 renderSafetyChart(audit);
 requestAnimationFrame(()=>{if(lastAudit && !el('safetyPanel').hidden)renderSafetyChart(lastAudit)});
}
new ResizeObserver(()=>{if(lastAudit && !el('safetyPanel').hidden)renderSafetyChart(lastAudit)}).observe(el('safetyChart'));

async function runSafetyAudit(showPanel=true){
 if(!show || !window.VanHoaSkybrush)return;
 const token=++auditToken;
 const btn=el('runAudit');
 btn.disabled=true;btn.textContent='Đang kiểm định…';
 try{
   const res=await window.VanHoaSkybrush.auditShow(show,{
     onProgress:pct=>{if(token===auditToken)btn.textContent=`Kiểm định (${pct}%)…`}
   });
   if(token!==auditToken)return;
   if(showPanel)renderAuditReport(res);
   else{
     lastAudit=res;
     const pill=el('safetyTabPill');
     if(pill){pill.textContent=res.passed?'✓ Đạt':'! Lỗi';pill.className='tab-pill '+(res.passed?'ok':'bad');}
     el('safetyBadge').textContent=res.passed?'ĐẠT CHUẨN SKYBRUSH':'CẦN CHỈNH SỬA';
     el('safetyBadge').className='safety-badge '+(res.passed?'badge-pass':'badge-fail');
   }
   btn.textContent=res.passed?'Kiểm định Skybrush ✓':'Kiểm định Skybrush !';
 }catch(e){
   el('status').textContent='Lỗi kiểm định: '+(e?.message||e);
   btn.textContent='Kiểm định Skybrush';
 }finally{
   btn.disabled=false;
 }
}
el('runAudit').onclick=()=>{
 if(lastAudit){renderAuditReport(lastAudit);setInspectorTab('safety')}
 else{setInspectorTab('safety');runSafetyAudit(true)}
};

function shortenSceneLabel(name){
 return String(name||'').split(' — ')[0].trim();
}

function loadShow(data,shots,plan=null){
 const parsed=prepare(data);
 if(programKey==='sketch'||programKey==='import'||programKey==='studio'||program.autoFit){
   importBounds={center:parsed.center,diameter:Math.max(1,Math.hypot(...parsed.span))};
 }
 currentPlan=plan;lastAudit=null;lastBeatIdx=-1;el('safetyPanel').hidden=true;
 if(el('safetyEmptyNote'))el('safetyEmptyNote').hidden=false;
 if(el('safetyTabPill')){el('safetyTabPill').textContent='';el('safetyTabPill').className='tab-pill';}
 if(el('topCinemaBtn'))el('topCinemaBtn').hidden=false;
 el('savePoints').disabled=false;el('saveSkyc').disabled=false;el('runAudit').disabled=false;
 el('runAudit').textContent='Kiểm định Skybrush';
 el('savePlan').hidden=!plan;

 const resolvedShots=(shots&&shots.length)?shots:(data.scenes||[]).map(s=>[shortenSceneLabel(s.name),s.start_s]);
 const targetSpeed=program.defaultSpeed||(data.duration_s>300?5:1);
 setSpeed(targetSpeed);

 show=data;tracks=parsed.prepared;time=0;play(false);resetZoom();homeAngle();setShots(resolvedShots);
 glPosBuf=new Float32Array(tracks.length*3);
 glColBuf=new Float32Array(tracks.length*3);
 glTrailPosBuf=new Float32Array(tracks.length*12);
 glTrailColBuf=new Float32Array(tracks.length*12);
 glShowBounds={center:parsed.center,diameter:Math.max(40,Math.hypot(...parsed.span))};
 if(glReady && glStage){
   glStage.setShow(glShowBounds.center,glShowBounds.diameter);
 }
 syncModeUi();
 el('time').max=data.duration_s;el('facts').textContent=tracks.length+' drone · '+fmtStamp(data.duration_s)+' ('+data.duration_s+'s)';
 draw();
 ensureIdleLoop();
 requestAnimationFrame(()=>{syncModeUi();draw();ensureIdleLoop()});

 if(['proposal-500','ironman-ai-400','ironman-ai','ironman','entrepreneur','humanity','halloween','vietnam800','halong','gaoking','paris','tokyo','world','import','sketch'].includes(programKey)){
   runSafetyAudit(programKey!=='import'&&programKey!=='sketch');
 }
}

let galleryCatalog=null,galleryFilter='all';

function openLookbookModal(item,initialIdx=0){
 if(!item?.lookbook?.length)return;
 const modal=el('lookbookModal'),tabs=el('lbTabs'),img=el('lbImg'),cap=el('lbCap'),raw=el('lbOpenRaw'),watch=el('lbWatch3d');
 el('lbTitle').textContent=item.title+' — Lookbook ('+item.lookbook.length+' ảnh)';
 watch.href='?show='+item.slug;
 watch.hidden=programKey===item.slug;
 let activeIdx=Math.max(0,Math.min(initialIdx,item.lookbook.length-1));
 const showSheet=idx=>{
   activeIdx=idx;
   const sheet=item.lookbook[idx];
   img.src=sheet.src;
   img.alt=item.title+' — '+sheet.label;
   cap.textContent=sheet.label;
   raw.href=sheet.src;
   tabs.querySelectorAll('button').forEach((b,bi)=>b.setAttribute('aria-pressed',String(bi===idx)));
 };
 tabs.replaceChildren(...item.lookbook.map((sheet,idx)=>{
   const b=document.createElement('button');
   b.type='button';
   b.textContent=sheet.label;
   b.setAttribute('aria-pressed',String(idx===activeIdx));
   b.onclick=()=>showSheet(idx);
   return b;
 }));
 showSheet(activeIdx);
 if(typeof modal.showModal==='function'){if(!modal.open)modal.showModal()}
 else{modal.setAttribute('open','')}
}
el('lbClose').onclick=()=>{
 const modal=el('lookbookModal');
 if(typeof modal.close==='function')modal.close();else modal.removeAttribute('open');
};
el('lookbookModal').addEventListener('click',e=>{
 if(e.target===el('lookbookModal'))el('lbClose').click();
});

function renderShowSelect(cat){
 const sel=el('showSelect');
 if(!sel||!cat?.shows?.length)return;
 sel.replaceChildren();
 const placeholder=document.createElement('option');
 placeholder.value='';placeholder.textContent='Chọn nhanh Show ('+cat.shows.length+')…';
 sel.append(placeholder);
 const groups=[['skybrush','Chuẩn Bay Skybrush'],['cultural','Văn Hóa & Lễ Hội']];
 for(const [gKey,gLbl] of groups){
   const items=cat.shows.filter(s=>s.category===gKey);
   if(!items.length)continue;
   const og=document.createElement('optgroup');og.label=gLbl;
   for(const item of items){
     const op=document.createElement('option');
     op.value=item.slug;
     op.textContent=`${item.title.split(' — ')[0]} (${item.droneCount} drone)`;
     if(item.slug===programKey)op.selected=true;
     og.append(op);
   }
   sel.append(og);
 }
 sel.onchange=()=>{if(sel.value)location.href='?show='+sel.value};
}

function renderStoryHub(storiesData){
 const box=el('storyView');
 if(!box)return;
 const stories=storiesData?.stories||[];
 el('facts').textContent=stories.length+' kịch bản kể chuyện · Video 16:9 & 9:16';
 const pilot=stories[0];
 const cardsHtml=stories.map(st=>{
   const tags=(st.beats||[]).slice(0,4).map(b=>`<span>${b.chapter}</span>`).join('');
   return `<article class="story-card">
     <span class="story-theme">${st.theme}</span>
     <h3>${st.title}</h3>
     <p>${st.tagline}</p>
     <div class="show-badges">${tags}</div>
     <div class="show-actions">
       <a class="btn-primary" href="?show=${st.slug}&amp;story=1">🎬 Chiếu Kể Chuyện Full ▶</a>
       <a class="btn-secondary" href="?show=${st.slug}">Mở Sân Khấu 3D</a>
     </div>
   </article>`;
 }).join('');

 box.innerHTML=`
   ${pilot?`<article class="story-hero-card">
     <a href="?show=${pilot.slug}&amp;story=1"><img src="${pilot.storyboard}" alt="${pilot.title}" width="960" height="540"></a>
     <div class="show-body" style="padding:0">
       <span class="story-theme">★ VIDEO PILOT #1 · ${pilot.durationLabel}</span>
       <h2>${pilot.title}</h2>
       <p>${pilot.tagline}</p>
       <p style="font-size:13px;color:var(--muted)">Đã xuất sẵn Video MP4 thực địa <strong>16:9 (YouTube/Pitch)</strong> &amp; <strong>9:16 (TikTok/Reels)</strong> trong <code>${(pilot.videoFiles?.[0]||'outputs/Entrepreneur-700-25D/').replace(/[^/]+$/,'')}</code>, đồng bộ thuyết minh truyền cảm hứng + Auto-Director chuyển từ Bản vẽ Kỹ thuật 700 điểm sáng sang HDR Bờ Vịnh.</p>
       <div class="show-actions">
         <a class="btn-primary" href="?show=${pilot.slug}&amp;story=1">🎬 Trải Nghiệm Story Mode 3D Full ▶</a>
       </div>
     </div>
   </article>`:''}
   <div class="story-cards">${cardsHtml}</div>
 `;
}

function renderGallery(cat){
 galleryCatalog=cat;
 const allCount=cat.shows.length;
 const sbCount=cat.shows.filter(s=>s.skybrushSafe).length;
 const cultCount=cat.shows.filter(s=>!s.skybrushSafe).length;
 el('facts').textContent=allCount+' tiết mục · '+sbCount+' chuẩn Skybrush';

 const filterDefs=[
   ['all','Tất cả ('+allCount+')'],
   ['skybrush','Chuẩn Bay Skybrush ('+sbCount+')'],
   ['cultural','Văn Hóa & Lễ Hội ('+cultCount+')'],
 ];
 el('galleryFilters').replaceChildren(...filterDefs.map(([key,lbl])=>{
   const b=document.createElement('button');
   b.type='button';b.dataset.filter=key;b.textContent=lbl;
   b.setAttribute('aria-pressed',String(galleryFilter===key));
   b.onclick=()=>{galleryFilter=key;renderGallery(cat)};
   return b;
 }));

 const visible=cat.shows.filter(s=>galleryFilter==='all'||s.category===galleryFilter);
 el('showGrid').replaceChildren(...visible.map(item=>{
   const card=document.createElement('article');card.className='show-card';

   const thumbLink=document.createElement('a');thumbLink.className='show-thumb';thumbLink.href='?show='+item.slug;
   const img=document.createElement('img');img.src=item.cover;img.alt=item.title;img.loading='lazy';img.width=960;img.height=540;
   const catPill=document.createElement('span');
   catPill.className='thumb-pill '+(item.skybrushSafe?'pill-sky':'pill-cult');
   catPill.textContent=item.skybrushSafe?'Skybrush Safe':'Nghệ thuật';
   const metaPill=document.createElement('span');
   metaPill.className='thumb-meta';
   metaPill.textContent=item.droneCount+' drone · '+fmtStamp(item.durationS);
   thumbLink.append(img,catPill,metaPill);

   const body=document.createElement('div');body.className='show-body';
   const h2=document.createElement('h2');h2.textContent=item.title;
   const sub=document.createElement('p');sub.className='show-sub';sub.textContent=item.subtitle;
   const desc=document.createElement('p');desc.className='show-desc';desc.textContent=item.synopsis;

   const badges=document.createElement('div');badges.className='show-badges';
   for(const btxt of (item.badges||[])){
     const s=document.createElement('span');s.textContent=btxt;badges.append(s);
   }

   const actions=document.createElement('div');actions.className='show-actions';
   const playA=document.createElement('a');playA.className='btn-primary';playA.href='?show='+item.slug;playA.textContent='Xem 3D Live ▶';
   actions.append(playA);
   if(item.lookbook?.length){
     const lbBtn=document.createElement('button');lbBtn.type='button';lbBtn.className='btn-secondary';
     lbBtn.textContent='Xem Lookbook ('+item.lookbook.length+')';
     lbBtn.onclick=()=>openLookbookModal(item,0);
     actions.append(lbBtn);
   }

   body.append(h2,sub,desc,badges,actions);
   card.append(thumbLink,body);
   return card;
 }));
}

async function initCatalogFeatures(){
 try{
   const [cat,storiesData]=await Promise.all([
     readAsset('catalog.json'),
     readAsset('stories.json').catch(()=>null),
   ]);
   galleryCatalog=cat;
   storiesCatalog=storiesData;
   renderShowSelect(cat);
   if(programKey==='gallery'){
     renderGallery(cat);
     return;
   }
   if(programKey==='story'){
     renderStoryHub(storiesData);
     return;
   }
   activeStory=storiesData?.stories?.find(s=>s.slug===programKey)||null;
   renderStoryBeats(activeStory);
   if(show)updateStoryPlayback();
   const currentItem=cat.shows.find(s=>s.slug===programKey);
   if(currentItem?.lookbook?.length){
     const lbBtn=el('openLookbook');
     if(lbBtn){
       lbBtn.hidden=false;
       lbBtn.textContent='Xem Lookbook ('+currentItem.lookbook.length+')';
       lbBtn.onclick=()=>openLookbookModal(currentItem,0);
     }
   }
 }catch(e){
   if(programKey==='gallery'){
     el('facts').textContent='';
     el('status').textContent='Chưa tải được thư viện catalog.json. Hãy tải lại trang.';
   }
 }
}

async function initWebGLStage(){
 if(flat || programKey==='gallery' || programKey==='story' || glReady || glFailed)return;
 try{
   const mod=await import('./vendor/three-stage.mjs');
   glStage=mod.createCinemaStage(glHost);
   glReady=true;
   if(glShowBounds)glStage.setShow(glShowBounds.center,glShowBounds.diameter);
   syncModeUi();
   draw();
   ensureIdleLoop();
 }catch(err){
   glFailed=true;
   stageMode='2d';
   syncModeUi();
   draw();
 }
}

if(programKey==='gallery'){
 el('preview').hidden=true;
 el('galleryView').hidden=false;
 initCatalogFeatures();
}else if(programKey==='story'){
 el('preview').hidden=true;
 if(el('storyView'))el('storyView').hidden=false;
 initCatalogFeatures();
}else if(programKey==='sketch'){
 initCatalogFeatures();
 initWebGLStage();
 if(typeof enableSketchStudio==='function')enableSketchStudio();
}else if(programKey==='studio'){
 initCatalogFeatures();
 initWebGLStage();
 enableStudio();
}else if(programKey==='import'){
 initCatalogFeatures();
 initWebGLStage();
 el('jsonForm').hidden=false;el('preview').hidden=true;el('facts').textContent='';el('share').textContent='Chia sẻ trang nhập';enableImporter();
}else{
 initCatalogFeatures();
 initWebGLStage();
 (async()=>{
   try{
     const itemShots=(program.shots&&program.shots.length)?program.shots:undefined;
     loadShow(await readAsset(program.file),itemShots);
     if(storyUrlOn && glReady)syncModeUi();
     if(!matchMedia('(prefers-reduced-motion: reduce)').matches)play(true);
   }catch(e){
     el('facts').textContent='';el('status').textContent='Chưa tải được tiết mục. Hãy tải lại trang.';
   }
 })();
}
