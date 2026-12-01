/* Ujian & Penilaian (2/2): buat soal, editor soal, koreksi foto lembar jawab, dan halaman nilai.
   Memakai pembantu dari js/ujian.js (penyimpanan, ujModal, ujPrint) dan js/ujian-ai.js (Gemini). */

/* ---------- Buat soal ---------- */
const UJ_SRC={topik:['Topik saja','fa-lightbulb','AI menulis soal dari topik dan pengetahuannya.'],doc:['Dokumen','fa-file-lines','PDF, Word, PowerPoint, Excel, TXT, atau gambar materi.'],url:['Alamat web','fa-link','AI membaca halaman web yang Anda tempel (gratis).'],search:['Cari di internet','fa-magnifying-glass','AI mencari sendiri lewat Google. Perlu akun Gemini berbayar.']};
function ujOpenGen(){
  if(!ujNeedAI())return;
  const cls=ujClasses();let mode='topik',files=[],ac=null;
  const f=ujModal(ujIc('fa-wand-magic-sparkles','text-blue-400')+' Buat Soal dengan AI',`
  <div class="grid grid-cols-2 gap-3"><div><label class="${LB}" for="g-mp">Mata pelajaran</label><input id="g-mp" name="mp" class="${TI}" maxlength="60" placeholder="Contoh: IPA"></div>
  <div><label class="${LB}" for="g-jj">Jenjang / kelas</label><input id="g-jj" name="jj" class="${TI}" maxlength="40" placeholder="Contoh: Kelas 7 SMP"></div></div>
  <div><label class="${LB}" for="g-tp">Topik / materi / capaian pembelajaran</label><textarea id="g-tp" name="tp" rows="2" class="${ujTA}" maxlength="600" placeholder="Contoh: Fotosintesis dan respirasi sel"></textarea></div>
  <div><p class="${LB}">Sumber materi</p><div id="g-modes" class="uj-modes" role="radiogroup" aria-label="Sumber materi">${Object.keys(UJ_SRC).map(k=>`<button type="button" role="radio" data-m="${k}" aria-checked="${k===mode}" class="uj-mode${k===mode?' on':''}">${ujIc(UJ_SRC[k][1])}<b>${UJ_SRC[k][0]}</b></button>`).join('')}</div><p id="g-mh" class="text-[11px] text-slate-400 mt-1">${UJ_SRC[mode][2]}</p></div>
  <div id="g-doc" class="hidden space-y-2"><label class="px-3 py-2 rounded-xl glass-card text-slate-200 font-semibold cursor-pointer inline-flex items-center gap-2">${ujIc('fa-paperclip')} Pilih berkas<input type="file" id="g-file" multiple accept=".pdf,.docx,.pptx,.xlsx,.txt,.md,.csv,.doc,.ppt,.xls,image/*" hidden></label><div id="g-fl" class="space-y-1.5"></div><p class="text-[11px] text-slate-400">Format .doc/.ppt/.xls lama tidak terbaca: simpan ulang sebagai .docx/.pptx/.xlsx atau PDF. PDF maks 15 MB.</p></div>
  <div id="g-url" class="hidden"><label class="${LB}" for="g-ul">Alamat halaman web (satu per baris, maks 5)</label><textarea id="g-ul" name="ul" rows="3" class="${ujTA}" placeholder="https://..."></textarea></div>
  <div id="g-se" class="hidden warnbox" role="note">${ujIc('fa-circle-info')} Pencarian Google di Gemini 3 hanya tersedia bila akun Google AI Studio Anda memakai <b>billing</b> (ada kuota gratis bulanan, selebihnya berbayar). Tanpa billing, pakai opsi <b>Alamat web</b> atau <b>Dokumen</b>.</div>
  <div class="grid grid-cols-3 gap-3"><div><label class="${LB}" for="g-pg">Pilihan ganda</label><input type="number" id="g-pg" name="pg" min="0" max="40" value="10" class="${TI}"></div><div><label class="${LB}" for="g-is">Isian singkat</label><input type="number" id="g-is" name="is" min="0" max="40" value="0" class="${TI}"></div><div><label class="${LB}" for="g-ur">Uraian</label><input type="number" id="g-ur" name="ur" min="0" max="20" value="0" class="${TI}"></div></div>
  <div class="grid grid-cols-2 gap-3"><div><label class="${LB}" for="g-lv">Tingkat kesulitan</label><select id="g-lv" name="lv" class="${TI}"><option value="campuran">Campuran</option><option value="mudah">Mudah</option><option value="sedang">Sedang</option><option value="sulit">Sulit (HOTS)</option></select></div>
  <div><label class="${LB}" for="g-op">Pilihan per soal PG</label><select id="g-op" name="op" class="${TI}"><option value="4">4 (A–D)</option><option value="5">5 (A–E)</option></select></div></div>
  <div><label class="${LB}" for="g-cl">Untuk kelas (opsional)</label><select id="g-cl" name="cl" class="${TI}"><option value="">Pilih nanti</option>${cls.map(c=>`<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></div>
  <div><label class="${LB}" for="g-ex">Catatan tambahan (opsional)</label><input id="g-ex" name="ex" class="${TI}" maxlength="300" placeholder="Contoh: konteks Indonesia, hindari soal hitungan panjang"></div>
  <div id="g-busy" class="hidden uj-busy" role="status" aria-live="polite"><i class="fa-solid fa-circle-notch fa-spin"></i><span>Menyusun soal... biasanya 20–60 detik.</span><button type="button" id="g-cancel" class="px-3 py-1.5 rounded-xl glass-card text-xs font-semibold text-slate-200">Batal</button></div>
  <div class="flex justify-end gap-3 pt-3 border-t border-slate-700/60"><button type="button" onclick="tfClose()" class="px-4 py-2 rounded-xl text-slate-300 hover:bg-slate-700/60 font-medium">Tutup</button><button type="button" id="g-go" class="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold shadow-md">${ujIc('fa-wand-magic-sparkles')} Buat soal</button></div>`,null,'',true);
  const setMode=m=>{mode=m;document.querySelectorAll('#g-modes .uj-mode').forEach(b=>{const on=b.dataset.m===m;b.classList.toggle('on',on);b.setAttribute('aria-checked',on)});
    $('g-mh').textContent=UJ_SRC[m][2];$('g-doc').classList.toggle('hidden',m!=='doc');$('g-url').classList.toggle('hidden',m!=='url');$('g-se').classList.toggle('hidden',m!=='search')};
  $('g-modes').onclick=e=>{const b=e.target.closest('[data-m]');if(b)setMode(b.dataset.m)};
  const drawFiles=()=>{$('g-fl').innerHTML=files.map((x,i)=>{const old=UJ_OLD_EXT.includes(ujExt(x.name));return `<div class="uj-file${old?' bad':''}">${ujIc(old?'fa-triangle-exclamation':'fa-file')}<span class="min-w-0 truncate">${esc(x.name)}</span><small>${Math.max(1,Math.round(x.size/1024))} KB${old?' · format lama, tidak terbaca':''}</small><button type="button" data-rm="${i}" aria-label="Hapus ${esc(x.name)}"><i class="fa-solid fa-xmark"></i></button></div>`}).join('')};
  $('g-file').onchange=e=>{files=files.concat([...e.target.files]).slice(0,6);e.target.value='';drawFiles()};
  $('g-fl').onclick=e=>{const r=e.target.closest('[data-rm]');if(r){files.splice(+r.dataset.rm,1);drawFiles()}};
  let busyUnlock=()=>{};
  $('g-cancel').onclick=()=>{if(ac)ac.abort()};
  ujCloseHook=()=>{if(ac)ac.abort()};
  $('g-go').onclick=async()=>{
    const n=k=>Math.max(0,Math.min(40,Math.floor(+$('g-'+k).value)||0)),nPG=n('pg'),nIsian=n('is'),nUraian=Math.min(20,n('ur'));
    if(nPG+nIsian+nUraian<1){showToast('Isi jumlah soal minimal 1.','warn');return}
    if(nPG+nIsian+nUraian>45){showToast('Maksimal 45 soal sekali buat. Buat dua ujian bila perlu.','warn');return}
    const cfg={mapel:f.mp.value.trim(),jenjang:f.jj.value.trim(),topik:f.tp.value.trim(),sourceMode:mode,nPG,nIsian,nUraian,opsi:+f.op.value,level:f.lv.value,extra:f.ex.value.trim(),urls:[]};
    if(mode==='topik'&&!cfg.topik){showToast('Isi topik atau materi.','warn');f.tp.focus();return}
    if(mode==='doc'){if(!files.length){showToast('Pilih minimal satu berkas materi.','warn');return}if(files.some(x=>UJ_OLD_EXT.includes(ujExt(x.name)))){showToast('Hapus berkas berformat lama (.doc/.ppt/.xls) atau simpan ulang sebagai format baru.','warn',6000);return}}
    if(mode==='url'){cfg.urls=f.ul.value.split(/\s+/).map(s=>s.trim()).filter(Boolean).slice(0,5);const okU=cfg.urls.length&&cfg.urls.every(u=>/^https?:\/\/[^\s]+\.[^\s]+/i.test(u));if(!okU){showToast('Tempel alamat web lengkap yang diawali https://','warn');return}}
    if(mode==='search'&&!cfg.topik){showToast('Isi topik yang akan dicari.','warn');f.tp.focus();return}
    ac=new AbortController();$('g-busy').classList.remove('hidden');$('g-go').disabled=true;
    try{
      const r=await ujGenerateExam(cfg,files,ac.signal);
      ac=null;ujCloseHook=null;
      const want=nPG+nIsian+nUraian,got=r.questions.length;
      const ex={id:ujId(),title:r.title||[cfg.mapel,cfg.topik].filter(Boolean).join(' – ').slice(0,80)||'Ujian baru',mapel:cfg.mapel,jenjang:cfg.jenjang,classId:f.cl.value,kkm:75,createdAt:Date.now(),questions:r.questions,sources:r.sources};
      ujOpenEditor(ex,true,{entry:r.entry,badUrls:r.badUrls,note:got<want?`AI hanya menghasilkan ${got} dari ${want} soal yang diminta.`:''});
    }catch(e){
      ac=null;$('g-busy').classList.add('hidden');$('g-go').disabled=false;ujCloseHook=()=>{};
      if(e.code!=='abort')showToast(e.message||'Gagal membuat soal.','error',9000);
      if(e.code==='nokey'||e.code==='key'||e.code==='noai'){ujAi.state='off';ujRender()}
    }
  };
}

/* ---------- Editor soal ---------- */
function ujOpenEditor(exam,isNew,extra){
  if(!exam)return;extra=extra||{};
  const ex=JSON.parse(JSON.stringify(exam));ex.sources=ex.sources||[];
  const cls=ujClasses(),nres=ujResults().filter(r=>r.examId===ex.id).length;
  const f=ujModal(ujIc('fa-pen-to-square','text-blue-400')+(isNew?' Periksa &amp; Edit Soal':' Edit Soal'),`
  ${extra.note?`<div class="warnbox" role="alert">${ujIc('fa-triangle-exclamation')} ${esc(extra.note)}</div>`:''}
  ${extra.badUrls&&extra.badUrls.length?`<div class="warnbox" role="alert">${ujIc('fa-triangle-exclamation')} Halaman ini tidak berhasil dibaca AI: ${extra.badUrls.map(esc).join(', ')}. Periksa apakah soal tetap sesuai.</div>`:''}
  ${nres?`<div class="warnbox" role="note">${ujIc('fa-circle-info')} Ujian ini sudah punya ${nres} nilai tersimpan. Mengubah kunci atau skor <b>tidak</b> menghitung ulang nilai yang sudah ada; koreksi ulang lembar jawabnya bila perlu.</div>`:''}
  ${isNew?`<p class="text-[11px] text-slate-400">${ujIc('fa-circle-info')} AI bisa keliru. Periksa tiap soal dan <b>kunci jawaban</b> sebelum dipakai.</p>`:''}
  <div class="grid grid-cols-1 sm:grid-cols-2 gap-3"><div class="sm:col-span-2"><label class="${LB}" for="e-t">Judul ujian</label><input id="e-t" name="t" class="${TI}" maxlength="100" value="${esc(ex.title)}"></div>
  <div><label class="${LB}" for="e-m">Mata pelajaran</label><input id="e-m" name="m" class="${TI}" maxlength="60" value="${esc(ex.mapel||'')}"></div>
  <div><label class="${LB}" for="e-j">Jenjang / kelas</label><input id="e-j" name="j" class="${TI}" maxlength="40" value="${esc(ex.jenjang||'')}"></div>
  <div><label class="${LB}" for="e-c">Kelas siswa</label><select id="e-c" name="c" class="${TI}"><option value="">Pilih nanti</option>${cls.map(c=>`<option value="${c.id}" ${c.id===ex.classId?'selected':''}>${esc(c.name)}</option>`).join('')}</select></div>
  <div><label class="${LB}" for="e-k">KKM (nilai tuntas)</label><input id="e-k" name="k" type="number" min="0" max="100" step="1" class="${TI}" value="${+ex.kkm||75}"></div></div>
  <div id="e-src"></div>
  <div id="e-bad" class="warnbox hidden" role="alert"></div>
  <div id="e-list" class="space-y-3"></div>
  <div class="flex gap-2 flex-wrap"><span class="text-[11px] text-slate-400 self-center">Tambah soal:</span>${['pg','isian','uraian'].map(t=>`<button type="button" data-add="${t}" class="px-3 py-1.5 rounded-xl glass-card text-xs font-semibold text-slate-200">${ujIc('fa-plus')} ${UJ_TYPES[t]}</button>`).join('')}</div>
  <div class="flex flex-wrap justify-between gap-2 pt-3 border-t border-slate-700/60"><div class="flex gap-2 flex-wrap items-center"><span class="text-[11px] text-slate-400">Cetak:</span><button type="button" data-pr="soal" class="px-3 py-1.5 rounded-xl glass-card text-xs font-semibold text-slate-200">${ujIc('fa-file-lines')} Soal</button><button type="button" data-pr="sheet" class="px-3 py-1.5 rounded-xl glass-card text-xs font-semibold text-slate-200">${ujIc('fa-table-list')} Lembar jawab</button><button type="button" data-pr="key" class="px-3 py-1.5 rounded-xl glass-card text-xs font-semibold text-slate-200">${ujIc('fa-key')} Kunci</button></div><div class="flex gap-2"><button type="button" onclick="tfClose()" class="px-4 py-2 rounded-xl text-slate-300 hover:bg-slate-700/60 font-medium">Batal</button><button type="button" id="e-save" class="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold shadow-md">Simpan ujian</button></div></div>`,null,'',true,true);
  const list=$('e-list'),qEl=i=>list.children[i];
  const tag=q=>`<span class="uj-chip">${UJ_TYPES[q.type]}</span>`;
  function qHtml(q,i){
    let b=`<div class="uj-qc" data-i="${i}"><div class="flex items-center gap-2 flex-wrap"><b class="text-slate-100">No. ${i+1}</b>${tag(q)}<span class="ml-auto flex items-center gap-1.5"><label class="text-[11px] text-slate-400" for="p${i}">skor</label><input id="p${i}" data-f="pts" type="number" min="0.5" step="0.5" value="${q.pts}" class="${TI} !w-16 !p-1.5 text-center"><button type="button" data-mv="-1" class="uj-ib" aria-label="Naikkan"><i class="fa-solid fa-arrow-up"></i></button><button type="button" data-mv="1" class="uj-ib" aria-label="Turunkan"><i class="fa-solid fa-arrow-down"></i></button><button type="button" data-del class="uj-ib text-rose-400" aria-label="Hapus soal"><i class="fa-solid fa-trash"></i></button></span></div>
    <textarea data-f="q" rows="2" class="${ujTA}" aria-label="Teks soal ${i+1}">${esc(q.q)}</textarea>`;
    if(q.type==='pg'){
      b+='<div class="space-y-1.5">'+q.opts.map((o,k)=>`<div class="uj-opt"><label class="uj-key" title="Jadikan kunci"><input type="radio" name="k${i}" data-f="key" value="${UJ_LET[k]}" ${q.key===UJ_LET[k]?'checked':''}><b>${UJ_LET[k]}</b></label><input data-f="opt" data-k="${k}" value="${esc(o)}" class="${TI} !p-2" aria-label="Pilihan ${UJ_LET[k]} soal ${i+1}">${q.opts.length>2?`<button type="button" data-rmo="${k}" class="uj-ib" aria-label="Hapus pilihan ${UJ_LET[k]}"><i class="fa-solid fa-xmark"></i></button>`:''}</div>`).join('')+'</div>';
      if(q.opts.length<5)b+=`<button type="button" data-addo class="text-[11px] font-semibold text-blue-400 underline">+ tambah pilihan</button>`;
      b+=`<p class="text-[11px] ${q.key?'text-slate-400':'text-rose-400 font-semibold'}">${q.key?'Kunci: '+q.key:'Pilih kunci jawaban (bulatan di kiri huruf).'}</p>`;
    }else b+=`<label class="${LB}">${q.type==='uraian'?'Pedoman penskoran / jawaban yang diharapkan':'Kunci jawaban (sebut variasi yang diterima)'}</label><textarea data-f="key" rows="${q.type==='uraian'?3:1}" class="${ujTA}">${esc(q.key)}</textarea>`;
    b+=`<details class="uj-pbd"><summary>Pembahasan</summary><textarea data-f="pb" rows="2" class="${ujTA}">${esc(q.pb||'')}</textarea></details></div>`;
    return b;
  }
  const drawAll=()=>{list.innerHTML=ex.questions.map(qHtml).join('')||'<p class="ac-empty">Belum ada soal. Tambahkan di bawah.</p>';showBad(true)};
  const redraw1=i=>{const t=document.createElement('div');t.innerHTML=qHtml(ex.questions[i],i);qEl(i).replaceWith(t.firstElementChild)};
  function showBad(quiet){const bad=ujValidate(ex),box=$('e-bad');if(!bad.length||quiet&&!box.dataset.shown){box.classList.add('hidden');return bad}
    box.innerHTML=ujIc('fa-triangle-exclamation')+' Perbaiki dulu: '+bad.slice(0,6).map(b=>b.n?`no. ${b.n} ${esc(b.msg)}`:esc(b.msg)).join('; ')+(bad.length>6?` (+${bad.length-6} lagi)`:'');box.classList.remove('hidden');return bad}
  function srcBlock(){
    let h='';
    if(ex.sources&&ex.sources.length)h+=`<details class="uj-pbd" open><summary>Sumber rujukan (${ex.sources.length})</summary><ul class="uj-srcs">${ex.sources.map(s=>`<li><a href="${esc(s.u)}" target="_blank" rel="noopener noreferrer" class="text-blue-400 underline">${esc(s.t||s.u)}</a></li>`).join('')}</ul></details>`;
    if(extra.entry)h+=`<details class="uj-pbd"><summary>Saran penelusuran Google</summary><iframe sandbox="allow-popups allow-popups-to-escape-sandbox" class="uj-sg" title="Saran penelusuran Google" srcdoc="${esc('<style>body{margin:0;font-family:sans-serif}</style>'+extra.entry)}"></iframe></details>`;
    $('e-src').innerHTML=h;
  }
  const fld=(el)=>{const c=el.closest('.uj-qc');return c?+c.dataset.i:-1};
  list.addEventListener('input',e=>{
    const t=e.target,i=fld(t);if(i<0||!t.dataset.f)return;const q=ex.questions[i];
    if(t.dataset.f==='q')q.q=t.value;else if(t.dataset.f==='pb')q.pb=t.value;
    else if(t.dataset.f==='pts'){const v=+t.value;q.pts=v>0?Math.min(100,v):q.pts}
    else if(t.dataset.f==='opt')q.opts[+t.dataset.k]=t.value;
    else if(t.dataset.f==='key'&&q.type!=='pg')q.key=t.value;
  });
  list.addEventListener('change',e=>{const t=e.target,i=fld(t);if(i<0)return;if(t.dataset.f==='key'&&ex.questions[i].type==='pg'){ex.questions[i].key=t.value;redraw1(i)}});
  list.addEventListener('click',e=>{
    const c=e.target.closest('.uj-qc');if(!c)return;const i=+c.dataset.i,q=ex.questions[i];
    if(e.target.closest('[data-del]')){ex.questions.splice(i,1);drawAll();return}
    const mv=e.target.closest('[data-mv]');if(mv){const j=i+ +mv.dataset.mv;if(j<0||j>=ex.questions.length)return;[ex.questions[i],ex.questions[j]]=[ex.questions[j],ex.questions[i]];drawAll();(qEl(j)||{}).scrollIntoView&&qEl(j).scrollIntoView({block:'nearest'});return}
    if(e.target.closest('[data-addo]')){if(q.opts.length<5){q.opts.push('');redraw1(i)}return}
    const ro=e.target.closest('[data-rmo]');if(ro){const k=+ro.dataset.rmo;q.opts.splice(k,1);const ki=UJ_LET.indexOf(q.key);if(ki===k)q.key='';else if(ki>k)q.key=UJ_LET[ki-1];redraw1(i)}
  });
  document.querySelectorAll('#tf-modal [data-add]').forEach(b=>b.onclick=()=>{const t=b.dataset.add;ex.questions.push({id:ujId(),type:t,q:'',opts:t==='pg'?['','','','']:[],key:'',pts:UJ_PTS[t],pb:''});drawAll();const l=qEl(ex.questions.length-1);if(l){l.scrollIntoView({block:'center'});const ta=l.querySelector('textarea');if(ta)ta.focus()}});
  const grab=()=>{ex.title=f.t.value.trim()||'Ujian';ex.mapel=f.m.value.trim();ex.jenjang=f.j.value.trim();ex.classId=f.c.value;ex.kkm=ujClamp(+f.k.value||0,0,100);ex.questions.forEach(q=>{q.q=String(q.q||'').trim();q.opts=(q.opts||[]).map(o=>String(o).trim());q.key=q.type==='pg'?q.key:String(q.key||'').trim()});return ex};
  document.querySelectorAll('#tf-modal [data-pr]').forEach(b=>b.onclick=()=>{grab();const bad=ujValidate(ex);if(bad.length){showToast('Perbaiki dulu '+bad.length+' masalah pada soal sebelum mencetak.','warn');return}const k=b.dataset.pr;ujPrint(k==='soal'?ujPrintSoalHtml(ex):k==='key'?ujPrintKeyHtml(ex):ujPrintSheetHtml(ex))});
  $('e-save').onclick=()=>{
    grab();$('e-bad').dataset.shown='1';const bad=showBad();
    if(bad.length){showToast('Masih ada '+bad.length+' masalah pada soal.','warn');const first=bad.find(b=>b.n);if(first&&qEl(first.n-1))qEl(first.n-1).scrollIntoView({block:'center'});return}
    const all=ujExams(),i=all.findIndex(x=>x.id===ex.id),rec={id:ex.id,title:ex.title,mapel:ex.mapel,jenjang:ex.jenjang,classId:ex.classId,kkm:ex.kkm,createdAt:ex.createdAt||Date.now(),sources:ex.sources||[],questions:ex.questions.map(q=>({id:q.id||ujId(),type:q.type,q:q.q,opts:q.type==='pg'?q.opts:[],key:q.key,pts:q.pts,pb:q.pb||''}))};
    if(i>=0)all[i]=rec;else all.push(rec);
    if(!ujSave(UJK.ex,all))return;ujLocked=false;ujCloseHook=null;tfClose();ujRender();showToast('Ujian tersimpan.','success');
  };
  drawAll();srcBlock();
}

/* ---------- Koreksi foto ---------- */
function ujOpenGrade(examId){
  const exam0=ujExamOf(examId);if(!exam0)return;
  if(ujValidate(exam0).length){showToast('Soal belum lengkap (kunci/teks kosong). Perbaiki lewat Edit soal.','warn',6000);ujOpenEditor(exam0,false);return}
  if(!ujNeedAI())return;
  const cls=ujClasses();
  if(!cls.length||!cls.some(c=>c.students.length)){showToast('Isi kelas dan daftar siswa dulu agar nilai bisa dicocokkan.','info',6000);ujOpenClasses();return}
  let classId=exam0.classId&&ujClassOf(exam0.classId)?exam0.classId:cls[0].id,items=[],running=false,ac=null,seq=0;
  const exam=exam0,max=ujMax(exam);
  const students=()=>(ujClassOf(classId)||{students:[]}).students;
  const f=ujModal(ujIc('fa-camera','text-blue-400')+' Koreksi Foto: '+esc(exam.title||'Ujian'),`
  <div class="grid grid-cols-1 sm:grid-cols-2 gap-3"><div><label class="${LB}" for="k-c">Kelas</label><select id="k-c" name="c" class="${TI}">${cls.map(c=>`<option value="${c.id}" ${c.id===classId?'selected':''}>${esc(c.name)} (${c.students.length})</option>`).join('')}</select></div>
  <div class="text-[11px] text-slate-400 self-end leading-relaxed">${esc(ujCountText(exam))} · skor maks ${ujFmt(max)}</div></div>
  <div class="uj-tips"><b>Tips foto agar akurat:</b> satu foto per siswa, kertas penuh terlihat, cahaya merata tanpa bayangan, kamera tegak lurus, tulisan jelas. Gunakan lembar jawab dari menu <b>Cetak</b> bila bisa.</div>
  <div class="flex gap-2 flex-wrap"><label class="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold cursor-pointer shadow-md">${ujIc('fa-camera')} Ambil foto<input type="file" id="k-cam" accept="image/*" capture="environment" hidden></label><label class="px-4 py-2 rounded-xl glass-card text-slate-200 text-xs font-semibold cursor-pointer">${ujIc('fa-images')} Pilih dari galeri<input type="file" id="k-gal" accept="image/*" multiple hidden></label></div>
  <div id="k-list" class="space-y-3"></div>
  <div id="k-bar" class="hidden flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-700/60"><span id="k-sum" class="text-[11px] text-slate-400"></span><div class="flex gap-2"><button type="button" id="k-stop" class="hidden px-3 py-2 rounded-xl glass-card text-xs font-semibold text-slate-200">Hentikan</button><button type="button" id="k-run" class="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold shadow-md"></button><button type="button" id="k-saveall" class="px-4 py-2 rounded-xl glass-card text-xs font-semibold text-slate-200">Simpan semua yang sudah cocok</button></div></div>`,null,'',true);
  ujCloseHook=()=>{if(ac)ac.abort();items.forEach(i=>{i.img=null})};
  const lockSync=()=>{ujLocked=items.some(i=>i.status==='ok'&&!i.saved)};
  const itOf=id=>items.find(i=>i.id===id);
  const total=it=>it.res.items.reduce((t,x)=>t+(+x.pts||0),0);
  const prevRes=(it)=>it.sid?ujResults().find(r=>r.examId===exam.id&&r.studentId===it.sid):null;
  function card(it){
    let st='',right='',body='',foot='';
    if(it.status==='wait')st='<small class="text-slate-400">Menunggu dikoreksi</small>';
    else if(it.status==='proc')st='<small class="text-blue-400"><i class="fa-solid fa-circle-notch fa-spin"></i> AI sedang membaca...</small>';
    else if(it.status==='err')st=`<small class="text-rose-400">${esc(it.err)}</small>`;
    else if(it.saved)st='<small class="text-emerald-500 font-semibold"><i class="fa-solid fa-circle-check"></i> Tersimpan</small>';
    else{
      const t=total(it),n=ujNilai(t,max),fl=it.res.items.filter(x=>x.flag).length,pv=prevRes(it),dup=it.sid&&items.some(o=>o!==it&&!o.saved&&o.status==='ok'&&o.sid===it.sid);
      st=`<small class="text-slate-300">Terbaca: <b>${esc(it.res.nama||'(tanpa nama)')}</b>${it.res.nis?' · '+esc(it.res.nis):''}</small>`;
      right=`<div class="uj-sc"><b>${ujFmt(n)}</b><small>${ujFmt(t)}/${ujFmt(max)}</small></div>`;
      if(!it.res.readable)body+=`<div class="warnbox">${ujIc('fa-triangle-exclamation')} AI menilai foto ini kurang terbaca${it.res.note?': '+esc(it.res.note):''}. Foto ulang bila hasilnya meragukan.</div>`;
      body+=`<div class="flex flex-wrap items-center gap-2"><label class="text-[11px] text-slate-400" for="s${it.id}">Siswa</label><select id="s${it.id}" data-sel class="${TI} !w-auto !p-2 flex-1 min-w-[10rem]"><option value="">— pilih siswa —</option>${students().map(s=>{const done=ujResults().some(r=>r.examId===exam.id&&r.studentId===s.id);return `<option value="${s.id}" ${s.id===it.sid?'selected':''}>${esc(s.name)}${s.nis?' ('+esc(s.nis)+')':''}${done?' ✓':''}</option>`}).join('')}</select></div>`;
      if(it.match&&it.match.ambiguous)body+=`<p class="text-[11px] text-amber-500 font-semibold">${ujIc('fa-circle-question')} Nama mirip beberapa siswa. Pastikan pilihan benar.</p>`;
      if(!it.sid)body+=`<p class="text-[11px] text-rose-400 font-semibold">Pilih siswa dulu sebelum menyimpan.</p>`;
      if(pv)body+=`<p class="text-[11px] text-amber-500">${ujIc('fa-triangle-exclamation')} Siswa ini sudah punya nilai ${ujFmt(pv.n)}; akan ditimpa.</p>`;
      if(dup)body+=`<p class="text-[11px] text-rose-400 font-semibold">${ujIc('fa-triangle-exclamation')} Ada lembar lain untuk siswa yang sama.</p>`;
      body+=`<details class="uj-pbd" ${it.open||fl?'open':''} data-det><summary>Rincian per soal${fl?` · <span class="text-amber-500">${fl} perlu dicek</span>`:''}</summary><div class="uj-tw"><table class="uj-tb"><thead><tr><th>No</th><th>Terbaca</th><th>Skor</th><th></th></tr></thead><tbody>${it.res.items.map((x,k)=>`<tr class="${x.flag?'uj-fl':''}"><td>${x.n}</td><td class="uj-ans">${x.type==='pg'?`<b>${esc(x.ans||'–')}</b>`:esc(x.ans||'–')}${x.note?`<small>${esc(x.note)}</small>`:''}</td><td><input type="number" data-k="${k}" min="0" max="${x.max}" step="0.5" value="${x.pts}" class="${TI} !w-16 !p-1.5 text-center" aria-label="Skor soal ${x.n}"><small class="text-slate-400">/${ujFmt(x.max)}</small></td><td>${x.flag?`<i class="fa-solid fa-flag text-amber-500" title="Perlu dicek"></i>`:''}</td></tr>`).join('')}</tbody></table></div></details>`;
      foot=`<div class="flex justify-end gap-2"><button type="button" data-drop class="px-3 py-1.5 rounded-xl glass-card text-xs font-semibold text-slate-300">Buang</button><button type="button" data-save class="px-4 py-1.5 rounded-xl bg-blue-600 text-white text-xs font-semibold shadow-md" ${it.sid?'':'disabled'}>Simpan nilai</button></div>`;
    }
    if(it.status==='err')foot+=`<div class="flex gap-2"><button type="button" data-retry class="px-3 py-1.5 rounded-xl glass-card text-xs font-semibold text-slate-200">Coba lagi</button><button type="button" data-drop class="px-2 py-1 text-[11px] text-slate-400 underline">Buang</button></div>`;
    else if(it.status==='wait')foot+=`<div><button type="button" data-drop class="px-2 py-1 text-[11px] text-slate-400 underline">Buang</button></div>`;
    return `<div class="uj-sh" data-id="${it.id}"><div class="uj-sh-top"><img class="uj-thumb" src="${it.preview}" alt="Foto lembar jawab ${esc(it.name)}" data-zoom><div class="min-w-0 flex-1"><b class="text-slate-100 truncate block">${esc(it.name)}</b>${st}</div>${right}</div>${body}${foot}</div>`;
  }
  const L=$('k-list');
  const draw=it=>{const el=L.querySelector(`[data-id="${it.id}"]`),t=document.createElement('div');t.innerHTML=card(it);if(el)el.replaceWith(t.firstElementChild);else L.appendChild(t.firstElementChild);bar();lockSync()};
  function bar(){
    const n=items.length;$('k-bar').classList.toggle('hidden',!n);
    const waiting=items.filter(i=>i.status==='wait'||i.status==='err').length,ok=items.filter(i=>i.status==='ok'&&!i.saved).length,done=items.filter(i=>i.saved).length;
    $('k-sum').textContent=`${n} foto · ${done} tersimpan · ${ok} siap disimpan`+(waiting?` · ${waiting} menunggu`:'');
    $('k-run').textContent=waiting?`Koreksi ${waiting} foto`:'Tidak ada yang menunggu';$('k-run').disabled=running||!waiting;
    $('k-stop').classList.toggle('hidden',!running);
    $('k-saveall').disabled=!items.some(i=>i.status==='ok'&&!i.saved&&i.sid);
  }
  async function addFiles(fl){
    for(const file of fl){
      const it={id:'k'+(++seq),name:file.name||'Foto '+seq,status:'wait',img:null,preview:'',res:null,sid:'',match:null,err:'',saved:false};
      try{const im=await ujResizeImage(file,2000,900);it.img=im;it.preview=im.preview}catch(e){showToast((file.name||'Foto')+': '+(e.message||'tidak bisa dibuka'),'error',5000);continue}
      items.push(it);draw(it);
    }
  }
  $('k-cam').onchange=async e=>{const a=[...e.target.files];e.target.value='';await addFiles(a)};
  $('k-gal').onchange=async e=>{const a=[...e.target.files];e.target.value='';await addFiles(a)};
  f.c.onchange=()=>{classId=f.c.value;items.forEach(it=>{if(it.status==='ok'&&!it.saved){it.match=ujMatchStudent(it.res.nama,it.res.nis,students());it.sid=it.match?it.match.id:''}draw(it)})};
  async function run(){
    if(running)return;running=true;ac=new AbortController();bar();let first=true;
    for(const it of items){
      if(ac.signal.aborted)break;if(!items.includes(it)||(it.status!=='wait'&&it.status!=='err'))continue;
      if(!it.img){it.status='err';it.err='Foto sudah dilepas dari memori. Pilih ulang fotonya.';draw(it);continue}
      if(!first)try{await ujSleep(1200,ac.signal)}catch(e){break}first=false;
      it.status='proc';it.err='';draw(it);
      try{
        it.res=await ujGradeSheet(exam,it.img,ac.signal);
        it.match=ujMatchStudent(it.res.nama,it.res.nis,students());it.sid=it.match?it.match.id:'';it.status='ok';it.img=null;
      }catch(e){it.status=e.code==='abort'?'wait':'err';it.err=e.message||'Gagal membaca foto.';if(['nokey','key','noai','quota','limit','origin'].includes(e.code)){draw(it);showToast(e.message,'error',9000);break}}
      draw(it);
    }
    running=false;ac=null;bar();
  }
  $('k-run').onclick=run;$('k-stop').onclick=()=>{if(ac)ac.abort()};
  function saveItem(it){
    if(!it.sid||it.status!=='ok'||it.saved)return false;
    const p=it.res.items.map(x=>+x.pts||0),t=p.reduce((a,b)=>a+b,0),rec={examId:exam.id,studentId:it.sid,p,t,m:max,n:ujNilai(t,max),src:'foto',at:Date.now()};
    const rs=ujResults().filter(r=>!(r.examId===exam.id&&r.studentId===it.sid));rs.push(rec);
    if(!ujSave(UJK.rs,rs))return false;
    if(exam.classId!==classId){const ex=ujExams().map(x=>x.id===exam.id?{...x,classId}:x);ujSave(UJK.ex,ex);exam.classId=classId}
    it.saved=true;return true;
  }
  $('k-saveall').onclick=()=>{let n=0;const seen=new Set();items.forEach(it=>{if(it.status==='ok'&&!it.saved&&it.sid&&!seen.has(it.sid)){seen.add(it.sid);if(saveItem(it))n++}});items.forEach(draw);ujRender();showToast(n?n+' nilai tersimpan.':'Tidak ada yang bisa disimpan (pilih siswa dulu).',n?'success':'warn')};
  L.addEventListener('click',e=>{
    const c=e.target.closest('[data-id]');if(!c)return;const it=itOf(c.dataset.id);if(!it)return;
    if(e.target.closest('[data-zoom]')){ujZoom(it.preview);return}
    if(e.target.closest('[data-drop]')){items=items.filter(x=>x!==it);c.remove();bar();lockSync();return}
    if(e.target.closest('[data-retry]')){it.status='wait';it.err='';draw(it);run();return}
    if(e.target.closest('[data-save]')){if(saveItem(it)){draw(it);ujRender();items.forEach(o=>{if(o!==it&&!o.saved&&o.status==='ok')draw(o)});showToast('Nilai tersimpan.','success')}}
  });
  L.addEventListener('change',e=>{
    const c=e.target.closest('[data-id]');if(!c)return;const it=itOf(c.dataset.id);if(!it)return;
    if(e.target.matches('[data-sel]')){it.sid=e.target.value;it.match=null;it.open=!!(c.querySelector('[data-det]')||{}).open;draw(it);items.forEach(o=>{if(o!==it&&o.status==='ok'&&!o.saved)draw(o)})}
    else if(e.target.dataset.k!=null){const x=it.res.items[+e.target.dataset.k];x.pts=ujClamp(ujRound(+e.target.value||0),0,x.max);x.flag=false;it.open=true;draw(it)}
  });
  L.addEventListener('toggle',e=>{const c=e.target.closest&&e.target.closest('[data-id]');if(c&&e.target.matches('[data-det]')){const it=itOf(c.dataset.id);if(it)it.open=e.target.open}},true);
}
function ujZoom(src){
  const w=document.createElement('div');w.className='uj-zoom';w.innerHTML=`<img src="${src}" alt="Foto lembar jawab diperbesar"><button type="button" aria-label="Tutup">${ujIc('fa-xmark')}</button>`;
  const close=()=>{w.remove();document.removeEventListener('keydown',kd,true)};
  const kd=e=>{if(e.key==='Escape'){e.stopImmediatePropagation();close()}};
  w.onclick=close;document.addEventListener('keydown',kd,true);document.body.appendChild(w);
}

/* ---------- Nilai ---------- */
let ujSort='absen';
function ujOpenScores(examId){
  const exam=ujExamOf(examId);if(!exam)return;
  const cls=ujClasses();
  if(!exam.classId||!ujClassOf(exam.classId)){
    if(!cls.length){showToast('Buat kelas dan isi siswa dulu.','info');ujOpenClasses();return}
    const f=ujModal(ujIc('fa-chart-simple','text-blue-400')+' Pilih kelas',`<p class="text-slate-400">Ujian ini belum dikaitkan dengan kelas.</p><div><label class="${LB}" for="sc-c">Kelas</label><select id="sc-c" name="c" class="${TI}">${cls.map(c=>`<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></div>`,f=>{
      ujSave(UJK.ex,ujExams().map(x=>x.id===examId?{...x,classId:f.c.value}:x));ujRender();setTimeout(()=>ujOpenScores(examId),0);return false},'Lanjut');return;
  }
  const c=ujClassOf(exam.classId),rs=ujResults().filter(r=>r.examId===examId),R=ujResMap(rs),st=ujStats(exam,rs),max=ujMax(exam);
  let rows=c.students.map((s,i)=>({s,i,r:R[ujResKey(examId,s.id)]}));
  if(ujSort==='tinggi')rows.sort((a,b)=>(b.r?b.r.n:-1)-(a.r?a.r.n:-1));else if(ujSort==='rendah')rows.sort((a,b)=>(a.r?a.r.n:999)-(b.r?b.r.n:999));
  const kkm=+exam.kkm||0;
  const f=ujModal(ujIc('fa-chart-simple','text-blue-400')+' Nilai: '+esc(exam.title||'Ujian'),`
  <div class="flex flex-wrap items-center justify-between gap-2"><p class="text-slate-400">Kelas <b class="text-slate-100">${esc(c.name)}</b> · skor maks ${ujFmt(max)} · nilai = skor ÷ skor maks × 100</p>
  <div class="flex items-center gap-2"><label class="text-[11px] text-slate-400" for="sc-k">KKM</label><input id="sc-k" type="number" min="0" max="100" value="${kkm}" class="${TI} !w-16 !p-1.5 text-center"></div></div>
  ${st?`<div class="uj-stats"><div><b>${ujFmt(st.mean)}</b><small>rata-rata</small></div><div><b>${ujFmt(st.max)}</b><small>tertinggi</small></div><div><b>${ujFmt(st.min)}</b><small>terendah</small></div><div><b>${st.tuntas}/${st.count}</b><small>tuntas (${ujFmt(st.pct)}%)</small></div></div>`:'<p class="ac-empty">Belum ada nilai. Koreksi lembar jawab dari foto, atau isi manual.</p>'}
  <div class="flex flex-wrap items-center justify-between gap-2"><div class="flex items-center gap-2"><label class="text-[11px] text-slate-400" for="sc-o">Urutkan</label><select id="sc-o" class="${TI} !w-auto !p-1.5"><option value="absen" ${ujSort==='absen'?'selected':''}>Urutan absen</option><option value="tinggi" ${ujSort==='tinggi'?'selected':''}>Nilai tertinggi</option><option value="rendah" ${ujSort==='rendah'?'selected':''}>Nilai terendah</option></select></div>
  <div class="flex gap-2 flex-wrap"><button type="button" id="sc-x1" class="px-3 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold shadow-md">${ujIc('fa-file-excel')} Excel ujian ini</button><button type="button" id="sc-x2" class="px-3 py-2 rounded-xl glass-card text-xs font-semibold text-slate-200">Excel semua ujian kelas</button></div></div>
  <div class="uj-tw"><table class="uj-tb uj-sctb"><thead><tr><th>No</th><th>Nama</th><th>Skor</th><th>Nilai</th><th>Status</th><th></th></tr></thead><tbody>${rows.map(({s,i,r})=>`<tr><td>${i+1}</td><td class="text-left"><b>${esc(s.name)}</b>${s.nis?`<small class="block text-slate-400">${esc(s.nis)}</small>`:''}</td><td>${r?ujFmt(r.t)+'/'+ujFmt(r.m):'–'}</td><td>${r?`<b class="${r.n>=kkm?'text-emerald-500':'text-rose-400'}">${ujFmt(r.n)}</b>`:'–'}</td><td>${r?(r.n>=kkm?'<span class="uj-ok">Tuntas</span>':'<span class="uj-no">Belum</span>'):'<span class="text-slate-400 text-[11px]">belum dikoreksi</span>'}</td><td class="whitespace-nowrap"><button type="button" data-ed="${s.id}" class="uj-ib" aria-label="${r?'Ubah':'Isi'} nilai ${esc(s.name)}"><i class="fa-solid fa-${r?'pen':'plus'}"></i></button>${r?`<button type="button" data-rm="${s.id}" class="uj-ib text-rose-400" aria-label="Hapus nilai ${esc(s.name)}"><i class="fa-solid fa-trash"></i></button>`:''}</td></tr>`).join('')}</tbody></table></div>
  ${st?`<details class="uj-pbd"><summary>Analisis per soal (% skor yang tercapai)</summary><div class="uj-an">${exam.questions.map((q,k)=>`<div class="uj-ar"><span class="w-8 text-[11px] text-slate-400">${k+1}</span><div class="uj-bar"><i style="width:${st.perQ[k]}%;background:${st.perQ[k]<40?'#e5566b':st.perQ[k]<70?'#f59e0b':'#10b981'}"></i></div><b>${ujFmt(st.perQ[k])}%</b></div>`).join('')}<p class="text-[11px] text-slate-400">Soal dengan persentase rendah (&lt;40%) layak dibahas ulang atau diperiksa kuncinya.</p></div></details>`:''}`,null,'',true);
  $('sc-o').onchange=e=>{ujSort=e.target.value;ujOpenScores(examId)};
  $('sc-k').onchange=e=>{const v=ujClamp(+e.target.value||0,0,100);ujSave(UJK.ex,ujExams().map(x=>x.id===examId?{...x,kkm:v}:x));ujOpenScores(examId)};
  $('sc-x1').onclick=()=>ujDownloadXlsx(c,[exam],c.name+'-'+(exam.title||'ujian'));
  $('sc-x2').onclick=()=>ujDownloadXlsx(c,ujExams().filter(x=>x.classId===c.id),c.name);
  document.querySelector('#tf-modal tbody').onclick=e=>{
    const ed=e.target.closest('[data-ed]'),rm=e.target.closest('[data-rm]');
    if(ed)ujOpenResultEdit(examId,ed.dataset.ed);
    if(rm){const sid=rm.dataset.rm,old=R[ujResKey(examId,sid)];ujSave(UJK.rs,ujResults().filter(r=>!(r.examId===examId&&r.studentId===sid)));ujRender();ujOpenScores(examId);
      showToast('Nilai dihapus.','info',7000,{label:'Batalkan',fn:()=>{ujSave(UJK.rs,ujResults().concat([old]));ujRender();showToast('Nilai dikembalikan.','success')}})}
  };
}
function ujOpenResultEdit(examId,sid){
  const exam=ujExamOf(examId),c=exam&&ujClassOf(exam.classId),s=c&&c.students.find(x=>x.id===sid);if(!s)return;
  const old=ujResults().find(r=>r.examId===examId&&r.studentId===sid),max=ujMax(exam),p=exam.questions.map((_,i)=>old?(+old.p[i]||0):0);
  const f=ujModal(ujIc('fa-pen','text-blue-400')+' Nilai: '+esc(s.name),`<p class="text-slate-400">${esc(exam.title||'Ujian')} · ${old?'ubah skor tiap soal':'isi skor tiap soal secara manual'}.</p>
  <div class="uj-tw"><table class="uj-tb"><thead><tr><th>No</th><th>Jenis</th><th>Skor</th></tr></thead><tbody>${exam.questions.map((q,i)=>`<tr><td>${i+1}</td><td class="text-left text-slate-400">${UJ_TYPES[q.type]}${q.type==='pg'?' · kunci '+esc(q.key):''}</td><td><input type="number" data-i="${i}" min="0" max="${q.pts}" step="0.5" value="${p[i]}" class="${TI} !w-16 !p-1.5 text-center" aria-label="Skor soal ${i+1}"><small class="text-slate-400">/${ujFmt(q.pts)}</small></td></tr>`).join('')}</tbody></table></div>
  <p class="text-sm text-slate-200">Total: <b id="re-t"></b> · Nilai: <b id="re-n"></b></p>`,()=>{
    const rec={examId,studentId:sid,p,t:p.reduce((a,b)=>a+b,0),m:max,n:0,src:old?old.src||'foto':'manual',at:Date.now()};rec.n=ujNilai(rec.t,max);
    ujSave(UJK.rs,ujResults().filter(r=>!(r.examId===examId&&r.studentId===sid)).concat([rec]));ujRender();setTimeout(()=>ujOpenScores(examId),0);return false;
  },'Simpan',true);
  const upd=()=>{const t=p.reduce((a,b)=>a+b,0);$('re-t').textContent=ujFmt(t)+'/'+ujFmt(max);$('re-n').textContent=ujFmt(ujNilai(t,max))};
  f.addEventListener('input',e=>{const i=e.target.dataset.i;if(i==null)return;p[+i]=ujClamp(ujRound(+e.target.value||0),0,exam.questions[+i].pts);upd()});upd();
}
