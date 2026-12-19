import {localDay,orderItems} from './operations.js';
import {decimal} from './production.js';

export const cents=value=>Math.round(value*100);
const money=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
const cash=value=>money.format(value/100);
const types={income:'Recebimento',expense:'Despesa',refund:'Devolução à cliente'};
const text=(value,max)=>typeof value==='string'&&value.length<=max;
export function validTransaction(row){
 return row&&Object.hasOwn(types,row.type)&&text(row.description,150)&&row.description.trim()&&
  Number.isFinite(row.amount)&&row.amount>0&&row.amount<=1e9&&Math.abs(row.amount*100-cents(row.amount))<1e-6&&
  /^\d{4}-\d{2}-\d{2}$/.test(row.date)&&Number.isFinite(Date.parse(row.date))&&new Date(row.date).toISOString().slice(0,10)===row.date&&
  text(row.category,100)&&text(row.method,60)&&
  (row.orderId===''||typeof row.orderId==='string'&&/^[a-f0-9-]{36}$/.test(row.orderId))&&
  typeof row.void==='boolean';
}
export function orderPayment(order,transactions){
 const related=transactions.filter(row=>row.orderId===order.id&&row.type!=='expense'&&row.date<=localDay());
 const linked=related.filter(row=>!row.void);
 let paid;
 if(related.length){
  paid=linked.reduce((sum,row)=>sum+cents(row.amount)*(row.type==='refund'?-1:1),0);
 }else{
  const total=Number.isFinite(order.total)?cents(order.total):0;
  paid=order.payment==='paid'?total:order.payment==='half'?Math.round(total/2):0;
 }
 const total=Number.isFinite(order.total)?cents(order.total):null;
 const remaining=total===null?null:Math.max(0,total-paid);
 const payment=related.length ? paid<=0?'pending':total!==null&&paid>=total?'paid':
   total!==null&&paid===Math.round(total/2)?'half':'partial' : order.payment??'unknown';
 return {paid,remaining,payment,recorded:related.length>0,credit:total===null?0:Math.max(0,paid-total)};
}
// Uses the ledger, rather than the legacy payment label, to avoid missing receipts.
export function completionReceipt(order,transactions,makeRecord,date=localDay()){
 if(order.status!=='finished'||!Number.isFinite(order.total)||order.total<=0)return null;
 const linked=transactions.filter(row=>row.orderId===order.id&&row.type!=='expense');
 // A scheduled payment must be reviewed before collecting a second time.
 if(linked.some(row=>!row.void&&row.date>date))return null;
 const received=linked.filter(row=>!row.void).reduce((sum,row)=>sum+cents(row.amount)*(row.type==='refund'?-1:1),0);
 const remaining=cents(order.total)-received;
 if(remaining<=0)return null;
 return {...makeRecord(),type:'income',description:('Recebimento ao finalizar · '+order.product).slice(0,150),
  amount:remaining/100,date,category:'Pedidos',method:order.paymentMethod??'',orderId:order.id,void:false};
}
export function monthlyCash(transactions,month){
 const active=transactions.filter(row=>!row.void&&row.date.startsWith(month+'-'));
 const income=active.filter(row=>row.type==='income').reduce((n,row)=>n+cents(row.amount),0);
 const expense=active.filter(row=>row.type==='expense').reduce((n,row)=>n+cents(row.amount),0);
 const refunds=active.filter(row=>row.type==='refund').reduce((n,row)=>n+cents(row.amount),0);
 return {income,expense,refunds,balance:income-expense-refunds};
}
const $=id=>document.getElementById(id);
function el(tag,text,className){
 const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(className)node.className=className;return node;
}
function button(label,handler){
 const b=el('button',label,'button light');b.type='button';b.addEventListener('click',handler);return b;
}
export function setupFinance({getWorkspace,save,notify,changed}){
 const form=$('transaction-form');
 let editing;
 $('finance-month').value=localDay().slice(0,7);
 function open(existing,order){
  editing=existing;
  form.reset();
  const orders=getWorkspace().orders;
  form.elements.orderId.replaceChildren(new Option('Sem pedido vinculado',''),...orders.map(item=>new Option(
   (item.customer||'Sem cliente')+' · '+orderItems(item).map(x=>x.product).join(' + ')+' · '+item.orderDate,item.id)));
  const values=existing??{type:'income',description:order?'Pagamento · '+order.product:'',amount:'',date:localDay(),
    category:'',method:order?.paymentMethod??'',orderId:order?.id??''};
  for(const key of ['type','description','amount','date','category','method','orderId'])form.elements[key].value=values[key];
  form.elements.date.max=localDay();
  $('transaction-error').hidden=true;
  $('transaction-title').textContent=existing?'Editar lançamento':'Novo lançamento';
  $('transaction-dialog').showModal();
 }
 function render(){
  const ws=getWorkspace(),month=$('finance-month').value||localDay().slice(0,7);
  const sums=monthlyCash(ws.transactions,month);
  $('finance-summary').replaceChildren(...[
   ['Recebimentos',sums.income],['Despesas',sums.expense],['Devoluções',sums.refunds],['Saldo de caixa do mês',sums.balance]
  ].map(([label,value])=>{const card=el('div',undefined,'card');card.append(el('p',label,'hint'),el('strong',cash(value)));return card;}));
  const unpaid=$('finance-receivables');unpaid.replaceChildren();
  const rows=ws.orders.filter(order=>order.status!=='canceled'&&order.orderDate.startsWith(month+'-'));
  let pending=0;
  for(const order of rows){
   const state=orderPayment(order,ws.transactions);
   if(state.remaining===0)continue;
   if(state.remaining!==null)pending+=state.remaining;
   const card=el('article',undefined,'card record');
   const text=el('div');
   text.append(el('h3',order.customer||'Cliente não informada'),el('p',orderItems(order).map(item=>item.product).join(' + '),'hint'),
    el('p',state.remaining===null?'Total do pedido ainda não informado.':'Falta receber: '+cash(state.remaining),'hint'));
   if(!state.recorded)text.append(el('p','Saldo baseado no status informado. Registre também os pagamentos anteriores para compor o financeiro.','hint'));
   card.append(text,button('Registrar pagamento',()=>open(null,order)));unpaid.append(card);
  }
  $('receivables-total').textContent='Saldo a receber dos pedidos deste mês: '+cash(pending);
  if(!unpaid.children.length)unpaid.append(el('p','Nenhum saldo pendente nos pedidos do mês.','hint'));
  const ledger=$('finance-ledger');ledger.replaceChildren();
  const records=ws.transactions.filter(row=>row.date.startsWith(month+'-')).sort((a,b)=>b.date.localeCompare(a.date)||b.updated-a.updated);
  for(const row of records){
   const card=el('article',undefined,'card record');
   const text=el('div');
   text.append(el('h3',row.description),el('p',[row.date.split('-').reverse().join('/'),types[row.type],cash(cents(row.amount)),row.category,row.method,row.void?'Anulado':''].filter(Boolean).join(' · '),'hint'));
   if(row.orderId){const order=ws.orders.find(o=>o.id===row.orderId);text.append(el('p','Pedido · '+(order?.customer||order?.product||'Vinculado'),'hint'));}
   const actions=el('div',undefined,'actions row');
   if(!row.void)actions.append(button('Editar',()=>open(row)),button('Anular lançamento',()=>{
    if(!window.confirm('Anular este lançamento e recalcular os saldos?'))return;
    commit({...row,updated:Math.max(Date.now(),row.updated+1),void:true});
   }));
   else actions.append(button('Restaurar lançamento',()=>commit({...row,updated:Math.max(Date.now(),row.updated+1),void:false})));
   card.append(text,actions);ledger.append(card);
  }
  if(!records.length)ledger.append(el('p','Nenhum lançamento neste mês.','hint'));
 }
 function commit(record){
  const ok=save({transactions:[record]});render();changed();
  notify(ok?'Lançamento salvo. Saldos atualizados.':'Falha ao salvar neste dispositivo. Exporte uma cópia dos dados.');
 }
 form.addEventListener('submit',event=>{
  event.preventDefault();
  const data=Object.fromEntries(new FormData(form));
  const record={...data,description:data.description.trim(),amount:decimal(data.amount),void:false,
   id:editing?.id??crypto.randomUUID(),updated:Math.max(Date.now(),(editing?.updated??0)+1)};
  if(!validTransaction(record)||record.date>localDay()||
    record.type==='expense'&&record.orderId||
    record.orderId&&!getWorkspace().orders.some(order=>order.id===record.orderId)){
   $('transaction-error').textContent='Confira o valor (até duas casas decimais), a data e o pedido. Despesas devem ficar sem pedido vinculado.';
   $('transaction-error').hidden=false;return;
  }
  $('transaction-dialog').close();commit(record);
 });
 $('new-transaction').addEventListener('click',()=>open());
 $('finance-month').addEventListener('input',render);
 return {render,open};
}
