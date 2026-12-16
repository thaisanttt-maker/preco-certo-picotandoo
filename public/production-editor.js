import {blankProduction,bases,conversion,costSettingsId,decimal,durationMinutes,durationInput,measures,processes,validCostSettings,validSupply} from './production.js';
import {localDay} from './operations.js';

const $ = id => document.getElementById(id);
const money = new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
const number = new Intl.NumberFormat('pt-BR',{maximumFractionDigits:6});
const formMoney = new Intl.NumberFormat('pt-BR',{useGrouping:false,minimumFractionDigits:2,maximumFractionDigits:2});
const materialSeed = {supplyId:'',name:'',price:'',size:'',purchaseUnit:'sheet',useUnit:'sheet',
  yield:'',actualSheets:'',impression:'',amount:'1',consumptionMode:'length',rollWidth:'',pieceWidth:'',pieceHeight:'',pieces:'1'};
const stepSeed = {process:'art',basis:'order',minutes:'',sheetId:''};
const supplySeed = {name:'',category:'',price:'',size:'',purchaseUnit:'sheet',supplier:'',priceDate:'',impression:'',rollWidth:''};

function node(tag,text,className) {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  if (className) el.className = className;
  return el;
}

function action(text,handler) {
  const button = node('button',text,'button light');
  button.type = 'button';
  button.addEventListener('click',handler);
  return button;
}

function optionList(select, entries, value = select.value) {
  const signature = JSON.stringify(entries);
  if (select.dataset.options !== signature) {
    select.replaceChildren(...entries.map(([id,label])=>new Option(label,id)));
    select.dataset.options = signature;
  }
  select.value = value;
}

function field(label,key,value,entries,decimalInput = true) {
  const control = node(entries ? 'select' : 'input');
  control.dataset.key = key;
  if (entries) optionList(control,entries,value);
  else {
    control.value = value;
    control.maxLength = decimalInput ? 32 : 100;
    if (decimalInput) control.inputMode = 'decimal';
  }
  const wrapper = node('label');
  wrapper.append(node('span',label));
  control.setAttribute('aria-label',label);
  wrapper.append(control);
  return wrapper;
}

const get = (row,key) => row.querySelector('[data-key="'+key+'"]');
const readFields = (row,shape) => Object.fromEntries(Object.keys(shape).map(key=>[key,get(row,key).value.trim()]));

export function setupProductionEditor({form,getWorkspace,saveSupply,saveCostSettings,notify,change}) {
  const list = $('production-materials');
  const steps = $('production-steps');
  const supplyForm = $('supply-form');
  const quantityControl = $('materials-quantity');
  const settingsForm = $('cost-settings-form');
  let editingSettings = false;
  let editingSupply;
  let editedPriceDate = false;
  let compact = true;
  let manualMaterial = '';
  let manualMinutes = '';

  function readCostSettings() {
    return getWorkspace().costSettings.find(item=>item.id===costSettingsId) ?? {hour:'',print:''};
  }

  function catalogImpression(supply) {
    return supply?.impression || readCostSettings().print || form.elements.print.value;
  }

  function applyRememberedYield(layout) {
    const candidates=[...list.children].filter(row=>get(row,'useUnit').value==='sheet');
    const vinyl=candidates.filter(row=>/vinil/i.test(get(row,'name').value));
    const selected=vinyl.length===1 ? vinyl : candidates.length===1 ? candidates : [];
    for(const row of selected)get(row,'yield').value=String(layout.yield);
  }

  function applyPrintSettings() {
    for (const row of list.children) {
      if (get(row,'useUnit').value !== 'sheet' || decimal(get(row,'impression').value)===0) continue;
      const supply = getWorkspace().supplies.find(item=>item.id===get(row,'supplyId').value);
      const rate = catalogImpression(supply);
      if (rate !== '') get(row,'impression').value = rate;
    }
  }

  function supplyChoices(row) {
    const select = get(row,'supplyId');
    const selected = select.value || row.dataset.supply;
    const entries = [['','Digitar manualmente'],...getWorkspace().supplies.map(item=>[item.id,item.name])];
    if (selected && !entries.some(([id])=>id===selected)) entries.push([selected,'Insumo da ficha']);
    optionList(select,entries,selected || '');
  }

  function syncMaterial(row) {
    const purchase = get(row,'purchaseUnit').value;
    const use = get(row,'useUnit');
    const allowed = Object.entries(measures).filter(([unit])=>Number.isFinite(conversion(purchase,unit)));
    optionList(use,allowed,allowed.some(([id])=>id===use.value) ? use.value : purchase==='m' ? 'cm' : purchase);
    const sheet = use.value === 'sheet';
    for (const key of ['yield','actualSheets','impression']) get(row,key).parentElement.hidden = !sheet;
    const roll = ['m','cm'].includes(purchase);
    const area = roll && get(row,'consumptionMode').value === 'area';
    get(row,'consumptionMode').parentElement.hidden = !roll;
    get(row,'amount').parentElement.hidden = sheet || area;
    for (const key of ['rollWidth','pieceWidth','pieceHeight','pieces']) get(row,key).parentElement.hidden = !area;
    get(row,'price').parentElement.querySelector('span').textContent = roll ? 'Valor do rolo (R$)' : 'Valor do pacote (R$)';
    get(row,'size').parentElement.querySelector('span').textContent = roll ? 'Comprimento do rolo ('+measures[purchase].toLowerCase()+')' : 'Quantidade no pacote';
    get(row,'amount').parentElement.querySelector('span').textContent = roll ?
      'Consumo por peça ou kit ('+measures[use.value].toLowerCase()+')' : 'Consumo por peça ou kit';
    const source=row.querySelector('[data-source-details]');
    if(source){
      const mode=String(compact)+':'+get(row,'supplyId').value;
      if(source.dataset.mode!==mode){source.open=!compact || !get(row,'supplyId').value;source.dataset.mode=mode;}
      const unitCost=decimal(get(row,'price').value)/decimal(get(row,'size').value);
      source.querySelector('summary').textContent=Number.isFinite(unitCost) ?
        'Custo cadastrado: R$ '+number.format(unitCost)+' por '+measures[purchase].toLowerCase()+' · ajustar' : 'Valor pago e quantidade do material';
    }
    const printed=row.querySelector('[data-printed]');
    if(printed){
      printed.closest('label').hidden=!sheet || !compact;
      printed.checked=decimal(get(row,'impression').value)>0;
      get(row,'impression').parentElement.hidden=!sheet || compact&&!printed.checked;
      get(row,'useUnit').parentElement.hidden=compact && ['sheet','unit'].includes(purchase);
    }
    row.querySelector('[data-roll-note]').hidden = !roll;
    row.querySelector('[data-roll-note]').textContent = area ?
      'Informe a largura e a altura de cada recorte em cm, com as margens da laminação. O custo será proporcional à área usada. Recortes por peça ou kit permite somar capa e contracapa.' :
      'Informe o comprimento total usado por peça ou kit. Para uma agenda com capa e contracapa, some os dois comprimentos. Este modo cobra toda a largura do trecho cortado do rolo.';
  }

  function useCatalogPrice(row,keepUnprinted = false) {
    const id = get(row,'supplyId').value;
    const supply = getWorkspace().supplies.find(item=>item.id===id);
    if (!supply) return;
    for (const key of ['name','price','size','purchaseUnit']) get(row,key).value = supply[key];
    if (supply.purchaseUnit === 'sheet' && !(keepUnprinted && decimal(get(row,'impression').value)===0)) {
      get(row,'impression').value = catalogImpression(supply);
    }
    get(row,'rollWidth').value = supply.rollWidth ?? '';
    syncMaterial(row);
    change();
  }

  function materialRow(values = {}) {
    const data = {...materialSeed,impression:readCostSettings().print,...values};
    const row = node('div',undefined,'production-row');
    row.dataset.id = values.id ?? crypto.randomUUID();
    row.dataset.supply = data.supplyId;
    row.dataset.actualQuantity=data.actualQuantity??(data.actualSheets?form.elements.quantity.value:'');
    const fields = node('div',undefined,'fields');
    fields.append(field('Insumo cadastrado','supplyId','',[['','Digitar manualmente']]),
      field('Nome do material','name',data.name,null,false),
      field('Valor do pacote (R$)','price',data.price),
      field('Quantidade no pacote','size',data.size),
      field('Unidade do pacote','purchaseUnit',data.purchaseUnit,Object.entries(measures)),
      field('Forma de consumo','useUnit',data.useUnit,Object.entries(measures)),
      field('Peças por folha','yield',data.yield),
      field('Folhas realmente utilizadas (opcional)','actualSheets',data.actualSheets),
      field('Impressão por folha (R$)','impression',data.impression),
      field('Consumo por peça ou kit','amount',data.amount),
      field('Calcular consumo','consumptionMode',data.consumptionMode,[['length','Por comprimento'],['area','Por área (BOPP e vinil)']]),
      field('Largura do rolo (cm)','rollWidth',data.rollWidth),
      field('Largura do recorte (cm)','pieceWidth',data.pieceWidth),
      field('Altura do recorte (cm)','pieceHeight',data.pieceHeight),
      field('Recortes por peça ou kit','pieces',data.pieces));
    const actualNote=node('span',undefined,'hint');actualNote.dataset.actualNote='';get(fields,'actualSheets').parentElement.append(actualNote);
    const source=node('details',undefined,'material-source');source.dataset.sourceDetails='';
    source.append(node('summary','Valor pago e quantidade do material'));
    const sourceFields=node('div',undefined,'fields');
    for(const key of ['name','price','size','purchaseUnit'])sourceFields.append(get(fields,key).parentElement);
    source.append(sourceFields,node('p','Valor pago pelo pacote inteiro e quantidade que veio nele. O app calcula o custo unitário.','hint'));
    const printed=node('input');printed.type='checkbox';printed.dataset.printed='';
    const printedLabel=node('label',undefined,'inline-check');
    printedLabel.append(printed,document.createTextNode('Este papel recebe impressão'));
    fields.insertBefore(printedLabel,get(fields,'impression').parentElement);
    printed.addEventListener('input',()=>{
      const supply=getWorkspace().supplies.find(item=>item.id===get(row,'supplyId').value);
      get(row,'impression').value=printed.checked ? catalogImpression(supply)||'0' : '0';
      syncMaterial(row);change();
    });
    const actions = node('div',undefined,'actions row');
    const refreshPrice = action('Usar preço atual do cadastro',()=>useCatalogPrice(row,true));
    refreshPrice.dataset.catalogRefresh = '';
    source.append(refreshPrice);
    actions.append(action('Remover material',()=>{row.remove();change();}));
    const result = node('p',undefined,'production-result');
    result.dataset.lineResult = '';
    const rollNote = node('p',undefined,'hint');
    rollNote.dataset.rollNote = '';
    row.append(fields,source,rollNote,result,actions);
    supplyChoices(row);
    syncMaterial(row);
    get(row,'actualSheets').addEventListener('input',()=>{row.dataset.actualQuantity=get(row,'actualSheets').value.trim()?form.elements.quantity.value:'';});
    get(row,'supplyId').addEventListener('change',()=>{
      row.dataset.supply = get(row,'supplyId').value;
      useCatalogPrice(row);
      change();
    });
    for (const key of ['purchaseUnit','useUnit','consumptionMode']) get(row,key).addEventListener('change',()=>{syncMaterial(row);change();});
    return row;
  }

  function stepRow(values = {}) {
    const data = {...stepSeed,...values};
    const row = node('div',undefined,'production-row');
    const fields = node('div',undefined,'fields');
    fields.append(field('Processo','process',data.process,Object.entries(processes)),
      field('Tempo (min:seg)','minutes',durationInput(data.minutes),null,false),
      field('Tempo referente a','basis',data.basis,Object.entries(bases)),
      field('Insumo para contar as folhas','sheetId',data.sheetId,[[data.sheetId,'Selecione']]));
    const heading=node('h4');heading.dataset.stepHeading='';
    get(fields,'minutes').placeholder='Ex. 2:31';get(fields,'minutes').maxLength=32;
    row.append(heading,fields,action('Excluir etapa',()=>{row.remove();change();}));
    return row;
  }

  function read() {
    return {materialsEnabled:$('auto-materials').checked,timeEnabled:$('auto-time').checked,
      method:$('pricing-method').value,
      materials:Array.from(list.children,row=>({id:row.dataset.id,...readFields(row,materialSeed),actualQuantity:row.dataset.actualQuantity??''})),
      manualSheets:$('manual-used-sheets').value.trim(),manualSheetsQuantity:$('manual-used-sheets').dataset.quantity??'',
      steps:Array.from(steps.children,row=>{const data=readFields(row,stepSeed);return {...data,minutes:durationMinutes(data.minutes)};})};
  }

  function captureManual() {
    manualMaterial = form.elements.pieceCost.value;
    manualMinutes = form.elements.minutes.value;
  }

  function load(values = blankProduction) {
    captureManual();
    $('manual-used-sheets').value=values.manualSheets??'';
    $('manual-used-sheets').dataset.quantity=values.manualSheetsQuantity??(values.manualSheets?form.elements.quantity.value:'');
    $('auto-materials').checked = values.materialsEnabled;
    $('auto-time').checked = values.timeEnabled;
    $('pricing-method').value = values.method;
    list.replaceChildren(...values.materials.map(materialRow));
    steps.replaceChildren(...values.steps.map(stepRow));
  }

  function manualValues() {
    return {pieceCost:manualMaterial,minutes:manualMinutes};
  }

  function reflect(quote,model,quantityValue) {
    const autoMaterial = model.materialsEnabled;
    const autoTime = model.timeEnabled;
    const machine=model.steps.length===2&&model.steps.some(step=>step.process==='print')&&model.steps.some(step=>step.process==='cut');
    $('time-total-mode').setAttribute('aria-pressed',String(!autoTime));
    $('time-machine-mode').setAttribute('aria-pressed',String(autoTime&&machine));
    $('time-steps-mode').setAttribute('aria-pressed',String(autoTime&&!machine));
    const manualCount=$('manual-used-sheets');
    $('manual-sheets-note').textContent=manualCount.value&&manualCount.dataset.quantity&&decimal(manualCount.dataset.quantity)!==decimal(quantityValue)?
      'Quantidade de folhas anotada para '+manualCount.dataset.quantity+' peças. Nesta simulação, o app calcula pelo rendimento.':
      'Deixe em branco para calcular pelo rendimento. Use para conferir uma produção já realizada.';
    $('material-calculator').hidden = !autoMaterial;
    $('time-calculator').hidden = !autoTime;
    if (quantityControl.value !== quantityValue) quantityControl.value = quantityValue;
    form.elements.pieceCost.readOnly = autoMaterial;
    form.elements.minutes.readOnly = autoTime;
    const byId = new Map(quote.breakdown?.materials.map(item=>[item.id,item]) ?? []);
    const qty = decimal(quantityValue);
    const validQty = Number.isInteger(qty) && qty >= 1 && qty <= 100000;
    if (autoMaterial) form.elements.pieceCost.value = validQty && byId.size === model.materials.length && byId.size
      ? formMoney.format(quote.breakdown.material / qty) : '';
    if (autoTime) form.elements.minutes.value = validQty && quote.breakdown && model.steps.length ? number.format(quote.breakdown.minutes) : '';
    const sheetChoices = [['','Selecione']];
    if (!autoMaterial && form.elements.unit.value === 'sheet') sheetChoices.push(['manual','Folhas da seção A4']);
    for (const row of list.children) {
      syncMaterial(row);
      const id = row.dataset.id;
      row.querySelector('[data-actual-note]').textContent=get(row,'actualSheets').value&&row.dataset.actualQuantity&&decimal(row.dataset.actualQuantity)!==decimal(quantityValue)?
        'Folhas anotadas para '+row.dataset.actualQuantity+' peças. Para esta quantidade, o app usa o rendimento automático.':
        'Deixe em branco para calcular automaticamente. Use, por exemplo, 7 para conferir uma produção já feita.';
      for(const input of row.querySelectorAll('[data-key]')){
        input.removeAttribute('aria-invalid');input.removeAttribute('aria-describedby');
      }
      for(const note of row.querySelectorAll('.material-field-error'))note.remove();
      const issues=autoMaterial ? quote.breakdown?.issues?.filter(issue=>issue.id===id)??[] : [];
      row.classList.toggle('material-invalid',issues.length>0);
      const source=row.querySelector('[data-source-details]');
      if(source.dataset.validationOpened && !issues.some(issue=>get(row,issue.field)?.closest('details')===source)){
        if(!source.contains(document.activeElement))source.open=false;
        delete source.dataset.validationOpened;
      }
      for(const issue of issues){
        const input=get(row,issue.field);
        if(!input)continue;
        input.setAttribute('aria-invalid','true');
        const note=node('span',issue.message,'material-field-error');
        note.id='material-'+id+'-'+issue.field;
        input.setAttribute('aria-describedby',note.id);input.parentElement.append(note);
        const details=input.closest('details');if(details&&!details.open){details.open=true;details.dataset.validationOpened='true';}
      }
      if (autoMaterial && get(row,'useUnit').value === 'sheet') {
        sheetChoices.push([id,get(row,'name').value.trim() || 'Insumo por folha']);
      }
      const line = byId.get(id);
      row.querySelector('[data-catalog-refresh]').hidden = !getWorkspace().supplies.some(item=>item.id===get(row,'supplyId').value);
      const output = row.querySelector('[data-line-result]');
      if (!line || !validQty) {output.textContent = '';continue;}
      const unit = measures[line.useUnit].toLocaleLowerCase('pt-BR');
      if(compact){
        output.textContent=number.format(line.used)+' '+unit+(line.used===1?'':'s')+' no pedido'+
          (line.capacity===null?'':' · Rendimento: '+line.capacity+' peças · Sobra de capacidade: '+line.surplus)+
          ' · Total: '+money.format(line.cost);
        continue;
      }
      output.textContent = [
        money.format(line.unitCost)+' por '+unit,
        ...(line.area === null || line.area === undefined ? [] : ['Área do pedido: '+number.format(line.area)+' cm²']),
        'Material por peça ou kit: '+money.format(line.cost / qty),
        number.format(line.used)+' '+unit+(line.used===1 ? '' : 's')+' no pedido',
        ...(line.capacity===null ? [] : ['Capacidade: '+line.capacity+' peças','Capacidade excedente: '+line.surplus+' peças']),
        'Total: '+money.format(line.cost)
      ].join(' · ');
    }
    for (const row of steps.children) {
      const process=get(row,'process').value;
      row.querySelector('[data-step-heading]').textContent=process==='print'?'Impressão (máquina)':process==='cut'?'Corte (máquina)':processes[process];
      get(row,'process').parentElement.hidden=compact&&['print','cut'].includes(process);
      const select = get(row,'sheetId');
      const options = [...sheetChoices];
      let chosen = select.value;
      if (chosen === 'manual' && autoMaterial) chosen = '';
      if (!chosen && options.length===2) chosen = options[1][0];
      if (chosen && !options.some(([id])=>id===chosen)) options.push([chosen,'Referência indisponível']);
      optionList(select,options,chosen);
      select.parentElement.hidden = get(row,'basis').value !== 'sheet';
    }
    const markup = model.method === 'markup';
    $('pricing-percent-label').textContent = markup ? 'Acréscimo sobre o custo (%)' : 'Margem sobre a venda (%)';
    $('pricing-method-hint').textContent = markup ?
      'O acréscimo multiplica o custo de produção. As taxas do canal são consideradas à parte.' :
      'A margem é a parcela do preço de venda que sobra após os custos e taxas informados.';
  }

  function renderCatalog() {
    if (!editingSettings) {
      const settings = readCostSettings();
      for (const key of ['hour','print']) settingsForm.elements[key].value = settings[key];
    }
    for (const row of list.children) supplyChoices(row);
    const items = getWorkspace().supplies;
    const target = $('supplies-list');
    target.replaceChildren(...items.map(item=>{
      const card = node('article',undefined,'card record');
      const content = node('div');
      content.append(node('h2',item.name),
        node('p',item.category+' · '+money.format(decimal(item.price))+' por '+item.size+' ('+measures[item.purchaseUnit]+')','hint'),
        node('p',money.format(decimal(item.price)/decimal(item.size))+' por '+measures[item.purchaseUnit].toLocaleLowerCase('pt-BR')+
          ' · Preço de '+item.priceDate.split('-').reverse().join('/')+(item.supplier ? ' · '+item.supplier : ''),'hint'));
      if (item.purchaseUnit === 'sheet' && item.impression) {
        content.append(node('p','Impressão deste papel: '+money.format(decimal(item.impression))+' por folha','hint'));
      }
      card.append(content,action('Editar cadastro',()=>openSupply(item)));
      return card;
    }));
    if (!items.length) target.append(node('p','Seus insumos cadastrados aparecem aqui.','card hint'));
  }

  function openSupply(item) {
    editingSupply = item;
    editedPriceDate = false;
    $('supply-title').textContent = item ? 'Editar insumo' : 'Cadastrar insumo';
    const values = item ?? {...supplySeed,priceDate:localDay()};
    optionList(supplyForm.elements.purchaseUnit,Object.entries(measures),values.purchaseUnit);
    for (const key of Object.keys(supplySeed)) supplyForm.elements[key].value = values[key] ?? '';
    $('supply-error').hidden = true;
    renderSupplyCost();
    $('supply-dialog').showModal();
  }

  function readSupply() {
    const result = Object.fromEntries(Object.keys(supplySeed).map(key=>[key,supplyForm.elements[key].value.trim()]));
    if (result.purchaseUnit !== 'sheet') result.impression = '';
    return result;
  }

  function renderSupplyCost() {
    const {price,size,purchaseUnit} = readSupply();
    $('supply-print-label').hidden = purchaseUnit !== 'sheet';
    $('supply-roll-label').hidden = !['m','cm'].includes(purchaseUnit);
    const cost = decimal(price) / decimal(size);
    $('supply-unit-cost').textContent = Number.isFinite(cost) ?
      'Custo por '+measures[purchaseUnit].toLocaleLowerCase('pt-BR')+': '+money.format(cost) : '';
  }

  settingsForm.addEventListener('input',()=>{editingSettings = true;});
  settingsForm.addEventListener('submit',event=>{
    event.preventDefault();
    const previous = readCostSettings();
    const settings = {id:costSettingsId,updated:Math.max(Date.now(),(previous.updated ?? 0)+1),
      hour:settingsForm.elements.hour.value.trim(),print:settingsForm.elements.print.value.trim()};
    const error = $('cost-settings-error');
    error.hidden = validCostSettings(settings);
    if (!error.hidden) {
      error.textContent = 'Informe custos positivos, zero ou deixe em branco para limpar o valor padrão.';
      return;
    }
    editingSettings = false;
    saveCostSettings(settings);
    renderCatalog();
  });
  $('new-supply').addEventListener('click',()=>openSupply());
  supplyForm.addEventListener('input',event=>{
    if (event.target.name === 'priceDate') editedPriceDate = true;
    if (editingSupply && !editedPriceDate && ['price','size','purchaseUnit'].includes(event.target.name)) {
      const values = readSupply();
      const samePrice = ['price','size','purchaseUnit'].every(key=>values[key]===editingSupply[key]);
      supplyForm.elements.priceDate.value = samePrice ? editingSupply.priceDate : localDay();
    }
    renderSupplyCost();
  });
  supplyForm.addEventListener('submit',event=>{
    event.preventDefault();
    const values = readSupply();
    if (!validSupply(values)) {
      $('supply-error').textContent = 'Confira o nome, a categoria, a data, o valor e a quantidade adquirida. Use folhas inteiras para pacotes de papel.';
      $('supply-error').hidden = false;
      return;
    }
    saveSupply({...values,id:editingSupply?.id ?? crypto.randomUUID(),updated:Math.max(Date.now(),(editingSupply?.updated ?? 0)+1)});
    $('supply-dialog').close();
    renderCatalog();
  });
  $('manual-used-sheets').addEventListener('input',()=>{
    $('manual-used-sheets').dataset.quantity=$('manual-used-sheets').value.trim()?form.elements.quantity.value:'';
  });
  $('time-total-mode').addEventListener('click',()=>{
    $('auto-time').checked=false;form.elements.minutes.value=manualMinutes;change();
  });
  $('time-machine-mode').addEventListener('click',()=>{
    const existing=[...steps.children].map(row=>get(row,'process').value);
    const missing=['print','cut'].filter(process=>!existing.includes(process));
    if(steps.children.length+missing.length>40)return notify('Esta ficha já tem o limite de etapas.');
    $('auto-time').checked=true;
    const hasSheet=$('auto-materials').checked||form.elements.unit.value==='sheet';
    for(const process of missing)steps.append(stepRow({process,basis:hasSheet?'sheet':'order'}));
    change();
  });
  $('time-steps-mode').addEventListener('click',()=>{
    $('auto-time').checked=true;
    if(![...steps.children].some(row=>!['print','cut'].includes(get(row,'process').value))&&steps.children.length<40)steps.append(stepRow());
    change();
    $('time-calculator').scrollIntoView({block:'center'});
  });
  $('auto-materials').addEventListener('change',()=>{
    if ($('auto-materials').checked) {
      if (!list.children.length) list.append(materialRow());
    } else form.elements.pieceCost.value = manualMaterial;
    change();
  });
  $('auto-time').addEventListener('change',()=>{
    if ($('auto-time').checked) {
      if (!steps.children.length) steps.append(stepRow());
    } else form.elements.minutes.value = manualMinutes;
    change();
  });
  quantityControl.addEventListener('input',()=>{form.elements.quantity.value = quantityControl.value;});
  $('add-production-material').addEventListener('click',()=>{
    if (list.children.length >= 40) return notify('Esta ficha já tem 40 insumos.');
    list.append(materialRow());
    change();
  });
  $('add-production-step').addEventListener('click',()=>{
    if (steps.children.length >= 40) return notify('Esta ficha já tem 40 etapas.');
    steps.append(stepRow());
    change();
  });
  form.elements.pieceCost.addEventListener('input',()=>{if (!$('auto-materials').checked) manualMaterial=form.elements.pieceCost.value;});
  form.elements.minutes.addEventListener('input',()=>{if (!$('auto-time').checked) manualMinutes=form.elements.minutes.value;});

  function focusMaterialProblem(){
    const input=list.querySelector('[aria-invalid="true"]');
    if(!input)return;
    const details=input.closest('details');if(details)details.open=true;
    input.scrollIntoView({block:'center'});input.focus({preventScroll:true});
  }
  function setCompact(value){compact=value;for(const row of list.children)syncMaterial(row);}
  return {read,load,reflect,manualValues,renderCatalog,readCostSettings,applyPrintSettings,applyRememberedYield,setCompact,focusMaterialProblem};
}
