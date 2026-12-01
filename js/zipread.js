/* Pembaca dokumen tanpa pustaka (murni, tanpa DOM): membuka zip (.docx/.pptx/.xlsx) dan mengambil teksnya.
   Dipakai oleh fitur Ujian untuk sumber soal dari dokumen guru dan impor daftar siswa. Dapat diuji dengan `node --test`.
   Format lama (.doc/.ppt/.xls) berbasis biner dan tidak didukung; minta guru menyimpannya ulang sebagai .docx/.pptx/.xlsx atau PDF. */

async function tfInflateRaw(u8){
  if(typeof DecompressionStream==='undefined')throw new Error('Browser ini belum mendukung pembacaan dokumen. Perbarui browser atau unggah PDF.');
  const ds=new DecompressionStream('deflate-raw'),w=ds.writable.getWriter();
  w.write(u8).catch(()=>{});w.close().catch(()=>{});
  const r=ds.readable.getReader(),parts=[];let n=0;
  for(;;){const{done,value}=await r.read();if(done)break;parts.push(value);n+=value.length}
  const out=new Uint8Array(n);let o=0;parts.forEach(p=>{out.set(p,o);o+=p.length});return out;
}

/* bytes: Uint8Array berkas zip -> Promise<{name: Uint8Array}> (hanya entri yang lolos filter, hemat memori) */
async function tfUnzip(bytes,filter){
  const dv=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),dec=new TextDecoder();
  let e=-1;for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--){if(dv.getUint32(i,true)===0x06054b50){e=i;break}}
  if(e<0)throw new Error('Berkas bukan dokumen Office yang valid (atau rusak).');
  const total=dv.getUint16(e+10,true);let p=dv.getUint32(e+16,true);const out={};
  for(let i=0;i<total;i++){
    if(dv.getUint32(p,true)!==0x02014b50)break;
    const method=dv.getUint16(p+10,true),csize=dv.getUint32(p+20,true),nlen=dv.getUint16(p+28,true),xlen=dv.getUint16(p+30,true),clen=dv.getUint16(p+32,true),lho=dv.getUint32(p+42,true);
    const name=dec.decode(bytes.subarray(p+46,p+46+nlen));p+=46+nlen+xlen+clen;
    if(filter&&!filter(name))continue;
    const lnl=dv.getUint16(lho+26,true),lxl=dv.getUint16(lho+28,true),st=lho+30+lnl+lxl,raw=bytes.subarray(st,st+csize);
    if(method===0)out[name]=raw;else if(method===8)out[name]=await tfInflateRaw(raw);
  }
  return out;
}

const tfXmlDec=s=>String(s).replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g,(m,g)=>{
  if(g[0]==='#'){const c=g[1]==='x'||g[1]==='X'?parseInt(g.slice(2),16):parseInt(g.slice(1),10);try{return String.fromCodePoint(c)}catch(_){return ''}}
  return({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"})[g]});
const tfU8Text=u=>new TextDecoder('utf-8').decode(u);

/* docx: satu baris per paragraf; sel tabel dipisah tab */
function tfDocxText(xml){
  xml=xml.replace(/<w:tab\b[^>]*\/>/g,'\t').replace(/<w:(br|cr)\b[^>]*\/>/g,'\n');
  xml=xml.replace(/<\/w:p>(?=\s*<\/w:tc>)/g,'').replace(/<\/w:tc>/g,'\t').replace(/<\/w:tr>/g,'\n').replace(/<\/w:p>/g,'\n');
  return tfXmlDec(xml.replace(/<w:instrText[^>]*>[\s\S]*?<\/w:instrText>/g,'').replace(/<[^>]+>/g,'')).replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n').trim();
}
/* pptx: satu blok per slide */
function tfPptxSlideText(xml){
  return tfXmlDec(xml.replace(/<a:br\b[^>]*\/>/g,'\n').replace(/<\/a:p>/g,'\n').replace(/<[^>]+>/g,'')).replace(/\n{3,}/g,'\n\n').trim();
}
const tfColIdx=ref=>{let n=0;const m=/^[A-Z]+/i.exec(ref||'');if(!m)return 0;for(const c of m[0].toUpperCase())n=n*26+c.charCodeAt(0)-64;return n-1};
function tfSharedStrings(xml){
  const out=[];(xml.match(/<si\b[\s\S]*?<\/si>/g)||[]).forEach(si=>{
    const t=(si.match(/<t\b[^>]*>[\s\S]*?<\/t>/g)||[]).map(x=>x.replace(/<[^>]+>/g,'')).join('');out.push(tfXmlDec(t))});
  return out;
}
/* sheet xml -> array baris (array sel). Sel kosong = '' */
function tfSheetRows(xml,shared){
  const rows=[];
  (xml.match(/<row\b[\s\S]*?<\/row>/g)||[]).forEach(rx=>{
    const row=[];
    (rx.match(/<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g)||[]).forEach(cx=>{
      const ref=(/\br="([A-Z]+\d+)"/.exec(cx)||[])[1],t=(/\bt="([^"]+)"/.exec(cx)||[])[1],ci=ref?tfColIdx(ref):row.length;
      let v='';
      if(t==='inlineStr')v=tfXmlDec((cx.match(/<t\b[^>]*>[\s\S]*?<\/t>/g)||[]).map(x=>x.replace(/<[^>]+>/g,'')).join(''));
      else{const m=/<v>([\s\S]*?)<\/v>/.exec(cx);if(m){v=tfXmlDec(m[1]);if(t==='s')v=shared[+v]??'';else if(t==='b')v=v==='1'?'TRUE':'FALSE';else if(!t||t==='n'){const n=Number(v);if(v!==''&&isFinite(n))v=n}}}
      while(row.length<ci)row.push('');row[ci]=v;
    });
    if(row.some(c=>c!==''))rows.push(row);
  });
  return rows;
}
/* bytes xlsx -> [{name, rows}] mengikuti urutan lembar di buku kerja */
async function tfXlsxSheets(bytes){
  const z=await tfUnzip(bytes,n=>/^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/.test(n));
  if(!z['xl/workbook.xml'])throw new Error('Berkas bukan Excel (.xlsx) yang valid.');
  const shared=z['xl/sharedStrings.xml']?tfSharedStrings(tfU8Text(z['xl/sharedStrings.xml'])):[];
  const rels={};(tfU8Text(z['xl/_rels/workbook.xml.rels']||new Uint8Array()).match(/<Relationship\b[^>]*>/g)||[]).forEach(r=>{
    const id=(/\bId="([^"]+)"/.exec(r)||[])[1],tg=(/\bTarget="([^"]+)"/.exec(r)||[])[1];if(id&&tg)rels[id]=tg.replace(/^\/?(xl\/)?/,'')});
  const out=[];
  (tfU8Text(z['xl/workbook.xml']).match(/<sheet\b[^>]*>/g)||[]).forEach(s=>{
    const name=tfXmlDec((/\bname="([^"]*)"/.exec(s)||[])[1]||'Lembar'),rid=(/\br:id="([^"]+)"/.exec(s)||[])[1],tg=rels[rid],key='xl/'+tg;
    if(tg&&z[key])out.push({name,rows:tfSheetRows(tfU8Text(z[key]),shared)});
  });
  return out;
}

/* Teks dari berkas dokumen: {kind:'docx'|'pptx'|'xlsx', text} */
async function tfOfficeText(bytes,ext){
  ext=String(ext).toLowerCase().replace('.','');
  if(ext==='docx'){
    const z=await tfUnzip(bytes,n=>n==='word/document.xml'||/^word\/(header|footer)\d*\.xml$/.test(n));
    if(!z['word/document.xml'])throw new Error('Berkas Word tidak valid.');
    return{kind:'docx',text:tfDocxText(tfU8Text(z['word/document.xml']))};
  }
  if(ext==='pptx'){
    const z=await tfUnzip(bytes,n=>/^ppt\/slides\/slide\d+\.xml$/.test(n)||/^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(n));
    const num=n=>+(/(\d+)\.xml$/.exec(n)||[])[1];
    const slides=Object.keys(z).filter(n=>n.startsWith('ppt/slides/')).sort((a,b)=>num(a)-num(b));
    if(!slides.length)throw new Error('Berkas PowerPoint tidak valid.');
    const text=slides.map((n,i)=>{
      const note=z['ppt/notesSlides/notesSlide'+num(n)+'.xml'];
      const nt=note?tfPptxSlideText(tfU8Text(note)).replace(/^\d+\s*$/gm,'').trim():'';
      return `[Slide ${i+1}]\n`+tfPptxSlideText(tfU8Text(z[n]))+(nt?`\n(Catatan: ${nt})`:'');
    }).join('\n\n');
    return{kind:'pptx',text};
  }
  if(ext==='xlsx'){
    const sh=await tfXlsxSheets(bytes);
    const text=sh.map(s=>`[Lembar: ${s.name}]\n`+s.rows.map(r=>r.join('\t').replace(/\t+$/,'')).join('\n')).join('\n\n');
    return{kind:'xlsx',text};
  }
  throw new Error('Format .'+ext+' tidak didukung.');
}
