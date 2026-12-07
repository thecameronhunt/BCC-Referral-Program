import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

function backend(){
 const members=[],discounts=[],snapshots=new Map(); let handler,emails=0,timeout=false,storm=false,discountRequests=0;
 const code=fs.readFileSync(new URL('../supabase/functions/referral/league.mjs',import.meta.url),'utf8').replace(/^export /gm,'')+'\n'+fs.readFileSync(new URL('../supabase/functions/referral/index.ts',import.meta.url),'utf8').replace(/^import .*$/m,'');
 const ok=(v,status=200)=>Response.json(v,{status});
 const fetch=async(url,opt)=>{
 const u=new URL(url),p=u.pathname,q=u.searchParams,b=opt.body&&JSON.parse(opt.body);
 if(p==='/auth/v1/user'){emails++;if(opt.headers.Authorization==='Bearer actual-owner')return ok({id:'owner-user',email:'verified@example.test',email_confirmed_at:'today'});return opt.headers.Authorization==='Bearer verified'?ok({id:'user1',email:'owner@example.test',email_confirmed_at:'today'}):ok({},401)}
 if(p==='/rest/v1/bcc_dashboard_owners')return ok(q.get('user_id')==='eq.owner-user'?[{user_id:'owner-user'}]:[]);
 if(p==='/rest/v1/bcc_members'){
 const by=(key)=>q.has(key)?members.filter(m=>m[key]===q.get(key).slice(3)):members;
 if(opt.method==='GET')return ok(q.has('owner_id')?by('owner_id'):q.has('invite_digest')?by('invite_digest'):members.filter(m=>m.active));
 if(opt.method==='POST'){const m={...b,marker:'unique-marker'};members.push(m);return ok([m])}
 if(opt.method==='PATCH'){const m=by('marker')[0];Object.assign(m,b);return ok([m])}
 }
 if(p==='/v1/commerce/discounts'){
 discountRequests++;
 if(!b)return ok({discounts});
 const d={...b,status:'ACTIVE',id:'d1'};discounts.push(d);if(timeout===true){timeout=false;throw Error('timeout after creation')}return ok({discount:d},201);
 }
 if(p==='/v1/commerce/discounts/d1'){
   const d=discounts.find(x=>x.id==='d1');if(!d)return ok({},404);
   if(opt.method==='PUT'){Object.assign(d,b);if(timeout==='rename'){timeout=false;throw Error('lost rename response')}}
   return ok({discount:d});
 }
 if(p==='/rest/v1/rpc/bcc_check_scheduler')return ok(b.p_token==='a'.repeat(64));
 if(p==='/1.0/commerce/orders')return ok({result:[],pagination:{hasNextPage:false}});
 if(p==='/1.0/commerce/transactions')return storm?ok({},503):ok({documents:[],pagination:{hasNextPage:false}});
 if(p==='/rest/v1/rpc/bcc_publish'){snapshots.set(b.p_period,b.p_cards);return ok(null)}
 if(p==='/rest/v1/bcc_snapshots'){if(opt.method==='POST')return ok(null);const s=snapshots.get(q.get('period').slice(3));return ok(s?[{cards:s}]:[])}
 throw Error('Unexpected endpoint');};
 vm.runInNewContext(code,{Deno:{env:{get:k=>k==='SUPABASE_URL'?'https://test.example':'configured'},serve:fn=>handler=fn},console:{error(){}},fetch,Response,Date,Intl,crypto,TextEncoder});
 return {members,discounts,snapshots,get discountRequests(){return discountRequests},timeout:(stage=true)=>timeout=stage,storm:()=>storm=true,call:async(body,token='verified')=>{const r=await handler(new Request('https://test.example',{method:'POST',headers:{Authorization:'Bearer '+token},body:JSON.stringify(body)}));return [r.status,await r.json()]}};}
test('inappropriate new codes never reach commerce or reserve a member; the same session can retry',async()=>{
 const s=backend();
 for(const code of ['fuCK10','PKMN5H1T10','B1TTTCH10','N1GG3R10','F4GG0T10','TEAMASS10','C0CK10','F2U2C2K10']){
   const [status,d]=await s.call({action:'issue',code});assert.equal(status,400,code);assert.match(d.error,/choose a different referral code/i);
 }
 assert.equal(s.members.length,0);assert.equal(s.discountRequests,0);
 assert.equal((await s.call({action:'issue',code:'FROSLASS10'}))[0],200);assert.equal(s.discounts.length,1);
});
test('confirmed signup survives a lost create response and returns the same active code',async()=>{const s=backend();assert.equal((await s.call({action:'issue',code:'BCC10'},'invalid'))[0],401);assert.equal(s.discounts.length,0);
 s.timeout();assert.equal((await s.call({action:'issue',code:'BCC10'}))[0],503);const [status,d]=await s.call({action:'issue',code:'OTHER10'});assert.equal(status,200);assert.equal(d.code,'BCC10');assert.equal(s.discounts.length,1);assert.equal((await s.call({action:'status'}))[1].code,'BCC10');});
test('fixed signup suffix uses the same code for checkout and the leaderboard',async()=>{
 for(const [stem,full] of [['gengar','GENGAR10'],['PORYGON2','PORYGON210'],['ROUTE10','ROUTE1010'],['ab','AB10'],['A'.repeat(22),'A'.repeat(22)+'10']]){
   const s=backend(),[status,d]=await s.call({action:'issue',codeStem:stem});assert.equal(status,200);assert.equal(d.code,full);assert.equal(d.alias,full);assert.equal(s.discounts[0].trigger.promoCode,full);assert.equal(s.discounts[0].name,stem.toUpperCase()+' Discount Code');
 }
 const s=backend();for(const stem of ['','a','two words','A'.repeat(23),'FUCK',{}])assert.equal((await s.call({action:'issue',codeStem:stem}))[0],400);
 assert.equal(s.discountRequests,0);assert.equal(s.members.length,0);
});
test('existing merchant code cannot be claimed',async()=>{const s=backend();s.discounts.push({id:'merchant',trigger:{promoCode:'TAKEN10'}});assert.equal((await s.call({action:'issue',codeStem:'taken'}))[0],409);assert.equal(s.members.length,0);});
test('lost rename response resumes by saved ID and never issues a second discount',async()=>{
 const s=backend();s.timeout('rename');assert.equal((await s.call({action:'issue',codeStem:'Referral'}))[0],503);
 assert.equal(s.members[0].discount_id,'d1');assert.ok(!s.members[0].active);assert.equal(s.discounts[0].name,'REFERRAL Discount Code');
 assert.equal((await s.call({action:'issue',codeStem:'Referral'}))[0],200);assert.equal(s.discounts.length,1);
});
test('only the scheduler can publish, and upstream failure keeps previous results',async()=>{const s=backend();assert.equal((await s.call({action:'refresh'}))[0],401);assert.equal((await s.call({action:'refresh'},'a'.repeat(64)))[0],200);const first=JSON.stringify([...s.snapshots]);s.storm();assert.equal((await s.call({action:'refresh'},'a'.repeat(64)))[0],503);assert.equal(JSON.stringify([...s.snapshots]),first);});
test('a public shopping code cannot open an invite scorecard',async()=>{const s=backend();assert.equal((await s.call({action:'invite',key:'REV10'}))[0],401);});

test("owner dashboard requires a verified allowed account, returns only aggregate fields",async()=>{
 const s=backend();s.members.push({code:"EX10",alias:"Collector",active:true,owner_email:"private@example.test",invite_digest:"secret"});
 assert.equal((await s.call({action:"ownerDashboard"},"invalid"))[0],401);
 assert.equal((await s.call({action:"ownerDashboard",ownerAccess:true,user_id:"owner-user"}))[0],403);
 const [status,d]=await s.call({action:"ownerDashboard"},"actual-owner");assert.equal(status,200);assert.equal(d.rows[0].code,"EX10");assert.equal(d.rows[0].points,null);assert.doesNotMatch(JSON.stringify(d),/private@example|secret|owner_email/);
});
