const zone = new Intl.DateTimeFormat("en-US",{timeZone:"America/Chicago",year:"numeric",month:"2-digit",day:"2-digit"});
export const norm = s => String(s ?? "").trim().toLowerCase();
export function period(ms){
  const p=Object.fromEntries(zone.formatToParts(ms).map(x=>[x.type,x.value]));
  return {month:p.year+"-"+p.month,quarter:p.year+" Q"+Math.ceil(Number(p.month)/3)};
}
export function discountFor(member,at){
  return {name:"BCC Referral "+member.marker,criteria:{type:"ANY_ORDER"},template:{type:"PERCENTAGE",percentage:"10.00"},
    trigger:{type:"CODE",promoCode:member.code},validFrom:at,isLimitedUses:false,isOncePerCustomer:false};
}
export function ownedDiscount(d,m){
  return d?.name==="BCC Referral "+m.marker && d.trigger?.promoCode===m.code && d.template?.type==="PERCENTAGE" && Number(d.template.percentage)===10 && d.criteria?.type==="ANY_ORDER" && !d.isOncePerCustomer && !d.isLimitedUses && d.status==="ACTIVE" && !!d.id;
}
export function eventsFor(orders,docs,members){
  const codes=new Set(members.map(m=>m.code)), tx=new Map(), seen=new Set(), events=[];
  for(const d of docs){if(!d.salesOrderId)continue; const a=tx.get(d.salesOrderId)||[]; a.push(d);tx.set(d.salesOrderId,a);}
  for(const o of orders){
    if(seen.has(o.id)||o.testmode||o.testMode||o.fulfillmentStatus==="CANCELED"||o.fulfillmentStatus==="CANCELLED")continue;
    seen.add(o.id);const used=[...new Set((o.discountLines||[]).map(x=>String(x.promoCode||"").toUpperCase()).filter(c=>codes.has(c)))];
    if(!used.length)continue;if(used.length>1)throw Error("Ambiguous referral order requires review");
    const ds=tx.get(o.id)||[];if(!ds.length||ds.some(d=>d.voided))continue;
    const payments=ds.flatMap(d=>d.payments||[]);
    if(!payments.length||payments.some(p=>p.refunds?.length||Number(p.refundedAmount?.value||0)>0))continue;
    const total=Number(o.grandTotal?.value);
    if(!Number.isFinite(total)||total<=0||payments.some(p=>p.amount?.currency!==o.grandTotal.currency||!Number.isFinite(Number(p.amount?.value))||!Number.isFinite(Date.parse(p.paidOn))))continue;
    let sum=0,when=null;
    for(const p of payments.sort((a,b)=>Date.parse(a.paidOn)-Date.parse(b.paidOn))){sum+=Math.round(100*Number(p.amount.value));if(sum>=Math.round(total*100)){when=Date.parse(p.paidOn);break}}
    if(when!==null)events.push({id:o.id,email:norm(o.customerEmail),code:used[0],when});
  }
  return events.sort((a,b)=>a.when-b.when||a.id.localeCompare(b.id));
}
export function cardsFor(members,events,stamp){
  const now=Date.parse(stamp),p=period(now),by=new Map(members.map(m=>[m.code,{code:m.code,alias:m.alias,points:0,transactions:0,thisMonth:0,last:0,rank:null}]));
  const emails=new Map(members.map(m=>[m.code,norm(m.owner_email)])), shoppers=new Map();
  for(const e of events){ const date=period(e.when); if(e.when>now||date.quarter!==p.quarter)continue;
    const m=by.get(e.code);m.transactions++;if(date.month===p.month)m.thisMonth++;
    const n=shoppers.get(e.email)||0;if(!e.email||e.email===emails.get(e.code)||n>=5)continue;
    shoppers.set(e.email,n+1);m.points++;m.last=e.when;
  }
  const ranked=[...by.values()].filter(m=>m.points>=10).sort((a,b)=>b.points-a.points||a.last-b.last||a.code.localeCompare(b.code));
  ranked.forEach((m,i)=>m.rank=i+1);
  return {season:p.quarter,asOf:stamp,board:ranked.map(({alias,points})=>({alias,points})),members:Object.fromEntries([...by].map(([k,{last,...v}])=>[k,v]))};
}

export function ownerReport(roster,snapshot,now){
  const current=period(now), asOf=snapshot?.asOf||null;
  const sameMonth=asOf && period(Date.parse(asOf)).month===current.month;
  const rows=roster.map(({code,alias})=>{
    const sc=snapshot?.members?.[code];
    return {code,alias,points:sc?.points??null,transactions:sc?.transactions??null,
      monthOrders:sameMonth?(sc?.thisMonth??null):null,leagueRank:sc?.rank??null,position:null};
  }).sort((a,b)=>(b.points??-1)-(a.points??-1)||(a.leagueRank??Infinity)-(b.leagueRank??Infinity)||a.code.localeCompare(b.code));
  let lastPoints=null,groupPosition=null;
  rows.forEach((r,i)=>{if(r.points!==lastPoints)groupPosition=i+1;lastPoints=r.points;
    r.position=r.points>0?(r.leagueRank||groupPosition):null;});
  return {season:current.quarter,asOf,rows};
}
