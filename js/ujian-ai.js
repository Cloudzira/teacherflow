/* Ujian & Penilaian: klien Gemini (lewat proksi /api/ai di Worker; kunci API hanya ada di server)
   dan penyiapan berkas/foto. */
/* Daftar cadangan: bila model pilihan sudah dihentikan (404), dicoba berikutnya. Nama bisa diubah di Pengaturan AI. */
const UJ_MODELS=['gemini-3.5-flash','gemini-3.6-flash','gemini-3.8-flash','gemini-3-flash-preview','gemini-3.1-flash-lite'];
/* Kunci Gemini TIDAK ada di aplikasi: disimpan sebagai Secret di Worker Cloudflare milik admin (lihat worker.js, /api/ai).
   Aplikasi hanya mengirim permintaan ke Worker (alamat sama dengan TF_PUSH_URL di js/push.js). */
const ujBase=()=>typeof tfPushUrl==='function'?tfPushUrl():'';
let ujAi={state:'unknown',model:''}; /* unknown | ok | off | nourl */
const ujModelPref=()=>ujAi.model||'';
let ujModelOk='';
const ujErr=(m,code)=>{const e=new Error(m);e.code=code||'err';return e};
const ujSleep=(ms,sig)=>new Promise((res,rej)=>{const t=setTimeout(res,ms);if(sig)sig.addEventListener('abort',()=>{clearTimeout(t);rej(ujErr('Dibatalkan.','abort'))},{once:true})});

function ujHttpErr(status,body){
  if(body&&typeof body.error==='string')return ujErr(body.error,body.code==='noai'?'noai':body.code||'proxy');
  const m=(body&&body.error&&body.error.message)||'',lm=m.toLowerCase();
  if(status===400&&/api key not valid|api_key_invalid/i.test(m+JSON.stringify(body&&body.error&&body.error.details||'')))return ujErr('Kunci AI di server tidak valid. Hubungi admin aplikasi.','key');
  if(status===400&&/location is not supported/i.test(m))return ujErr('Layanan Gemini belum tersedia di wilayah/jaringan Anda.','region');
  if(status===400&&/(google_search|url_context|tool).*(not|unsupported)|not (supported|enabled).*tool/i.test(m))return ujErr('Fitur pencarian/pembacaan web tidak tersedia untuk kunci atau model ini. Pencarian Google di Gemini 3 memerlukan akun berbayar (billing aktif); pakai opsi "Alamat web" atau "Dokumen" sebagai gantinya.','tool');
  if(status===401||status===403){
    if(/search|grounding|tool/i.test(m))return ujErr('Pencarian Google tidak tersedia pada paket gratis. Aktifkan billing di Google AI Studio, atau pakai opsi "Alamat web" atau "Dokumen".','tool');
    return ujErr('Kunci AI di server ditolak Google (salah, dicabut, atau dibatasi). Hubungi admin aplikasi.','key');
  }
  if(status===404)return ujErr('Model Gemini tidak ditemukan (mungkin sudah dihentikan).','model');
  if(status===429){
    if(/perday|per day|daily/i.test(m))return ujErr('Kuota harian gratis habis. Coba lagi besok atau aktifkan billing.','quota');
    if(/limit:\s*0/.test(m))return ujErr('Model ini tidak tersedia di paket gratis untuk kunci Anda. Hubungi admin untuk mengganti model.','quota');
    const rd=JSON.stringify(body&&body.error&&body.error.details||'').match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/);
    const e=ujErr('Terlalu banyak permintaan (batas per menit). Tunggu sebentar.','rate');e.retryMs=rd?Math.ceil(+rd[1]*1000):0;return e;
  }
  if(status>=500)return ujErr('Layanan Gemini sedang sibuk atau gangguan ('+status+').','server');
  return ujErr('Permintaan ditolak ('+status+')'+(m?': '+m.slice(0,200):'.'),'http');
}

/* Satu panggilan generateContent (dengan percobaan ulang untuk batas per menit/gangguan sementara). */
async function ujCallModel(model,body,sig){
  let lastErr;
  for(let attempt=0;attempt<4;attempt++){
    const ac=new AbortController(),to=setTimeout(()=>ac.abort(),180000);
    const onAbort=()=>ac.abort();if(sig){if(sig.aborted){clearTimeout(to);throw ujErr('Dibatalkan.','abort')}sig.addEventListener('abort',onAbort,{once:true})}
    try{
      const r=await fetch(ujBase()+'/api/ai',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({model,body}),signal:ac.signal});
      let j=null;try{j=await r.json()}catch(e){}
      if(r.ok)return j||{};
      lastErr=ujHttpErr(r.status,j);
    }catch(e){
      if(sig&&sig.aborted)throw ujErr('Dibatalkan.','abort');
      lastErr=e.name==='AbortError'?ujErr('Permintaan terlalu lama (lebih dari 3 menit). Coba lagi atau kurangi ukuran dokumen.','timeout'):e.code?e:ujErr('Tidak bisa terhubung ke Gemini. Periksa koneksi internet.','net');
    }finally{clearTimeout(to);if(sig)sig.removeEventListener('abort',onAbort)}
    if(!['rate','server','net'].includes(lastErr.code)||attempt===3)throw lastErr;
    await ujSleep(Math.min(25000,lastErr.retryMs||3000*Math.pow(2,attempt)),sig);
  }
  throw lastErr;
}

/* parts: [{text}|{inlineData}]; tools: [{google_search:{}}|{url_context:{}}]; json: minta keluaran JSON murni (tanpa tools) */
async function ujGemini({parts,tools,json=true,system,temperature=0.4,maxTokens=24000,signal}){
  if(!ujBase())throw ujErr('Alamat server AI belum diatur (TF_PUSH_URL kosong).','nokey');
  const body={contents:[{role:'user',parts}],generationConfig:{temperature,maxOutputTokens:maxTokens}};
  if(system)body.systemInstruction={parts:[{text:system}]};
  if(tools&&tools.length)body.tools=tools;else if(json)body.generationConfig.responseMimeType='application/json';
  const tried=new Set(),list=[ujModelPref(),ujModelOk,...UJ_MODELS].filter(m=>m&&!tried.has(m)&&(tried.add(m),true));
  let data=null,used='',err;
  for(const m of list){
    try{data=await ujCallModel(m,body,signal);used=m;break}
    catch(e){err=e;if(e.code!=='model')throw e}
  }
  if(!data)throw err||ujErr('Tidak ada model Gemini yang tersedia untuk kunci ini.','model');
  ujModelOk=used;
  const c=(data.candidates||[])[0];
  if(!c){const br=data.promptFeedback&&data.promptFeedback.blockReason;throw ujErr(br?'Permintaan diblokir oleh filter keamanan Google ('+br+').':'AI tidak memberi jawaban.','empty')}
  const text=((c.content&&c.content.parts)||[]).filter(p=>p.text&&!p.thought).map(p=>p.text).join('');
  if(!text.trim())throw ujErr('Jawaban AI kosong'+(c.finishReason?' ('+c.finishReason+')':'')+'. Coba ulangi.','empty');
  const gm=c.groundingMetadata||{};
  return{text,finish:c.finishReason||'',model:used,
    sources:(gm.groundingChunks||[]).map(x=>x.web).filter(x=>x&&x.uri).map(x=>({t:x.title||x.uri,u:x.uri})),
    queries:gm.webSearchQueries||[],entry:(gm.searchEntryPoint&&gm.searchEntryPoint.renderedContent)||'',
    urls:((c.urlContextMetadata&&c.urlContextMetadata.urlMetadata)||[]).map(x=>({u:x.retrievedUrl||x.retrieved_url,ok:/SUCCESS/i.test(String(x.urlRetrievalStatus||x.url_retrieval_status||''))}))};
}

/* ---------- Berkas & foto ---------- */
const UJ_OLD_EXT=['doc','ppt','xls','odt','odp','ods','rtf','pages','key','numbers'];
const UJ_MAX_PDF=15*1024*1024,UJ_MAX_CHARS=160000;
const ujExt=n=>(String(n||'').split('.').pop()||'').toLowerCase();
const ujIsImg=f=>/^image\//.test(f.type)||['png','jpg','jpeg','webp','gif'].includes(ujExt(f.name));
function ujFileB64(file){return new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(String(r.result).split(',')[1]||'');r.onerror=()=>rej(ujErr('Berkas tidak bisa dibaca.','read'));r.readAsDataURL(file)})}
async function ujResizeImage(file,max=2000,prevMax=900){
  let bmp;
  try{bmp=await createImageBitmap(file,{imageOrientation:'from-image'})}
  catch(e){bmp=await new Promise((res,rej)=>{const u=URL.createObjectURL(file),im=new Image();im.onload=()=>{res(im);setTimeout(()=>URL.revokeObjectURL(u),4000)};im.onerror=()=>rej(ujErr('Gambar tidak bisa dibuka (format tidak didukung browser).','img'));im.src=u})}
  const w0=bmp.width||bmp.naturalWidth,h0=bmp.height||bmp.naturalHeight;
  if(!w0||!h0)throw ujErr('Gambar kosong atau rusak.','img');
  const draw=m=>{const k=Math.min(1,m/Math.max(w0,h0)),c=document.createElement('canvas');c.width=Math.max(1,Math.round(w0*k));c.height=Math.max(1,Math.round(h0*k));const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.drawImage(bmp,0,0,c.width,c.height);return c};
  const c1=draw(max),full=c1.toDataURL('image/jpeg',0.85),prev=draw(prevMax).toDataURL('image/jpeg',0.72);
  if(bmp.close)bmp.close();
  return{base64:full.split(',')[1],preview:prev,w:c1.width,h:c1.height};
}
const ujTrim=s=>String(s||'').replace(/[ \t]+/g,' ').replace(/\n{3,}/g,'\n\n').trim();
/* -> {part, name, kind, chars} atau melempar galat berpesan Indonesia */
async function ujReadFile(file){
  const ext=ujExt(file.name);
  if(UJ_OLD_EXT.includes(ext))throw ujErr('Format .'+ext+' lama tidak bisa dibaca. Buka di aplikasinya, pilih "Simpan sebagai" .docx/.pptx/.xlsx atau PDF, lalu unggah ulang.','format');
  if(ext==='pdf'){
    if(file.size>UJ_MAX_PDF)throw ujErr('PDF terlalu besar (maks 15 MB). Pecah menjadi beberapa berkas.','size');
    return{part:{inlineData:{mimeType:'application/pdf',data:await ujFileB64(file)}},name:file.name,kind:'pdf',chars:0};
  }
  if(ujIsImg(file)){const im=await ujResizeImage(file,1800,400);return{part:{inlineData:{mimeType:'image/jpeg',data:im.base64}},name:file.name,kind:'gambar',chars:0}}
  let text='',kind='teks';
  if(['docx','pptx','xlsx'].includes(ext)){const r=await tfOfficeText(new Uint8Array(await file.arrayBuffer()),ext);text=r.text;kind=r.kind}
  else if(['txt','md','csv','tsv','json','html','htm'].includes(ext)||/^text\//.test(file.type))text=await file.text();
  else throw ujErr('Format .'+(ext||'?')+' belum didukung. Gunakan PDF, DOCX, PPTX, XLSX, TXT, atau gambar.','format');
  text=ujTrim(text);
  if(!text)throw ujErr('Tidak ada teks yang bisa dibaca di "'+file.name+'" (mungkin isinya hanya gambar). Simpan sebagai PDF lalu unggah ulang.','empty');
  return{part:{text:'[Dokumen: '+file.name+']\n'+text},name:file.name,kind,chars:text.length};
}

/* ---------- Tugas tingkat tinggi ---------- */
const ujSrc=(res,extraUrls)=>{
  const m=new Map();(res.sources||[]).forEach(s=>{if(!m.has(s.u))m.set(s.u,s.t)});
  (extraUrls||[]).forEach(u=>{if(!m.has(u))m.set(u,u)});
  return[...m].slice(0,8).map(([u,t])=>({u,t:String(t).slice(0,90)}));
};
async function ujGenerateExam(cfg,files,signal){
  const parts=[];
  if(cfg.sourceMode==='doc'){
    if(!files.length)throw ujErr('Unggah minimal satu dokumen sumber materi.','input');
    let total=0;
    for(const f of files){const r=await ujReadFile(f);total+=r.chars;if(total>UJ_MAX_CHARS)throw ujErr('Dokumen terlalu panjang (lebih dari '+Math.round(UJ_MAX_CHARS/1000)+' ribu karakter). Unggah bagian materi yang dipakai saja.','size');parts.push(r.part)}
  }
  const tools=cfg.sourceMode==='url'?[{url_context:{}}]:cfg.sourceMode==='search'?[{google_search:{}}]:null;
  parts.push({text:ujGenPrompt(cfg)});
  const res=await ujGemini({parts,tools,json:!tools,temperature:0.5,signal});
  const j=ujParseJson(res.text),list=Array.isArray(j)?j:(j.soal||j.questions||[]);
  const qs=ujNormQuestions(list,cfg.opsi);
  if(!qs.length)throw ujErr('AI tidak menghasilkan soal yang valid. Coba ulangi atau ubah topik.','empty');
  const bad=(res.urls||[]).filter(u=>!u.ok&&u.u).map(u=>u.u);
  return{title:String(j.judul||j.title||'').trim().slice(0,100),questions:qs,sources:cfg.sourceMode==='url'?ujSrc(res,cfg.urls):cfg.sourceMode==='search'?ujSrc(res):[],entry:res.entry,badUrls:bad,model:res.model};
}
async function ujGradeSheet(exam,img,signal){
  const parts=[{inlineData:{mimeType:'image/jpeg',data:img.base64}},{text:ujGradePrompt(exam)}];
  const res=await ujGemini({parts,json:true,temperature:0.1,signal});
  return ujNormGrade(ujParseJson(res.text),exam);
}
async function ujTestKey(){
  const r=await ujGemini({parts:[{text:'Balas dengan satu kata saja: OK'}],json:false,temperature:0,maxTokens:300});
  return r.model;
}

/* Memeriksa apakah admin sudah mengaktifkan AI di Worker. Hasil disimpan di ujAi. */
async function ujCheckAi(){
  if(!ujBase()){ujAi={state:'nourl',model:''};return ujAi}
  try{
    const r=await fetch(ujBase()+'/api/ai-status'),j=await r.json();
    ujAi=j&&j.configured?{state:'ok',model:j.model||''}:{state:'off',model:''};
  }catch(e){ujAi={state:'unknown',model:ujAi.model}}
  return ujAi;
}
