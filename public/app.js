import {setupProducts} from './products.js';
import {setupQuickPricing} from './quick-pricing.js';
import {quote} from './pricing.js';
import {defaults, mergeData, validData} from './data.js';
import {setupOperations} from './agenda.js';
import {setupCustomers} from './customers.js';
import {setupFinance} from './finance.js';
import {productKey,rememberedLayout} from './product-memory.js';
import {setupProductionEditor} from './production-editor.js';
import {validProduction,durationLabel} from './production.js';
import {localDay, validClient, normalizeName} from './operations.js';
import {previewClientDocument, setupPaymentSelect} from './client-document.js';

const $ = id => document.getElementById(id);
const form = $('calculator');
const currency = new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
const date = new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeZone:'America/Bahia'});
const money = value => currency.format(value);
const dataKey = 'picotandoo.pricing.v1';
const cloudKey = 'picotandoo.sync.v1';
const empty = mergeData();
let workspace = empty;
let key = '';
let cloudAvailable = false;
let saving = false;
let syncAgain = false;
let pendingSync;
let activeTemplate;
let quickEditor;
let followingCosts = {};
let toastTimer;
let toast;

try {
  const saved = JSON.parse(localStorage.getItem(dataKey));
  if (validData(saved)) workspace = mergeData(saved);
  key = localStorage.getItem(cloudKey) ?? '';
} catch {
  toast = 'Não foi possível abrir os dados salvos neste navegador.';
}

function notify(message) {
  $('notice').textContent = message;
  $('notice').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('notice').hidden = true; }, 4300);
}

function persist() {
  try {
    localStorage.setItem(dataKey,JSON.stringify(workspace));
  } catch {
    return false;
  }
  return true;
}

function getForm() {
  const data = Object.fromEntries(Object.keys(defaults).map(field => [field, form.elements[field].value.trim()]));
  const manual = productionEditor.manualValues();
  if ($('auto-materials').checked) data.pieceCost = manual.pieceCost.trim();
  if ($('auto-time').checked) data.minutes = manual.minutes.trim();
  return data;
}

function loadForm(values,production) {
  $('catalog-pricing-note').hidden=true;
  for (const field of Object.keys(defaults)) form.elements[field].value = values[field] ?? defaults[field];
  productionEditor.load(production);
  renderQuote();
}

function getClient() {
  return {customerId:$('quote-customer').value,...Object.fromEntries(['customer','orderDate','dueDate','payment','paymentMethod'].map(
    name => [name,form.elements[name].value.trim()]
  ))};
}

function loadClient(values = {}) {
  const initial = {customer:'',orderDate:localDay(),dueDate:'',payment:'pending',paymentMethod:'',...values};
  customers.setSelection('quote-customer',values.customerId ?? '');
  for (const [name,value] of Object.entries(initial)) {
    if (value !== undefined && form.elements[name]) form.elements[name].value = value;
  }
}

function addMetric(label, value) {
  const row = document.createElement('div');
  row.className = 'metric';
  const title = document.createElement('dt');
  const valueNode = document.createElement('dd');
  title.textContent = label;
  valueNode.textContent = value;
  row.append(title,valueNode);
  $('breakdown').append(row);
}

function renderQuote() {
  const data = getForm();
  const production = productionEditor.read();
  const sheet = data.unit === 'sheet' && !production.materialsEnabled;
  const estimate = data.method === 'estimate';
  const market = data.channel === 'market';
  $('sheet').hidden = !sheet;
  $('yield').hidden = estimate;
  $('dimensions').hidden = !estimate;
  for (const element of document.querySelectorAll('[data-sheet]')) element.hidden = !sheet;
  for (const element of document.querySelectorAll('[data-market]')) element.hidden = !market;
  $('area-note').textContent = data.registration === 'yes'
    ? 'Informe a área livre que você mediu no Silhouette Studio, descontando margens e zonas das marcas de registro.'
    : 'Use a área realmente disponível para impressão e corte, descontando as margens.';
  const result = quote(data,productionEditor.read());
  const missingRates = market && (!data.rate || !data.fixedFee);
  const notes = [...result.errors];
  if (missingRates) notes.push('Informe as duas taxas da Shopee. Digite zero quando uma taxa não se aplicar.');
  productionEditor.reflect(result,production,data.quantity);
  const ready = !notes.length;
  quickEditor?.reflect(data,production,result,ready);
  $('breakdown').replaceChildren();
  $('total').textContent = ready ? money(result.total) : '—';
  $('unit-price').textContent = ready ? money(result.unitPrice) + (result.approximateUnit ? ' por unidade (aprox.)' : ' por unidade') : '';
  $('correct-material').hidden=ready || !result.breakdown?.issues?.length;
  $('copy').disabled = !ready;
  $('save-quote').disabled = !ready;
  $('quote-print').disabled = !ready;
  if (!ready) {
    $('calculation-note').textContent = notes.join(' ');
    return;
  }
  if (sheet) {
    addMetric(estimate ? 'Peças por folha (estimativa)' : 'Peças por folha', result.yieldPerSheet);
    addMetric(result.actualSheets?'Folhas A4 realmente utilizadas':'Folhas A4 necessárias', result.sheets);
  }
  if (production.materialsEnabled && result.breakdown.materials.filter(item=>item.capacity!==null).length === 1) {
    const paper = result.breakdown.materials.find(item=>item.capacity!==null);
    addMetric(paper.actual?'Folhas realmente utilizadas':'Folhas necessárias',paper.used);
    addMetric('Capacidade de produção',paper.capacity+' peças');
    addMetric('Capacidade excedente',paper.surplus+' peças');
  }
  addMetric('Materiais e impressão',money(result.material));
  if (production.materialsEnabled) addMetric('Material por peça ou kit',money(result.material/Number(data.quantity.replace(',','.'))));
  if(production.timeEnabled){
    for(const [process,label] of [['print','Tempo de impressão'],['cut','Tempo de corte']]){
      const times=result.breakdown.stepTimes.filter(step=>step.process===process);
      if(times.length)addMetric(label,durationLabel(times.reduce((sum,step)=>sum+step.minutes,0)));
    }
    addMetric('Tempo total',durationLabel(result.minutes));
  }
  addMetric('Mão de obra',money(result.labor));
  addMetric('Custo de produção',money(result.cost));
  if (market) addMetric('Taxas do canal',money(result.fees));
  addMetric('Saldo após custos e taxas informados',money(result.profit));
  $('calculation-note').textContent = estimate ? 'Estimativa em grade retangular. Confira o encaixe e as marcas no Silhouette Studio antes de fechar o pedido.' : '';
}

const menuToggle = document.querySelector('.menu-toggle');
let focusViewHeading = false;
function closeMobileMenu() {
  menuToggle.setAttribute('aria-expanded','false');
}
menuToggle.addEventListener('click',()=>{
  menuToggle.setAttribute('aria-expanded',String(menuToggle.getAttribute('aria-expanded')!=='true'));
});
document.querySelector('.home-shortcuts').addEventListener('click',event=>{
  if(event.target.closest('a'))focusViewHeading=true;
});
document.querySelector('.sidebar').addEventListener('click',event=>{
  const link = event.target.closest('a[href^="#"]');
  if (!link) return;
  if(link.hash==='#produtos'&&location.hash==='#produtos')products.show();
  focusViewHeading = menuToggle.getAttribute('aria-expanded') === 'true';
  closeMobileMenu();
  if (focusViewHeading && link.hash === location.hash) focusHeading($(link.hash.slice(1)));
});

function focusHeading(view) {
  focusViewHeading = false;
  const heading = view.querySelector('h1');
  heading.tabIndex = -1;
  heading.focus({preventScroll:true});
}
document.addEventListener('keydown',event=>{
  if (event.key !== 'Escape' || menuToggle.getAttribute('aria-expanded') !== 'true') return;
  closeMobileMenu();
  menuToggle.focus();
});

function openView() {
  const routes = ['inicio','produtos','orcamento','clientes','financeiro','agenda','estoque','insumos','fichas','historico','dados'];
  const active = routes.includes(location.hash.slice(1)) ? location.hash.slice(1) : routes[0];
  for (const id of routes) $(id).hidden = id !== active;
  for (const link of document.querySelectorAll('nav a')) {
    if (link.hash === '#' + active) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  }
  if (active === 'fichas' || active === 'historico') renderLists();
  if (active === 'agenda' || active === 'estoque') operations.render();
  if (active === 'financeiro') finance.render();
  if (active === 'clientes') customers.render();
  if (active === 'produtos') products.show();
  if (active === 'agenda') customers.refreshSelectors();
  if (active === 'insumos') productionEditor.renderCatalog();
  closeMobileMenu();
  if (focusViewHeading) focusHeading($(active));
  window.scrollTo(0,0);
}

function buildRecord(record, isTemplate) {
  const wrapper = document.createElement('article');
  wrapper.className = 'card record';
  const details = document.createElement('div');
  const heading = document.createElement('h2');
  const description = document.createElement('p');
  const button = document.createElement('button');
  heading.textContent = record.form.name;
  description.className = 'hint';
  if (isTemplate) {
    const {unit, registration, method, yield: pieces} = record.form;
    description.textContent = unit === 'piece' ? 'Por unidade ou kit' :
      ['A4', registration === 'yes' ? 'com marcas' : 'sem marcas',
        method === 'estimate' ? 'rendimento estimado' : pieces + ' peças por folha'].join(' · ');
  } else {
    const result = quote(record.form,record.production);
    description.textContent = [date.format(record.updated),record.form.quantity + ' un.', money(result.total)].join(' · ');
  }
  button.className = 'button light';
  button.textContent = isTemplate ? 'Usar ficha' : 'Reabrir orçamento';
  button.addEventListener('click', () => {
    activeTemplate = isTemplate ? record.id : undefined;
    $('save-template').textContent = isTemplate ? 'Atualizar ficha do produto' : 'Salvar ficha do produto';
    followingCosts = {};
    loadForm(record.form,record.production);
    loadClient(isTemplate ? undefined : record.client ?? {payment:'unknown'});
    location.hash = 'orcamento';
    openView();
  });
  details.append(heading,description);
  wrapper.append(details,button);
  return wrapper;
}

function renderProductChoices() {
 quickEditor?.renderProducts();
 const names = new Map();
 for (const row of workspace.templates) names.set(productKey(row.form.name),row.form.name);
 for (const row of workspace.layouts) if(!names.has(productKey(row.product))) names.set(productKey(row.product),row.product);
 $('saved-product-names').replaceChildren(...[...names.values()].map(name=>new Option(name)));
}

function applyRememberedProduct() {
 const name = form.elements.name.value;
 const quantity = form.elements.quantity.value;
 const template = workspace.templates.find(row=>productKey(row.form.name)===productKey(name));
 if(template){
   activeTemplate=template.id;
   $('save-template').textContent='Atualizar ficha do produto';
   followingCosts={};
   loadForm({...template.form,quantity},template.production);
 }
 const layout = rememberedLayout(workspace,name);
 if(layout){
   if(!$('auto-materials').checked){
     form.elements.unit.value='sheet';
     form.elements.method.value='confirmed';
     form.elements.yield.value=String(layout.yield);
   } else productionEditor.applyRememberedYield(layout);
 }
 $('product-memory-note').hidden=!layout&&!template;
 $('product-memory-note').textContent=layout ?
   'Rendimento confirmado salvo: '+layout.yield+' peças ou artes por folha A4.' : template ? 'Ficha cadastrada carregada para este produto.' : '';
 renderQuote();
}

function renderLists() {
  renderProductChoices();
  for (const [element, records, isTemplate, emptyText] of [
    [$('templates'),workspace.templates,true,'As fichas que você salvar aparecem aqui.'],
    [$('history'),workspace.history,false,'Seus orçamentos salvos aparecem aqui.']
  ]) {
    element.replaceChildren(...records.map(record => buildRecord(record,isTemplate)));
    if (records.length) continue;
    const message = document.createElement('p');
    message.className = 'card hint';
    message.textContent = emptyText;
    element.append(message);
  }
}

function queueSync() {
  if (!cloudAvailable) return;
  clearTimeout(pendingSync);
  pendingSync = setTimeout(() => sync(),350);
}

function saveRecord(type, id) {
  const production = productionEditor.read();
  if (!validProduction(production)) return notify('Confira os dados da calculadora antes de salvar.');
  const record = {id,updated:Date.now(),form:getForm(),production};
  if (type === 'history') {
    const client = getClient();
    if (!validClient(client)) return notify('Confira a data do pedido e os dados da ficha.');
    record.client = client;
  }
  const data = record.form;
  let layouts=[];
  if(type==='templates' && data.unit==='sheet' && data.method==='confirmed' && !production.materialsEnabled){
    const count=Number(data.yield);
    if(Number.isSafeInteger(count)&&count>0){
      const previous=rememberedLayout(workspace,data.name);
      layouts=[{id:previous?.id??crypto.randomUUID(),updated:Math.max(Date.now(),(previous?.updated??0)+1),product:data.name,yield:count}];
    }
  }
  workspace = mergeData(workspace,{...empty,[type]:[record],layouts});
  renderProductChoices();
  const persisted = persist();
  notify(persisted ? (type === 'templates' ? 'Ficha salva.' : 'Orçamento salvo no histórico.') :
    'O navegador não conseguiu salvar. Exporte seus dados para guardá-los.');
  queueSync();
}

async function sync(announce = false) {
  if (!cloudAvailable) return false;
  if (saving) { syncAgain = true; return false; }
  saving = true;
  const syncingKey = key;
  $('cloud-description').textContent = 'Sincronizando…';
  try {
    const response = await fetch('/api/sync',{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify(workspace)
    });
    if (key !== syncingKey) return false;
    if (response.status === 401) {
      location.replace('/login.html');
      return false;
    }
    if (!response.ok) throw new Error('Falha de sincronização');
    const remote = await response.json();
    if (!validData(remote)) throw new Error('Dados inválidos');
    if (key !== syncingKey) return false;
    workspace = mergeData(remote,workspace);
    const persisted = persist();
    renderLists();
    operations.render();
    customers.render();
    finance.render();
    products.render();
    productionEditor.renderCatalog();
    refreshNewQuoteCosts();
    updateCloud(persisted ? 'Dados sincronizados com sua conta.' :
      'Dados sincronizados. O navegador falhou ao salvar a cópia local.');
    if (announce) notify('Dados sincronizados.');
    return true;
  } catch {
    if (key === syncingKey) updateCloud('A sincronização falhou. Os dados continuam neste dispositivo.');
    return false;
  } finally {
    saving = false;
    if (syncAgain) { syncAgain = false; queueSync(); }
  }
}

function updateCloud(message) {
  $('cloud-description').textContent = message;
  $('connect-cloud').disabled = true;
  $('cloud-key').disabled = !cloudAvailable || Boolean(key);
  $('sync-cloud').disabled = !cloudAvailable;
  for (const id of ['copy-key','disconnect-cloud']) $(id).disabled = true;
}

async function checkCloud() {
  try { cloudAvailable = (await fetch('/api/sync',{method:'HEAD',cache:'no-store'})).status === 204; }
  catch { cloudAvailable = false; }
  updateCloud(cloudAvailable ? 'Sua conta sincroniza os dados entre seus dispositivos.' :
    'Sincronização indisponível. Use a cópia de segurança para transferir seus dados.');
  if (cloudAvailable) sync();
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch { return false; }
}

$('save-template').addEventListener('click', () => {
  const data = getForm();
  const errors = quote(data,productionEditor.read()).errors;
  if (errors.length) return notify(errors[0]);
  activeTemplate ??= crypto.randomUUID();
  saveRecord('templates',activeTemplate);
  $('save-template').textContent = 'Atualizar ficha do produto';
});
$('save-quote').addEventListener('click', () => saveRecord('history',crypto.randomUUID()));
$('copy').addEventListener('click', async () => {
  const data = getForm();
  const result = quote(data,productionEditor.read());
  const text = ['Olá! Segue o orçamento da Picotandoo.','',
    data.name,'Quantidade: '+data.quantity+' un.',(result.approximateUnit ? 'Valor unitário aproximado: ' : 'Valor unitário: ')+money(result.unitPrice),
    'Total: '+money(result.total),...(result.estimate ? ['', 'Valor sujeito à confirmação do aproveitamento da folha.'] : [])
  ].join('\n');
  if (await copyText(text)) return notify('Orçamento copiado. Cole na conversa do WhatsApp.');
  $('manual-copy').value = text;
  $('copy-dialog').showModal();
  $('manual-copy').select();
});
$('connect-cloud').addEventListener('click', async () => {
  const input = $('cloud-key').value.trim();
  if (!/^[\w-]{43}$/.test(input)) return notify('Cole a chave completa.');
  key = input;
  $('cloud-key').value = '';
  if (await sync(true)) {
    try { localStorage.setItem(cloudKey,key); } catch {}
  } else if (key === input) {
    key = '';
    updateCloud('A conexão falhou. Tente novamente com a sua chave.');
  }
});
$('sync-cloud').addEventListener('click', () => sync(true));
$('copy-key').addEventListener('click',async () => {
  if (key && await copyText(key)) notify('Chave copiada.');
  else notify('Use o arquivo com sua chave para conectar outro dispositivo.');
});
$('disconnect-cloud').addEventListener('click', () => {
  key = '';
  try { localStorage.removeItem(cloudKey); } catch {}
  updateCloud('Dispositivo desconectado. Os dados salvos continuam disponíveis aqui.');
});
$('export').addEventListener('click', () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(workspace,null,2)],{type:'application/json'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'Picotandoo_Dados.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url),1000);
});
$('import').addEventListener('change', async event => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    if (file.size > 2_000_000) throw new Error('Arquivo muito grande');
    const data = JSON.parse(await file.text());
    if (!validData(data)) throw new Error('Formato inválido');
    workspace = mergeData(workspace,data);
    const persisted = persist();
    operations.render();
    customers.render();
    finance.render();
    products.render();
    productionEditor.renderCatalog();
    refreshNewQuoteCosts();
    notify(persisted ? 'Dados importados.' : 'Dados abertos. O navegador falhou ao salvar a cópia local.');
    queueSync();
  } catch { notify('Escolha uma cópia JSON válida exportada pelo Ateliê Picotandoo.'); }
  event.target.value = '';
});
form.elements.name.addEventListener('change',applyRememberedProduct);
form.addEventListener('input',renderQuote);
form.addEventListener('submit',event => event.preventDefault());
window.addEventListener('hashchange',openView);
window.addEventListener('online',checkCloud);
window.addEventListener('focus',() => { if (cloudAvailable) sync(); });
function savePatch(patch) {
  workspace = mergeData(workspace,{...empty,...patch});
  const saved = persist();
  queueSync();
  return saved;
}
const operations = setupOperations(() => workspace,savePatch,notify,entry=>finance.open(null,entry));
const finance=setupFinance({getWorkspace:()=>workspace,save:savePatch,notify,changed:()=>{
  operations.render();
  customers.render();
}});
const customers = setupCustomers({
 getWorkspace:()=>workspace,save:savePatch,notify,
 newOrder:(entry,customer)=>{
   customers.refreshSelectors();
   if(entry)operations.openExisting(entry);
   else operations.newOrder({customer:customer.name,customerId:customer.id});
 }
});
const productionEditor = setupProductionEditor({
  form,getWorkspace:()=>workspace,notify,change:renderQuote,
  saveSupply: supply=>notify(savePatch({supplies:[supply]}) ? 'Insumo salvo.' : 'O navegador não conseguiu salvar o insumo.'),
  saveCostSettings: settings=>{
    const saved = savePatch({costSettings:[settings]});
    refreshNewQuoteCosts();
    notify(saved ? 'Valores padrão salvos.' : 'O navegador não conseguiu salvar os valores.');
  }
});
$('correct-material').addEventListener('click',()=>productionEditor.focusMaterialProblem());
const products=setupProducts({
 getWorkspace:()=>workspace,save:savePatch,notify,changed:renderProductChoices,
 onOrder:(product,quantity,values={})=>{
   const template=workspace.templates.find(item=>item.id===product.templateId);
   const names=[product.name,template?.form.name].filter(Boolean).map(normalizeName);
   const recipe=names.map(name=>workspace.recipes.find(item=>name===normalizeName(item.product))).find(Boolean);
   location.hash='agenda';openView();customers.refreshSelectors();
   const unitPrice=values.unitPrice??product.unitPrice;
   operations.newOrder({...values,product:product.name,quantity,total:Math.round(unitPrice*100)*quantity/100,
     catalogUnitPrice:unitPrice,minQuantity:product.minQuantity,photos:product.photos??[],
     notes:product.composition.slice(0,800),...(recipe?{rules:recipe.rules}:{})});
 },
 onPricing:(product,template)=>{
   newQuote();activeTemplate=undefined;followingCosts={};
   if(template)loadForm({...template.form,name:product.name,quantity:String(product.minQuantity)},template.production);
   else loadForm({...getForm(),name:product.name,quantity:String(product.minQuantity),unit:'piece',paper:'0',pieceCost:'0',minutes:''},{materialsEnabled:true,timeEnabled:false,method:'margin',materials:[],steps:[]});
   $('save-template').textContent='Salvar ficha do produto';
   $('catalog-pricing-note').textContent='Preço de venda cadastrado: '+money(product.unitPrice)+' por unidade ou kit. '+
     (template?'A calculadora abaixo usa os custos da ficha técnica vinculada.':'Selecione os materiais e informe o tempo para calcular os custos deste produto.');
   $('catalog-pricing-note').hidden=false;renderQuote();location.hash='orcamento';openView();
 }
});
setupPaymentSelect(form.elements.payment);
$('quote-print').addEventListener('click', () => {
  const client = getClient();
  if (!client.customer) {
    notify('Preencha o nome da cliente para gerar a ficha.');
    $('client-details').open=true;
    form.elements.customer.focus();
    return;
  }
  if (!validClient(client)) {
    notify('Confira a data do pedido e os dados da ficha.');
    $('client-details').open=true;
    form.elements.orderDate.focus();
    return;
  }
  const data = getForm();
  const result = quote(data,productionEditor.read());
  previewClientDocument({...client,product:data.name,quantity:Number(data.quantity.replace(',','.')),
    total:result.total,unitPrice:result.unitPrice,approximateUnit:result.approximateUnit,estimate:result.estimate},'Orçamento');
});
$('quote-order').addEventListener('click', () => {
  const data = getForm();
  const result = quote(data,productionEditor.read());
  location.hash = 'agenda';
  openView();
  operations.newOrder({...getClient(),product:data.name,quantity:data.quantity,total:$('copy').disabled ? '' : result.total});
});
function refreshNewQuoteCosts() {
  const values = productionEditor.readCostSettings();
  for (const key of Object.keys(followingCosts)) {
    if (form.elements[key].value !== followingCosts[key]) {
      delete followingCosts[key];
      continue;
    }
    followingCosts[key] = values[key] || defaults[key];
    form.elements[key].value = followingCosts[key];
  }
  renderQuote();
}

function newQuote() {
  activeTemplate = undefined;
  $('save-template').textContent = 'Salvar ficha do produto';
  if(quickEditor?.isCompact()){
    loadForm({...defaults,name:'',quantity:'1',unit:'piece',paper:'0',minutes:''},{materialsEnabled:true,timeEnabled:false,method:'margin',materials:[],steps:[]});
  }else loadForm(defaults);
  loadClient();
  followingCosts = {hour:defaults.hour,print:defaults.print};
  refreshNewQuoteCosts();
}
$('new-quote').addEventListener('click',newQuote);
$('new-product').addEventListener('click',()=>{
  newQuote();
  form.elements.name.value='';
  form.elements.yield.value='';
  if(!$('auto-materials').checked)form.elements.unit.value='sheet';
  renderQuote();
  location.hash='orcamento';
  openView();
  form.elements.name.focus();
  notify('Preencha o produto, o rendimento da folha e os custos. Depois toque em Salvar ficha do produto.');
});
$('apply-cost-settings').addEventListener('click',()=>{
  const values = productionEditor.readCostSettings();
  for (const key of ['hour','print']) {
    delete followingCosts[key];
    if (values[key] !== '') form.elements[key].value = values[key];
  }
  productionEditor.applyPrintSettings();
  renderQuote();
  if (values.hour === '' && values.print === '') notify('Cadastre a hora e a impressão em Meus insumos.');
});
quickEditor=setupQuickPricing({form,editor:productionEditor,getWorkspace:()=>workspace,newQuote,change:renderQuote,chooseCatalogProduct:product=>products.startPricing(product),
 chooseProduct:record=>{form.elements.name.value=record.form.name;applyRememberedProduct();}
});
newQuote();
renderProductChoices();
operations.render();
openView();
checkCloud();
if (toast) notify(toast);
