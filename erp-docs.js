/* LUXURY WRIST BRAND ERP — documents and photos for any record (erp-docs.js).
 *
 * One private bucket (lwb-documents) + table lwb_documents (lwb_documents_setup.sql).
 * A file is stored at  ENTITY/<record id>/<DOC TYPE>/<user id without dashes>-<time>-<random>.<jpg|pdf>.
 *
 *   ERPDocs.panel({client, mount, entity, id, slots, canEdit, info})
 *       Shows the document slots of one record (Staff photo, Aadhaar, PAN, Bank, Licence ...).
 *       id = null: a new record. Files wait in memory; call  await panel.flush(newId)  after saving.
 *       id set: a chosen file is uploaded at once.
 *       panel.missing() -> labels of required slots that still have no file (block Save with it).
 *       info: true shows Aadhaar no. / PAN / bank details boxes (saved by flush()).
 *   ERPDocs.open({client, entity, id, title, slots, canEdit, info}) -> popup with a panel.
 *   ERPDocs.summary(client, entity) -> Map(record id -> Set of doc types it has).
 *   ERPDocs.badge(entity, types)    -> HTML: "Photo missing" / "📎 3".
 *   ERPDocs.avatars(client, entity, ids) -> Map(record id -> signed photo URL).
 *   ERPDocs.zip(client, entity, ids, {types, name, label}) -> downloads the files of those records as one ZIP.
 *
 * Slots with vid:1 (purchase damage) also take short videos (MP4 / MOV / WEBM, up to 50 MB, as they are;
 * lwb_doc_video_setup.sql).
 *
 * Images are resized on the phone before upload: bills / documents 2200px, ID cards 1600px, and
 * loading / vehicle / damage / return photos 1280px at JPEG 75 % (Mohit, 19 Dec 2026: ~40 % less space).
 * PDF files up to 10 MB are uploaded as they are. A browser can not start a printer's scanner:
 * 📄 Scan (document boxes) opens erp-scan.js: phone camera, page edges found, clean white page,
 * many pages = one PDF. Uploads show a progress sheet (one row per file, ✕ to cancel, green ✓ at the end).
 */
(function(){
  'use strict';
  const BUCKET='lwb-documents',MAX_MB=10,VID_MB=50,SCAN_JS='erp-scan.js?v=20261219sc';
  const VID={mp4:'video/mp4',m4v:'video/mp4',mov:'video/quicktime',webm:'video/webm','3gp':'video/3gpp'};
  const isVid=d=>/^video\//.test(d.mime||(d.prep&&d.prep.mime)||'');
  // Record types whose required slots are enforced. Mohit (31 Oct 2026): everything optional for now,
  // made compulsory one by one later: add e.g. STAFF:1, DRIVER:1, USER:1, ASSET:1, STOCK_MOVE:1 here.
  const STRICT={ORDER:1}; // ORDER: loaded vehicle photo is required at every loading (Mohit, 18 Nov 2026)
  const PHOTO={k:'PHOTO',l:'Photo',img:1,cam:'user',max:1};
  const S={ // slots per record type; req = must be there before Save
    STAFF:[{...PHOTO,l:'Employee photo',req:1},{k:'AADHAAR',l:'Aadhaar card (front + back)',req:1,max:4},{k:'DL',l:'Driving licence (drivers)',max:4},{k:'BANK',l:'Bank passbook / cheque',max:2},{k:'PAN',l:'PAN card',max:2},{k:'OTHER',l:'Other document',max:6}],
    DRIVER:[{...PHOTO,l:'Driver photo',req:1},{k:'DL',l:'Driving licence (front + back)',req:1,max:4},{k:'AADHAAR',l:'Aadhaar card (front + back)',req:1,max:4},{k:'BANK',l:'Bank passbook / cheque',max:2},{k:'PAN',l:'PAN card',max:2},{k:'OTHER',l:'Other document',max:6}],
    USER:[{...PHOTO,l:'Staff photo',req:1},{k:'AADHAAR',l:'Aadhaar card',max:4},{k:'BANK',l:'Bank passbook / cheque',max:2},{k:'PAN',l:'PAN card',max:2},{k:'OTHER',l:'Other document',max:6}],
    VEHICLE:[{k:'PHOTO',l:'Vehicle photo (number plate visible)',img:1,cam:'environment',max:4,want:1},{k:'RC',l:'RC book',max:4},{k:'INSURANCE',l:'Insurance',max:4},{k:'PUC',l:'PUC',max:2},{k:'FITNESS',l:'Fitness',max:2},{k:'PERMIT',l:'Permit',max:4},{k:'OTHER',l:'Other document',max:6}],
    PARTY:[{k:'SHOP',l:'Shop photo',img:1,cam:'environment',max:4,want:1},{k:'PAN',l:'PAN card',max:2},{k:'GST',l:'GST certificate',max:4},{k:'OWNER',l:'Owner photo',img:1,cam:'environment',max:2},{k:'CHEQUE',l:'Cancelled cheque',max:2},{k:'OTHER',l:'Other document',max:6}],
    SUPPLIER:[{k:'GST',l:'GST certificate',max:4},{k:'PAN',l:'PAN card',max:2},{k:'CHEQUE',l:'Cancelled cheque',max:2},{k:'OTHER',l:'Other document',max:6}],
    PURCHASE_BILL:[{k:'BILL',l:'Purchase bill',s:'Bill',u:'⬆ Upload document',doc:1,max:10,want:1},{k:'DAMAGE',l:'Damage / gasless photos & videos',s:'Damage photos / videos',u:'⬆ Upload photo / video',img:1,vid:1,cam:'environment',max:10},{k:'VEHICLE',l:'Vehicle photo (number plate visible)',s:'Vehicle photo',u:'⬆ Upload photo',img:1,cam:'environment',max:4},{k:'OTHER',l:'LR / other',max:6}],
    ASSET:[{k:'PHOTO',l:'Asset photo',img:1,cam:'environment',req:1,max:6},{k:'BILL',l:'Purchase bill (PDF / scan / photo)',doc:1,max:6},{k:'WARRANTY',l:'Warranty card',max:4},{k:'OTHER',l:'Other document',max:6}],
    STOCK_MOVE:[{k:'DAMAGE',l:'Damage / leakage / breakage photos',img:1,cam:'environment',req:1,max:6}],
    ORDER:[{k:'LOADED',l:'Loaded vehicle photo (number plate)',req:1,img:1,cam:'environment',max:4},{k:'DAMAGE',l:'Damage / leakage / breakage at loading',img:1,cam:'environment',max:6}],
    // Company documents (documents.html): one record = one document; SHARE = watermarked copies, made by the share popup.
    COMPANY:[{k:'FILE',l:'Document file (PDF / scan / photo, front + back)',doc:1,max:10}]
  };
  const INFO={ // KYC numbers kept with the documents (lwb_doc_info)
    STAFF:['aadhaar_no','pan_no','bank_holder','bank_name','bank_account','bank_ifsc','upi_id'],
    DRIVER:['aadhaar_no','pan_no','bank_holder','bank_name','bank_account','bank_ifsc','upi_id'],
    USER:['aadhaar_no','pan_no','bank_holder','bank_name','bank_account','bank_ifsc','upi_id']
  };
  const INFO_L={aadhaar_no:['Aadhaar number','12 digits'],pan_no:['PAN number','ABCDE1234F'],bank_holder:['Account holder name',''],bank_name:['Bank name','e.g. SBI'],
    bank_account:['Bank account number','6–18 digits'],bank_ifsc:['IFSC code','SBIN0001234'],upi_id:['UPI ID (optional)','name@upi']};
  const INFO_CHECK={aadhaar_no:v=>/^[2-9]\d{11}$/.test(v)||'Aadhaar number must be 12 digits.',pan_no:v=>/^[A-Z]{5}\d{4}[A-Z]$/.test(v)||'PAN must be 5 letters + 4 numbers + 1 letter.',
    bank_account:v=>/^\d{6,18}$/.test(v)||'Bank account number: 6 to 18 digits.',bank_ifsc:v=>/^[A-Z]{4}0[A-Z0-9]{6}$/.test(v)||'IFSC: 11 characters, e.g. SBIN0001234.',
    upi_id:v=>/^[\w.\-]{2,}@[a-zA-Z]{2,}$/.test(v)||'UPI ID looks wrong (name@bank).'};
  const cleanInfo=(k,v)=>{v=String(v||'').trim();if(k==='aadhaar_no'||k==='bank_account')return v.replace(/\D/g,'');if(k==='pan_no'||k==='bank_ifsc')return v.toUpperCase().replace(/\s/g,'');return v.replace(/\s+/g,' ')};

  const esc=v=>String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const toast=(t,k)=>window.ERPShell&&ERPShell.toast?ERPShell.toast(t,k):alert(t);
  // Not strict yet: a "required" slot is only "recommended" (orange tag, no block on Save).
  const soft=(entity,s)=>s&&s.req&&!STRICT[entity]?{...s,req:0,want:1}:s;
  const slotsOf=(entity,keys)=>{const all=S[entity]||[];return (keys?keys.map(k=>typeof k==='string'?all.find(s=>s.k===k):k):all).filter(Boolean).map(s=>soft(entity,s))};
  const setupMsg=e=>/lwb_doc_|lwb_documents|bucket/i.test((e&&e.message)||'')?'Documents are not set up in Supabase yet (lwb_documents_setup.sql).':(e&&e.message)||String(e);

  function css(){
    if(document.getElementById('erp-docs-css'))return;
    const s=document.createElement('style');s.id='erp-docs-css';
    s.textContent=`
.ed-wrap{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:10px;font-size:14px}
.ed-slot{border:1.5px dashed #cfd6de;border-radius:10px;padding:10px;background:#fbfcfd;min-width:0}
.ed-slot.req.miss{border-color:#d93025;background:#fff6f5}.ed-slot.ok{border-style:solid;border-color:#9fd3b4;background:#f7f8f9}
.ed-h{display:flex;justify-content:space-between;gap:6px;align-items:baseline;font-weight:700;color:#1b2f4b;margin-bottom:6px}
.ed-h small{font-weight:600;color:#6b7785;white-space:nowrap}.ed-h .r{color:#d93025}
.ed-files{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:6px}
.ed-f{position:relative;width:64px;height:64px;border-radius:8px;overflow:hidden;border:1px solid #dfe3e8;background:#eef1f4;display:grid;place-items:center;cursor:pointer;font-size:11px;font-weight:700;color:#55606b;text-align:center}
.ed-f img{width:100%;height:100%;object-fit:cover}.ed-f.wait{opacity:.6}.ed-f.wait::after{content:"⏳";position:absolute;inset:auto 2px 2px auto;font-size:12px}
.ed-f .x{position:absolute;top:1px;right:1px;width:20px;height:20px;border-radius:50%;border:0;background:rgba(0,0,0,.6);color:#fff;font-size:12px;line-height:20px;padding:0;cursor:pointer}
.ed-btns{display:flex;flex-wrap:wrap;gap:6px}
.ed-btn{display:inline-flex;align-items:center;gap:4px;height:34px;padding:0 10px;border-radius:7px;border:1px solid #cfd6de;background:#fff;color:#1b2f4b;font:inherit;font-size:13px;font-weight:600;cursor:pointer}
.ed-btn:disabled{opacity:.45;cursor:not-allowed}.ed-btn.main{background:var(--erp-red,#1a4170);border-color:var(--erp-red,#1a4170);color:#fff}
.ed-hint{font-size:12px;color:#6b7785;margin-top:4px;line-height:1.4}
.ed-info{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:10px;margin-top:12px}
.ed-info label{display:block;font-size:13px;font-weight:600;color:#4b5763;margin-bottom:4px}
.ed-info input{width:100%;height:40px;border:1.5px solid #e3e7ec;border-radius:6px;padding:0 10px;font:inherit;font-size:14px;box-sizing:border-box}
.ed-title{font-weight:700;font-size:15px;margin:2px 0 8px;color:#1b2f4b}
.ed-back{position:fixed;inset:0;z-index:4800;background:rgba(16,41,71,.5);display:grid;place-items:center;padding:12px}
.ed-pop{width:min(860px,100%);max-height:92vh;overflow:auto;background:#fff;border-radius:12px;box-shadow:0 24px 60px rgba(16,41,71,.3);padding:16px}
.ed-pop-h{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:10px}.ed-pop-h h3{margin:0;font-size:17px}
.ed-view{position:fixed;inset:0;z-index:4900;background:rgba(0,0,0,.85);display:grid;place-items:center;padding:12px}
.ed-view img,.ed-view video{max-width:96vw;max-height:84vh;border-radius:6px;background:#102947}.ed-view .bar{position:fixed;top:10px;right:10px;display:flex;gap:8px}
.ed-tag{display:inline-block;font-size:11.5px;font-weight:700;border-radius:999px;padding:2px 8px;margin:2px 2px 0 0;white-space:nowrap}
.ed-tag.bad{background:#fdecec;color:#b42318}.ed-tag.ok{background:#e3f7e9;color:#18613c}.ed-tag.warn{background:#fff4e0;color:#8a5300}
.ed-av{width:36px;height:36px;border-radius:50%;object-fit:cover;border:1px solid #dfe3e8;vertical-align:middle;margin-right:8px;background:#eef1f4;display:inline-block}
@media(max-width:540px){.ed-wrap{grid-template-columns:1fr}.ed-pop{padding:12px}}
.ed-compact .ed-wrap{display:flex;flex-wrap:wrap;gap:6px 16px;align-items:center}
.ed-compact .ed-slot{border:0;background:none;padding:0;display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.ed-compact .ed-slot.ok{background:none}.ed-compact .ed-h{margin:0;font-size:13px;gap:4px}.ed-compact .ed-h small{font-size:11.5px;color:#18613c}
.ed-compact .ed-files{margin:0;gap:4px}.ed-compact .ed-f{width:34px;height:34px;font-size:9px}.ed-compact .ed-f .x{width:16px;height:16px;line-height:16px;font-size:10px}
.ed-pop:has(.ed-simple){width:min(600px,100%)}.ed-simple .ed-wrap{grid-template-columns:repeat(auto-fit,minmax(220px,1fr))}
.ed-btn.up{background:#133155;border-color:#133155;color:#fff}.ed-btn.up:hover{background:#1a3c66}
.ed-compact .ed-btn{width:36px;height:34px;padding:0;justify-content:center;font-size:17px}
.ed-compact .ed-hint{margin:0;font-size:11px}
.eu-sheet{position:fixed;right:16px;bottom:16px;z-index:5100;width:min(380px,calc(100vw - 24px));max-height:min(560px,80vh);display:flex;flex-direction:column;background:#fff;border-radius:18px;box-shadow:0 18px 50px rgba(35,86,149,.22),0 2px 8px rgba(16,41,71,.08);padding:14px;font:14px/1.35 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#102947;animation:euIn .25s ease-out}
@keyframes euIn{from{transform:translateY(16px);opacity:0}}
.eu-h{display:flex;align-items:flex-start;gap:8px}.eu-t{flex:1;min-width:0}.eu-t b{display:block;font-size:15px}.eu-t small{color:#64748b;font-size:12.5px}
.eu-sheet.bad .eu-t small{color:#b42318;font-weight:600}
.eu-pill{font-size:11.5px;font-weight:700;color:#235695;background:#eff6ff;border-radius:999px;padding:3px 9px;white-space:nowrap}
.eu-drop{margin:10px 0;border:1.5px dashed #bfdbfe;background:linear-gradient(180deg,#f8fbff,#eef5ff);border-radius:14px;height:92px;display:grid;place-items:center}
.eu-cloud svg{width:84px;height:58px;filter:drop-shadow(0 6px 10px rgba(35,86,149,.25));overflow:visible}
.eu-cloud .bg{fill:#dbeafe}.eu-cloud .fill{fill:#235695;transition:y .35s ease}.eu-cloud .ar{fill:none;stroke:#fff;stroke-width:3.2;stroke-linecap:round;stroke-linejoin:round}
.eu-sheet.run .eu-cloud .ar{animation:euUp 1.1s ease-in-out infinite}@keyframes euUp{50%{transform:translateY(-2.5px)}}
.eu-sheet.ok .eu-cloud .fill{fill:#16a34a}.eu-sheet.ok .eu-drop{border-color:#bbf7d0;background:linear-gradient(180deg,#f7fdf9,#ecfdf3)}
.eu-sheet.bad .eu-cloud .fill{fill:#f59e0b}.eu-sheet.bad .eu-drop{border-color:#fde68a;background:#fffbeb}
.eu-rows{overflow:auto;display:flex;flex-direction:column;gap:6px;min-height:0}
.eu-row{position:relative;display:flex;align-items:center;gap:10px;padding:8px;border-radius:12px;background:linear-gradient(90deg,#dbeafe var(--p),#f8fafc var(--p));transition:background .3s}
.eu-row.ok{background:#f0fdf4}.eu-row.fail{background:#fef2f2}.eu-row.cancel{opacity:.55;background:#f8fafc}
.eu-th{flex:0 0 38px;height:38px;border-radius:8px;overflow:hidden;background:#e2e8f0;display:grid;place-items:center;font-size:18px}.eu-th img{width:100%;height:100%;object-fit:cover}
.eu-tx{flex:1;min-width:0}.eu-tx b{display:block;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.eu-tx small{display:block;font-size:11.5px;color:#64748b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.eu-row.fail small{color:#b42318}
.eu-pc{font-size:12px;font-weight:800;color:#235695}.eu-ok,.eu-bad{width:22px;height:22px;border-radius:50%;display:grid;place-items:center;color:#fff;font-size:13px;font-weight:800;background:#16a34a}.eu-bad{background:#dc2626}
.eu-cx{width:24px;height:24px;border-radius:50%;border:0;background:#e2e8f0;color:#334155;font-size:12px;cursor:pointer;padding:0}
.eu-bar{position:relative;margin-top:10px;height:34px;border-radius:999px;background:#e2e8f0;overflow:hidden}.eu-bar i{position:absolute;inset:0 auto 0 0;background:linear-gradient(90deg,#235695,#235695);border-radius:999px;transition:width .3s}
.eu-bar span{position:relative;display:grid;place-items:center;height:100%;font-size:12.5px;font-weight:700;color:#102947;mix-blend-mode:normal;text-shadow:0 0 6px #fff}
.eu-done{margin-top:10px;height:40px;border-radius:999px;border:0;background:#102947;color:#fff;font:inherit;font-weight:700;cursor:pointer}
@media(max-width:540px){.eu-sheet{right:8px;left:8px;bottom:8px;width:auto;border-radius:20px}}`;
    document.head.append(s);
  }

  // Phone photos are large: resize to JPEG before upload. PDF / small PNG stay as they are.
  function shrink(file,maxSide,q){
    return new Promise((ok,bad)=>{
      const img=new Image(),url=URL.createObjectURL(file);
      img.onload=()=>{const s=Math.min(1,maxSide/Math.max(img.width,img.height)),c=document.createElement('canvas');
        c.width=Math.round(img.width*s);c.height=Math.round(img.height*s);const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.drawImage(img,0,0,c.width,c.height);
        URL.revokeObjectURL(url);c.toBlob(b=>b?ok(b):bad(Error('Photo could not be read')),'image/jpeg',q||0.82)};
      img.onerror=()=>{URL.revokeObjectURL(url);bad(Error('This file could not be read as a photo. Choose a JPG / PNG photo or a PDF.'))};
      img.src=url;
    });
  }
  async function prepare(file,slot){
    const pdf=file.type==='application/pdf'||/\.pdf$/i.test(file.name||'');
    if(file.scanned&&file.type==='image/jpeg')return {blob:file,mime:'image/jpeg',ext:'jpg'}; // erp-scan.js page: already small
    if(pdf){if(slot.img)throw Error(slot.l+': choose a photo, not a PDF.');if(file.size>MAX_MB*1048576)throw Error('PDF is bigger than '+MAX_MB+' MB. Scan at 150–200 DPI or split it.');return {blob:file,mime:'application/pdf',ext:'pdf'}}
    const vx=(String(file.name||'').match(/\.([a-z0-9]+)$/i)||[])[1];
    if(/^video\//.test(file.type||'')||(vx&&VID[vx.toLowerCase()])){
      if(!slot.vid)throw Error(slot.l+': videos can not be added here. Choose a photo.');
      const ext=vx&&VID[vx.toLowerCase()]?vx.toLowerCase().replace('m4v','mp4'):({'video/quicktime':'mov','video/webm':'webm','video/3gpp':'3gp'}[file.type]||'mp4');
      if(file.size>VID_MB*1048576)throw Error('Video is bigger than '+VID_MB+' MB. Record a shorter video (about 1 minute).');
      return {blob:file,mime:VID[ext],ext};
    }
    if(!/^image\//.test(file.type||'')&&!/\.(jpe?g|png|webp|heic|heif)$/i.test(file.name||''))throw Error(slot.vid?'Only photos (JPG / PNG) and videos (MP4 / MOV) can be uploaded.':'Only photos (JPG / PNG) and PDF files can be uploaded.');
    // Bills 2200px; photos of goods / vehicles 1280px at 75 % (enough to read a number plate); ID cards 1600px.
    const blob=await shrink(file,slot.doc?2200:slot.img?1280:1600,slot.img?0.75:0.82);
    return {blob,mime:'image/jpeg',ext:'jpg'};
  }
  const rnd=()=>Math.random().toString(36).slice(2,8);

  async function uid(client){const {data}=await client.auth.getSession();if(!data.session)throw Error('Login again and retry');return data.session.user.id.replace(/-/g,'')}
  // Storage upload with progress (XMLHttpRequest; supabase-js gives none). Falls back to supabase-js.
  async function put(client,path,blob,mime,it){
    let token='',base='',key='';
    try{const {data}=await client.auth.getSession();token=(data.session&&data.session.access_token)||'';base=String((client.storageUrl&&client.storageUrl.href)||'');key=client.supabaseKey||''}catch(e){}
    if(!token||!base||!key||typeof XMLHttpRequest==='undefined'){
      const up=await client.storage.from(BUCKET).upload(path,blob,{contentType:mime,upsert:false});
      if(up.error)throw Error('Upload failed: '+setupMsg(up.error));if(it)it.prog(blob.size,blob.size);return;
    }
    await new Promise((ok,bad)=>{
      const x=new XMLHttpRequest();x.open('POST',base.replace(/\/$/,'')+'/object/'+BUCKET+'/'+path.split('/').map(encodeURIComponent).join('/'));
      x.setRequestHeader('Authorization','Bearer '+token);x.setRequestHeader('apikey',key);x.setRequestHeader('x-upsert','false');
      x.setRequestHeader('Content-Type',mime);x.setRequestHeader('cache-control','max-age=3600');
      x.upload.onprogress=e=>{if(it&&e.lengthComputable)it.prog(e.loaded,e.total)};
      x.onload=()=>{if(x.status>=200&&x.status<300){if(it)it.prog(blob.size,blob.size);ok();return}
        let m='';try{const j=JSON.parse(x.responseText);m=j.message||j.error||''}catch(e){}bad(Error('Upload failed: '+setupMsg({message:m||('error '+x.status)})))};
      x.onerror=()=>bad(Error('Upload failed: no internet. Try again.'));x.onabort=()=>bad(Object.assign(Error('Cancelled'),{cancel:1}));
      if(it)it.abort=()=>x.abort();
      x.send(blob);
    });
  }
  async function upload(client,entity,id,slot,prep,file,it){
    const path=entity+'/'+id+'/'+slot.k+'/'+(await uid(client))+'-'+Date.now()+'-'+rnd()+'.'+prep.ext;
    if(it&&it.state==='cancel')throw Object.assign(Error('Cancelled'),{cancel:1});
    if(it)it.start();
    await put(client,path,prep.blob,prep.mime,it);
    if(it)it.abort=null; // stored: no cancel any more
    const r=await client.rpc('lwb_doc_add',{p_entity:entity,p_entity_id:String(id),p_doc_type:slot.k,p_path:path,p_file_name:String(file.name||'').slice(0,150)||null,p_mime:prep.mime,p_size:prep.blob.size||0,p_note:null});
    if(r.error){await client.storage.from(BUCKET).remove([path]).catch(()=>{});throw Error(setupMsg(r.error))}
    return {id:r.data,doc_type:slot.k,path,mime:prep.mime,file_name:file.name};
  }
  async function signed(client,paths){
    if(!paths.length)return new Map();
    const r=await client.storage.from(BUCKET).createSignedUrls(paths,3600);
    return new Map((r.data||[]).filter(x=>x.signedUrl).map(x=>[x.path,x.signedUrl]));
  }
  async function list(client,entity,ids){
    const r=await client.rpc('lwb_doc_list',{p_entity:entity,p_entity_ids:ids.map(String)});
    if(r.error)throw r.error;return r.data||[];
  }
  function viewer(url,isPdf,video){
    if(isPdf){window.open(url,'_blank','noopener');return}
    const v=document.createElement('div');v.className='ed-view';
    v.innerHTML='<div class="bar"><a class="ed-btn" target="_blank" rel="noopener">Open full</a><button type="button" class="ed-btn">Close ✕</button></div>'+(video?'<video controls playsinline autoplay></video>':'<img alt="Document">');
    v.querySelector(video?'video':'img').src=url;v.querySelector('a').href=url;
    v.onclick=e=>{if(e.target===v||e.target.tagName==='BUTTON')v.remove()};document.body.append(v);
  }

  /* ---------- upload sheet (Mohit, 19 Dec 2026, like the video he sent) ----------
   * One card for all uploads of the page: header (files · MB, 🔒 Secure), cloud that fills blue,
   * one row per file (thumbnail, name, "0.7 of 1.1 MB", row fills, ✓ / ✕ cancel), pill bar
   * "Uploading 2 of 3 · 54%". At the end the cloud turns green, "All files uploaded", Done. */
  const UP={items:[],el:null,raf:0,doneAt:0};
  const mb=b=>b>=1048576?(b/1048576).toFixed(1)+' MB':Math.max(1,Math.round(b/1024))+' KB';
  function upItem(p){
    // A new batch after a finished one starts a clean sheet.
    if(UP.items.length&&UP.items.every(i=>i.state!=='wait'&&i.state!=='up'))UP.items=[];
    const pdf=p.prep.mime==='application/pdf',vid=/^video\//.test(p.prep.mime);
    const it={id:rnd(),name:String((p.file&&p.file.name)||p.slot.l),slot:p.slot.s||p.slot.l.replace(/ \(.*\)$/,''),size:p.prep.blob.size||0,loaded:0,
      thumb:p.url||'',icon:pdf?'📄':vid?'🎥':'🖼',state:'wait',msg:'',abort:null,
      start(){it.state='up';upDraw()},prog(l,t){it.loaded=Math.min(l,t||it.size);upDraw()},
      ok(){it.state='ok';it.loaded=it.size;upDraw()},fail(m){it.state='fail';it.msg=m;upDraw()},
      cancel(){if(it.state!=='wait'&&it.state!=='up')return;if(it.state==='up'&&!it.abort)return;const a=it.abort;it.state='cancel';it.abort=null;if(a)a();upDraw()}};
    UP.items.push(it);upDraw();return it;
  }
  function upDraw(){if(!UP.raf)UP.raf=requestAnimationFrame(()=>{UP.raf=0;upRender()})}
  function upRender(){
    const items=UP.items;if(!items.length){if(UP.el)UP.el.remove();UP.el=null;return}
    if(!UP.el){UP.el=document.createElement('div');UP.el.className='eu-sheet';UP.el.setAttribute('role','status');UP.el.setAttribute('aria-live','polite');document.body.append(UP.el);
      UP.el.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;
        if(b.dataset.cx){const it=UP.items.find(i=>i.id===b.dataset.cx);if(it)it.cancel();return}
        if(b.dataset.a==='done'){UP.items=[];upRender()}})}
    const live=items.filter(i=>i.state!=='cancel'),total=live.reduce((a,i)=>a+i.size,0)||1,got=live.reduce((a,i)=>a+(i.state==='ok'?i.size:i.loaded),0);
    const running=items.some(i=>i.state==='wait'||i.state==='up'),okN=items.filter(i=>i.state==='ok').length,bad=items.filter(i=>i.state==='fail').length;
    const pct=running?Math.min(99,Math.round(got/total*100)):100,nowN=Math.min(live.length,okN+1);
    if(!running&&!UP.doneAt)UP.doneAt=Date.now();if(running)UP.doneAt=0;
    const state=running?'run':bad?'bad':'ok';
    const title=running?'Uploading files':bad?okN+' of '+live.length+' uploaded':okN?'All files uploaded':'Upload cancelled';
    const sub=running?live.length+' file'+(live.length>1?'s':'')+' · '+mb(total):bad?bad+' not uploaded. Remove and try again.':'just now';
    const row=i=>{const p=i.state==='ok'?100:i.size?Math.round(i.loaded/i.size*100):0;
      const meta=i.state==='wait'?'Up next':i.state==='up'?(i.loaded?mb(i.loaded)+' of '+mb(i.size):'Connecting…'):i.state==='ok'?mb(i.size)+' · uploaded':i.state==='cancel'?'Cancelled':esc(i.msg||'Failed');
      return '<div class="eu-row '+i.state+'" style="--p:'+p+'%"><div class="eu-th">'+(i.thumb?'<img alt="" src="'+esc(i.thumb)+'">':i.icon)+'</div>'+
        '<div class="eu-tx"><b>'+esc(i.name)+'</b><small>'+meta+' · '+esc(i.slot)+'</small></div>'+
        (i.state==='up'?'<span class="eu-pc">'+p+'%</span>':'')+(i.state==='ok'?'<span class="eu-ok">✓</span>':'')+(i.state==='fail'?'<span class="eu-bad">!</span>':'')+
        ((i.state==='wait'||(i.state==='up'&&i.abort))?'<button type="button" class="eu-cx" data-cx="'+i.id+'" aria-label="Cancel '+esc(i.name)+'">✕</button>':'')+'</div>'};
    UP.el.className='eu-sheet '+state;
    UP.el.innerHTML='<div class="eu-h"><div class="eu-t"><b>'+title+'</b><small>'+sub+'</small></div><span class="eu-pill">🔒 Secure</span></div>'+
      '<div class="eu-drop"><div class="eu-cloud" style="--p:'+pct+'%"><svg viewBox="0 0 64 44" aria-hidden="true"><defs><clipPath id="euc"><path d="M50 18.5A14 14 0 0 0 23.3 12 10.5 10.5 0 0 0 9 21.6 10 10 0 0 0 12 41h37a11.3 11.3 0 0 0 1-22.5z"/></clipPath></defs>'+
        '<path class="bg" d="M50 18.5A14 14 0 0 0 23.3 12 10.5 10.5 0 0 0 9 21.6 10 10 0 0 0 12 41h37a11.3 11.3 0 0 0 1-22.5z"/><rect class="fill" clip-path="url(#euc)" x="0" width="64" y="'+(44-44*pct/100)+'" height="44"/>'+
        (state==='run'?'<path class="ar" d="M32 34V19m-6.5 6.5L32 19l6.5 6.5"/>':state==='ok'?'<path class="ar" d="M24 27.5l5.5 5.5L41 21.5"/>':'<path class="ar" d="M32 20v8m0 5.5v.5"/>')+'</svg></div></div>'+
      '<div class="eu-rows">'+items.map(row).join('')+'</div>'+
      (running?'<div class="eu-bar"><i style="width:'+pct+'%"></i><span>Uploading '+nowN+' of '+live.length+' · '+pct+'%</span></div>':'<button type="button" class="eu-done" data-a="done">Done</button>');
  }

  function panel(o){
    css();
    const client=o.client,entity=o.entity,slots=slotsOf(entity,o.slots),canEdit=o.canEdit!==false,
      // Simple: one Upload button per slot (the phone's file chooser still offers the camera). Purchase bills (Mohit, 18 Nov 2026).
      simple=o.simple!=null?!!o.simple:entity==='PURCHASE_BILL',infoKeys=o.info?(INFO[entity]||[]):[];
    let id=o.id==null||o.id===''?null:String(o.id),files=[],pending=[],info={},infoLoaded=false,busy=0,err='';
    const root=document.createElement('div');root.className='ed-root'+(o.compact?' ed-compact':simple?' ed-simple':'');
    if(o.mount){o.mount.replaceChildren(root)}
    const pickers={};
    function picker(slot,cam,video){
      const i=document.createElement('input');i.type='file';i.hidden=true;
      i.accept=video?'video/*':slot.img?(slot.vid?'image/*,video/*':'image/*'):'image/*,application/pdf';if(cam)i.setAttribute('capture',slot.cam||'environment');
      if((slot.max||1)>1)i.multiple=true;
      i.onchange=()=>{const fl=[...i.files];i.value='';add(slot,fl)};root.append(i);return i;
    }
    function have(k){return files.filter(f=>f.doc_type===k).length+pending.filter(p=>p.slot.k===k).length}
    async function add(slot,fl){
      if(!fl.length)return;
      const room=(slot.max||1)-have(slot.k);
      if(room<=0&&(slot.max||1)===1&&id==null){pending=pending.filter(p=>p.slot.k!==slot.k)}
      else if(room<=0){toast(slot.l+': maximum '+(slot.max||1)+' file(s). Remove one first.','error');return}
      const now=[];
      for(const f of fl.slice(0,Math.max(1,room))){
        let prep;try{prep=await prepare(f,slot)}catch(e){toast(e.message,'error');continue}
        const p={slot,file:f,prep,url:prep.mime==='application/pdf'||/^video\//.test(prep.mime)?'':URL.createObjectURL(prep.blob),key:rnd()};
        pending.push(p);
        // Saved record: every chosen file is on the upload sheet at once ("Up next"), then sent one by one.
        if(id!=null){p.it=upItem(p);now.push(p)}
      }
      render();
      for(const p of now)await send(p);
      o.onChange&&o.onChange();
    }
    async function send(p){
      if(!p.it||p.it.state==='ok'||p.it.state==='fail'||p.it.state==='cancel')p.it=upItem(p);
      const it=p.it;busy++;render();
      try{const d=await upload(client,entity,id,p.slot,p.prep,p.file,it);pending=pending.filter(x=>x!==p);d.url=p.url;files.push(d);it.ok()}
      catch(e){if(e.cancel||it.state==='cancel'){pending=pending.filter(x=>x!==p);it.cancel()}else{p.fail=e.message;it.fail(e.message);toast(p.slot.l+': '+e.message,'error')}}
      finally{busy--;render()}
    }
    async function scan(slot){
      try{
        if(!window.ERPScan)await new Promise((ok,bad)=>{const sc=document.createElement('script');sc.src=SCAN_JS;sc.onload=ok;sc.onerror=()=>bad(Error('Scanner could not open. Check the internet and try again.'));document.head.append(sc)});
        const f=await ERPScan.open({title:'Scan · '+(slot.s||slot.l.replace(/ \(.*\)$/,''))});
        if(f)await add(slot,[f]);
      }catch(e){toast(e.message||String(e),'error')}
    }
    async function load(){
      files=[];err='';
      if(id==null){render();return}
      try{
        const rows=await list(client,entity,[id]);
        const urls=await signed(client,rows.filter(r=>r.mime!=='application/pdf'&&!isVid(r)).map(r=>r.path));
        files=rows.map(r=>({...r,url:urls.get(r.path)||''}));
        if(infoKeys.length&&!infoLoaded){const r=await client.rpc('lwb_doc_info_get',{p_entity:entity,p_entity_ids:[id]});if(!r.error){info=(r.data&&r.data[0]&&r.data[0].info)||{};infoLoaded=true}}
      }catch(e){err=setupMsg(e)}
      render();
    }
    async function remove(d){
      if(!await confirm('Remove this file?\n\n'+(slots.find(s=>s.k===d.doc_type)||{l:d.doc_type}).l+'\n\nThe file is kept in the record history (Admin can see it).'))return;
      const r=await client.rpc('lwb_doc_remove',{p_id:d.id});
      if(r.error){toast('Could not remove: '+setupMsg(r.error),'error');return}
      files=files.filter(x=>x!==d);render();o.onChange&&o.onChange();
    }
    function readInfo(){
      for(const k of infoKeys){const x=root.querySelector('[data-info="'+k+'"]');if(x)info[k]=cleanInfo(k,x.value)}
      return info;
    }
    function infoError(){
      readInfo();
      for(const k of infoKeys){const v=info[k];if(v&&INFO_CHECK[k]){const ok=INFO_CHECK[k](v);if(ok!==true)return ok}}
      return '';
    }
    function render(){
      if(infoKeys.length&&root.querySelector('[data-info]'))readInfo(); // keep what was typed
      const fileTile=(d,canX)=>{
        const pdf=d.mime==='application/pdf'||(d.prep&&d.prep.mime==='application/pdf');
        return '<div class="ed-f'+(d.prep&&id!=null?' wait':'')+'" data-k="'+esc(d.key||d.id)+'" title="'+esc(d.file_name||(d.file&&d.file.name)||'')+'">'+
          (pdf?'📄 PDF':isVid(d)?'🎥 Video':d.url?'<img alt="" src="'+esc(d.url)+'">':'🖼')+(canX?'<button type="button" class="x" data-x="'+esc(d.key||d.id)+'" aria-label="Remove">✕</button>':'')+'</div>';
      };
      root.innerHTML=(err?'<div class="ed-hint" style="color:#b42318">'+esc(err)+'</div>':'')+
        '<div class="ed-wrap">'+slots.map(s=>{
          const mine=files.filter(f=>f.doc_type===s.k),wait=pending.filter(p=>p.slot.k===s.k),n=mine.length+wait.length;
          const cls='ed-slot'+(s.req?' req':'')+(n?' ok':s.req?' miss':'');
          // Compact (Goods Inward): short name + icon-only buttons in one line.
          if(o.compact){const sl=s.s||s.l.replace(/ \(.*\)$/,''),camT='Camera: take a photo',pickT=s.img?'Gallery: choose photos':'Choose PDF / scan / photo';
            return '<div class="'+cls+'" title="'+esc(s.l)+'"><div class="ed-h"><span>'+esc(sl)+(s.req?' <span class="r">*</span>':'')+'</span>'+(n?'<small>✓ '+n+'</small>':'')+'</div>'+
              (n?'<div class="ed-files">'+mine.map(d=>fileTile(d,canEdit)).join('')+wait.map(p=>fileTile(p,canEdit)).join('')+'</div>':'')+
              (canEdit?'<button type="button" class="ed-btn" data-pick="'+s.k+'" title="'+pickT+'" aria-label="'+esc(sl)+': '+pickT+'">'+(s.img?'🖼':'📄')+'</button>'+
                (s.img?'<button type="button" class="ed-btn" data-cam="'+s.k+'" title="'+camT+'" aria-label="'+esc(sl)+': '+camT+'">📷</button>':
                  '<button type="button" class="ed-btn" data-scan="'+s.k+'" title="Scan with the camera (clean page, many pages = one PDF)" aria-label="'+esc(sl)+': Scan">📑</button>')+
                (s.vid?'<button type="button" class="ed-btn" data-vid="'+s.k+'" title="Record a video" aria-label="'+esc(sl)+': Record a video">🎥</button>':''):'')+
              (wait.some(p=>p.fail)?'<span class="ed-hint" style="color:#b42318">Not uploaded</span>':'')+'</div>';}
          if(simple)return '<div class="'+cls+'"><div class="ed-h"><span>'+esc(s.s||s.l)+'</span>'+(n?'<small>✓ '+n+'</small>':'')+'</div>'+
            (n?'<div class="ed-files">'+mine.map(d=>fileTile(d,canEdit)).join('')+wait.map(p=>fileTile(p,canEdit)).join('')+'</div>':'')+
            (canEdit?'<div class="ed-btns"><button type="button" class="ed-btn up" data-pick="'+s.k+'">'+esc(s.u||'⬆ Upload')+'</button>'+(s.img?'':'<button type="button" class="ed-btn" data-scan="'+s.k+'">📑 Scan</button>')+'</div>':'')+
            (wait.some(p=>p.fail)?'<div class="ed-hint" style="color:#b42318">Not uploaded. Remove and try again.</div>':'')+
            (id==null&&wait.length?'<div class="ed-hint">Will upload when you Save.</div>':'')+'</div>';
          return '<div class="'+cls+'"><div class="ed-h"><span>'+esc(s.l)+(s.req?' <span class="r">*</span>':'')+'</span><small>'+(n?'✓ '+n:s.req?'Required':s.want?'Recommended':'Optional')+'</small></div>'+
            (n?'<div class="ed-files">'+mine.map(d=>fileTile(d,canEdit)).join('')+wait.map(p=>fileTile(p,canEdit)).join('')+'</div>':'')+
            // Documents (not photo slots): 📑 Scan = camera + straight clean page (erp-scan.js) instead of a plain camera photo.
            (canEdit?'<div class="ed-btns">'+(s.img?'<button type="button" class="ed-btn" data-cam="'+s.k+'">📷 Camera</button>':'<button type="button" class="ed-btn" data-scan="'+s.k+'">📑 Scan</button>')+(s.vid?'<button type="button" class="ed-btn" data-vid="'+s.k+'">🎥 Video</button>':'')+
              '<button type="button" class="ed-btn" data-pick="'+s.k+'">'+(s.img?'🖼 Gallery':s.doc?'📄 PDF / Photo':'📎 Photo / PDF')+'</button></div>':'')+
            (wait.some(p=>p.fail)?'<div class="ed-hint" style="color:#b42318">Not uploaded. Remove and try again.</div>':'')+
            (id==null&&wait.length?'<div class="ed-hint">Will upload when you Save.</div>':'')+'</div>';
        }).join('')+'</div>'+
        (infoKeys.length?'<div class="ed-info">'+infoKeys.map(k=>'<div><label>'+esc(INFO_L[k][0])+'</label><input data-info="'+k+'" maxlength="60" placeholder="'+esc(INFO_L[k][1])+'" value="'+esc(info[k]||'')+'"'+(canEdit?'':' disabled')+(k==='aadhaar_no'||k==='bank_account'?' inputmode="numeric"':'')+'></div>').join('')+'</div>':'')+
        (busy?'<div class="ed-hint">Uploading…</div>':'');
      for(const s of slots){if(!pickers[s.k]){pickers[s.k]={cam:picker(s,true),pick:picker(s,false),...(s.vid?{vid:picker(s,true,true)}:{})}}else{root.append(...Object.values(pickers[s.k]))}}
    }
    root.addEventListener('click',e=>{
      const b=e.target.closest('button,.ed-f');if(!b||!root.contains(b))return;
      if(b.dataset.cam){pickers[b.dataset.cam].cam.click();return}
      if(b.dataset.pick){pickers[b.dataset.pick].pick.click();return}
      if(b.dataset.vid){pickers[b.dataset.vid].vid.click();return}
      if(b.dataset.scan){const sl=slots.find(x=>x.k===b.dataset.scan);if(sl)scan(sl);return}
      if(b.dataset.x){e.stopPropagation();const k=b.dataset.x,p=pending.find(x=>x.key===k);
        if(p){pending=pending.filter(x=>x!==p);render();o.onChange&&o.onChange();return}
        const d=files.find(x=>String(x.id)===k);if(d)remove(d);return}
      if(b.classList.contains('ed-f')){const k=b.dataset.k,d=files.find(x=>String(x.id)===k)||pending.find(x=>x.key===k);if(!d)return;
        const pdf=d.mime==='application/pdf'||(d.prep&&d.prep.mime==='application/pdf');
        if(isVid(d)){if(d.path)client.storage.from(BUCKET).createSignedUrl(d.path,3600).then(r=>{if(r.data)viewer(r.data.signedUrl,false,true)});else if(d.prep)viewer(URL.createObjectURL(d.prep.blob),false,true);return}
        if(d.url){viewer(d.url,false);return}
        if(pdf&&d.path){client.storage.from(BUCKET).createSignedUrl(d.path,3600).then(r=>{if(r.data)viewer(r.data.signedUrl,true)});return}
        if(pdf&&d.prep){viewer(URL.createObjectURL(d.prep.blob),true)}}
    });
    load();
    return {
      el:root,
      get id(){return id},
      missing(){return slots.filter(s=>s.req&&!have(s.k)).map(s=>s.l)},
      count(){return files.length+pending.length},
      has(k){return have(k)},
      busy(){return busy>0},
      infoError,
      async setId(newId){id=newId==null?null:String(newId);pending=[];infoLoaded=false;info={};await load()},
      // After the record is saved: upload waiting files + save the details. Returns a list of problems ('' = all fine).
      async flush(newId){
        if(newId!=null)id=String(newId);
        if(id==null)return 'Record not saved yet';
        const bad=[];
        const list=pending.slice();for(const p of list){p.fail='';p.it=upItem(p)}
        for(const p of list){await send(p);if(p.fail)bad.push(p.slot.l+': '+p.fail)}
        if(infoKeys.length&&canEdit){const ie=infoError();if(ie)bad.push(ie);else{
          const r=await client.rpc('lwb_doc_info_save',{p_entity:entity,p_entity_id:id,p_info:readInfo()});if(r.error)bad.push('Details not saved: '+setupMsg(r.error))}}
        render();return bad.join('\n');
      },
      reload:load
    };
  }

  function open(o){
    css();
    return new Promise(done=>{
      const back=document.createElement('div');back.className='ed-back';
      back.innerHTML='<div class="ed-pop" role="dialog" aria-modal="true"><div class="ed-pop-h"><h3></h3><div class="ed-btns">'+(o.download?'<button type="button" class="ed-btn" data-a="dl">⬇ Download</button>':'')+(o.info&&o.canEdit!==false?'<button type="button" class="ed-btn main" data-a="save">Save details</button>':'')+'<button type="button" class="ed-btn" data-a="close">Close ✕</button></div></div><div class="ed-body"></div></div>';
      back.querySelector('h3').textContent=o.title||'Documents & photos';
      document.body.append(back);
      const p=panel({...o,mount:back.querySelector('.ed-body')});
      const close=()=>{back.remove();done(p)};
      back.addEventListener('click',async e=>{
        const a=e.target.dataset&&e.target.dataset.a;
        if(e.target===back||a==='close'){if(p.busy()){toast('Upload in progress, please wait.','error');return}close();return}
        // Download: one file as it is, more files as one ZIP (o.download = file name without extension).
        if(a==='dl'){const b=e.target;b.disabled=true;
          try{const keys=new Set(slotsOf(o.entity,o.slots).map(s=>s.k));const n=await zip(o.client,o.entity,[o.id],{types:[...keys],name:String(o.download===true?'files':o.download),single:true,
              label:r=>String(o.download===true?'file':o.download)+'-'+r.doc_type.toLowerCase()});
            toast(n?(n===1?'File downloaded.':n+' files downloaded in one ZIP.'):'Nothing uploaded yet.',n?'success':'error')}
          catch(er){toast('Download failed: '+(er.message||er),'error')}finally{b.disabled=false}return}
        if(a==='save'){e.target.disabled=true;const bad=await p.flush();e.target.disabled=false;toast(bad||'Details saved.',bad?'error':'success')}
      });
    });
  }

  async function summary(client,entity){
    const r=await client.rpc('lwb_doc_summary',{p_entity:entity});
    if(r.error)return null;
    return new Map((r.data||[]).map(x=>[String(x.entity_id),new Set(x.doc_types||[])]));
  }
  // types: Set of doc types of one record (null = documents not set up -> '').
  function badge(entity,types,keys){
    if(!types)return '';
    const sl=slotsOf(entity,keys),miss=sl.filter(s=>s.req&&!types.has(s.k)).map(s=>s.l.replace(/ \(.*\)$/,'')),want=sl.filter(s=>s.want&&!types.has(s.k)).map(s=>s.l.replace(/ \(.*\)$/,''));
    return miss.map(m=>'<span class="ed-tag bad">'+esc(m)+' missing</span>').join('')+want.map(m=>'<span class="ed-tag warn">No '+esc(m.toLowerCase())+'</span>').join('')+
      (types.size&&!miss.length?'<span class="ed-tag ok">📎 '+types.size+' doc type'+(types.size>1?'s':'')+'</span>':'');
  }
  // Required or recommended slots a record does not have yet (list counts / "Documents missing" filter).
  function missingOf(entity,types,keys){if(!types)return [];return slotsOf(entity,keys).filter(s=>(s.req||s.want)&&!types.has(s.k)).map(s=>s.l)}
  async function avatars(client,entity,ids){
    const out=new Map();if(!ids.length)return out;
    try{
      const rows=(await list(client,entity,ids)).filter(r=>(r.doc_type==='PHOTO'||r.doc_type==='SHOP')&&r.mime!=='application/pdf');
      const first=new Map();for(const r of rows)if(!first.has(String(r.entity_id)))first.set(String(r.entity_id),r.path);
      const urls=await signed(client,[...first.values()]);
      for(const [k,p] of first)if(urls.get(p))out.set(k,urls.get(p));
    }catch(e){}
    return out;
  }
  /* ---------- ZIP download (no compression: photos / videos / PDF are compressed already) ---------- */
  const CRC=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c>>>0}return t})();
  const crc32=u=>{let c=0xFFFFFFFF;for(let i=0;i<u.length;i++)c=CRC[(c^u[i])&255]^(c>>>8);return (c^0xFFFFFFFF)>>>0};
  function zipBlob(entries){ // entries: [{name, data: Uint8Array}]
    const enc=new TextEncoder(),parts=[],dir=[];let off=0;
    const d=new Date(),dt=((d.getHours()<<11)|(d.getMinutes()<<5)|(d.getSeconds()>>1))&0xFFFF,dd=(((d.getFullYear()-1980)<<9)|((d.getMonth()+1)<<5)|d.getDate())&0xFFFF;
    for(const e of entries){
      const nm=enc.encode(e.name),crc=crc32(e.data),sz=e.data.length;
      const h=new DataView(new ArrayBuffer(30));
      h.setUint32(0,0x04034b50,true);h.setUint16(4,20,true);h.setUint16(6,0x0800,true);h.setUint16(8,0,true);h.setUint16(10,dt,true);h.setUint16(12,dd,true);
      h.setUint32(14,crc,true);h.setUint32(18,sz,true);h.setUint32(22,sz,true);h.setUint16(26,nm.length,true);h.setUint16(28,0,true);
      parts.push(h.buffer,nm,e.data);
      const c=new DataView(new ArrayBuffer(46));
      c.setUint32(0,0x02014b50,true);c.setUint16(4,20,true);c.setUint16(6,20,true);c.setUint16(8,0x0800,true);c.setUint16(10,0,true);c.setUint16(12,dt,true);c.setUint16(14,dd,true);
      c.setUint32(16,crc,true);c.setUint32(20,sz,true);c.setUint32(24,sz,true);c.setUint16(28,nm.length,true);c.setUint32(42,off,true);
      dir.push(c.buffer,nm);off+=30+nm.length+sz;
    }
    const dsz=dir.reduce((a,x)=>a+x.byteLength,0),end=new DataView(new ArrayBuffer(22));
    end.setUint32(0,0x06054b50,true);end.setUint16(8,entries.length,true);end.setUint16(10,entries.length,true);end.setUint32(12,dsz,true);end.setUint32(16,off,true);
    return new Blob([...parts,...dir,end.buffer],{type:'application/zip'});
  }
  // Files of some records in one ZIP. o.types: doc types to take (default all), o.label(row, n): file name without extension.
  // Returns the number of files (0 = nothing found, nothing downloaded).
  async function zip(client,entity,ids,o={}){
    const rows=(await list(client,entity,ids.map(String))).filter(r=>!o.types||o.types.includes(r.doc_type));
    if(!rows.length)return 0;
    const urls=await signed(client,rows.map(r=>r.path)),seen=new Map(),entries=[];
    for(const r of rows){
      const u=urls.get(r.path);if(!u)continue;
      const res=await fetch(u);if(!res.ok)throw Error('Could not download '+(r.file_name||r.path));
      const ext=(r.path.match(/\.([a-z0-9]+)$/i)||[,'bin'])[1];
      let base=String(o.label?o.label(r):r.doc_type).replace(/[\\/:*?"<>|]+/g,'-').slice(0,80)||'file';
      const n=(seen.get(base)||0)+1;seen.set(base,n);
      entries.push({name:base+'-'+n+'.'+ext,data:new Uint8Array(await res.arrayBuffer())});
    }
    if(!entries.length)return 0;
    // o.single: one file is downloaded as it is (no ZIP).
    const one=o.single&&entries.length===1,a=document.createElement('a');
    a.href=URL.createObjectURL(one?new Blob([entries[0].data]):zipBlob(entries));a.download=one?(o.name||'file')+'.'+entries[0].name.split('.').pop():(o.name||'files')+'.zip';
    document.body.append(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},4000);
    return entries.length;
  }
  window.ERPDocs={panel,open,summary,badge,missingOf,avatars,zip,zipBlob,slots:slotsOf,strict:e=>!!STRICT[e],BUCKET,css};
})();
