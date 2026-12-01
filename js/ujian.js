/* Ujian & Penilaian (1/2): penyimpanan, tab Ujian, pengaturan AI, kelas & siswa, cetak, ekspor.
   Alur buat soal, editor, koreksi foto, dan nilai ada di js/ujian-flow.js. */
const UJK={ex:'tf_ujian',cl:'tf_kelas',rs:'tf_nilai'};
const ujLoad=k=>{try{const v=JSON.parse(localStorage.getItem(k));return Array.isArray(v)?v:[]}catch(e){return[]}};
const ujExams=()=>ujLoad(UJK.ex),ujClasses=()=>ujLoad(UJK.cl),ujResults=()=>ujLoad(UJK.rs);
function ujSave(k,v){
  try{localStorage.setItem(k,JSON.stringify(v))}catch(e){showToast('Penyimpanan penuh atau diblokir browser. Ekspor cadangan dari Pengaturan.','warn',6000);return false}
  saveStateToStorage();
  try{const n=Object.values(UJK).reduce((t,x)=>t+(localStorage.getItem(x)||'').length,0);if(n>600000)showToast('Data ujian mendekati batas sinkronisasi cloud (1 MB). Ekspor nilai ke Excel lalu hapus ujian lama.','warn',9000)}catch(e){}
  return true;
}
const ujClassOf=id=>ujClasses().find(c=>c.id===id)||null;
const ujExamOf=id=>ujExams().find(e=>e.id===id)||null;

/* ---------- Penjaga dialog: tutup tidak sengaja (Esc / klik luar) meminta konfirmasi bila ada pekerjaan belum disimpan ---------- */
let ujLocked=false,ujCloseHook=null;
const ujTfClose=tfClose;
tfClose=function(){
  if(ujLocked){tfConfirm({title:'Tutup tanpa menyimpan?',message:'Perubahan yang belum disimpan akan hilang.',yes:'Tutup',icon:'fa-triangle-exclamation',onYes:()=>{ujLocked=false;tfClose()}});return}
  if(ujCloseHook){const h=ujCloseHook;ujCloseHook=null;try{h()}catch(e){}}
  ujTfClose();
};
/* Membuka dialog TeacherFlow; lock=true mengaktifkan penjaga di atas */
function ujModal(title,body,onSave,label,wide,lock){
  ujLocked=false;
  const f=tfModal(title,body,onSave,label,wide);
  ujLocked=!!lock;return f;
}
const ujIc=(c,x)=>`<i class="fa-solid ${c} ${x||''}"></i>`;
const ujBtn=(act,label,ic,extra,cls)=>`<button type="button" data-act="${act}" ${extra||''} class="${cls||'px-3 py-2 rounded-xl glass-card text-xs font-semibold text-slate-200'}">${ic?ujIc(ic)+' ':''}${label}</button>`;
const ujPrimary='px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-md';
const ujTA='glass-input rounded-xl p-2.5 w-full';

/* ---------- Tab Ujian ---------- */
function ujRender(){
  const box=$('tab-exam-content');if(!box)return;
  const exams=ujExams(),cls=ujClasses(),rs=ujResults(),aiOn=!!ujKey();
  const cname=id=>{const c=cls.find(x=>x.id===id);return c?c.name:''};
  let h=`<section class="glass-panel p-4 rounded-2xl space-y-3">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div><h3 class="text-sm font-bold text-slate-100 flex items-center gap-2">${ujIc('fa-file-pen','text-purple-400')} Ujian &amp; Penilaian</h3>
      <p class="text-[11px] text-slate-400">Buat soal dengan AI, koreksi dari foto lembar jawab, lalu unduh nilai seluruh siswa ke Excel.</p></div>
      <div class="flex gap-2 flex-wrap">${ujBtn('cls','Kelas &amp; siswa','fa-users')}${ujBtn('ai',aiOn?'AI aktif':'Atur AI',aiOn?'fa-circle-check':'fa-key')}${ujBtn('gen','Buat soal','fa-wand-magic-sparkles','',ujPrimary)}</div>
    </div>
    ${cls.length?`<p class="text-[11px] text-slate-400">${cls.map(c=>esc(c.name)+' ('+c.students.length+' siswa)').join(' · ')}</p>`:''}
  </section>`;
  if(!exams.length){
    h+=`<section class="glass-panel p-5 rounded-2xl space-y-3"><div class="uj-steps">
      <div class="uj-step"><b class="n">1</b><span><b>Atur AI (sekali saja).</b> Tempel kunci API Gemini gratis dari Google AI Studio.</span></div>
      <div class="uj-step"><b class="n">2</b><span><b>Isi kelas &amp; siswa.</b> Tempel daftar nama atau impor dari Excel.</span></div>
      <div class="uj-step"><b class="n">3</b><span><b>Buat soal</b> dari topik, dokumen (PDF/Word/PowerPoint/Excel), atau halaman web, lalu cetak naskah dan lembar jawab.</span></div>
      <div class="uj-step"><b class="n">4</b><span><b>Foto lembar jawab</b> siswa, periksa hasil bacaan AI, simpan nilai, dan <b>unduh Excel</b>.</span></div></div>
      <div class="flex gap-2 flex-wrap justify-center">${ujBtn('ai','Atur AI','fa-key')}${ujBtn('cls','Kelas &amp; siswa','fa-users')}${ujBtn('gen','Buat soal pertama','fa-wand-magic-sparkles','',ujPrimary)}</div></section>`;
  }else{
    h+='<div class="space-y-3">'+exams.slice().sort((a,b)=>(b.createdAt||0)-(a.createdAt||0)).map(e=>{
      const mine=rs.filter(r=>r.examId===e.id),c=cls.find(x=>x.id===e.classId),total=c?c.students.length:0,st=ujStats(e,mine);
      return `<div class="uj-ex"><div class="uj-ex-top"><div class="min-w-0"><b class="uj-ex-t">${esc(e.title||'Ujian')}</b>
        <div class="uj-chips">${e.mapel?`<span class="uj-chip">${esc(e.mapel)}</span>`:''}${e.jenjang?`<span class="uj-chip">${esc(e.jenjang)}</span>`:''}<span class="uj-chip">${esc(ujCountText(e))}</span><span class="uj-chip">${c?esc(c.name):'Kelas belum dipilih'}</span></div></div>
        <div class="uj-ex-n"><b>${mine.length}${total?'/'+total:''}</b><small>terkoreksi</small>${st?`<small>rata-rata ${ujFmt(st.mean)}</small>`:''}</div></div>
        <div class="uj-ex-act">${ujBtn('grade','Koreksi foto','fa-camera','data-id="'+e.id+'"',ujPrimary)}${ujBtn('scores','Nilai','fa-chart-simple','data-id="'+e.id+'"')}${ujBtn('print','Cetak','fa-print','data-id="'+e.id+'"')}${ujBtn('edit','Edit soal','fa-pen','data-id="'+e.id+'"')}${ujBtn('del','Hapus','fa-trash','data-id="'+e.id+'"','px-3 py-2 rounded-xl text-xs font-semibold text-rose-400 glass-card')}</div></div>`;
    }).join('')+'</div>';
    h+=`<div class="flex justify-center">${ujBtn('export','Unduh Excel nilai seluruh siswa','fa-file-excel')}</div>`;
  }
  box.innerHTML=h;
}
(function(){
  const box=$('tab-exam-content');if(!box)return;
  box.addEventListener('click',e=>{
    const b=e.target.closest('[data-act]');if(!b)return;const id=b.dataset.id,act=b.dataset.act;
    if(act==='gen')ujOpenGen();else if(act==='cls')ujOpenClasses();else if(act==='ai')ujOpenAI();
    else if(act==='grade')ujOpenGrade(id);else if(act==='scores')ujOpenScores(id);else if(act==='print')ujOpenPrint(id);
    else if(act==='edit')ujOpenEditor(ujExamOf(id),false);else if(act==='del')ujDeleteExam(id);else if(act==='export')ujOpenExport();
  });
})();
function ujDeleteExam(id){
  const e=ujExamOf(id);if(!e)return;const n=ujResults().filter(r=>r.examId===id).length;
  tfConfirm({title:'Hapus ujian ini?',message:`"${e.title||'Ujian'}"${n?` beserta ${n} nilai siswa`:''} akan dihapus.`,yes:'Hapus',onYes:()=>{
    const exs=ujExams(),rs=ujResults(),idx=exs.findIndex(x=>x.id===id),gone=rs.filter(r=>r.examId===id);
    ujSave(UJK.ex,exs.filter(x=>x.id!==id));ujSave(UJK.rs,rs.filter(r=>r.examId!==id));ujRender();
    showToast('Ujian dihapus.','info',8000,{label:'Batalkan',fn:()=>{const a=ujExams();a.splice(Math.min(idx,a.length),0,e);ujSave(UJK.ex,a);ujSave(UJK.rs,ujResults().concat(gone));ujRender();showToast('Ujian dikembalikan.','success')}});
  }});
}

/* ---------- Pengaturan AI ---------- */
function ujNeedAI(){if(ujKey())return true;showToast('Isi kunci API Gemini dulu.','info');ujOpenAI();return false}
function ujOpenAI(){
  const f=ujModal(ujIc('fa-key','text-blue-400')+' Pengaturan AI',`
  <p class="text-slate-400 leading-relaxed">Fitur buat soal dan koreksi foto memakai <b class="text-slate-100">Google Gemini</b>. Anda memakai kunci API milik sendiri; paket gratis Google AI Studio sudah cukup untuk pemakaian kelas.</p>
  <ol class="uj-how"><li>Buka <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer" class="text-blue-400 font-semibold underline">aistudio.google.com/apikey</a> dan masuk dengan akun Google.</li><li>Tekan <b>Create API key</b>, salin kuncinya, tempel di bawah.</li></ol>
  <div><label class="${LB}" for="uj-k">Kunci API Gemini</label><div class="flex gap-2"><input type="password" id="uj-k" name="k" class="${TI}" autocomplete="off" spellcheck="false" value="${esc(ujKey())}" placeholder="AIza..."><button type="button" id="uj-eye" class="px-3 rounded-xl glass-card text-slate-200" aria-label="Tampilkan kunci"><i class="fa-regular fa-eye"></i></button></div>
  <p class="text-[11px] text-slate-400 mt-1">Disimpan hanya di perangkat ini, tidak ikut cadangan atau sinkronisasi. Di Google AI Studio, sebaiknya batasi kunci untuk alamat situs ini saja (HTTP referrer).</p></div>
  <div><label class="${LB}" for="uj-m">Model (opsional)</label><input name="m" id="uj-m" list="uj-models" class="${TI}" value="${esc(ujModelPref())}" placeholder="kosongkan = otomatis (${UJ_MODELS[0]})"><datalist id="uj-models">${UJ_MODELS.map(m=>`<option value="${m}">`).join('')}</datalist>
  <p class="text-[11px] text-slate-400 mt-1">Google dapat mengganti nama model. Jika muncul galat "model tidak ditemukan", isi nama model terbaru dari AI Studio.</p></div>
  <div class="glass-card rounded-xl p-3 space-y-2"><p class="font-semibold text-slate-200">${ujIc('fa-shield-halved','text-amber-400')} Privasi data siswa</p>
  <p class="text-[11px] text-slate-300 leading-relaxed">Teks dokumen dan foto lembar jawab dikirim ke Google. Pada paket <b>gratis</b>, Google dapat memakai isi tersebut untuk meningkatkan produknya; paket berbayar tidak. Pastikan sekolah mengizinkan, dan hindari memotret data yang tidak perlu (cukup nama atau NIS dan jawaban).</p>
  <label class="flex items-start gap-2 text-slate-200"><input type="checkbox" name="ack" class="mt-0.5" ${localStorage.getItem('tf_ai_ack')==='1'?'checked':''}> <span>Saya paham dan setuju data dikirim ke Google Gemini.</span></label></div>
  <div class="flex items-center gap-2 flex-wrap"><button type="button" id="uj-test" class="px-3 py-2 rounded-xl glass-card text-slate-200 font-semibold">${ujIc('fa-plug')} Uji koneksi</button><span id="uj-test-out" class="text-[11px] text-slate-400" aria-live="polite"></span></div>`,
  f=>{
    const k=f.k.value.trim();
    if(k&&!f.ack.checked){showToast('Centang persetujuan privasi terlebih dahulu.','warn');return false}
    try{k?localStorage.setItem('tf_ai_key',k):localStorage.removeItem('tf_ai_key');const m=f.m.value.trim();m?localStorage.setItem('tf_ai_model',m):localStorage.removeItem('tf_ai_model');f.ack.checked?localStorage.setItem('tf_ai_ack','1'):localStorage.removeItem('tf_ai_ack')}catch(e){}
    ujModelOk='';ujRender();showToast(k?'Pengaturan AI tersimpan.':'Kunci API dihapus dari perangkat ini.','success');
  },'Simpan');
  $('uj-eye').onclick=()=>{const i=$('uj-k');i.type=i.type==='password'?'text':'password'};
  $('uj-test').onclick=async()=>{
    const out=$('uj-test-out'),k=f.k.value.trim();if(!k){out.textContent='Isi kunci dulu.';return}
    try{localStorage.setItem('tf_ai_key',k);const m=f.m.value.trim();m?localStorage.setItem('tf_ai_model',m):localStorage.removeItem('tf_ai_model')}catch(e){}
    ujModelOk='';out.textContent='Menguji...';out.className='text-[11px] text-slate-400';
    try{const m=await ujTestKey();out.textContent='Tersambung (model '+m+').';out.className='text-[11px] text-emerald-500 font-semibold'}
    catch(e){out.textContent=e.message;out.className='text-[11px] text-rose-400 font-semibold'}
  };
}

/* ---------- Kelas & siswa ---------- */
function ujOpenClasses(){
  const cls=ujClasses();
  const f=ujModal(ujIc('fa-users','text-blue-400')+' Kelas &amp; Siswa',`
  <p class="text-slate-400 leading-relaxed">Daftar siswa dipakai untuk mencocokkan nama pada lembar jawab dan untuk rekap nilai Excel.</p>
  <div id="uj-cl" class="space-y-2">${cls.length?cls.map(c=>`<div class="ac-row"><div class="min-w-0"><b>${esc(c.name)}</b><small>${c.students.length} siswa</small></div><button type="button" data-open="${c.id}" class="px-3 py-1.5 rounded-xl glass-card text-xs font-semibold text-slate-200">Kelola</button><button type="button" data-del="${c.id}" class="ac-del" aria-label="Hapus ${esc(c.name)}"><i class="fa-solid fa-trash"></i></button></div>`).join(''):'<p class="ac-empty">Belum ada kelas.</p>'}</div>
  <div class="glass-card rounded-xl p-3 space-y-2"><label class="${LB}" for="uj-cn">Tambah kelas</label><div class="flex gap-2"><input id="uj-cn" name="n" maxlength="40" class="${TI}" placeholder="Contoh: 7A atau X IPA 2"><button type="button" id="uj-cadd" class="px-4 rounded-xl bg-blue-600 text-white font-semibold">Tambah</button></div></div>`,null);
  const add=()=>{const n=f.n.value.trim();if(!n)return;const a=ujClasses();if(a.some(c=>c.name.toLowerCase()===n.toLowerCase())){showToast('Nama kelas sudah ada.','warn');return}
    const c={id:ujId(),name:n,students:[]};a.push(c);ujSave(UJK.cl,a);ujRender();ujOpenRoster(c.id)};
  $('uj-cadd').onclick=add;f.n.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();add()}};
  $('uj-cl').onclick=e=>{
    const o=e.target.closest('[data-open]'),d=e.target.closest('[data-del]');
    if(o)ujOpenRoster(o.dataset.open);
    if(d){const c=ujClassOf(d.dataset.del);if(!c)return;tfConfirm({title:'Hapus kelas?',message:`Kelas ${c.name} beserta ${c.students.length} siswa dan nilainya akan dihapus.`,yes:'Hapus',onYes:()=>{
      const ids=new Set(c.students.map(s=>s.id));ujSave(UJK.cl,ujClasses().filter(x=>x.id!==c.id));ujSave(UJK.rs,ujResults().filter(r=>!ids.has(r.studentId)));
      ujSave(UJK.ex,ujExams().map(x=>x.classId===c.id?{...x,classId:''}:x));ujRender();ujOpenClasses()}})}
  };
}
function ujOpenRoster(id){
  const c0=ujClassOf(id);if(!c0)return;
  const draft={name:c0.name,students:c0.students.map(s=>({...s}))};
  const f=ujModal(ujIc('fa-user-group','text-blue-400')+' Siswa kelas',`
  <div><label class="${LB}" for="uj-rn">Nama kelas</label><input id="uj-rn" name="n" maxlength="40" class="${TI}" value="${esc(draft.name)}"></div>
  <div class="glass-card rounded-xl p-3 space-y-2"><p class="font-semibold text-slate-200">Tambah siswa</p>
    <textarea id="uj-paste" rows="4" class="${ujTA}" placeholder="Satu siswa per baris. Contoh:&#10;20240001, Ahmad Fauzi&#10;Siti Nurhaliza"></textarea>
    <div class="flex gap-2 flex-wrap"><button type="button" id="uj-padd" class="px-3 py-2 rounded-xl bg-blue-600 text-white font-semibold">Tambahkan</button><label class="px-3 py-2 rounded-xl glass-card text-slate-200 font-semibold cursor-pointer">${ujIc('fa-file-excel')} Impor Excel/CSV<input type="file" id="uj-rf" accept=".xlsx,.csv,.tsv,.txt" hidden></label></div>
    <p class="text-[11px] text-slate-400">Kolom Excel: nama dan (opsional) NIS, urutan bebas. Format .xls lama: simpan ulang sebagai .xlsx.</p></div>
  <div><p class="font-semibold text-slate-200 mb-2">Daftar siswa (<span id="uj-rc">0</span>)</p><div id="uj-rl" class="space-y-1.5"></div></div>
  <div class="flex justify-end gap-3 pt-3 border-t border-slate-700/60"><button type="button" id="uj-rx" class="px-4 py-2 rounded-xl text-slate-300 hover:bg-slate-700/60 font-medium">Batal</button><button type="button" id="uj-rs" class="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold shadow-md">Simpan</button></div>`,null,'',true,true);
  const draw=()=>{$('uj-rc').textContent=draft.students.length;
    $('uj-rl').innerHTML=draft.students.map((s,i)=>`<div class="flex items-center gap-2"><span class="w-6 text-right text-[11px] text-slate-400 tabular-nums">${i+1}</span><input data-i="${i}" data-k="name" value="${esc(s.name)}" class="${TI} !p-2" aria-label="Nama siswa ${i+1}"><input data-i="${i}" data-k="nis" value="${esc(s.nis||'')}" class="${TI} !p-2 !w-28 shrink-0" placeholder="NIS" aria-label="NIS siswa ${i+1}"><button type="button" data-rm="${i}" class="w-8 h-8 rounded-lg text-rose-400 shrink-0" aria-label="Hapus siswa ${i+1}"><i class="fa-solid fa-trash"></i></button></div>`).join('')||'<p class="ac-empty">Belum ada siswa.</p>'};
  const addList=l=>{const have=new Set(draft.students.map(s=>ujNormName(s.name)+'|'+(s.nis||'')));let n=0;l.forEach(s=>{const k=ujNormName(s.name)+'|'+(s.nis||'');if(!have.has(k)){have.add(k);draft.students.push(s);n++}});draw();showToast(n?n+' siswa ditambahkan.':'Tidak ada siswa baru yang terbaca.',n?'success':'warn')};
  $('uj-padd').onclick=()=>{addList(ujParseRoster($('uj-paste').value));$('uj-paste').value=''};
  $('uj-rf').onchange=async e=>{const fl=e.target.files[0];e.target.value='';if(!fl)return;
    try{const ext=ujExt(fl.name);let list;
      if(ext==='xlsx'){const sh=await tfXlsxSheets(new Uint8Array(await fl.arrayBuffer()));list=ujRosterFromRows((sh[0]||{rows:[]}).rows)}
      else if(UJ_OLD_EXT.includes(ext))throw ujErr('Format .'+ext+' lama tidak bisa dibaca. Simpan ulang sebagai .xlsx atau .csv.');
      else list=ujParseRoster(await fl.text());
      addList(list)}catch(x){showToast(x.message||'Berkas tidak bisa dibaca.','error',6000)}};
  $('uj-rl').oninput=e=>{const t=e.target,i=+t.dataset.i;if(t.dataset.k&&draft.students[i])draft.students[i][t.dataset.k]=t.value};
  $('uj-rl').onclick=e=>{const r=e.target.closest('[data-rm]');if(r){draft.students.splice(+r.dataset.rm,1);draw()}};
  $('uj-rx').onclick=()=>tfClose();
  $('uj-rs').onclick=()=>{
    const name=f.n.value.trim();if(!name){showToast('Nama kelas tidak boleh kosong.','warn');return}
    const sts=draft.students.map(s=>({id:s.id,name:String(s.name||'').trim(),nis:String(s.nis||'').trim()})).filter(s=>s.name);
    const all=ujClasses();if(all.some(c=>c.id!==id&&c.name.toLowerCase()===name.toLowerCase())){showToast('Nama kelas sudah dipakai.','warn');return}
    const keep=new Set(sts.map(s=>s.id)),gone=c0.students.filter(s=>!keep.has(s.id)).map(s=>s.id);
    const run=()=>{ujSave(UJK.cl,all.map(c=>c.id===id?{...c,name,students:sts}:c));if(gone.length)ujSave(UJK.rs,ujResults().filter(r=>!gone.includes(r.studentId)));
      ujLocked=false;tfClose();ujRender();showToast('Daftar siswa tersimpan.','success')};
    const nres=ujResults().filter(r=>gone.includes(r.studentId)).length;
    if(nres){ujLocked=false;tfConfirm({title:'Hapus siswa yang punya nilai?',message:`${nres} nilai milik siswa yang dihapus dari daftar juga akan terhapus.`,yes:'Lanjutkan',onYes:run})}else run();
  };
  draw();
}

/* ---------- Cetak ---------- */
function ujPrint(html,orient){
  let root=$('print-root');if(!root){root=document.createElement('div');root.id='print-root';document.body.appendChild(root)}
  root.innerHTML=html;
  let st=$('uj-page');if(!st){st=document.createElement('style');st.id='uj-page';document.head.appendChild(st)}
  st.textContent='@media print{@page{size:A4 '+(orient||'portrait')+';margin:14mm}}';
  document.documentElement.classList.add('tf-printing');
  const done=()=>{document.documentElement.classList.remove('tf-printing');root.innerHTML='';st.remove();window.removeEventListener('afterprint',done)};
  window.addEventListener('afterprint',done);
  setTimeout(()=>window.print(),80);
}
function ujOpenPrint(id,ex){
  ex=ex||ujExamOf(id);if(!ex)return;
  const bad=ujValidate(ex);
  ujModal(ujIc('fa-print','text-blue-400')+' Cetak',`${bad.length?`<div class="warnbox" role="alert">${ujIc('fa-triangle-exclamation')} Ada ${bad.length} masalah pada soal (mis. kunci kosong). Perbaiki lewat <b>Edit soal</b> sebelum dicetak.</div>`:''}
  <div class="ex-grid">
   <button type="button" data-p="soal" class="ex-opt"><i class="fa-solid fa-file-lines"></i><span><b>Naskah soal</b><small>Untuk dibagikan ke siswa. Pilih "Simpan sebagai PDF" pada dialog cetak bila perlu berkas.</small></span></button>
   <button type="button" data-p="sheet" class="ex-opt"><i class="fa-solid fa-table-list"></i><span><b>Lembar jawab</b><small>Kolom nama/NIS dan petak jawaban yang mudah dibaca AI saat dikoreksi dari foto.</small></span></button>
   <button type="button" data-p="key" class="ex-opt"><i class="fa-solid fa-key"></i><span><b>Kunci &amp; pembahasan</b><small>Untuk guru: kunci pilihan ganda, pedoman penskoran, dan pembahasan.</small></span></button></div>`,null);
  document.querySelectorAll('#tf-modal [data-p]').forEach(b=>b.onclick=()=>{const k=b.dataset.p;tfClose();setTimeout(()=>ujPrint(k==='soal'?ujPrintSoalHtml(ex):k==='key'?ujPrintKeyHtml(ex):ujPrintSheetHtml(ex)),200)});
}

/* ---------- Ekspor Excel ---------- */
const UJ_XLSX='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
function ujDownloadXlsx(cls,exams,tag){
  try{
    const bytes=tfBuildXlsx(ujExportSheets(cls,exams,ujResults()));
    tfDownload(bytes,'TeacherFlow-nilai-'+String(tag||cls.name).replace(/[^\w\-]+/g,'_').slice(0,40)+'-'+dstr()+'.xlsx',UJ_XLSX);
    showToast('Berkas Excel diunduh.','success');
  }catch(e){showToast('Gagal membuat berkas Excel.','error')}
}
function ujOpenExport(){
  const cls=ujClasses();if(!cls.length){showToast('Buat kelas dan isi siswa dulu.','info');return}
  const exams=ujExams();
  const f=ujModal(ujIc('fa-file-excel','text-emerald-500')+' Unduh Excel Nilai',`
  <div><label class="${LB}" for="uj-xc">Kelas</label><select id="uj-xc" name="c" class="${TI}">${cls.map(c=>`<option value="${c.id}">${esc(c.name)} (${c.students.length} siswa)</option>`).join('')}</select></div>
  <div><p class="${LB}">Ujian yang disertakan</p><div id="uj-xe" class="space-y-1.5"></div></div>
  <p class="text-[11px] text-slate-400">Berkas berisi lembar <b>Rekap Nilai</b> (seluruh siswa × ujian), <b>Statistik</b>, dan satu lembar <b>Detail</b> per ujian (skor tiap soal dan ketercapaian per butir).</p>
  <div class="flex justify-end"><button type="button" id="uj-xd" class="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold shadow-md">${ujIc('fa-download')} Unduh</button></div>`,null);
  const draw=()=>{const c=f.c.value,L=exams.filter(e=>e.classId===c);
    $('uj-xe').innerHTML=L.length?L.map(e=>`<label class="flex items-center gap-2 glass-card rounded-xl px-3 py-2 text-slate-200"><input type="checkbox" value="${e.id}" checked> <span class="min-w-0"><b>${esc(e.title||'Ujian')}</b><small class="block text-slate-400">${esc(ujCountText(e))}</small></span></label>`).join(''):'<p class="ac-empty">Belum ada ujian untuk kelas ini. Pilih kelas saat mengoreksi atau mengedit soal.</p>'};
  f.c.onchange=draw;draw();
  $('uj-xd').onclick=()=>{const c=ujClassOf(f.c.value),ids=[...document.querySelectorAll('#uj-xe input:checked')].map(i=>i.value);
    if(!c||!ids.length){showToast('Pilih minimal satu ujian.','warn');return}
    ujDownloadXlsx(c,exams.filter(e=>ids.includes(e.id)),c.name);tfClose()};
}
