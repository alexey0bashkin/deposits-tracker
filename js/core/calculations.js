export const DAY=86400000;
export const daysBetween=(a,b)=>Math.max(0,Math.round((new Date(b+'T00:00:00')-new Date(a+'T00:00:00'))/DAY));
const dateAdd=(date,days)=>new Date(new Date(date+'T00:00:00').getTime()+days*DAY).toISOString().slice(0,10);
function rateAt(account,date){const hist=[...(account.rateHistory||[]),{date:account.startDate,rate:Number(account.rate)||0}].filter(x=>x.date<=date).sort((a,b)=>a.date.localeCompare(b.date));return hist.at(-1)?.rate ?? (Number(account.rate)||0)}
function periodsPerYear(payment){return payment==='daily'?365:payment==='monthly'?12:payment==='quarterly'?4:1}
export function calculateAccount(account,transactions=[],taxLimit=150000000){
 const start=account.startDate||new Date().toISOString().slice(0,10),end=account.endDate||dateAdd(start,365),finish=end<start?start:end;
 let balance=Number(account.initialAmount)||0,interest=0,from=start,txs=transactions.filter(t=>t.accountId===account.id&&t.date>=start&&t.date<=finish).sort((a,b)=>a.date.localeCompare(b.date));
 const changes=[...txs.map(t=>({date:t.date,kind:'tx',item:t})),...(account.rateHistory||[]).filter(r=>r.date>start&&r.date<=finish).map(r=>({date:r.date,kind:'rate'}))].sort((a,b)=>a.date.localeCompare(b.date));
 let cursor=start,periodStart=start,rate=rateAt(account,start),periodBalance=balance;
 const accrue=(days,atRate,base)=>{if(days<=0||atRate<=0)return 0;return account.capitalization?base*(Math.pow(1+atRate/100/periodsPerYear(account.interestPayment),periodsPerYear(account.interestPayment)*days/365)-1):base*atRate/100*days/365};
 for(const c of changes){const d=c.date;if(d>cursor){const inc=accrue(daysBetween(cursor,d),rate,balance);interest+=inc;if(account.capitalization)balance+=inc;cursor=d}if(c.kind==='tx'){const t=c.item;const amount=Math.abs(Number(t.amount)||0);if(t.type==='deposit')balance+=amount;else if(t.type==='withdraw')balance-=amount;else if(t.type==='interest'){balance+=amount;interest+=amount}else if(t.type==='adjustment')balance=amount;}else rate=rateAt(account,d)}
 const inc=accrue(daysBetween(cursor,finish),rate,balance);interest+=inc;if(account.capitalization)balance+=inc;
 const gross=interest;const taxable=account.taxEnabled?Math.max(0,gross-Math.max(0,Number(account.taxLimit??taxLimit)||0)):0;const tax=Math.round(taxable*.13);const finalBalance=Math.round(account.capitalization?balance:balance+gross);const cleanProfit=Math.round(gross)-tax;
 const days=daysBetween(start,finish),effective=days?((Math.pow(Math.max(.000001,1+gross/Math.max(1,Number(account.initialAmount)||1)),365/days)-1)*100):0;
 return {interest:Math.round(gross),tax,netProfit:cleanProfit,finalBalance:finalBalance,days,effectiveRate:Number.isFinite(effective)?effective:0,currentBalance:Math.round(txs.reduce((bal,t)=>{const n=Math.abs(Number(t.amount)||0);if(t.type==='deposit'||t.type==='interest')return bal+n;if(t.type==='withdraw')return bal-n;if(t.type==='adjustment')return Number(t.amount)||0;return bal},Number(account.initialAmount)||0))};
}
export function formatMoney(kopecks,currency='RUB'){return new Intl.NumberFormat('ru-RU',{style:'currency',currency,maximumFractionDigits:2}).format((Number(kopecks)||0)/100)}
export function formatDate(date){if(!date)return '—';return new Intl.DateTimeFormat('ru-RU').format(new Date(date+'T00:00:00'))}
export function daysTo(date){return date?Math.round((new Date(date+'T00:00:00')-new Date(new Date().toISOString().slice(0,10)+'T00:00:00'))/DAY):null}
