import {decimal} from './production.js';
const $=id=>document.getElementById(id);
const currency=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});

export function setupQuickPricing({form,editor,getWorkspace,newQuote,chooseProduct,chooseCatalogProduct,change}){
  let compact=true;
  try{compact=localStorage.getItem('picotandoo.pricing-mode')!=='complete';}catch{}
  function setMode(value){
    compact=value;
    $('orcamento').classList.toggle('quick-pricing',compact);
    $('pricing-quick').setAttribute('aria-pressed',String(compact));
    $('pricing-complete').setAttribute('aria-pressed',String(!compact));
    $('pricing-mode-note').textContent=compact?
      'Escolha seus materiais, informe o rendimento e o tempo. O app faz as contas.':
      'Todos os ajustes estão disponíveis. Você pode voltar ao modo rápido sem perder os valores.';
    for(const heading of document.querySelectorAll('[data-quick-title]'))heading.textContent=heading.dataset[compact?'quickTitle':'fullTitle'];
    for(const id of ['time-more','price-more','client-details'])$(id).open=!compact;
    editor.setCompact(compact);
    try{localStorage.setItem('picotandoo.pricing-mode',compact?'quick':'complete');}catch{}
    change();
  }
  $('pricing-quick').addEventListener('click',()=>setMode(true));
  $('pricing-complete').addEventListener('click',()=>setMode(false));
  function materialMode(enabled){
    if($('auto-materials').checked===enabled)return;
    $('auto-materials').checked=enabled;
    $('auto-materials').dispatchEvent(new Event('change',{bubbles:true}));
  }
  $('use-material-catalog').addEventListener('click',()=>materialMode(true));
  $('use-manual-material').addEventListener('click',()=>materialMode(false));
  $('quick-price-jump').addEventListener('click',()=>{
    const summary=document.querySelector('#orcamento .summary');
    summary.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
    summary.tabIndex=-1;summary.focus({preventScroll:true});
  });
  const observer=new IntersectionObserver(entries=>{
    $('orcamento').classList.toggle('summary-visible',entries[0].isIntersecting);
  });
  observer.observe(document.querySelector('#orcamento .summary'));
  $('quick-new-supply').addEventListener('click',()=>$('new-supply').click());
  $('quick-margin').addEventListener('input',()=>{form.elements.margin.value=$('quick-margin').value;});
  $('quick-template').addEventListener('input',()=>{
    const selected=getWorkspace().templates.find(item=>item.id===$('quick-template').value);
    const product=getWorkspace().products.find(item=>item.active&&'catalog:'+item.id===$('quick-template').value);
    if(selected)chooseProduct(selected);else if(product)chooseCatalogProduct(product);else newQuote();
  });
  function renderProducts(){
    const select=$('quick-template');
    const selected=select.value;
    select.replaceChildren(new Option('Novo produto · preencher abaixo',''),...getWorkspace().products.filter(item=>item.active).map(item=>new Option('Catálogo · '+item.name,'catalog:'+item.id)),...getWorkspace().templates.map(record=>new Option(record.form.name,record.id)));
    if([...select.options].some(option=>option.value===selected))select.value=selected;
  }
  function reflect(data,production,result,ready){
    $('quick-price-jump').textContent=ready?'Ver preço · '+currency.format(result.total):'Ver resultado';
    const automatic=production.materialsEnabled;
    $('orcamento').classList.toggle('automatic-materials',automatic);
    $('manual-material-costs').hidden=compact&&automatic;
    $('manual-material-help').hidden=automatic;
    $('use-material-catalog').setAttribute('aria-pressed',String(automatic));
    $('use-manual-material').setAttribute('aria-pressed',String(!automatic));
    $('total-time-label').hidden=compact&&production.timeEnabled;
    if(production.timeEnabled)$('time-more').open=true;
    const hour=decimal(data.hour),minutes=decimal(data.minutes);
    $('quick-hour-note').textContent=Number.isFinite(hour)?
      'Sua hora: '+currency.format(hour)+' · '+(ready?'Mão de obra deste pedido: '+currency.format(result.labor):'O custo será calculado pelo tempo informado.'):
      'Informe o valor da sua hora em Mais opções abaixo ou cadastre-o em Meus insumos.';
    if(minutes>0&&!Number.isFinite(hour))$('time-more').open=true;
    const percent=decimal(data.margin);
    if(Number.isFinite(percent))$('quick-margin').value=String(Math.max(0,Math.min(95,percent)));
    $('quick-margin').setAttribute('aria-valuetext',data.margin+'% '+(production.method==='markup'?'de acréscimo sobre o custo':'de margem sobre a venda'));
    const additional=[];
    if(data.channel==='market')additional.push('Venda na Shopee: confira as taxas em Mais opções.');
    if(decimal(data.extras)>0)additional.push('Extras do pedido: '+currency.format(decimal(data.extras))+'.');
    $('quick-price-options-note').textContent=additional.join(' ');
    $('quick-price-options-note').hidden=!additional.length;
    if(compact&&data.channel==='market')$('price-more').open=true;
    const template=getWorkspace().templates.find(item=>item.form.name===data.name);
    const product=getWorkspace().products.find(item=>item.active&&item.name===data.name);
    $('quick-template').value=product?'catalog:'+product.id:template?.id??'';
  }
  // Apply the presentation only; existing product values and formulas stay intact.
  $('orcamento').classList.toggle('quick-pricing',compact);
  $('pricing-quick').setAttribute('aria-pressed',String(compact));
  $('pricing-complete').setAttribute('aria-pressed',String(!compact));
  editor.setCompact(compact);
  $('pricing-mode-note').textContent=compact?'Escolha seus materiais, informe o rendimento e o tempo. O app faz as contas.':'Todos os ajustes estão disponíveis. Você pode voltar ao modo rápido sem perder os valores.';
  for(const heading of document.querySelectorAll('[data-quick-title]'))heading.textContent=heading.dataset[compact?'quickTitle':'fullTitle'];
  if(!compact)for(const id of ['time-more','price-more','client-details'])$(id).open=true;
  renderProducts();
  return {reflect,renderProducts,isCompact:()=>compact};
}
