/* Ujian & Penilaian: logika murni (tanpa DOM, tanpa jaringan) supaya mudah diuji dengan `node --test`.
   Bergantung pada esc/p2/dstr dari js/logic.js dan tfBuildXlsx dari js/xlsx.js.
   Data tersimpan di localStorage dengan kunci tf_ujian (soal), tf_kelas (kelas & siswa), tf_nilai (hasil);
   semuanya berawalan tf_ sehingga ikut cadangan JSON dan sinkronisasi Firebase. */
const UJ_LET='ABCDE';
const UJ_TYPES={pg:'Pilihan ganda',isian:'Isian singkat',uraian:'Uraian'};
const UJ_PTS={pg:1,isian:2,uraian:5};
const ujId=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,6);
const ujRound=(v,step=0.5)=>Math.round(v/step)*step;
const ujClamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
const ujFmt=n=>n==null||n===''||!isFinite(n)?'–':String(Math.round(n*10)/10).replace('.',',');
const ujMax=ex=>(ex.questions||[]).reduce((t,q)=>t+(+q.pts||0),0);
const ujNilai=(t,m)=>m>0?Math.round(t/m*1000)/10:0;

/* ---------- Membaca JSON dari jawaban AI (boleh berpagar ``` atau berisi teks tambahan) ---------- */
function ujParseJson(t){
  let s=String(t||'').trim().replace(/^```(?:json)?\s*/i,'').replace(/```\s*$/,'').trim();
  const tryP=x=>{try{return JSON.parse(x)}catch(e){return undefined}};
  let v=tryP(s);if(v!==undefined)return v;
  const a=s.search(/[\[{]/);if(a<0)throw new Error('Jawaban AI tidak berisi data yang bisa dibaca. Coba ulangi.');
  const open=s[a],close=open==='{'?'}':']';let depth=0,inStr=false,esc1=false,end=-1;
  for(let i=a;i<s.length;i++){const c=s[i];
    if(inStr){if(esc1)esc1=false;else if(c==='\\')esc1=true;else if(c==='"')inStr=false;continue}
    if(c==='"')inStr=true;else if(c===open)depth++;else if(c===close){depth--;if(!depth){end=i;break}}}
  if(end<0)throw new Error('Jawaban AI terpotong sebelum selesai. Kurangi jumlah soal lalu ulangi.');
  const chunk=s.slice(a,end+1);
  v=tryP(chunk);if(v!==undefined)return v;
  v=tryP(chunk.replace(/,\s*([}\]])/g,'$1'));if(v!==undefined)return v;
  throw new Error('Format jawaban AI tidak valid. Coba ulangi.');
}

/* ---------- Soal ---------- */
const ujStripNo=s=>String(s??'').trim().replace(/^\(?\s*\d{1,3}\s*[.)]\s+/,'');
const ujStripLet=s=>String(s??'').trim().replace(/^\(?[A-Ea-e]\s*[.)]\s+/,'').replace(/^\(?[A-Ea-e]\)\s*/,'');
function ujType(t,hasOpts){
  const s=String(t||'').toLowerCase();
  if(/^(pg|pilihan|pilgan|mcq|multiple)/.test(s))return'pg';
  if(/^(isian|short|singkat|fill)/.test(s))return'isian';
  if(/^(uraian|essay|esai|esay)/.test(s))return'uraian';
  return hasOpts?'pg':'uraian';
}
/* raw: array butir dari AI; maxOpts: jumlah opsi PG yang diminta (4/5) */
function ujNormQuestions(raw,maxOpts=4){
  const out=[];
  (Array.isArray(raw)?raw:[]).forEach(r=>{
    if(!r||typeof r!=='object')return;
    const opsRaw=Array.isArray(r.opsi)?r.opsi:Array.isArray(r.options)?r.options:null;
    const type=ujType(r.tipe||r.type,!!(opsRaw&&opsRaw.length));
    const q=ujStripNo(r.soal??r.pertanyaan??r.question);
    if(!q)return;
    const it={id:ujId(),type,q,opts:[],key:'',pts:UJ_PTS[type],pb:String(r.pembahasan||r.penjelasan||'').trim().slice(0,400)};
    if(type==='pg'){
      it.opts=(opsRaw||[]).map(ujStripLet).filter(x=>x!=='').slice(0,5);
      const want=Math.min(5,Math.max(2,maxOpts||4));
      while(it.opts.length<want)it.opts.push('');
      const k=String(r.kunci??r.key??r.jawaban??'').trim();
      let L=(/^\(?([A-Ea-e])\b/.exec(k)||[])[1];
      if(!L){const i=it.opts.findIndex(o=>o&&o.toLowerCase()===ujStripLet(k).toLowerCase());if(i>=0)L=UJ_LET[i]}
      it.key=L&&UJ_LET.indexOf(L.toUpperCase())<it.opts.length?L.toUpperCase():'';
    }else{
      it.key=String(r.kunci??r.key??r.jawaban??r.rubrik??'').trim();
      if(type==='uraian'){const m=+(r.skor_maks??r.skor??r.poin);if(m>0)it.pts=ujClamp(ujRound(m),1,100)}
    }
    out.push(it);
  });
  return out;
}
function ujValidate(ex){
  const bad=[];
  (ex.questions||[]).forEach((q,i)=>{
    const n=i+1;
    if(!String(q.q||'').trim())bad.push({n,msg:'teks soal kosong'});
    if(q.type==='pg'){
      if(q.opts.filter(o=>String(o).trim()).length<2)bad.push({n,msg:'pilihan jawaban kurang dari 2'});
      else if(q.opts.some(o=>!String(o).trim()))bad.push({n,msg:'ada pilihan jawaban kosong'});
      if(!q.key||UJ_LET.indexOf(q.key)<0||UJ_LET.indexOf(q.key)>=q.opts.length)bad.push({n,msg:'kunci jawaban belum dipilih'});
    }else if(!String(q.key||'').trim())bad.push({n,msg:q.type==='uraian'?'pedoman jawaban kosong':'kunci jawaban kosong'});
    if(!(+q.pts>0))bad.push({n,msg:'skor harus lebih dari 0'});
  });
  if(!(ex.questions||[]).length)bad.push({n:0,msg:'belum ada soal'});
  return bad;
}
function ujCounts(ex){const c={pg:0,isian:0,uraian:0};(ex.questions||[]).forEach(q=>{if(c[q.type]!=null)c[q.type]++});return c}
const ujCountText=ex=>{const c=ujCounts(ex);return[c.pg&&c.pg+' PG',c.isian&&c.isian+' isian',c.uraian&&c.uraian+' uraian'].filter(Boolean).join(' · ')||'0 soal'};

/* ---------- Prompt pembuat soal ---------- */
const UJ_LEVEL={mudah:'mudah (C1–C2: mengingat dan memahami)',sedang:'sedang (C2–C3: memahami dan menerapkan)',sulit:'sulit (C4–C6, HOTS: menganalisis, mengevaluasi, mencipta)',campuran:'campuran: sekitar 30% mudah, 50% sedang, 20% sulit'};
function ujGenPrompt(c){
  const n=(c.nPG||0)+(c.nIsian||0)+(c.nUraian||0),L=[];
  L.push('Anda adalah guru berpengalaman yang menyusun soal ujian untuk sekolah di Indonesia.');
  L.push(`Mata pelajaran: ${c.mapel||'(tidak disebutkan)'}. Jenjang/kelas: ${c.jenjang||'(tidak disebutkan)'}.`);
  if(c.topik)L.push('Topik/materi/capaian pembelajaran: '+c.topik);
  L.push(`Buat TEPAT ${n} soal: ${c.nPG||0} pilihan ganda (${c.opsi||4} opsi), ${c.nIsian||0} isian singkat, ${c.nUraian||0} uraian. Urutkan: pilihan ganda dulu, lalu isian, lalu uraian.`);
  L.push('Tingkat kesulitan: '+(UJ_LEVEL[c.level]||UJ_LEVEL.campuran)+'.');
  if(c.sourceMode==='doc')L.push('Susun soal HANYA dari materi pada dokumen yang dilampirkan. Jangan menambah fakta di luar dokumen. Jika dokumen tidak cukup untuk jumlah soal yang diminta, buat lebih sedikit soal daripada mengarang.');
  else if(c.sourceMode==='url')L.push('Baca halaman web berikut dan susun soal dari isinya: '+(c.urls||[]).join(' , ')+'. Jangan menambah fakta di luar isi halaman.');
  else if(c.sourceMode==='search')L.push('Cari referensi tepercaya di internet (utamakan sumber resmi, buku sekolah, dan situs pendidikan) untuk memastikan soal dan kunci akurat.');
  else L.push('Gunakan pengetahuan Anda yang akurat dan sesuai kurikulum yang berlaku di Indonesia.');
  if(c.extra)L.push('Catatan guru: '+c.extra);
  L.push('Aturan penulisan:');
  L.push('- Bahasa Indonesia baku, jelas, tidak ambigu. Setiap soal harus punya satu jawaban benar yang bisa dipertanggungjawabkan.');
  L.push('- Pilihan ganda: tulis teks opsi TANPA awalan huruf (jangan "A." atau "B)"). Pengecoh harus masuk akal. Jangan memakai "semua benar", "semua salah", atau "A dan B benar". Sebarkan huruf kunci secara acak dan merata.');
  L.push('- Isian singkat: jawaban berupa satu kata, angka, atau frasa pendek; tulis kunci yang jelas (sebut variasi yang diterima bila ada).');
  L.push('- Uraian: tulis pedoman penskoran ringkas berupa poin-poin jawaban yang diharapkan dan skor maksimum (3 sampai 10).');
  L.push('- Tulis rumus dan simbol dalam teks biasa/Unicode (², √, ×, ÷, ½, π). Jangan memakai LaTeX atau markdown.');
  L.push('- Beri pembahasan satu kalimat untuk tiap soal.');
  L.push('Keluaran: HANYA satu objek JSON valid tanpa teks lain, dengan bentuk:');
  L.push('{"judul":"judul ujian singkat","soal":[{"tipe":"pg","soal":"...","opsi":["...","...","...","..."],"kunci":"B","pembahasan":"..."},{"tipe":"isian","soal":"...","kunci":"...","pembahasan":"..."},{"tipe":"uraian","soal":"...","kunci":"poin jawaban yang diharapkan","skor_maks":5,"pembahasan":"..."}]}');
  return L.join('\n');
}

/* ---------- Prompt & pembacaan hasil koreksi foto ---------- */
function ujGradePrompt(ex){
  const L=[];
  L.push('Anda membantu guru mengoreksi lembar jawab siswa dari FOTO yang dilampirkan.');
  L.push(`Ujian: ${ex.title||'-'} (${ex.mapel||'-'}). Jumlah soal: ${ex.questions.length}.`);
  L.push('LANGKAH 1 (membaca): baca jawaban siswa APA ADANYA seperti yang tertulis. Jangan menebak dan jangan terpengaruh kunci jawaban. Baca juga nama dan NIS/nomor absen siswa bila tertulis.');
  L.push('LANGKAH 2 (menilai): bandingkan dengan kunci di bawah.');
  L.push('Aturan:');
  L.push('- Pilihan ganda: isi "jawaban" dengan SATU huruf yang dipilih siswa (A–E). Kosong = "". Dua huruf ditandai atau coretan yang membingungkan = "?". Jangan memberi skor untuk pilihan ganda (dihitung aplikasi).');
  L.push('- Isian singkat: beri skor penuh bila maknanya sama dengan kunci (abaikan salah ketik kecil), 0 bila salah.');
  L.push('- Uraian: beri skor sebagian per poin pedoman, kelipatan 0,5, tidak melebihi skor maksimum.');
  L.push('- "yakin": tinggi bila tulisan jelas, sedang bila agak ragu, rendah bila sulit dibaca atau ambigu. Jangan berpura-pura yakin.');
  L.push('- Jika foto bukan lembar jawab, terlalu buram, atau terpotong, isi "terbaca": false dan jelaskan di "catatan_umum".');
  L.push('Daftar soal dan kunci:');
  ex.questions.forEach((q,i)=>{
    const head=`${i+1}. [${q.type}] skor maks ${q.pts}`;
    if(q.type==='pg')L.push(`${head} kunci: ${q.key}`);
    else L.push(`${head} ${q.type==='uraian'?'pedoman':'kunci'}: ${String(q.key||'').replace(/\s+/g,' ').slice(0,500)}`);
  });
  L.push('Keluaran: HANYA satu objek JSON valid, tanpa teks lain:');
  L.push('{"nama":"","nis":"","terbaca":true,"catatan_umum":"","jawaban":[{"no":1,"jawaban":"B","skor":0,"yakin":"tinggi","catatan":""}]}');
  L.push(`Sertakan SEMUA ${ex.questions.length} nomor di "jawaban", berurutan.`);
  return L.join('\n');
}
/* Menghasilkan butir yang sudah dinormalkan. Skor pilihan ganda SELALU dihitung di sini dari kunci, bukan dari AI. */
function ujNormGrade(raw,ex){
  const o=raw&&typeof raw==='object'&&!Array.isArray(raw)?raw:{};
  const arr=Array.isArray(o.jawaban)?o.jawaban:(Array.isArray(raw)?raw:[]),by={};
  arr.forEach(x=>{if(x&&+x.no>0)by[+x.no]=x});
  const items=ex.questions.map((q,i)=>{
    const x=by[i+1],has=!!x;let ans=String((x&&x.jawaban)??'').trim(),pts=0,flag=false,conf=/^(tinggi|sedang|rendah)$/i.test(String(x&&x.yakin||''))?String(x.yakin).toLowerCase():'sedang';
    const note=String((x&&x.catatan)||'').trim().slice(0,160);
    if(!has){flag=true;conf='rendah'}
    if(q.type==='pg'){
      const L=ans.toUpperCase().replace(/[^A-E?]/g,'');
      if(L.length===1&&L!=='?'&&UJ_LET.indexOf(L)<q.opts.length){ans=L;pts=L===q.key?q.pts:0;flag=flag||conf==='rendah'}
      else if(L===''&&!ans){ans='';flag=flag||conf==='rendah'}
      else{ans=L.length>1?L.slice(0,3)+' (ganda)':'?';pts=0;flag=true}
    }else{
      const v=+(x&&x.skor);pts=isFinite(v)?ujClamp(ujRound(v),0,q.pts):0;
      flag=flag||conf!=='tinggi';
    }
    return{n:i+1,type:q.type,ans,pts,max:q.pts,conf,flag,note};
  });
  return{nama:String(o.nama||'').trim().slice(0,80),nis:String(o.nis||'').trim().slice(0,30),readable:o.terbaca!==false,note:String(o.catatan_umum||'').trim().slice(0,240),items};
}

/* ---------- Mencocokkan nama pada lembar dengan daftar siswa ---------- */
const ujNormName=s=>String(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z\s]/g,' ').replace(/\s+/g,' ').trim();
function ujLev(a,b){
  if(a===b)return 0;if(!a.length)return b.length;if(!b.length)return a.length;
  let p=Array.from({length:b.length+1},(_,i)=>i);
  for(let i=1;i<=a.length;i++){const c=[i];for(let j=1;j<=b.length;j++)c[j]=Math.min(c[j-1]+1,p[j]+1,p[j-1]+(a[i-1]===b[j-1]?0:1));p=c}
  return p[b.length];
}
function ujNameSim(x,y){
  const a=ujNormName(x),b=ujNormName(y);if(!a||!b)return 0;if(a===b)return 1;
  const lev=1-ujLev(a,b)/Math.max(a.length,b.length);
  const ta=new Set(a.split(' ')),tb=new Set(b.split(' ')),inter=[...ta].filter(t=>tb.has(t)).length,jac=inter/new Set([...ta,...tb]).size;
  const sub=(inter===Math.min(ta.size,tb.size)&&inter>0)?0.85:0;
  return Math.max(lev,jac,sub);
}
function ujMatchStudent(nama,nis,students){
  const n=String(nis||'').replace(/\D/g,'');
  if(n.length>=3){const hit=students.filter(s=>String(s.nis||'').replace(/\D/g,'')===n);if(hit.length===1)return{id:hit[0].id,score:1,by:'nis'}}
  let best=null,second=0;
  students.forEach(s=>{const sc=ujNameSim(nama,s.name);
    if(!best||sc>best.score){if(best)second=best.score;best={id:s.id,score:sc,by:'nama'}}else if(sc>second)second=sc});
  if(!best||best.score<0.6)return null;
  return best.score-second>=0.08?best:{...best,ambiguous:true};
}

/* ---------- Daftar siswa: tempel teks atau baris dari Excel ---------- */
function ujRosterRow(cells){
  let c=cells.map(x=>String(x??'').trim()).filter(Boolean);
  if(!c.length)return null;
  if(c.every(x=>/^(no\.?|nomor|nama|nama siswa|nama lengkap|nis|nisn|no\.? ?induk|absen|no\.? ?absen|kelas|l\/p|jk|jenis kelamin)$/i.test(x)))return null;
  if(c.length>=2&&/^\d{1,3}\.?$/.test(c[0])&&!/^\d{1,3}\.?$/.test(c[1]))c=c.slice(1);
  let nis='',iNis=c.findIndex(x=>/^[0-9][0-9.\-\/ ]{3,}$/.test(x)&&(x.match(/\d/g)||[]).length>=4);
  if(iNis>=0){nis=c[iNis].replace(/\s/g,'');c=c.filter((_,i)=>i!==iNis)}
  const name=c.filter(x=>/[A-Za-z]/.test(x)).sort((a,b)=>b.length-a.length)[0];
  if(!name)return null;
  return{name:name.replace(/\s+/g,' ').slice(0,80),nis:nis.slice(0,30)};
}
function ujParseRoster(text){
  const seen=new Set(),out=[];
  String(text||'').split(/\r?\n/).forEach(line=>{
    const r=ujRosterRow(line.includes('\t')?line.split('\t'):line.split(/[;,|]/));
    if(!r)return;const k=ujNormName(r.name)+'|'+r.nis;if(seen.has(k))return;seen.add(k);out.push({id:ujId()+out.length,...r});
  });
  return out;
}
function ujRosterFromRows(rows){
  const seen=new Set(),out=[];
  rows.forEach(row=>{const r=ujRosterRow(row);if(!r)return;const k=ujNormName(r.name)+'|'+r.nis;if(seen.has(k))return;seen.add(k);out.push({id:ujId()+out.length,...r})});
  return out;
}

/* ---------- Statistik & ekspor ---------- */
const ujResKey=(e,s)=>e+'|'+s;
function ujResMap(results){const m={};(results||[]).forEach(r=>{m[ujResKey(r.examId,r.studentId)]=r});return m}
function ujStats(ex,rs){
  if(!rs.length)return null;
  const ns=rs.map(r=>r.n),sum=ns.reduce((a,b)=>a+b,0),kkm=+ex.kkm||0;
  const perQ=(ex.questions||[]).map((q,i)=>{const v=rs.map(r=>(+r.p[i]||0)/(q.pts||1));return Math.round(v.reduce((a,b)=>a+b,0)/v.length*1000)/10});
  const tuntas=ns.filter(n=>n>=kkm).length;
  return{count:rs.length,mean:Math.round(sum/rs.length*10)/10,max:Math.max(...ns),min:Math.min(...ns),tuntas,belum:rs.length-tuntas,pct:Math.round(tuntas/rs.length*1000)/10,perQ};
}
function ujExportSheets(cls,exams,results){
  const R=ujResMap(results),S=cls.students||[],sheets=[];
  /* Rekap */
  const head=['No','NIS','Nama',...exams.map(e=>e.title||'Ujian'),'Rata-rata'];
  const rows=[head];
  S.forEach((s,i)=>{
    const vals=exams.map(e=>{const r=R[ujResKey(e.id,s.id)];return r?r.n:''}),got=vals.filter(v=>v!=='');
    rows.push([i+1,s.nis||'',s.name,...vals,got.length?Math.round(got.reduce((a,b)=>a+b,0)/got.length*10)/10:'']);
  });
  const st=exams.map(e=>ujStats(e,S.map(s=>R[ujResKey(e.id,s.id)]).filter(Boolean)));
  rows.push([]);
  rows.push(['','','Rata-rata kelas',...st.map(x=>x?x.mean:''),'']);
  rows.push(['','','Tertinggi',...st.map(x=>x?x.max:''),'']);
  rows.push(['','','Terendah',...st.map(x=>x?x.min:''),'']);
  sheets.push({name:'Rekap Nilai',rows,widths:[5,16,32,...exams.map(()=>16),12]});
  /* Statistik */
  const sr=[['Ujian','Mata pelajaran','KKM','Peserta','Belum dikoreksi','Rata-rata','Tertinggi','Terendah','Tuntas','Belum tuntas','% tuntas']];
  exams.forEach((e,i)=>{const x=st[i];sr.push([e.title||'Ujian',e.mapel||'',+e.kkm||0,x?x.count:0,S.length-(x?x.count:0),x?x.mean:'',x?x.max:'',x?x.min:'',x?x.tuntas:'',x?x.belum:'',x?x.pct:''])});
  sheets.push({name:'Statistik',rows:sr,widths:[30,20,7,9,16,10,10,10,8,12,9]});
  /* Detail per ujian */
  exams.forEach(e=>{
    const m=ujMax(e),dr=[['No','NIS','Nama',...e.questions.map((q,i)=>`${i+1} ${q.type==='pg'?'PG':q.type==='isian'?'Isian':'Uraian'} (${q.pts})`),'Skor','Skor maks','Nilai','Keterangan']];
    S.forEach((s,i)=>{
      const r=R[ujResKey(e.id,s.id)];
      if(!r){dr.push([i+1,s.nis||'',s.name,...e.questions.map(()=>''),'',m,'','Belum dikoreksi']);return}
      dr.push([i+1,s.nis||'',s.name,...e.questions.map((_,k)=>r.p[k]==null?'':r.p[k]),r.t,m,r.n,r.n>=(+e.kkm||0)?'Tuntas':'Belum tuntas']);
    });
    const x=ujStats(e,S.map(s=>R[ujResKey(e.id,s.id)]).filter(Boolean));
    if(x){dr.push([]);dr.push(['','','% ketercapaian per butir',...x.perQ,'','','','']);}
    sheets.push({name:'Detail '+(e.title||'Ujian'),rows:dr,widths:[5,16,32,...e.questions.map(()=>9),9,10,8,15]});
  });
  return sheets;
}

/* ---------- Cetak: naskah soal, kunci, lembar jawab (HTML) ---------- */
function ujPrintSoalHtml(ex){
  const meta=[ex.mapel,ex.jenjang].filter(Boolean).map(esc).join(' · ');
  let h=`<div class="uj-doc"><div class="uj-head"><h1>${esc(ex.title||'Ujian')}</h1>${meta?`<p>${meta}</p>`:''}<p class="uj-id">Nama: ______________________________ &nbsp; Kelas: ________ &nbsp; No. Absen/NIS: ____________</p></div>`;
  let cur='';
  ex.questions.forEach((q,i)=>{
    if(q.type!==cur){cur=q.type;h+=`<h2>${esc(({pg:'A. Pilihan Ganda',isian:'B. Isian Singkat',uraian:'C. Uraian'})[cur])}</h2><p class="uj-ins">${({pg:'Pilih satu jawaban yang paling benar.',isian:'Isilah dengan jawaban yang singkat dan tepat.',uraian:'Jawablah dengan lengkap dan jelas.'})[cur]}</p>`}
    h+=`<div class="uj-q"><div class="uj-n">${i+1}.</div><div class="uj-b"><div>${esc(q.q).replace(/\n/g,'<br>')}${q.type==='uraian'?` <i class="uj-sk">(skor ${ujFmt(q.pts)})</i>`:''}</div>`;
    if(q.type==='pg')h+='<ol class="uj-o">'+q.opts.map((o,k)=>`<li><b>${UJ_LET[k]}.</b> ${esc(o)}</li>`).join('')+'</ol>';
    if(q.type==='isian')h+='<div class="uj-ln">Jawab: ______________________________</div>';
    h+='</div></div>';
  });
  return h+'</div>';
}
function ujPrintKeyHtml(ex){
  let h=`<div class="uj-doc"><div class="uj-head"><h1>Kunci &amp; Pedoman Penskoran</h1><p>${esc(ex.title||'Ujian')}${ex.mapel?' · '+esc(ex.mapel):''}</p><p>Skor maksimum: ${ujFmt(ujMax(ex))} · Nilai = skor diperoleh ÷ skor maksimum × 100</p></div>`;
  const pg=ex.questions.map((q,i)=>({q,i})).filter(x=>x.q.type==='pg');
  if(pg.length)h+='<h2>Pilihan Ganda</h2><table class="uj-t"><tr>'+pg.map(x=>`<th>${x.i+1}</th>`).join('')+'</tr><tr>'+pg.map(x=>`<td>${esc(x.q.key||'-')}</td>`).join('')+'</tr></table>';
  const ot=ex.questions.map((q,i)=>({q,i})).filter(x=>x.q.type!=='pg');
  if(ot.length){h+='<h2>Isian &amp; Uraian</h2><table class="uj-t uj-l"><tr><th style="width:36px">No</th><th>Kunci / pedoman</th><th style="width:46px">Skor</th></tr>'+ot.map(x=>`<tr><td>${x.i+1}</td><td>${esc(x.q.key).replace(/\n/g,'<br>')}</td><td>${ujFmt(x.q.pts)}</td></tr>`).join('')+'</table>'}
  const pb=ex.questions.map((q,i)=>({q,i})).filter(x=>x.q.pb);
  if(pb.length)h+='<h2>Pembahasan</h2><ol class="uj-pb">'+pb.map(x=>`<li value="${x.i+1}">${esc(x.q.pb)}</li>`).join('')+'</ol>';
  return h+'</div>';
}
function ujPrintSheetHtml(ex){
  const bub=n=>Array.from({length:n},(_,k)=>`<span class="uj-bb">${UJ_LET[k]}</span>`).join('');
  let h=`<div class="uj-doc uj-sheet"><div class="uj-head"><h1>Lembar Jawab</h1><p>${esc(ex.title||'Ujian')}${ex.mapel?' · '+esc(ex.mapel):''}</p></div>
  <div class="uj-idbox"><div><b>Nama</b><span class="uj-line"></span></div><div><b>Kelas</b><span class="uj-line"></span></div><div><b>NIS / No. Absen</b><span class="uj-line"></span></div></div>
  <p class="uj-ins">Tulis dengan huruf cetak yang jelas. Pilihan ganda: beri tanda silang (X) pada SATU huruf. Jangan menulis di luar kotak.</p>`;
  const pg=ex.questions.map((q,i)=>({q,i})).filter(x=>x.q.type==='pg');
  if(pg.length)h+='<h2>Pilihan Ganda</h2><div class="uj-grid">'+pg.map(x=>`<div class="uj-pgr"><b>${x.i+1}.</b>${bub(x.q.opts.length)}</div>`).join('')+'</div>';
  const is=ex.questions.map((q,i)=>({q,i})).filter(x=>x.q.type==='isian');
  if(is.length)h+='<h2>Isian Singkat</h2>'+is.map(x=>`<div class="uj-isr"><b>${x.i+1}.</b><span class="uj-line"></span></div>`).join('');
  const ur=ex.questions.map((q,i)=>({q,i})).filter(x=>x.q.type==='uraian');
  if(ur.length)h+='<h2>Uraian</h2>'+ur.map(x=>`<div class="uj-urr"><b>${x.i+1}.</b><div class="uj-box"></div></div>`).join('');
  return h+'</div>';
}
