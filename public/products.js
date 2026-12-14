import {decimal} from './production.js';
import {validPhotos,photoUrl,uploadPhoto,photoLimit} from './order-photos.js';
import {localDay,validClient} from './operations.js';
import {previewClientDocument,setupPaymentSelect} from './client-document.js';

const text=(value,max)=>typeof value==='string'&&value.length<=max;
const id=value=>typeof value==='string'&&/^[a-f0-9-]{36}$/.test(value);
export function validProduct(row){
  return row&&text(row.name,100)&&row.name.trim()&&text(row.category,60)&&row.category.trim()&&
    text(row.description,800)&&text(row.composition,1000)&&
    Number.isFinite(row.unitPrice)&&row.unitPrice>=0&&row.unitPrice<=1e9&&Math.abs(row.unitPrice*100-Math.round(row.unitPrice*100))<1e-6&&
    Number.isSafeInteger(row.minQuantity)&&row.minQuantity>=1&&row.minQuantity<=100000&&row.unitPrice*row.minQuantity<=1e9&&
    Number.isSafeInteger(row.leadDays)&&row.leadDays>=0&&row.leadDays<=3650&&
    (row.templateId===''||id(row.templateId))&&validPhotos(row.photos)&&typeof row.active==='boolean';
}
export const productTotal=(product,quantity)=>Math.round(product.unitPrice*100)*quantity/100;
const $=id=>document.getElementById(id);
const money=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
const cash=value=>money.format(value);
const inputPrice=value=>String(value).replace('.',',');
export const productCategories=['Topo de bolo','Sublimação','Papelaria','Kits de festa','Volta às aulas'];
function el(tag,value,className){
  const node=document.createElement(tag);if(value!==undefined)node.textContent=value;if(className)node.className=className;return node;
}
function button(label,handler){const node=el('button',label,'button light');node.type='button';node.addEventListener('click',handler);return node;}
function image(photo,name){const node=el('img');node.src=photoUrl(photo);node.alt=name||photo.name;node.loading='lazy';return node;}
function updated(old){return {id:old?.id??crypto.randomUUID(),updated:Math.max(Date.now(),(old?.updated??0)+1)};}

export function setupProducts({getWorkspace,save,notify,onOrder,onPricing,changed=()=>{}}){
  const form=$('product-form'),quoteForm=$('product-quote-form');
  let editing,photos=[],busy=false,generation=0,quoting;
  function photoList(){
    $('product-photos').replaceChildren(...photos.map(photo=>{
      const item=el('div');item.append(image(photo),button('Remover foto',()=>{photos=photos.filter(item=>item.id!==photo.id);photoList();}));return item;
    }));
    $('product-photo-input').disabled=busy||photos.length>=photoLimit;
    form.querySelector('[type=submit]').disabled=busy;
  }
  function open(existing){
    editing=existing;generation++;busy=false;photos=[...(existing?.photos??[])];form.reset();
    $('product-title').textContent=existing?'Editar produto':'Cadastrar produto';
    const source=existing??{name:'',category:'',description:'',composition:'',unitPrice:'',minQuantity:1,leadDays:3,templateId:''};
    const categories=[...new Set([...productCategories,...getWorkspace().products.map(item=>item.category),source.category].filter(Boolean))];
    form.elements.category.replaceChildren(new Option('Selecione a categoria',''),...categories.map(name=>new Option(name,name)));
    for(const key of ['name','category','description','composition','minQuantity','leadDays'])form.elements[key].value=source[key];
    form.elements.unitPrice.value=inputPrice(source.unitPrice);
    const templates=getWorkspace().templates;
    form.elements.templateId.replaceChildren(new Option('Sem ficha vinculada',''),...templates.map(item=>new Option(item.form.name,item.id)));
    if(source.templateId&&!templates.some(item=>item.id===source.templateId))form.elements.templateId.add(new Option('Ficha indisponível neste dispositivo',source.templateId));
    form.elements.templateId.value=source.templateId;
    $('product-error').hidden=true;$('product-upload-status').textContent='';photoList();
    $('product-dialog').showModal();
  }
  $('product-dialog').addEventListener('close',()=>{generation++;busy=false;});
  $('product-photo-input').addEventListener('change',async event=>{
    const files=[...event.target.files];event.target.value='';
    if(files.length+photos.length>photoLimit){$('product-upload-status').textContent='Você pode adicionar até 6 fotos por produto.';return;}
    const attempt=generation;busy=true;photoList();
    try{
      for(const file of files){
        $('product-upload-status').textContent='Enviando '+file.name+'…';
        const photo=await uploadPhoto(file);if(attempt!==generation)return;photos.push(photo);photoList();
      }
      $('product-upload-status').textContent='Fotos enviadas. Salve o produto para guardar os anexos.';
    }catch(error){if(attempt===generation)$('product-upload-status').textContent=error.message;}
    finally{if(attempt===generation){busy=false;photoList();}}
  });
  form.addEventListener('submit',event=>{
    event.preventDefault();if(busy)return;
    const data=Object.fromEntries(new FormData(form));
    const product={...updated(editing),name:data.name.trim(),category:data.category.trim(),description:data.description.trim(),composition:data.composition.trim(),
      unitPrice:decimal(data.unitPrice),minQuantity:decimal(data.minQuantity),leadDays:decimal(data.leadDays),templateId:data.templateId,photos:[...photos],active:editing?.active??true};
    if(!validProduct(product)){
      $('product-error').textContent='Confira o nome, a categoria e os valores. Use até duas casas decimais no preço e números inteiros na quantidade mínima e no prazo.';
      $('product-error').hidden=false;return;
    }
    const ok=save({products:[product]});
    if(ok){
      $('product-search').value='';$('product-category-filter').value='';
      $('product-show-archived').checked=!product.active;
    }
    render();changed();
    if(ok){
      $('product-dialog').close();notify('Produto salvo. Ele está aparecendo na lista.');
      requestAnimationFrame(()=>{
        const card=$('products-grid').querySelector('[data-product-id="'+product.id+'"]');
        if(card){card.scrollIntoView({block:'center'});card.focus({preventScroll:true});}
      });
    }
    else notify('Não foi possível salvar neste navegador. Mantenha esta tela aberta e tente novamente.');
  });
  function archive(product){
    const ok=save({products:[{...product,...updated(product),active:!product.active}]});render();changed();
    notify(ok?(product.active?'Produto arquivado.':'Produto restaurado.'):'Não foi possível salvar neste navegador.');
  }
  function viewPhotos(product){
    $('photo-title').textContent='Fotos · '+product.name;
    $('photo-gallery').replaceChildren(...product.photos.map(photo=>{const figure=el('figure');figure.append(image(photo,product.name));return figure;}));
    $('photo-dialog').showModal();
  }
  function render(){
    const ws=getWorkspace(),category=$('product-category-filter').value;
    const categories=[...new Set(ws.products.map(item=>item.category))].sort((a,b)=>a.localeCompare(b,'pt-BR'));
    $('product-category-filter').replaceChildren(new Option('Todas as categorias',''),...categories.map(item=>new Option(item,item)));
    $('product-category-filter').value=categories.includes(category)?category:'';
    const selectedCategory=$('product-category-filter').value;
    const query=$('product-search').value.trim().toLocaleLowerCase('pt-BR');
    const items=ws.products.filter(item=>(item.active||$('product-show-archived').checked)&&(!selectedCategory||item.category===selectedCategory)&&
      [item.name,item.description,item.composition].join(' ').toLocaleLowerCase('pt-BR').includes(query));
    const available=ws.products.filter(item=>item.active||$('product-show-archived').checked).length;
    $('products-count').textContent=items.length===available ? items.length+(items.length===1?' produto':' produtos') :
      'Mostrando '+items.length+' de '+available+' produtos. Limpe os filtros para ver todos.';
    $('clear-product-filters').hidden=!query&&!selectedCategory&&!$('product-show-archived').checked;
    $('products-grid').replaceChildren(...items.map(product=>{
      const card=el('article',undefined,'catalog-card');card.dataset.productId=product.id;card.tabIndex=-1;
      if(product.photos?.length){const cover=button('',()=>viewPhotos(product));cover.className='catalog-cover';cover.setAttribute('aria-label','Ver fotos de '+product.name);cover.append(image(product.photos[0],product.name));card.append(cover);}
      else card.append(el('div','Adicione a foto do seu produto','catalog-no-photo'));
      const body=el('div',undefined,'catalog-body');
      body.append(el('p',product.category,'catalog-category'),el('h2',product.name),el('strong',cash(product.unitPrice)+' por unidade ou kit','catalog-price'));
      if(!product.active)body.append(el('p','Arquivado','payment-tag'));
      if(product.description)body.append(el('p',product.description,'hint'));
      if(product.composition)body.append(el('p','Composição: '+product.composition,'hint'));
      body.append(el('p','Mínimo: '+product.minQuantity+' · '+(product.leadDays?'Prazo de produção: '+product.leadDays+' dias':'Prazo a combinar'),'hint'));
      const template=ws.templates.find(item=>item.id===product.templateId);
      if(product.templateId)body.append(el('p',template?'Ficha: '+template.form.name:'Ficha vinculada indisponível neste dispositivo.','hint'));
      const actions=el('div',undefined,'actions row');
      if(product.active)actions.append(button('Fazer orçamento',()=>openQuote(product)),button('Lançar pedido',()=>onOrder(product,product.minQuantity)),button('Ver custos / precificar',()=>startPricing(product)));
      actions.append(button('Editar produto',()=>open(product)),button(product.active?'Arquivar':'Restaurar',()=>archive(product)));
      body.append(actions);card.append(body);return card;
    }));
    if(!items.length)$('products-grid').append(el('p',ws.products.length?(available?'Nenhum produto encontrado com estes filtros. Toque em Limpar filtros para ver seus produtos.':'Os produtos cadastrados estão arquivados. Marque Incluir arquivados para consultá-los.'):'Cadastre seu primeiro produto com foto e preço. Suas fichas técnicas continuam disponíveis para vincular ao cadastro.','card hint'));
  }
  function quoteValues(){
    if(!quoting)return null;
    const values=Object.fromEntries(new FormData(quoteForm));
    const quantity=decimal(values.quantity),unitPrice=decimal(values.unitPrice);
    const customerId=quoteForm.elements.customerId.value;
    const customer=getWorkspace().customers.find(item=>item.id===customerId);
    const client={customerId,customer:customer?.name??values.customer.trim(),orderDate:values.orderDate,dueDate:values.dueDate,payment:values.payment,paymentMethod:values.paymentMethod.trim()};
    if(!Number.isSafeInteger(quantity)||quantity<quoting.minQuantity||quantity>100000||!Number.isFinite(unitPrice)||unitPrice<0||unitPrice>1e9||Math.abs(unitPrice*100-Math.round(unitPrice*100))>1e-6||!validClient(client))return null;
    const total=productTotal({unitPrice},quantity);if(total>1e9)return null;
    return {...client,product:quoting.name,quantity,unitPrice,total};
  }
  function quoteTotal(){
    const value=quoteValues();$('product-quote-total').textContent=value?cash(value.total):'Confira a quantidade, o preço e as datas.';
  }
  function openQuote(product){
    quoting=product;quoteForm.reset();
    $('product-quote-title').textContent='Orçamento · '+product.name;
    quoteForm.elements.quantity.min=String(product.minQuantity);quoteForm.elements.quantity.value=product.minQuantity;
    quoteForm.elements.unitPrice.value=inputPrice(product.unitPrice);quoteForm.elements.orderDate.value=localDay();
    quoteForm.elements.customerId.replaceChildren(new Option('Digitar sem cadastro',''),...getWorkspace().customers.map(item=>new Option(item.name,item.id)));
    setupPaymentSelect(quoteForm.elements.payment);quoteForm.elements.payment.value='pending';
    quoteForm.elements.customer.readOnly=false;$('product-quote-error').hidden=true;quoteTotal();$('product-quote-dialog').showModal();
  }
  quoteForm.addEventListener('input',quoteTotal);
  quoteForm.elements.customerId.addEventListener('change',()=>{
    const customer=getWorkspace().customers.find(item=>item.id===quoteForm.elements.customerId.value);
    quoteForm.elements.customer.value=customer?.name??'';quoteForm.elements.customer.readOnly=Boolean(customer);quoteTotal();
  });
  quoteForm.addEventListener('submit',event=>{
    event.preventDefault();const value=quoteValues();
    if(!value||!value.customer){$('product-quote-error').textContent='Informe a cliente e confira a quantidade mínima, o preço e as datas.';$('product-quote-error').hidden=false;return;}
    previewClientDocument(value,'Orçamento');
  });
  $('copy-product-quote').addEventListener('click',async()=>{
    const value=quoteValues();if(!value)return notify('Confira a quantidade, o preço e as datas.');
    const message=[value.customer?'Olá, '+value.customer+'!':'Olá!',value.quantity+' × '+value.product,'Valor por unidade/kit: '+cash(value.unitPrice),'Total: '+cash(value.total),quoting.composition,
      value.dueDate?'Entrega combinada: '+value.dueDate.split('-').reverse().join('/'):'Prazo de produção: '+(quoting.leadDays?quoting.leadDays+' dias':'a combinar')].filter(Boolean).join('\n');
    try{await navigator.clipboard.writeText(message);notify('Orçamento copiado. Cole na conversa da cliente.');}catch{notify('Não foi possível copiar. Use a ficha em PDF.');}
  });
  $('order-product-quote').addEventListener('click',()=>{
    const value=quoteValues();if(!value)return notify('Confira a quantidade, o preço e as datas.');
    $('product-quote-dialog').close();onOrder(quoting,value.quantity,value);
  });
  function clearFilters(){
    $('product-search').value='';$('product-category-filter').value='';$('product-show-archived').checked=false;render();
  }
  $('clear-product-filters').addEventListener('click',clearFilters);
  $('new-catalog-product').addEventListener('click',()=>open());
  for(const target of ['product-search','product-category-filter','product-show-archived'])$(target).addEventListener('input',render);
  function startPricing(product){onPricing(product,getWorkspace().templates.find(item=>item.id===product.templateId));}
  return {render,open,startPricing,show:clearFilters};
}
