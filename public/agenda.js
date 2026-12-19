import {photoLimit, photoUrl, uploadPhoto} from './order-photos.js';
import {decimal} from './pricing.js';
import {orderConsumption, orderItems, inventory, localDay, monthlyOrders, normalizeName, operationalValidators, paymentLabel, ranking, statuses} from './operations.js';

import {previewClientDocument, setupPaymentSelect} from './client-document.js';

import {orderPayment,completionReceipt} from './finance.js';

const $ = id => document.getElementById(id);
const info = new Intl.NumberFormat('pt-BR',{maximumFractionDigits:6});
const money = new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
const showDate = date => date.split('-').reverse().join('/');
const pretty = amount => info.format(amount);
const hasUnitName = value => /\p{L}/u.test(value);

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function button(text, onClick) {
  const element = node('button',text,'button light');
  element.type = 'button';
  element.addEventListener('click',onClick);
  return element;
}

function options(select, entries, value) {
  select.replaceChildren(...entries.map(([key,label]) => new Option(label,key)));
  if (value !== undefined) select.value = value;
}

function labeled(label, field) {
  const wrapper = node('label',label);
  field.setAttribute('aria-label',label);
  wrapper.append(field);
  return wrapper;
}

function speakError(id, text) {
  $(id).textContent = text;
  $(id).hidden = !text;
}

function fields(form, values) {
  for (const [name,value] of Object.entries(values)) {
    if (form.elements[name]) form.elements[name].value = value;
  }
}

function changed(old) {
  return {id:old?.id ?? crypto.randomUUID(), updated:Math.max(Date.now(),(old?.updated ?? 0) + 1)};
}

export function setupOperations(getWorkspace, save, notify, onPayment) {
  const order = $('order-form');
  const materialForm = $('material-form');
  const receiptForm = $('receipt-form');
  let agendaStatus = 'all';
  const statusFilters = [['all','Todos'],['progress','Em andamento'],['approved','Arte aprovada'],['finished','Finalizados'],['canceled','Cancelados']];
  for(const [status,label] of statusFilters){
    const filter=button(label,()=>{agendaStatus=status;render();});
    filter.dataset.statusFilter=status;
    $('agenda-filters').append(filter);
  }
  let editingOrder;
  let catalogUnitPrice=null;
  let photos = [];
  let photoGeneration = 0;
  let uploading = false;
  function photoImage(photo) {
    const image=node('img');image.src=photoUrl(photo);image.alt=photo.name;image.loading='lazy';
    return image;
  }
  function showPhotos(entry) {
    $('photo-title').textContent='Fotos · '+entry.product;
    $('photo-gallery').replaceChildren(...entry.photos.map(photo=>{
      const figure=node('figure');figure.append(photoImage(photo),node('figcaption',photo.name));return figure;
    }));
    $('photo-dialog').showModal();
  }
  function renderPhotos() {
    $('order-photo-list').replaceChildren(...photos.map(photo=>{
      const item=node('div');item.append(photoImage(photo),node('p',photo.name,'hint'),button('Remover foto',()=>{
        photos=photos.filter(item=>item.id!==photo.id);renderPhotos();
      }));return item;
    }));
    $('order-photo-input').disabled=uploading || photos.length>=photoLimit;
    order.querySelector('[type=submit]').disabled=uploading;
  }
  $('order-photo-input').addEventListener('change',async event=>{
    const files=[...event.target.files];event.target.value='';
    if(files.length+photos.length>photoLimit){$('order-photo-status').textContent='Você pode anexar até 6 fotos por pedido.';return;}
    const generation=photoGeneration;uploading=true;renderPhotos();
    try {
      for(const file of files){
        $('order-photo-status').textContent='Enviando '+file.name+'…';
        const photo=await uploadPhoto(file);
        if(generation!==photoGeneration)return;
        photos.push(photo);renderPhotos();
      }
      $('order-photo-status').textContent='Fotos enviadas. Salve o pedido para guardar os anexos.';
    } catch(error) {
      if(generation===photoGeneration)$('order-photo-status').textContent=error.message;
    } finally {
      if(generation===photoGeneration){uploading=false;renderPhotos();}
    }
  });
  $('order-dialog').addEventListener('close',()=>{photoGeneration++;uploading=false;});
  let editingMaterial;
  let materialQuantityAtOpen='';
  let materialUnitLocked=false;
  let receiptMaterial;
  let loadedRecipe;
  let rulesEdited = false;
  $('agenda-month').value = localDay().slice(0,7);

  function update(patch, message) {
    const saved = save(patch);
    render();
    notify(saved ? (typeof message === 'function' ? message() : message) :
      'Falha ao salvar neste navegador. Exporte uma cópia para guardar os dados.');
  }

  function finishPayment(entry,patch){
    const ws=getWorkspace();
    const receipt=completionReceipt(entry,ws.transactions,()=>changed());
    if(!receipt)return;
    const amount=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(receipt.amount);
    const legacy=!ws.transactions.some(row=>row.orderId===entry.id&&row.type!=='expense')&&['paid','half'].includes(entry.payment);
    const note=legacy?' O status antigo de pagamento ainda não tem lançamento no caixa; o valor acima inclui esse pagamento.':'';
    if(!window.confirm('A cliente já pagou '+amount+'? Registrar esse recebimento no financeiro com a data de hoje?'+note+' Se você já lançou esse valor sem vincular ao pedido, cancele para não duplicar. OK: finalizar e registrar. Cancelar: finalizar sem novo recebimento.'))return;
    patch.transactions=[receipt];
    entry.payment='paid';
  }

  function recipeFor(product) {
    const target = normalizeName(product);
    return getWorkspace().recipes.find(recipe => normalizeName(recipe.product) === target);
  }

  function ruleEditor(rule) {
    const materials = getWorkspace().materials;
    const row = node('div',undefined,'rule');
    const materialsSelect = node('select');
    const amount = node('input');
    const basis = node('select');
    const batchYield = node('input');
    materialsSelect.dataset.field = 'materialId';
    amount.dataset.field = 'amount';
    basis.dataset.field = 'basis';
    batchYield.dataset.field = 'yield';
    materialsSelect.required = true;
    amount.required = true;
    amount.inputMode = 'decimal';
    amount.value = rule?.amount ?? '';
    batchYield.type = 'number';
    batchYield.min = '1';
    batchYield.max = '100000';
    batchYield.value = rule?.yield ?? '';
    options(materialsSelect,[['','Selecione'],...materials.map(item => [item.id,item.name+' ('+item.unit+')'])],rule?.materialId ?? '');
    options(basis,[['unit','Por unidade pedida'],['order','Por pedido inteiro'],['batch','Por folha ou lote']],rule?.basis ?? 'unit');
    const yieldLabel = labeled('Peças por folha ou lote',batchYield);
    function changeBasis() {
      yieldLabel.hidden = basis.value !== 'batch';
      batchYield.required = basis.value === 'batch';
    }
    basis.addEventListener('change',changeBasis);
    changeBasis();
    row.append(labeled('Material',materialsSelect),labeled('Quantidade do material',amount),
      labeled('Como calcular a baixa',basis),yieldLabel,button('Remover material',() => {
        row.remove();
        rulesEdited = true;
        refreshRecipeHint();
      }));
    return row;
  }

  function readRules(container = $('order-rules')) {
    return Array.from(container.children,row => {
      const value = field => row.querySelector('[data-field="'+field+'"]').value;
      const basis = value('basis');
      return {
        materialId:value('materialId'),amount:decimal(value('amount')),basis,
        ...(basis === 'batch' ? {yield:decimal(value('yield'))} : {})
      };
    });
  }

  function refreshRecipeHint() {
    const current = recipeFor(order.elements.product.value);
    $('load-recipe').hidden = !current || (loadedRecipe?.id === current.id && !rulesEdited);
    const loaded = current && loadedRecipe?.id === current.id && !rulesEdited;
    $('recipe-ready').hidden = !loaded;
    $('recipe-ready').textContent = loaded ? 'Materiais cadastrados para este produto carregados.' : '';
  }

  function loadRecipe(recipe) {
    $('order-rules').replaceChildren(...recipe.rules.map(ruleEditor));
    loadedRecipe = recipe;
    rulesEdited = false;
    refreshRecipeHint();
  }

  function extraItem(values = {}) {
    const row = node('div',undefined,'card');
    const fields = node('div',undefined,'fields');
    for(const [key,label,type] of [['product','Produto','text'],['quantity','Quantidade','number'],['total','Valor total do produto (R$)','text']]){
      const input=node('input');
      input.dataset.itemField=key;
      input.setAttribute('aria-label',label);
      input.type=type;
      input.value=values[key]??(key==='quantity'?'1':'');
      if(key==='product'){input.maxLength=100;input.setAttribute('list','order-products');input.required=true;}
      if(key==='quantity'){input.min='1';input.max='100000';input.required=true;}
      if(key==='total')input.inputMode='decimal';
      fields.append(labeled(label,input));
    }
    const rules=node('div',undefined,'stack');rules.dataset.itemRules='';
    rules.append(...(values.rules??[]).map(ruleEditor));
    const actions=node('div',undefined,'actions row');
    const add=button('Adicionar material deste produto',()=>rules.append(ruleEditor()));
    add.disabled=!getWorkspace().materials.length;
    actions.append(add,button('Carregar materiais cadastrados',()=>{
      const recipe=recipeFor(row.querySelector('[data-item-field=product]').value);
      if(!recipe)return notify('Este produto ainda não tem materiais cadastrados.');
      rules.replaceChildren(...recipe.rules.map(ruleEditor));
    }),button('Remover produto',()=>{row.remove();combinedTotal();}));
    row.append(fields,rules,actions);
    return row;
  }

  function readExtraItems(){
    return [...$('extra-order-items').children].map(row=>{
      const value=key=>row.querySelector('[data-item-field='+key+']').value.trim();
      return {product:value('product'),quantity:decimal(value('quantity')),
        total:value('total')?decimal(value('total')):null,rules:readRules(row.querySelector('[data-item-rules]'))};
    });
  }
  function combinedTotal(){
    if(!$('extra-order-items').children.length){$('order-combined-total').textContent='';return;}
    const first=order.elements.total.value.trim();
    const values=[first?decimal(first):null,...readExtraItems().map(item=>item.total)];
    $('order-combined-total').textContent=values.every(value=>Number.isFinite(value))?
      'Total da encomenda: '+money.format(values.reduce((sum,value)=>sum+Math.round(value*100),0)/100):
      'Preencha o valor total de cada produto para calcular o total da encomenda.';
  }
  $('add-order-item').addEventListener('click',()=>{
    if($('extra-order-items').children.length>=29)return notify('Limite de 30 produtos por encomenda.');
    $('extra-order-items').append(extraItem());combinedTotal();
  });
  order.elements.quantity.addEventListener('input',()=>{
    if(catalogUnitPrice===null)return;
    const quantity=decimal(order.elements.quantity.value);
    order.elements.total.value=Number.isSafeInteger(quantity)&&quantity>0?String(Math.round(catalogUnitPrice*100)*quantity/100):'';
  });
  order.elements.total.addEventListener('input',()=>{catalogUnitPrice=null;});
  order.addEventListener('input',combinedTotal);

  function newOrder(values = {}, existing) {
    editingOrder = existing;
    catalogUnitPrice=Number.isFinite(values.catalogUnitPrice)?values.catalogUnitPrice:null;
    order.elements.quantity.min=String(values.minQuantity??1);
    photoGeneration++;uploading=false;photos=[...(existing?.photos??values.photos??[])];
    $('order-photo-status').textContent='';renderPhotos();
    loadedRecipe = undefined;
    rulesEdited = false;
    const ws = getWorkspace();
    const products = new Map();
    for (const name of [...ws.templates.map(item=>item.form.name),...ws.recipes.map(item=>item.product),...ws.orders.flatMap(item=>orderItems(item).map(line=>line.product))]) {
      if (name) products.set(normalizeName(name),name);
    }
    $('order-products').replaceChildren(...[...products.values()].sort((a,b)=>a.localeCompare(b,'pt-BR')).map(name => new Option(name)));
    order.reset();
    $('extra-order-items').replaceChildren(...(existing?.items?.slice(1)??[]).map(extraItem));
    order.elements.reuse.checked = true;
    options(order.elements.status,Object.entries(statuses),existing?.status ?? 'progress');
    setupPaymentSelect(order.elements.payment);
    const paymentState=existing?orderPayment(existing,ws.transactions):null;
    order.elements.payment.disabled=Boolean(paymentState?.recorded);
    if(paymentState?.recorded)order.elements.payment.value=paymentState.payment;
    $('order-title').textContent = existing ? 'Editar pedido' : 'Novo pedido';
    fields(order,{
      product:'',customer:'',quantity:1,total:'',orderDate:localDay(),dueDate:'',notes:'',payment:'pending',paymentMethod:'',...values
    });
    if(paymentState?.recorded)order.elements.payment.value=paymentState.payment;
    combinedTotal();
    $('order-customer').value = existing?.customerId ?? values.customerId ?? '';
    order.elements.customer.readOnly = Boolean($('order-customer').value);
    $('order-rules').replaceChildren(...(existing ? orderItems(existing)[0].rules : values.rules??[]).map(ruleEditor));
    $('add-rule').disabled = !ws.materials.length;
    $('order-material-hint').textContent = ws.materials.length
      ? 'O saldo é atualizado ao salvar. Use “por folha ou lote” para arredondar para lotes inteiros.'
      : 'Cadastre materiais na aba Estoque para calcular a baixa dos pedidos.';
    speakError('order-error','');
    const recipe = recipeFor(order.elements.product.value);
    if (!existing && recipe && !values.rules) loadRecipe(recipe);
    refreshRecipeHint();
    if (!$('order-dialog').open) $('order-dialog').showModal();
  }

  function openExisting(entry) {
    newOrder({
      product:orderItems(entry)[0].product,customer:entry.customer,quantity:orderItems(entry)[0].quantity,total:orderItems(entry)[0].total ?? '',
      orderDate:entry.orderDate,dueDate:entry.dueDate,notes:entry.notes,
      payment:entry.payment ?? 'unknown',paymentMethod:entry.paymentMethod ?? ''
    },entry);
  }

  function openMaterial(existing) {
    editingMaterial = existing;
    materialForm.reset();
    const ws=getWorkspace();
    const stock=existing?inventory(ws).find(item=>item.id===existing.id):null;
    const inUse=existing && (ws.receipts.some(item=>item.materialId===existing.id) ||
      (ws.stockAdjustments??[]).some(item=>item.materialId===existing.id) ||
      ws.orders.some(item=>orderConsumption(item).has(existing.id)) ||
      ws.recipes.some(item=>item.rules.some(rule=>rule.materialId===existing.id)));
    materialUnitLocked=Boolean(inUse&&hasUnitName(existing.unit));
    const units=['folhas','unidades','peças','metros','centímetros','gramas','mililitros'];
    if(existing?.unit&&hasUnitName(existing.unit)&&!units.includes(existing.unit))units.push(existing.unit);
    options(materialForm.elements.unit,units.map(unit=>[unit,unit[0].toLocaleUpperCase('pt-BR')+unit.slice(1)]));
    materialQuantityAtOpen=stock?String(stock.balance):'';
    fields(materialForm,{name:existing?.name??'',unit:existing&&hasUnitName(existing.unit)?existing.unit:'folhas',
      quantity:materialQuantityAtOpen,restockDate:stock?.lastRestockDate||localDay(),minimum:existing?.minimum??'',ageLimit:existing?.ageLimit??60});
    materialForm.elements.unit.disabled=materialUnitLocked;
    materialForm.elements.restockDate.max=localDay();
    $('stock-unit-hint').hidden=!materialUnitLocked;
    $('stock-advanced').open=false;
    $('stock-count-hint').textContent=stock?.balance<0?
      'Os pedidos registrados consomem mais do que as entradas cadastradas. Informe a quantidade que você tem hoje para conferir o estoque.':
      'Informe o total que você tem hoje. Nas próximas compras, use Repor estoque para somar o que chegou.';
    $('material-title').textContent=existing?'Atualizar estoque':'Cadastrar estoque';
    speakError('material-error','');$('material-dialog').showModal();
  }

  function openReceipt(material) {
    receiptMaterial = material;
    receiptForm.reset();
    $('receipt-material').textContent = material.name+' · '+material.unit;
    receiptForm.elements.date.value = localDay();
    receiptForm.elements.date.max = localDay();
    speakError('receipt-error','');
    receiptPreview();
    $('receipt-dialog').showModal();
  }

  $('new-order').addEventListener('click',()=>newOrder());
  $('new-material').addEventListener('click',()=>openMaterial());
  $('agenda-month').addEventListener('input',render);
  $('current-month').addEventListener('click',()=>{
    $('agenda-month').value = localDay().slice(0,7);
    render();
  });
  for (const close of document.querySelectorAll('[data-close]')) {
    close.addEventListener('click',() => $(close.dataset.close).close());
  }
  $('add-rule').addEventListener('click',()=>{
    if ($('order-rules').children.length >= 40) return notify('Limite de 40 linhas de materiais por pedido.');
    $('order-rules').append(ruleEditor());
    rulesEdited = true;
    refreshRecipeHint();
  });
  $('order-rules').addEventListener('input',()=>{
    rulesEdited = true;
    refreshRecipeHint();
  });
  order.elements.product.addEventListener('input',refreshRecipeHint);
  order.elements.product.addEventListener('change',()=>{
    const recipe = recipeFor(order.elements.product.value);
    if (editingOrder || rulesEdited || recipe?.id === loadedRecipe?.id) return;
    if (recipe) loadRecipe(recipe);
    else if (loadedRecipe) {
      $('order-rules').replaceChildren();
      loadedRecipe = undefined;
    }
  });
  order.elements.product.addEventListener('change',refreshRecipeHint);
  $('load-recipe').addEventListener('click',()=>{
    const recipe = recipeFor(order.elements.product.value);
    if (recipe) loadRecipe(recipe);
  });
  order.addEventListener('submit',event=>{
    event.preventDefault();
    if(uploading)return;
    const input = new FormData(order);
    const rules = readRules();
    const recordedPayment=editingOrder&&orderPayment(editingOrder,getWorkspace().transactions).recorded;
    if(input.get('payment')==='partial'&&!recordedPayment){
      return speakError('order-error','Salve o pedido com o status pendente e use Registrar pagamento para informar o valor parcial recebido.');
    }
    const entry = {
      ...changed(editingOrder),photos:[...photos],product:input.get('product').trim(),customer:input.get('customer').trim(),customerId:$('order-customer').value,
      quantity:decimal(input.get('quantity')),status:input.get('status'),orderDate:input.get('orderDate'),
      stockDate:editingOrder?.stockDate ?? localDay(),dueDate:input.get('dueDate'),
      payment:editingOrder&&orderPayment(editingOrder,getWorkspace().transactions).recorded ? orderPayment(editingOrder,getWorkspace().transactions).payment : input.get('payment'),paymentMethod:input.get('paymentMethod').trim(),
      total:input.get('total').trim() ? decimal(input.get('total')) : null,notes:input.get('notes').trim(),rules
    };
    const extras=readExtraItems();
    if(extras.length){
      const items=[{product:entry.product,quantity:entry.quantity,total:entry.total,rules},...extras];
      entry.items=items;
      entry.total=items.every(item=>Number.isFinite(item.total))?
        items.reduce((sum,item)=>sum+Math.round(item.total*100),0)/100:null;
    }
    if (!operationalValidators.orders(entry)) {
      return speakError('order-error','Confira o produto, a quantidade, as datas e os valores dos materiais.');
    }
    const patch = {orders:[entry]};
    if(entry.status==='finished'&&editingOrder?.status!=='finished')finishPayment(entry,patch);
    if (input.has('reuse')) {
      const recipes=new Map();
      for(const item of orderItems(entry)){
        if(item.rules.length)recipes.set(normalizeName(item.product),{...changed(recipeFor(item.product)),product:item.product,rules:item.rules});
      }
      patch.recipes=[...recipes.values()];
    }
    $('agenda-month').value = entry.orderDate.slice(0,7);
    $('order-dialog').close();
    update(patch,() => {
      if (!orderItems(entry).some(item=>item.rules.length)) return 'Pedido salvo sem baixa de materiais.';
      if (entry.status === 'canceled') return 'Pedido cancelado salvo. Estoque atualizado.';
      const used = orderConsumption(entry);
      const low = inventory(getWorkspace()).filter(item=>used.has(item.id) && item.low);
      return low.length ? 'Pedido salvo. Estoque baixo: '+low.map(item=>item.name).join(', ')+'.' :
        'Pedido salvo. Estoque atualizado.';
    });
  });
  materialForm.addEventListener('submit',event=>{
    event.preventDefault();
    const input=new FormData(materialForm),ws=getWorkspace();
    const current=editingMaterial?inventory(ws).find(item=>item.id===editingMaterial.id):null;
    const quantityText=input.get('quantity').trim(),quantity=decimal(quantityText);
    const counted=!editingMaterial||quantityText!==materialQuantityAtOpen;
    const previous=editingMaterial?ws.materials.find(item=>item.id===editingMaterial.id):undefined;
    const material={...previous,...changed(previous),name:input.get('name').trim(),
      unit:materialUnitLocked?editingMaterial.unit:input.get('unit'),minimum:decimal(input.get('minimum')),ageLimit:decimal(input.get('ageLimit')),restockDate:input.get('restockDate')};
    if(!operationalValidators.materials(material)||!hasUnitName(material.unit)||material.restockDate>localDay())
      return speakError('material-error','Confira o nome, a data da reposição e a quantidade para o alerta. A data deve ser até hoje.');
    if(counted&&(!Number.isFinite(quantity)||quantity<0||quantity>1e9||Math.abs(quantity*1e6-Math.round(quantity*1e6))>0.00001))
      return speakError('material-error','Informe a quantidade que você tem: zero ou mais, com até seis casas decimais.');
    if(ws.materials.some(item=>item.id!==material.id&&normalizeName(item.name)===normalizeName(material.name)))
      return speakError('material-error','Já existe um material com esse nome. Use Editar estoque ou Repor estoque no cadastro existente.');
    const patch={materials:[material]};
    if(!editingMaterial&&quantity>0)patch.receipts=[{...changed(),materialId:material.id,amount:quantity,date:material.restockDate}];
    if(editingMaterial&&counted){
      const delta=Math.round((quantity-current.balance)*1e6)/1e6;
      if(delta!==0){
        const adjustment={...changed(),materialId:material.id,delta,date:localDay()};
        if(!operationalValidators.stockAdjustments(adjustment))return speakError('material-error','Confira a quantidade informada.');
        patch.stockAdjustments=[adjustment];
      }
    }
    $('material-dialog').close();update(patch,'Estoque salvo. A quantidade e os alertas foram atualizados.');
  });
  function receiptPreview(){
    if(!receiptMaterial)return;
    const stock=inventory(getWorkspace()).find(item=>item.id===receiptMaterial.id);
    const amount=decimal(receiptForm.elements.amount.value);
    $('receipt-preview').textContent='Quantidade atual: '+pretty(stock?.balance??0)+' '+receiptMaterial.unit+
      (Number.isFinite(amount)&&amount>0?' · Após a reposição: '+pretty((stock?.balance??0)+amount)+' '+receiptMaterial.unit:'');
  }
  receiptForm.addEventListener('input',receiptPreview);
  receiptForm.addEventListener('submit',event=>{
    event.preventDefault();
    const input=new FormData(receiptForm);
    const receipt={...changed(),materialId:receiptMaterial.id,amount:decimal(input.get('amount')),date:input.get('date')};
    if(!operationalValidators.receipts(receipt)||receipt.date>localDay())return speakError('receipt-error','Informe quanto chegou e uma data de reposição até hoje.');
    const previous=getWorkspace().materials.find(item=>item.id===receiptMaterial.id);
    const stock=inventory(getWorkspace()).find(item=>item.id===receiptMaterial.id);
    const material={...previous,...changed(previous),restockDate:[stock?.lastRestockDate??'',receipt.date].sort().at(-1)};
    $('receipt-dialog').close();update({receipts:[receipt],materials:[material]},'Reposição salva. Quantidade atualizada.');
  });

  function orderCard(entry, stock) {
    const card = node('article',undefined,'order-card');
    if(entry.photos?.length){
      const cover=button('',()=>showPhotos(entry));
      cover.className='order-cover';
      cover.setAttribute('aria-label','Abrir fotos de '+entry.product);
      const image=photoImage(entry.photos[0]);image.alt='Capa do pedido: '+entry.product;
      cover.append(image,node('span',entry.photos.length+' '+(entry.photos.length===1?'foto':'fotos'),'cover-count'));
      card.append(cover);
    }
    const lines = [entry.customer,pretty(orderItems(entry).reduce((n,item)=>n+item.quantity,0))+' un.',entry.total === null ? '' : money.format(entry.total)].filter(Boolean);
    const details = [showDate(entry.orderDate)];
    if (entry.dueDate) details.push('Prazo '+showDate(entry.dueDate));
    card.append(node('h3',orderItems(entry).map(item=>item.product).join(' + ')),node('p',lines.join(' · '),'hint'),node('p',details.join(' · '),'hint'));
    card.append(node('p',paymentLabel(orderPayment(entry,getWorkspace().transactions).payment),'payment-tag'), ...(entry.paymentMethod ? [node('p',entry.paymentMethod,'hint')] : []));
    if (entry.dueDate && entry.dueDate < localDay() && ['progress','approved'].includes(entry.status)) {
      card.append(node('p','Prazo vencido','form-error'));
    }
    if(entry.items)card.append(node('p',entry.items.map(item=>pretty(item.quantity)+' × '+item.product).join(' · '),'hint'));
    if (entry.notes) card.append(node('p',entry.notes,'hint'));
    if (entry.status !== 'canceled') {
      const amounts = orderConsumption(entry);
      const low = stock.filter(item=>amounts.has(item.id) && item.low);
      if (low.length) card.append(node('p','Estoque baixo: '+low.map(item=>item.name).join(', '),'form-error'));
      if (!orderItems(entry).some(item=>item.rules.length)) card.append(node('p','Sem materiais vinculados','hint'));
    }
    const select = node('select');
    options(select,Object.entries(statuses),entry.status);
    select.addEventListener('change',()=>{
      const status = select.value;
      if (status === 'canceled' && !window.confirm('Cancelar este pedido e devolver os materiais vinculados ao saldo?')) {
        select.value = entry.status;
        return;
      }
      const next={...entry,...changed(entry),status};
      const patch={orders:[next]};
      if(status==='finished'&&entry.status!=='finished')finishPayment(next,patch);
      update(patch,patch.transactions?'Pedido finalizado. Recebimento registrado no financeiro.':'Status atualizado.');
    });
    const actions = node('div',undefined,'actions row');
    if(entry.status==='finished'&&completionReceipt(entry,getWorkspace().transactions,()=>({}))){
      actions.append(button('Receber saldo no financeiro',()=>{
        const next={...entry,...changed(entry)};
        const patch={orders:[next]};finishPayment(next,patch);
        if(patch.transactions)update(patch,'Recebimento registrado no financeiro.');
      }));
    }
    actions.append(button('Registrar pagamento',()=>onPayment(entry)),button('Editar pedido',()=>openExisting(entry)),button('Anexar fotos',()=>{openExisting(entry);$('order-photo-input').scrollIntoView({block:'center'});$('order-photo-input').focus();}),button('Ficha da cliente',()=>{
      if (!entry.customer) {
        openExisting(entry);
        order.elements.customer.focus();
        notify('Preencha e salve o nome da cliente antes de gerar a ficha.');
        return;
      }
      const paid=orderPayment(entry,getWorkspace().transactions);
      previewClientDocument({...entry,payment:paid.payment,paidAmount:paid.recorded?paid.paid/100:undefined},'Ficha do pedido');
    }));
    card.append(labeled('Mover para',select),actions);
    return card;
  }

  function renderAgenda(ws, stock) {
    const month = $('agenda-month').value || localDay().slice(0,7);
    const orders = monthlyOrders(ws.orders,month).sort((a,b)=>
      (a.dueDate || '9999').localeCompare(b.dueDate || '9999') || a.orderDate.localeCompare(b.orderDate)
    );
    const board = $('kanban');
    board.replaceChildren();
    board.classList.toggle('filtered-board',agendaStatus!=='all');
    document.querySelector('.canceled-orders').hidden=agendaStatus!=='all';
    for(const [status,label] of statusFilters){
      const filter=$('agenda-filters').querySelector('[data-status-filter="'+status+'"]');
      const count=orders.filter(item=>status==='all'||item.status===status).length;
      filter.textContent=label+' ('+count+')';
      filter.setAttribute('aria-pressed',String(status===agendaStatus));
    }
    for (const [status,label] of Object.entries(statuses)) {
      const group = orders.filter(item=>item.status===status);
      if (status === 'canceled' && agendaStatus==='all') {
        $('canceled-count').textContent = '('+group.length+')';
        $('canceled-list').replaceChildren(...(group.length ? group.map(item=>orderCard(item,stock)) :
          [node('p','Nenhum pedido cancelado neste mês.','hint')]));
        continue;
      }
      if(agendaStatus!=='all' && status!==agendaStatus)continue;
      const lane = node('section',undefined,'lane');
      const list = node('div',undefined,agendaStatus==='all'?'stack':'filtered-orders');
      list.append(...(group.length ? group.map(item=>orderCard(item,stock)) : [node('p','Nenhum pedido neste status.','hint')]));
      lane.append(node('h2',label+' ('+group.length+')'),list);
      board.append(lane);
    }
    const ranks = ranking(orders);
    const target = $('ranking');
    if (ranks.length) {
      const table = node('table');
      const header = table.createTHead().insertRow();
      for (const label of ['Produto','Pedidos','Unidades']) {
        const cell = node('th',label);
        cell.scope = 'col';
        header.append(cell);
      }
      const tbody = table.createTBody();
      for (const item of ranks) {
        const row = tbody.insertRow();
        for (const value of [item.product,pretty(item.orders),pretty(item.units)]) row.insertCell().textContent = value;
      }
      target.replaceChildren(table);
    } else {
      target.replaceChildren(node('p','Os produtos aparecem aqui após o lançamento dos pedidos do mês.','hint'));
    }
    const flagged = stock.filter(item=>item.low || item.agingAmount>0).length;
    const alert = $('agenda-alert');
    alert.hidden = !flagged;
    const alertLink = node('a','Ver alertas de estoque');
    alertLink.href = '#estoque';
    alert.replaceChildren((flagged===1 ? '1 material com alerta. ' : flagged+' materiais com alerta. '),alertLink);
  }

  function renderStock(ws, stock) {
    const alerts=[],aging=[],articles=[];
    const low=stock.filter(item=>item.low);
    $('global-stock-alert').hidden=!low.length;
    $('global-stock-message').textContent=low.length?(low.length===1?'1 material precisa de reposição: ':low.length+' materiais precisam de reposição: ')+
      low.slice(0,3).map(item=>item.name).join(', ')+(low.length>3?' e mais '+(low.length-3):'')+'.':'';
    for(const item of stock){
      const balance=pretty(item.balance)+' '+item.unit;
      if(item.low){
        const description=item.balance<0?'Os pedidos registrados indicam falta de '+pretty(-item.balance)+' '+item.unit:
          item.balance===0?'O material acabou':'Restam '+balance;
        alerts.push(node('p',item.name+' · '+description+'. Reponha o estoque.','stock-alert'));
      }
      if(item.agingAmount>0)aging.push(node('p',item.name+' · '+pretty(item.agingAmount)+' '+item.unit+' há '+item.ageLimit+' dias ou mais.','stock-alert'));
      const card=node('article',undefined,'card record stock-record');card.classList.toggle('stock-low',item.low);
      const details=node('div'),actions=node('div',undefined,'actions row');
      details.append(node('h3',item.name),node('p',item.balance<0?'Faltam '+pretty(-item.balance)+' '+item.unit:balance,'stock-quantity'),
        node('p',item.low?'Precisa repor':'Estoque em dia','stock-status'),
        node('p','Última reposição: '+(item.lastRestockDate?showDate(item.lastRestockDate):'não informada'),'hint'),
        node('p','Avisar com '+pretty(item.minimum)+' '+item.unit+' ou menos.','hint'));
      actions.append(button('Repor estoque',()=>openReceipt(item)),button('Editar estoque',()=>openMaterial(item)));
      card.append(details,actions);articles.push(card);
    }
    $('stock-alerts').replaceChildren(...(alerts.length?alerts:[node('p','Tudo certo: nenhum material abaixo do limite de reposição.','hint')]));
    $('stock-aging-count').textContent='('+aging.length+')';
    $('stock-aging-alerts').replaceChildren(...(aging.length?aging:[node('p','Nenhum material parado por muito tempo.','hint')]));
    $('stock-list').replaceChildren(...(articles.length?articles:[node('p','Toque em Cadastrar estoque e informe a quantidade que você já tem.','hint')]));
    const byId=new Map(stock.map(item=>[item.id,item]));
    const receipts=[...ws.receipts].sort((a,b)=>b.date.localeCompare(a.date)||b.updated-a.updated).slice(0,12).map(receipt=>{
      const item=byId.get(receipt.materialId);
      return node('p',[showDate(receipt.date),item?.name??'Material','+ '+pretty(receipt.amount)+' '+(item?.unit??'')].join(' · '),'card');
    });
    $('receipts-list').replaceChildren(...(receipts.length?receipts:[node('p','As reposições que você registrar aparecerão aqui.','hint')]));
  }

  function render() {
    const workspace = getWorkspace();
    const stock = inventory(workspace);
    renderAgenda(workspace,stock);
    renderStock(workspace,stock);
  }

  return {render,newOrder,openExisting};
}
