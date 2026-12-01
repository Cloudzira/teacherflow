const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),path=require('path');
const{load}=require('./helpers.js');
const vm=require('vm');const raw=(ctx,c)=>vm.runInContext(c,ctx);
const G={DecompressionStream,TextDecoder,TextEncoder};
const L=()=>load(['holidays.js','logic.js','xlsx.js','zipread.js','ujian-logic.js'],G);
const exam=()=>({id:'e1',title:'Uji',mapel:'IPA',kkm:75,questions:[
  {id:'a',type:'pg',q:'Q1',opts:['a','b','c','d'],key:'B',pts:1},
  {id:'b',type:'pg',q:'Q2',opts:['a','b','c','d'],key:'D',pts:1},
  {id:'c',type:'isian',q:'Q3',opts:[],key:'air',pts:2},
  {id:'d',type:'uraian',q:'Q4',opts:[],key:'poin',pts:5}]});

test('ujParseJson: pagar kode, teks tambahan, koma sisa',()=>{
  const{get}=L(),p=get('ujParseJson');
  assert.deepEqual(p('```json\n{"a":1}\n```'),{a:1});
  assert.deepEqual(p('Berikut:\n{"a":[1,2,],"b":"x}"} selesai'),{a:[1,2],b:'x}'});
  assert.throws(()=>p('{"a":[1,2'),/terpotong/);
  assert.throws(()=>p('tidak ada json'));
});
test('ujNormQuestions: tipe, huruf opsi, kunci',()=>{
  const{get}=L(),n=get('ujNormQuestions');
  const r=n([{tipe:'Pilihan Ganda',soal:'1. Apa?',opsi:['A. satu','B) dua','tiga','empat'],kunci:'b'},
    {tipe:'isian',soal:'X?',kunci:'air'},{tipe:'uraian',soal:'Jelaskan',kunci:'p',skor_maks:8},{soal:''}],4);
  assert.equal(r.length,3);assert.equal(r[0].q,'Apa?');assert.deepEqual(r[0].opts,['satu','dua','tiga','empat']);assert.equal(r[0].key,'B');
  assert.equal(r[1].pts,2);assert.equal(r[2].pts,8);
  assert.equal(n([{tipe:'pg',soal:'x',opsi:['p','q','r','s'],kunci:'Z'}])[0].key,'');
  assert.equal(n([{tipe:'pg',soal:'x',opsi:['p','q','r','s'],kunci:'r'}])[0].key,'C');
});
test('ujValidate menemukan kunci/opsi kosong',()=>{
  const{get}=L(),v=get('ujValidate'),e=exam();assert.equal(v(e).length,0);
  e.questions[0].key='';e.questions[2].key=' ';assert.equal(v(e).length,2);
});
test('ujNormGrade: skor PG dihitung dari kunci, bukan dari AI',()=>{
  const{ctx,run}=L();ctx.__e=exam();
  ctx.__raw={nama:'Budi',jawaban:[{no:1,jawaban:'b',skor:0,yakin:'tinggi'},{no:2,jawaban:'A',skor:1,yakin:'tinggi'},{no:3,jawaban:'air',skor:9,yakin:'tinggi'},{no:4,jawaban:'..',skor:3.3,yakin:'sedang'}]};
  const g=run('ujNormGrade(__raw,__e)');
  assert.deepEqual(g.items.map(x=>x.pts),[1,0,2,3.5]);
  assert.deepEqual(g.items.map(x=>x.flag),[false,false,false,true]);
  ctx.__raw2={jawaban:[{no:1,jawaban:'A,B',yakin:'tinggi'}]};
  const g2=run('ujNormGrade(__raw2,__e)');
  assert.equal(g2.items[0].pts,0);assert.ok(g2.items[0].flag);assert.ok(g2.items[1].flag);
});
test('ujMatchStudent: NIS, nama mirip, ambigu',()=>{
  const{ctx,run}=L();
  ctx.__s=[{id:'1',name:'Ahmad Fauzi',nis:'2024001'},{id:'2',name:'Siti Nurhaliza',nis:'2024002'},{id:'3',name:'Siti Nurhaliza Putri',nis:''}];
  assert.equal(run('ujMatchStudent("x","2024001",__s)').id,'1');
  assert.equal(run('ujMatchStudent("ahmad fauzy","",__s)').id,'1');
  assert.equal(run('ujMatchStudent("Zzz Qqq","",__s)'),null);
  assert.ok(run('ujMatchStudent("Siti Nurhaliza","",__s)'));
});
test('ujParseRoster: berbagai format',()=>{
  const{get}=L(),r=get('ujParseRoster')('No\tNama\tNIS\n1\tAhmad Fauzi\t20240001\n20240002, Siti Nurhaliza\nBudi Santoso\nBudi Santoso');
  assert.deepEqual(r.map(x=>[x.name,x.nis]),[['Ahmad Fauzi','20240001'],['Siti Nurhaliza','20240002'],['Budi Santoso','']]);
});
test('ujStats & ujExportSheets & xlsx round trip',async()=>{
  const{ctx,run}=L();ctx.__e=exam();
  ctx.__c={id:'c',name:'7A',students:[{id:'1',name:'Ahmad',nis:'1'},{id:'2',name:'Siti',nis:''},{id:'3',name:'Budi',nis:''}]};
  ctx.__r=[{examId:'e1',studentId:'1',p:[1,1,2,5],t:9,m:9,n:100},{examId:'e1',studentId:'2',p:[0,1,0,2.5],t:3.5,m:9,n:38.9}];
  const st=run('ujStats(__e,__r)');assert.equal(st.mean,69.5);assert.equal(st.tuntas,1);assert.deepEqual(st.perQ,[50,100,50,75]);
  const sh=run('ujExportSheets(__c,[__e],__r)');
  assert.deepEqual(sh.map(s=>s.name),['Rekap Nilai','Statistik','Detail Uji']);
  assert.equal(sh[0].rows[3][3],'');assert.equal(sh[0].rows[1][3],100);
  assert.equal(sh[2].rows[3][sh[2].rows[3].length-1],'Belum dikoreksi');
  ctx.__sh=sh;const back=await raw(ctx,'tfXlsxSheets(tfBuildXlsx(__sh))');
  assert.equal(back[0].rows[1][2],'Ahmad');assert.equal(back[0].rows[1][3],100);
});
test('pembaca dokumen: docx/pptx/xlsx tanpa pustaka',async()=>{
  const{ctx,run}=L();
  ctx.__x=raw(ctx,'tfBuildXlsx([{name:"Kelas",rows:[["No","Nama","NIS"],[1,"A & B","123"]]}])');
  const o=await raw(ctx,'tfOfficeText(__x,"xlsx")');assert.match(o.text,/A & B/);
  await assert.rejects(()=>raw(ctx,'tfOfficeText(new Uint8Array(40),"docx")'),/valid/);
  const r=run('ujRosterFromRows([["No","Nama","NIS"],[1,"Dewi Lestari","20240009"]])');assert.equal(r[0].nis,'20240009');
});
test('cetak: HTML aman dan lengkap',()=>{
  const{ctx,run}=L();ctx.__e=exam();ctx.__e.questions[0].q='<script>x</script>';
  const h=run('ujPrintSoalHtml(__e)');assert.ok(!h.includes('<script>'));assert.match(h,/Pilihan Ganda/);
  assert.match(run('ujPrintKeyHtml(__e)'),/Kunci/);assert.match(run('ujPrintSheetHtml(__e)'),/uj-bb/);
});
test('klien Gemini lewat proksi Worker: model cadangan, tanpa kunci di browser',async()=>{
  const calls=[];
  const g={AbortController,setTimeout,clearTimeout,tfPushUrl:()=>'https://w.test',
    fetch:async(url,o)=>{calls.push({url,o});const m=JSON.parse(o.body).model;
      if(m==='gemini-3.5-flash')return{ok:false,status:404,json:async()=>({error:{message:'models/gemini-3.5-flash is not found'}})};
      return{ok:true,status:200,json:async()=>({candidates:[{content:{parts:[{text:'{"nama":"x"}'}]},finishReason:'STOP'}]})}}};
  const{ctx}=load(['holidays.js','logic.js','xlsx.js','zipread.js','ujian-logic.js','ujian-ai.js'],{...G,...g});const run=c=>raw(ctx,c);
  const r=await run('ujGemini({parts:[{text:"hai"}],json:true})');
  assert.equal(r.model,'gemini-3.6-flash');assert.equal(calls.length,2);assert.equal(calls[0].url,'https://w.test/api/ai');
  const sent=JSON.parse(calls[1].o.body);assert.equal(sent.body.generationConfig.responseMimeType,'application/json');
  assert.ok(!JSON.stringify(calls[1].o.headers).toLowerCase().includes('key'));
  await run('ujGemini({parts:[{text:"hai"}],tools:[{url_context:{}}]})');
  const b2=JSON.parse(calls[calls.length-1].o.body).body;assert.ok(!b2.generationConfig.responseMimeType);assert.ok(b2.tools);
  ctx.fetch=async()=>({ok:false,status:503,json:async()=>({error:'Fitur AI belum diaktifkan oleh admin.',code:'noai'})});
  await assert.rejects(()=>run('ujGemini({parts:[{text:"hai"}]})'),e=>e.code==='noai');
});
test('berkas baru terdaftar di service worker',()=>{
  const sw=fs.readFileSync(path.join(__dirname,'..','sw.js'),'utf8');
  ['zipread','ujian-logic','ujian-ai','ujian','ujian-flow'].forEach(f=>assert.ok(sw.includes('"js/'+f+'.js"'),f));
});
