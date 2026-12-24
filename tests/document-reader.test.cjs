const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const mod=import('../server/document-reader.mjs');
const bytes=fs.readFileSync(path.join(__dirname,'../assets/ocr-connection-test.png'));
const data={readable:true,documentType:'tax_invoice',documentNo:'TEST-001',documentDate:'2026-11-01',currency:'THB',sellerName:'ตัวอย่าง',sellerTaxId:null,sellerBranch:null,sellerAddress:null,buyerName:null,buyerTaxId:null,buyerBranch:null,buyerAddress:null,priceBasis:'EXC',vatRate:'7',discount:'0',subtotal:'6625.00',vat:'463.75',grandTotal:'7088.75',items:[{name:'สติ๊กเกอร์',quantity:'265',unit:'แผ่น',unitPrice:'25',discount:'0',lineTotal:'6625'}],warnings:[]};
async function fixture(overrides={},output=data){const {createDocumentReader}=await mod;let calls=0,last;
 const deps={verifyToken:async token=>{assert.equal(token,'firebase.token');return {uid:'owner'};},getGatewayToken:async()=> 'server-oidc',allowedUids:()=>['owner'],sampleFile:async()=>({mimeType:'image/png',filename:'test.png',data:bytes.toString('base64')}),fetchImpl:async(url,options)=>{calls++;last={url,options};return {ok:true,json:async()=>({status:'completed',model:'openai/gpt-4.1-mini',output:[{content:[{type:'output_text',text:JSON.stringify(output)}]}]})};},...overrides};
 const handler=createDocumentReader(deps),body={mimeType:'image/png',filename:'invoice.png',requestId:'request-number-0001',data:bytes.toString('base64')};
 async function call(change={}){let status,bodyOut;const headers={};await handler({method:'POST',headers:{authorization:'Bearer firebase.token',origin:'https://erp.example',host:'erp.example'},body,...change},{setHeader:(k,v)=>headers[k]=v,status(n){status=n;return this;},json(x){bodyOut=x;return x;}});return {status,body:bodyOut,headers};}return {call,body,get calls(){return calls;},get last(){return last;}};}
test('server refuses unsigned, expired, unknown and unconfigured accounts before any provider call',async()=>{
 for(const [overrides,change,status] of [[{},{headers:{}},401],[{verifyToken:async()=>{throw new Error('token invalid');}},{},401],[{allowedUids:()=>['someone-else']},{},403],[{allowedUids:()=>[]},{},503]]){const f=await fixture(overrides),r=await f.call(change);assert.equal(r.status,status);assert.equal(f.calls,0);assert.equal(r.headers['Cache-Control'],'no-store');}
});
test('authorized extraction uses server OIDC, strict JSON schema and original source bytes',async()=>{const f=await fixture(),r=await f.call();assert.equal(r.status,200);assert.equal(r.body.extraction.grandTotal,'7088.75');assert.equal(r.body.fileHash.length,64);assert.equal(f.last.url,'https://ai-gateway.vercel.sh/v1/responses');assert.equal(f.last.options.headers.Authorization,'Bearer server-oidc');const req=JSON.parse(f.last.options.body);assert.equal(req.store,false);assert.equal(req.model,'openai/gpt-4.1-mini');assert.equal(req.text.format.strict,true);assert.equal(req.input[1].content[1].type,'input_image');assert.ok(req.input[1].content[1].image_url.endsWith(f.body.data));assert.ok(!JSON.stringify(r.body).includes('server-oidc'));});
test('PDF uses input_file instead of image input',async()=>{const f=await fixture(),pdf=Buffer.from('%PDF-1.4\nexample invoice file');const r=await f.call({body:{...f.body,mimeType:'application/pdf',filename:'invoice.pdf',data:pdf.toString('base64')}});assert.equal(r.status,200);const c=JSON.parse(f.last.options.body).input[1].content[1];assert.equal(c.type,'input_file');assert.ok(c.file_data.startsWith('data:application/pdf;base64,'));});
test('MIME spoofing, bad encoding, oversized bytes and malformed requests cannot reach AI',async()=>{for(const change of [{mimeType:'text/html'},{mimeType:'application/pdf'},{data:'???'},{data:Buffer.alloc(2500001).toString('base64')},{requestId:'bad'}]){const f=await fixture(),r=await f.call({body:{...f.body,...change}});assert.ok([400,413,415].includes(r.status));assert.equal(f.calls,0);}});
test('same request replay does not re-bill and a changed file cannot reuse it',async()=>{const f=await fixture();const a=await f.call(),b=await f.call();assert.deepEqual(a.body,b.body);assert.equal(f.calls,1);const changed=Buffer.concat([bytes,Buffer.from('changed')]);const c=await f.call({body:{...f.body,data:changed.toString('base64')}});assert.equal(c.status,409);assert.equal(f.calls,1);});
test('an in-flight duplicate waits without a second provider call',async()=>{let done,started;const entered=new Promise(r=>started=r),finished=new Promise(r=>done=r);const f=await fixture({fetchImpl:async()=>{started();await finished;return {ok:true,json:async()=>({output_text:JSON.stringify(data)})};}});const a=f.call();await entered;const b=await f.call();assert.equal(b.status,409);assert.equal(b.body.code,'read_in_progress');done();assert.equal((await a).status,200);});
test('credits and verification failures stay explicit and never return fabricated extraction',async()=>{for(const status of [402,403]){const f=await fixture({fetchImpl:async()=>({ok:false,status,json:async()=>({error:{code:'customer_verification_required',message:'private details'}})})}),r=await f.call();assert.equal(r.status,503);assert.equal(r.body.code,'ai_billing_required');assert.ok(!r.body.extraction);assert.ok(!JSON.stringify(r.body).includes('private details'));}});
test('provider refusal, truncated output and malformed schema are rejected',async()=>{for(const output of [{status:'incomplete'},{output:[{content:[{type:'refusal'}]}]},{output_text:'not json'},{output_text:JSON.stringify({...data,items:[{name:'incomplete'}]})}]){const f=await fixture({fetchImpl:async()=>({ok:true,json:async()=>output})}),r=await f.call();assert.ok([422,502].includes(r.status));assert.ok(!r.body.extraction);}});
test('per-instance rate control rejects a seventh distinct attempt and cross-origin calls',async()=>{const f=await fixture();for(let i=0;i<6;i++)assert.equal((await f.call({body:{...f.body,requestId:'request-sequence-'+i}})).status,200);assert.equal((await f.call({body:{...f.body,requestId:'request-sequence-7'}})).status,429);const g=await fixture();for(const origin of ['https://evil.example','not a URL'])assert.equal((await g.call({headers:{authorization:'Bearer firebase.token',host:'erp.example',origin}})).status,403);assert.equal(g.calls,0);});
test('connection sample is an actual server file and status does not report an AI read',async()=>{const f=await fixture(),status=await f.call({method:'GET'});assert.equal(status.status,200);assert.equal(status.body.ready,true);assert.equal(f.calls,0);const r=await f.call({body:{mode:'test',requestId:'sample-test-0001'}});assert.equal(r.status,200);assert.equal(f.calls,1);assert.equal(JSON.parse(f.last.options.body).input[1].content[1].image_url,'data:image/png;base64,'+bytes.toString('base64'));});

test('slip mode returns only a clear transaction reference, preserves zeros and separates cached read modes',async()=>{
 const f=await fixture({}, {status:'found',reference:'๐๐๐12345-X',accountNumber:'must not be returned'});
 const body={...f.body,mode:'payment-slip'},first=await f.call({body});
 assert.equal(first.status,200);
 assert.deepEqual(first.body.extraction,{status:'found',reference:'00012345-X'});
 const outbound=JSON.parse(f.last.options.body);
 assert.equal(outbound.text.format.name,'payment_slip_reference');
 assert.equal(outbound.store,false);assert.equal(outbound.input[1].content[1].type,'input_image');
 assert.deepEqual((await f.call({body})).body,first.body);assert.equal(f.calls,1);
 assert.equal((await f.call()).status,409);assert.equal(f.calls,1);
});

test('slips enforce authorization and size, allow inline PDF, and discard an ambiguous result',async()=>{
 const f=await fixture({}, {status:'unclear',reference:'DO-NOT-FILL-001'});
 const body={...f.body,mode:'payment-slip'};
 assert.equal((await f.call({body,headers:{}})).status,401);
 const large=Buffer.concat([bytes,Buffer.alloc(500*1024)]).toString('base64');
 assert.equal((await f.call({body:{...body,data:large}})).status,413);
 assert.equal((await f.call({body:{...body,fileId:'a'.repeat(64)}})).status,400);
 assert.equal(f.calls,0);
 const pdf=Buffer.from('%PDF-1.4\nexample payment slip');
 const r=await f.call({body:{...body,mimeType:'application/pdf',filename:'customer name.pdf',data:pdf.toString('base64')}});
 assert.equal(r.status,200);assert.deepEqual(r.body.extraction,{status:'unclear',reference:null});
 const input=JSON.parse(f.last.options.body).input[1].content[1];
 assert.equal(input.type,'input_file');assert.equal(input.filename,'payment-slip.pdf');
});
