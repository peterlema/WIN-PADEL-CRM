// Read-only presentation of amounts already confirmed by the server.
// These summaries never authorize a payment, discount, refund or stock write.
export const shopToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Argentina/Buenos_Aires'}).format(new Date())
export const shopDate=value=>value?new Intl.DateTimeFormat('es-AR',{timeZone:'America/Argentina/Buenos_Aires',dateStyle:'short',timeStyle:'short',hourCycle:'h23'}).format(new Date(value)):'Sin fecha'
export const shopDay=value=>value?.split('-').reverse().join('/')||'Sin jornada'
export const shopMethods={CASH:'Efectivo',TRANSFER:'Transferencia',CARD:'Tarjeta',OTHER:'Otro'}
export const shopProductLabel=p=>[p.name,p.brand,p.size,p.color].filter(Boolean).join(' · ')
export function shopStockState(p){
 if(!p.stockKnown)return 'Sin confirmar'
 if(p.stock===0)return 'Sin stock'
 if(p.stockMin!=null&&p.stock<=p.stockMin)return 'Reponer'
 return p.stockMin==null?'Mínimo sin definir':'Disponible'
}
export function shopPeriodError(start,end){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(start)||!/^\d{4}-\d{2}-\d{2}$/.test(end))return 'Elegí ambas fechas.'
 const first=Date.parse(start),last=Date.parse(end)
 if(!Number.isFinite(first)||!Number.isFinite(last)||last<first)return 'Elegí un período válido.'
 return last-first>366*86400000?'El período puede abarcar hasta 367 jornadas.':''
}
export function filterShopSales(sales,{query='',method='',category=''}={}){
 const needle=query.trim().toLocaleLowerCase('es')
 return sales.filter(s=>(!method||s.method===method)&&(!category||(s.items||[]).some(i=>i.category_snapshot===category))&&(!needle||[s.id,s.customer_name,s.author,s.note,...(s.items||[]).flatMap(i=>[i.label,i.sku_snapshot,i.category_snapshot,i.subcategory_snapshot])].join(' ').toLocaleLowerCase('es').includes(needle)))
}
export function summarizeShopSales(sales,mode='day'){
 const groups=new Map(),products=new Map(),categories=new Map()
 let total=0,units=0,missingCosts=0
 for(const sale of sales){
  total+=Number(sale.total)
  const local=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Argentina/Buenos_Aires'}).format(new Date(sale.created_at))
  let key=local
  if(mode==='month')key=local.slice(0,7)+'-01'
  if(mode==='week'){
   const day=new Date(local+'T12:00:00Z')
   day.setUTCDate(day.getUTCDate()-(day.getUTCDay()+6)%7)
   key=day.toISOString().slice(0,10)
  }
  const group=groups.get(key)||{date:key,label:mode==='month'?key.slice(0,7):shopDay(key),total:0,count:0,units:0}
  group.total+=Number(sale.total);group.count++
  for(const item of sale.items||[]){
   const qty=Number(item.quantity),amount=Number(item.amount)
   units+=qty;group.units+=qty
   if(item.unit_cost==null)missingCosts++
   const id=item.product_id||item.label,product=products.get(id)||{id,label:item.label,units:0,total:0}
   product.units+=qty;product.total+=amount;products.set(id,product)
   const name=item.category_snapshot||'Sin categoría',category=categories.get(name)||{label:name,units:0,total:0}
   category.units+=qty;category.total+=amount;categories.set(name,category)
  }
  groups.set(key,group)
 }
 return {total,units,count:sales.length,average:sales.length?total/sales.length:null,missingCosts,
  evolution:[...groups.values()].sort((a,b)=>a.date.localeCompare(b.date)),
  products:[...products.values()].sort((a,b)=>b.units-a.units),categories:[...categories.values()].sort((a,b)=>b.units-a.units)}
}
