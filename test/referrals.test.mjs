import test from "node:test";
import assert from "node:assert/strict";
import {cardsFor,eventsFor,period,discountFor,ownedDiscount,blockedReferralCode} from "../supabase/functions/referral/league.mjs";
test("allow existing codes, legitimate collector handles and Pokemon with ambiguous substrings",()=>{
 for(const code of ["REV10","ANDY10","PKMNPATRICK10","DENKI10","TESTING10","FROSLASS10","PASSIMIAN10","NOSEPASS10","COFAGRIGUS10","SHELLDER10","PIDOVE10","CLASSICCARDS10","DRAGON15110"]){
   assert.equal(blockedReferralCode(code),false,code);
 }
});
const roster=["REV10","ANDY10"].map(code=>({code,alias:code,owner_email:"owner@example.test"})),stamp="2027-02-20T12:00:00Z";
function data(n){const orders=[],tx=[];for(let i=0;i<n;i++){const id="o"+i,date=new Date(Date.UTC(2027,1,1,12,i)).toISOString(),amount={currency:"USD",value:"9.00"};
orders.push({id,grandTotal:amount,customerEmail:i<6?" A@example.test ":"b@example.test",discountLines:[{promoCode:i===5?"ANDY10":"REV10"}]});
tx.push({salesOrderId:id,payments:[{paidOn:date,amount}]});}return {orders,tx}}
test("five points shared across codes, ten to qualify, repeated sync is stable",()=>{const {orders,tx}=data(11);
 const score=()=>cardsFor(roster,eventsFor([...orders,orders[0]],tx,roster),stamp);const s=score();assert.equal(s.members.REV10.points,10);assert.equal(s.members.ANDY10.transactions,1);assert.equal(s.members.ANDY10.points,0);assert.equal(s.members.REV10.rank,1);assert.deepEqual(s,score());});
test("cancel, refund, partial payment, self-referral, test and void",()=>{const {orders,tx}=data(7);orders[0].fulfillmentStatus="CANCELED";tx[1].payments[0].refundedAmount={value:1};tx[2].payments[0].amount={currency:"USD",value:1};orders[3].customerEmail="OWNER@example.test";orders[4].testmode=true;tx[6].voided=true;
 const s=cardsFor(roster,eventsFor(orders,tx,roster),stamp);assert.equal(s.members.REV10.points,0);assert.equal(s.members.REV10.transactions,1);assert.equal(s.members.ANDY10.points,1);});
test("split payment gets paid-at time of final installment",()=>{const {orders,tx}=data(1);const p=tx[0].payments[0];p.amount={currency:"USD",value:4};tx[0].payments.push({...p,amount:{currency:"USD",value:5},paidOn:stamp});assert.equal(eventsFor(orders,tx,roster)[0].when,Date.parse(stamp));});
test("quarter changes at midnight in Nashville",()=>{assert.equal(period(Date.parse("2027-04-01T04:59:59Z")).quarter,"2027 Q1");assert.equal(period(Date.parse("2027-04-01T05:00:00Z")).quarter,"2027 Q2")});
test("discount retries only adopt the same verified referral discount",()=>{const m={marker:"test",code:"TEST10"},d={...discountFor(m,stamp,true),id:"sq1",status:"ACTIVE"};
 const friendly={...d,name:"TEST Discount Code"};assert.ok(!ownedDiscount(friendly,m));assert.ok(ownedDiscount(friendly,{...m,discount_id:"sq1"}));assert.ok(!ownedDiscount(friendly,{...m,discount_id:"other"}));
 assert.ok(ownedDiscount(d,m));assert.equal(d.template.percentage,"10.00");assert.ok(!ownedDiscount({...d,name:"Another store promotion"},m));assert.ok(!ownedDiscount({...d,isOncePerCustomer:true},m));});

import {ownerReport} from "../supabase/functions/referral/league.mjs";
test("owner positions preserve qualifying tiebreaks, shared provisional ranks, zero and missing data",()=>{
 const points=[12,12,6,6,1,0],roster=[..."ABCDEFG"].map(code=>({code,alias:code}));
 const snapshot={asOf:stamp,members:Object.fromEntries(points.map((n,i)=>[roster[i].code,{points:n,transactions:i,thisMonth:1,rank:i<2?2-i:null}]))};
 const d=ownerReport(roster,snapshot,Date.parse(stamp));
 assert.deepEqual(d.rows.map(r=>[r.code,r.position]),[["B",1],["A",2],["C",3],["D",3],["E",5],["F",null],["G",null]]);
 assert.equal(d.rows.at(-1).points,null);assert.equal(d.rows[5].points,0);
 assert.equal(ownerReport(roster,snapshot,Date.parse("2027-03-01T12:00:00Z")).rows[0].monthOrders,null);
});
