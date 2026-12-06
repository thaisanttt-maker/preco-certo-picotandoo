import {normalizeName,statuses,paymentLabel,orderItems} from './operations.js';

import {orderPayment} from './finance.js';

const text=(value,max)=>typeof value==='string'&&value.length<=max;
const date=value=>value==='' || /^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
export function validCustomer(row){
  return row&&text(row.name,100)&&row.name.trim()&&text(row.phone,30)&&
    (row.phone===''||/^\+?[\d\s().-]{8,30}$/.test(row.phone))&&
    text(row.preferences,800)&&text(row.notes,800)&&date(row.birthday)&&date(row.eventDate)&&text(row.eventName,100);
}

const $=id=>document.getElementById(id);
const money=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
const dated=value=>value?value.split('-').reverse().join('/'):'';
function el(tag,text,className){
 const node=document.createElement(tag);
 if(text!==undefined)node.textContent=text;
 if(className)node.className=className;
 return node;
}
function button(label,handler){
 const node=el('button',label,'button light');node.type='button';node.addEventListener('click',handler);return node;
}
export function setupCustomers({getWorkspace,save,notify,newOrder}){
 const form=$('customer-form');
 let editing;
 let selected;
 const controls=[{select:$('quote-customer'),input:document.querySelector('#calculator [name=customer]')},
   {select:$('order-customer'),input:document.querySelector('#order-form [name=customer]')}];

 function refreshSelectors(){
  const rows=[...getWorkspace().customers].sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'));
  for(const {select,input} of controls){
   const value=select.value;
   select.replaceChildren(new Option('Digitar sem cadastro',''),...rows.map(row=>new Option(row.name+(row.phone?' · '+row.phone:''),row.id)));
   select.value=value;
   input.readOnly=Boolean(select.value);
  }
 }
 function setSelection(selectId,id=''){
   refreshSelectors();
   const pair=controls.find(item=>item.select.id===selectId);
   pair.select.value=id;
   const row=getWorkspace().customers.find(item=>item.id===id);
   pair.input.readOnly=Boolean(row);
   if(row)pair.input.value=row.name;
 }
 for(const {select,input} of controls)select.addEventListener('change',()=>{
  const row=getWorkspace().customers.find(item=>item.id===select.value);
  input.readOnly=Boolean(row);
  input.value=row?.name??'';
 });

 function open(existing){
  editing=existing;
  form.reset();
  for(const field of ['name','phone','preferences','notes','birthday','eventDate','eventName'])form.elements[field].value=existing?.[field]??'';
  $('customer-title').textContent=existing?'Editar cliente':'Cadastrar cliente';
  $('customer-error').hidden=true;
  $('customer-dialog').showModal();
 }
 function renderHistory(){
   const row=getWorkspace().customers.find(item=>item.id===selected);
   const target=$('customer-history');
   target.replaceChildren();
   target.hidden=!row;
   if(!row)return;
   target.append(el('h2','Pedidos de '+row.name));
   const orders=getWorkspace().orders.filter(order=>order.customerId===row.id)
     .sort((a,b)=>b.orderDate.localeCompare(a.orderDate)||b.updated-a.updated);
   if(!orders.length)target.append(el('p','Os pedidos vinculados a esta cliente aparecerão aqui.','hint'));
   for(const order of orders){
    const article=el('article',undefined,'card record');
    const content=el('div');
    content.append(el('h3',orderItems(order).map(item=>item.product).join(' + ')),el('p',[
      dated(order.orderDate),orderItems(order).reduce((n,item)=>n+item.quantity,0)+' un.',statuses[order.status],paymentLabel(orderPayment(order,getWorkspace().transactions).payment),
      order.total===null?'':money.format(order.total),order.dueDate?'Entrega '+dated(order.dueDate):''
    ].filter(Boolean).join(' · '),'hint'));
    const action=button('Consultar pedido',()=>{
      location.hash='agenda';
      newOrder(order);
    });
    article.append(content,action);
    target.append(article);
   }
 }
 function render(){
   refreshSelectors();
   const query=normalizeName($('customer-search').value);
   const rows=getWorkspace().customers.filter(row=>normalizeName(row.name+' '+row.phone).includes(query))
     .sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'));
   const list=$('customers-list');
   list.replaceChildren();
   for(const row of rows){
    const article=el('article',undefined,'card record');
    const content=el('div');
    content.append(el('h2',row.name));
    if(row.phone){
      const phone=el('a',row.phone);
      const digits=row.phone.replace(/\D/g,'');
      phone.href='https://wa.me/'+(digits.length<=11?'55':'')+digits;
      phone.target='_blank';phone.rel='noopener noreferrer';
      content.append(phone);
    }
    for(const [label,value] of [
      ['Preferências',row.preferences],['Observações',row.notes],['Aniversário',dated(row.birthday)],
      [row.eventName||'Evento',dated(row.eventDate)]
    ])if(value)content.append(el('p',label+' · '+value,'hint'));
    const actions=el('div',undefined,'actions row');
    actions.append(button('Editar cliente',()=>open(row)),
      button('Histórico de pedidos',()=>{selected=row.id;renderHistory();$('customer-history').scrollIntoView({behavior:'smooth',block:'start'});}),
      button('Novo pedido',()=>{
        location.hash='agenda';
        newOrder(null,row);
      }));
    article.append(content,actions);list.append(article);
   }
   if(!rows.length)list.append(el('p',query?'Nenhuma cliente encontrada.':'Cadastre sua primeira cliente para vincular os próximos pedidos.','card hint'));
   renderHistory();
 }
 $('new-customer').addEventListener('click',()=>open());
 $('customer-search').addEventListener('input',render);
 form.addEventListener('submit',event=>{
  event.preventDefault();
  const row=Object.fromEntries(['name','phone','preferences','notes','birthday','eventDate','eventName'].map(field=>[field,form.elements[field].value.trim()]));
  const duplicate=getWorkspace().customers.find(item=>item.id!==editing?.id&&
    normalizeName(item.name)===normalizeName(row.name)&&item.phone.replace(/\D/g,'')===row.phone.replace(/\D/g,''));
  if(!validCustomer(row)||duplicate){
    $('customer-error').textContent=duplicate?'Já existe uma cliente com esse nome e telefone.':'Confira o nome, o telefone e as datas.';
    $('customer-error').hidden=false;return;
  }
  Object.assign(row,{id:editing?.id??crypto.randomUUID(),updated:Math.max(Date.now(),(editing?.updated??0)+1)});
  const saved=save({customers:[row]});
  $('customer-dialog').close();render();
  notify(saved?'Cliente salva.':'O navegador não conseguiu salvar. Exporte uma cópia dos dados.');
 });
 return {render,setSelection,refreshSelectors};
}
