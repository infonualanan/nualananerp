const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {JSDOM}=require('jsdom');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const source=html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
const responsive=html.match(/<script id="erp-responsive-behavior">([\s\S]*?)<\/script>/)[1];
const modulePromise=import(pathToFileURL(path.join(__dirname,'..','payments-ui.mjs')).href);
const wait=async(predicate)=>{for(let n=0;n<1500;n++){await new Promise(r=>setTimeout(r,1));if(!predicate||predicate())return;}throw new Error('UI operation did not finish');};
const root=()=>({docNo:'SO-2026-001',prefix:'SO',docName:'ใบสั่งขาย (SALES ORDER)',inputDate:'2026-10-25',dateStr:'25 ต.ค. 2569',grandTotal:60000,subtotal:56074.77,vat:3925.23,currency:'THB',customerName:'บริษัททดสอบ',customerAddr:'ที่อยู่ลูกค้า',customerTaxId:'0000000000000',items:[{code:'P001',name:'ขิงแปรรูป',qty:2400,unit:'ซอง',price:25,total:60000,discVal:0}],isRevenue:false});
async function setup(t,extra=[]){const mod=await modulePromise;const dom=new JSDOM(html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,''),{runScripts:'outside-only',pretendToBeVisual:true,url:'https://offline.test/'});t.after(()=>dom.window.close());const w=dom.window,$=id=>w.document.getElementById(id);w.matchMedia=()=>({matches:false,addEventListener(){}});w.HTMLElement.prototype.scrollIntoView=function(){};w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;};w.createPaymentsController=mod.createPaymentsController;const DateOriginal=w.Date;w.Date=class extends DateOriginal{constructor(...args){super(...(args.length?args:['2026-10-29T05:00:00Z']));}static now(){return DateOriginal.parse('2026-10-29T05:00:00Z');}};
 const data=[root(),...extra],records=new Map(data.map(d=>['documents/'+d.docNo,structuredClone(d)]));let deny=false;
 const snap=ref=>({exists:()=>records.has(ref),data:()=>structuredClone(records.get(ref))});
 w.fakeGet=async ref=>snap(ref);w.fakeGetAll=async()=>({docs:[...records.entries()].filter(([key])=>key.startsWith('documents/')).map(([key])=>({id:key.slice(10),data:()=>structuredClone(records.get(key))}))});
 w.fakeTransaction=async(_db,fn)=>{const writes=[];let written=false;const tx={get:async ref=>{assert.equal(written,false);return snap(ref);},set:(ref,value,options)=>{written=true;writes.push([ref,value,!!options?.merge]);},update:(ref,value)=>{written=true;writes.push([ref,value,true]);}};const result=await fn(tx);if(deny){const e=new Error('permission-denied');e.code='permission-denied';throw e;}for(const [ref,value,merge]of writes)records.set(ref,structuredClone(merge?{...records.get(ref),...value}:value));return result;};
 w.eval(responsive);let code=source.replace(/^\s*import .*?;\s*$/gm,'');const start=code.indexOf('        // --- Firebase Configuration & Initialization ---'),end=code.indexOf('        // Login Feature',start);code=code.slice(0,start)+`const auth={},db={},appId='test';let currentUser={uid:'test-user',getIdToken:async()=>'firebase.test.token'},firebaseUnsubscribers=[];const getUserDoc=(name,id)=>name+'/'+id,getUserCol=name=>name;const getDoc=window.fakeGet,getDocsFromServer=window.fakeGetAll,runTransaction=window.fakeTransaction,serverTimestamp=()=> 'server-time';const setDoc=async()=>{},deleteDoc=async()=>{};`+code.slice(end);
 w.eval(code+`\ndatabase=${JSON.stringify(data)};companyProfileLoaded=true;companyProfile={nameTh:'บริษัท ณ วันออก',nameEn:'Issuer',taxId:'0000000000000',branch:'00000',addressTh:'ที่อยู่ตัวอย่าง',phone:'',logo:''};$('login-screen').style.display='none';$('main-app').style.display='flex';window.paymentTest={getDocs:()=>database,getController:()=>paymentsController,updateAllStatuses,updateDashboard,generateVatReport,changeCompany:()=>companyProfile.nameTh='บริษัทเปลี่ยนชื่อ'};`);
 w.openPaymentWorkspace('SO-2026-001');await wait(()=>!w.paymentTest.getController().busy);return {w,$,records,setDeny:v=>deny=v};}
async function activate(e){const {$,w}=e;$('pp-mode').value='domestic-vat7';$('pp-setup-due').value='2026-11-15';$('pp-setup-verified').checked=true;$('pp-setup').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await wait(()=>!w.paymentTest.getController().busy);assert.equal($('pp-workspace').hidden,false,$('pp-message').textContent);}
async function pay(e,amount,reference){const {$,w}=e;$('pp-amount').value=String(amount);$('pp-reference').value=reference;$('pp-proof-note').value='รายการธนาคารตรวจสอบแล้ว';$('pp-verified').checked=true;$('pp-payment-form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));assert.equal($('pp-review').hidden,false,$('pp-message').textContent);$('pp-confirm').click();await wait(()=>!w.paymentTest.getController().busy);assert.equal($('pp-review').hidden,true,$('pp-message').textContent);}
test('full ERP flow keeps partial status, issues linked documents, and reports tax and revenue once',async t=>{const e=await setup(t),{$,w}=e;await activate(e);await pay(e,36000,'BANK-1');assert.equal($('pp-paid').textContent,'36,000.00');assert.equal($('pp-balance').textContent,'24,000.00');let order=w.paymentTest.getDocs().find(d=>d.docNo==='SO-2026-001');assert.equal(order.status,'partial');assert.match($('dash-total-revenue').textContent,/0\.00/);assert.equal($('pp-paper-title').textContent.includes('ใบเสร็จ'),true);$('pp-deliver').click();$('pp-confirm').click();await wait(()=>!w.paymentTest.getController().busy);assert.equal($('pp-paid').textContent,'36,000.00');assert.match($('pp-paper-title').textContent,/ใบกำกับภาษี/);assert.match($('dash-total-revenue').textContent,/60,000\.00/);$('vat-month-filter').value='2026-10';$('vat-type-filter').value='output';w.generateVatReport();assert.equal($('vat-total-vat').textContent,'3,925.23');await pay(e,12000,'BANK-2');await pay(e,12000,'BANK-3');assert.equal($('pp-balance').textContent,'0.00');assert.equal($('pp-complete').hidden,false);order=w.paymentTest.getDocs().find(d=>d.docNo==='SO-2026-001');assert.equal(order.status,'paid');w.generateVatReport();assert.equal($('vat-total-vat').textContent,'3,925.23');assert.match($('dash-total-revenue').textContent,/60,000\.00/);assert.equal(w.paymentTest.getDocs().filter(d=>d.paymentManaged?.kind==='receipt').length,2);});
test('A4 preview retains issuer snapshot and shows actual receipt amount with no second VAT row',async t=>{const e=await setup(t),{$,w}=e;await activate(e);await pay(e,36000,'BANK-1');$('pp-deliver').click();$('pp-confirm').click();await wait(()=>!w.paymentTest.getController().busy);await pay(e,12000,'BANK-2');w.paymentTest.changeCompany();$('pp-a4').click();assert.equal($('preview-company-name').textContent,'บริษัท ณ วันออก');assert.equal($('preview-grandtotal').textContent,'12,000.00 THB');assert.equal($('preview-lbl-grand').textContent,'รับชำระครั้งนี้');assert.equal($('preview-vat-row').classList.contains('hidden'),true);assert.match($('preview-payment-summary').textContent,/48,000\.00 THB/);assert.match($('preview-payment-summary').textContent,/12,000\.00 THB/);assert.equal($('paper-preview').style.width,'210mm');});
test('failed writes keep the draft and retry creates exactly one receipt',async t=>{const e=await setup(t),{$,w}=e;await activate(e);e.setDeny(true);$('pp-amount').value='18000';$('pp-reference').value='BANK-1';$('pp-proof-note').value='รายละเอียด';$('pp-verified').checked=true;$('pp-payment-form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));$('pp-confirm').click();await wait(()=>!w.paymentTest.getController().busy);assert.equal($('pp-review').hidden,false);assert.equal($('pp-amount').value,'18000');assert.equal($('pp-confirm').disabled,false);assert.match($('pp-message').textContent,/ไม่มีสิทธิ์/);assert.equal(w.paymentTest.getDocs().length,1);e.setDeny(false);$('pp-confirm').click();await wait(()=>!w.paymentTest.getController().busy);assert.equal($('pp-review').hidden,true);assert.equal(w.paymentTest.getDocs().filter(d=>d.prefix==='RETAX').length,1);assert.equal($('pp-paid').textContent,'18,000.00');});
test('issuing a commercial invoice changes neither cash nor old receipt snapshots',async t=>{const e=await setup(t),{$,w}=e;await activate(e);await pay(e,18000,'BANK-1');const first=w.paymentTest.getDocs().find(d=>d.paymentManaged?.kind==='advance');const before=JSON.stringify(first);$('pp-invoice').click();$('pp-confirm').click();await wait(()=>!w.paymentTest.getController().busy);assert.equal($('pp-paid').textContent,'18,000.00');assert.equal($('pp-balance').textContent,'42,000.00');assert.match($('pp-paper-title').textContent,/ใบแจ้งหนี้/);assert.equal(JSON.stringify(w.paymentTest.getDocs().find(d=>d.docNo===first.docNo)),before);});

test('a custom percent bills against the full order, checks the balance, and preserves manual amount entry',async t=>{
 const sample=root(),order={...sample,docNo:'INV-TEST-23500',prefix:'INV',grandTotal:23500,subtotal:21962.62,vat:1537.38,items:[{...sample.items[0],qty:100,price:235,total:23500}]};
 const e=await setup(t,[order]),{$,w}=e;w.openPaymentWorkspace(order.docNo);await activate(e);await pay(e,14100,'FIRST-TRANSFER');
 const set=(id,value)=>{$(id).value=value;$(id).dispatchEvent(new w.Event('input',{bubbles:true}));};
 $('pp-invoice-half').click();assert.equal($('pp-invoice-percent').value,'50');assert.equal($('pp-invoice-amount').value,'11750.00');
 assert.equal($('pp-invoice').disabled,true);assert.match($('pp-percent-status').textContent,/เกินยอดคงเหลือ.*9,400\.00/);
 set('pp-invoice-percent','101');assert.equal($('pp-invoice').disabled,true);assert.equal($('pp-invoice-amount').value,'');
 set('pp-invoice-amount','9000');assert.equal($('pp-invoice-percent').value,'');assert.equal($('pp-invoice').disabled,false);
 set('pp-invoice-percent','40');assert.equal($('pp-invoice-amount').value,'9400.00');assert.equal($('pp-invoice').disabled,false);
 $('pp-invoice').click();assert.equal($('pp-review').hidden,false);assert.match($('pp-paper-lines').textContent,/ยอดเอกสาร9,400\.00/);
 assert.equal(w.paymentTest.getDocs().filter(d=>d.paymentManaged?.kind==='invoice').length,0);
 $('pp-confirm').click();await wait(()=>!w.paymentTest.getController().busy);
 assert.equal(w.paymentTest.getDocs().find(d=>d.paymentManaged?.kind==='invoice').grandTotal,9400);
 assert.equal($('pp-paid').textContent,'14,100.00');assert.equal($('pp-balance').textContent,'9,400.00');
});

async function attachSlip({$,w}, name='slip.png'){
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR2oAAAAASUVORK5CYII=','base64');
 Object.defineProperty($('pp-file'),'files',{value:[new w.File([png],name,{type:'image/png'})],configurable:true});
 $('pp-file').dispatchEvent(new w.Event('change',{bubbles:true}));
 await wait(()=>!$('pp-slip-read').disabled);
}

test('a slip is read only on request and an unambiguous reference fills the form without posting payment',async t=>{
 const e=await setup(t),{$,w,records}=e;await activate(e);
 const before=JSON.stringify([...records]),date=$('pp-date').value;
 const calls=[];let extracted={status:'found',reference:'000117-A5'};
 w.fetch=async(url,options)=>{const body=JSON.parse(options.body);calls.push({url,options,body});return {ok:true,json:async()=>({requestId:body.requestId,extraction:extracted})};};
 $('pp-amount').value='18000';
 await attachSlip(e);assert.equal(calls.length,0);
 $('pp-slip-read').click();await wait(()=>$('pp-slip-read').getAttribute('aria-busy')==='false');
 assert.equal(calls[0].url,'/api/accounting-read');assert.equal(calls[0].body.mode,'payment-slip');assert.equal(calls[0].options.headers.Authorization,'Bearer firebase.test.token');
 assert.equal($('pp-reference').value,'000117-A5');assert.equal($('pp-amount').value,'18000');assert.equal($('pp-date').value,date);
 assert.equal($('pp-review').hidden,true);assert.equal(JSON.stringify([...records]),before);
 await attachSlip(e,'another.png');assert.equal($('pp-reference').value,'');
 extracted={status:'unclear',reference:null};
 $('pp-slip-read').click();await wait(()=>$('pp-slip-read').getAttribute('aria-busy')==='false');
 assert.equal($('pp-reference').value,'');assert.match($('pp-slip-status').textContent,/ไม่ชัด/);
});

test('a delayed AI read cannot replace a manual reference or fill from a previous attachment',async t=>{
 const e=await setup(t),{$,w}=e;await activate(e);
 const reads=[];
 w.fetch=(_url,options)=>new Promise(resolve=>reads.push({
  respond:value=>resolve({ok:true,json:async()=>({requestId:JSON.parse(options.body).requestId,extraction:{status:'found',reference:value}})}),
  signal:options.signal
 }));
 await attachSlip(e);$('pp-slip-read').click();await wait(()=>reads.length===1);
 $('pp-reference').value='MANUAL-01';$('pp-reference').dispatchEvent(new w.Event('input',{bubbles:true}));
 reads[0].respond('OTHER-001');await wait(()=>$('pp-slip-read').getAttribute('aria-busy')==='false');
 assert.equal($('pp-reference').value,'MANUAL-01');assert.match($('pp-slip-status').textContent,/เก็บเลขที่คุณกรอกไว้/);
 $('pp-slip-read').click();await wait(()=>reads.length===2);
 await attachSlip(e,'new-slip.png');
 assert.equal(reads[1].signal.aborted,true);
 reads[1].respond('OLD-00001');await wait();
 assert.equal($('pp-reference').value,'MANUAL-01');assert.match($('pp-slip-status').textContent,/แนบสลิปแล้ว/);
});
test('a legacy paid record cannot bypass reconciliation when activating the workspace',async t=>{const old={docNo:'RETAX-OLD',prefix:'RETAX',docName:'เก่า',refDocManual:'SO-2026-001',grandTotal:18000,subtotal:16822.43,vat:1177.57,items:[],isRevenue:true};const e=await setup(t,[old]),{$,w}=e;$('pp-mode').value='domestic-vat7';$('pp-setup-due').value='2026-11-15';$('pp-setup-verified').checked=true;$('pp-setup').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await wait(()=>!w.paymentTest.getController().busy);assert.match($('pp-message').textContent,/กระทบยอด/);assert.equal(e.records.get('documents/SO-2026-001').paymentLedger,undefined);});
async function reviewCorrection(e,reason='ออกเอกสารผิด') {const {$,w}=e;$('pp-correction-reason').value=reason;$('pp-correction-verified').checked=true;$('pp-correction-form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));assert.equal($('pp-review').hidden,false,$('pp-message').textContent);$('pp-confirm').click();await wait(()=>!w.paymentTest.getController().busy);assert.equal($('pp-review').hidden,true,$('pp-message').textContent);}
test('trash in the actual library opens cancellation, retains the original receipt and removes its VAT from reports',async t=>{
 const e=await setup(t),{$,w}=e;await activate(e);await pay(e,30000,'BANK-WRONG');const receipt=w.paymentTest.getDocs().find(d=>d.paymentManaged?.kind==='advance');w.switchTab('document-list');w.deleteDocument(receipt.docNo);
 assert.equal($('pp-correction-form').hidden,false);assert.match($('pp-correction-title').textContent,/ยกเลิก/);await reviewCorrection(e);
 assert.equal($('pp-paid').textContent,'0.00');assert.equal($('pp-balance').textContent,'60,000.00');assert.equal(e.records.get('documents/'+receipt.docNo).status,'cancelled');assert.match($('document-table-body').textContent,/ยกเลิกแล้ว/);
 $('vat-month-filter').value='2026-10';w.generateVatReport();assert.equal($('vat-total-vat').textContent,'0.00');w.previewDocument(receipt.docNo);assert.equal($('preview-cancelled-banner').classList.contains('hidden'),false);assert.match($('preview-cancelled-banner').textContent,/ออกเอกสารผิด/);
});
test('pencil in the actual library corrects a payment and replaces its document without counting both receipts',async t=>{
 const e=await setup(t),{$,w}=e;await activate(e);await pay(e,60000,'BANK-WRONG');const old=w.paymentTest.getDocs().find(d=>d.paymentManaged?.kind==='advance');w.switchTab('document-list');w.editDocument(old.docNo);
 assert.equal($('pp-correction-form').hidden,false);assert.equal($('pp-correction-fields').hidden,false);$('pp-correction-amount').value='30000';await reviewCorrection(e,'ยอดที่รับจริงคือ 30000');
 assert.equal($('pp-paid').textContent,'30,000.00');assert.equal($('pp-balance').textContent,'30,000.00');const active=w.paymentTest.getDocs().filter(d=>d.paymentManaged?.kind==='advance'&&d.status!=='cancelled');assert.equal(active.length,1);assert.equal(active[0].grandTotal,30000);assert.notEqual(active[0].docNo,old.docNo);
 $('vat-month-filter').value='2026-10';w.generateVatReport();assert.equal($('vat-total-vat').textContent,'1,962.62');assert.equal($('pp-payment-form').hidden,false);
});
test('an invoice can be replaced with a 50% request, cancelled independently, and never changes received cash',async t=>{
 const e=await setup(t),{$,w}=e;await activate(e);$('pp-invoice').click();$('pp-confirm').click();await wait(()=>!w.paymentTest.getController().busy);const invoice=w.paymentTest.getDocs().find(d=>d.paymentManaged?.kind==='invoice');w.editDocument(invoice.docNo);$('pp-correction-amount').value='30000';await reviewCorrection(e);
 assert.equal($('pp-paid').textContent,'0.00');assert.equal($('pp-balance').textContent,'60,000.00');const replacement=w.paymentTest.getDocs().find(d=>d.paymentCorrection?.replaces===invoice.docNo);assert.equal(replacement.grandTotal,30000);
 $('pp-void-issued').click();await reviewCorrection(e);assert.equal(e.records.get('documents/'+replacement.docNo).status,'cancelled');assert.equal($('pp-paid').textContent,'0.00');
});
test('an unused activated source can be cancelled then loaded into the ordinary form for correction',async t=>{
 const e=await setup(t),{$,w}=e;await activate(e);w.editDocument('SO-2026-001');await reviewCorrection(e);assert.equal(e.records.get('documents/SO-2026-001').status,'cancelled');assert.equal($('tab-create-doc').classList.contains('active'),true);assert.equal($('doc-type').value,'SO');assert.equal($('doc-ref-manual').value,'SO-2026-001');
 assert.match($('document-table-body').textContent,/ยกเลิกแล้ว/);assert.equal(w.document.querySelector('[data-open-payment="SO-2026-001"]'),null);
});
test('correction failures preserve the form, drafts and original documents until a successful retry',async t=>{
 const e=await setup(t),{$,w}=e;await activate(e);await pay(e,30000,'BANK-WRONG');const receipt=w.paymentTest.getDocs().find(d=>d.paymentManaged?.kind==='advance');w.deleteDocument(receipt.docNo);$('pp-correction-reason').value='ผิด';$('pp-correction-verified').checked=true;$('pp-correction-form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
 e.setDeny(true);$('pp-confirm').click();await wait(()=>!w.paymentTest.getController().busy);assert.equal($('pp-review').hidden,false);assert.equal(e.records.get('documents/'+receipt.docNo).status,'paid');assert.equal($('pp-correction-reason').value,'ผิด');e.setDeny(false);$('pp-confirm').click();await wait(()=>!w.paymentTest.getController().busy);assert.equal(e.records.get('documents/'+receipt.docNo).status,'cancelled');
});
