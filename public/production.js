export function decimal(raw) {
  const value = String(raw ?? '').trim();
  return /^\d+(?:[.,]\d+)?$/.test(value) ? Number(value.replace(',', '.')) : NaN;
}

export function durationMinutes(raw){
  const value=String(raw??'').trim();
  const match=/^(\d+):([0-5]\d)$/.exec(value);
  return match?String((Number(match[1])*60+Number(match[2]))/60):value;
}
export function durationInput(raw){
  const minutes=decimal(raw),seconds=minutes*60;
  if(!Number.isFinite(seconds)||Math.abs(seconds-Math.round(seconds))>1e-8)return String(raw??'');
  const whole=Math.round(seconds);return Math.floor(whole/60)+':'+String(whole%60).padStart(2,'0');
}
export function durationLabel(minutes){
  const seconds=minutes*60;if(!Number.isFinite(seconds))return '—';
  const whole=Math.round(seconds*1000)/1000,m=Math.floor(whole/60),s=whole-m*60;
  return m+' min '+new Intl.NumberFormat('pt-BR',{maximumFractionDigits:3}).format(s)+' s';
}
export function sheetOverride(count,forQuantity,quantity){
  return typeof count==='string'&&count.trim()!==''&&(!forQuantity||decimal(forQuantity)===quantity);
}

export const measures = {sheet:'Folha',unit:'Unidade',m:'Metro',cm:'Centímetro',g:'Grama',ml:'Mililitro'};
export const processes = {art:'Criação da arte',print:'Impressão',cut:'Corte',assembly:'Montagem',
  finish:'Acabamento',pack:'Embalagem',other:'Outros processos'};
export const bases = {order:'Pedido completo',sheet:'Por folha',unit:'Por unidade',kit:'Por kit'};
export const blankProduction = {materialsEnabled:false,timeEnabled:false,method:'margin',materials:[],steps:[]};

const units = {sheet:['sheet',1],unit:['unit',1],m:['length',100],cm:['length',1],g:['mass',1],ml:['volume',1]};
export function conversion(from,to) {
  const a = units[from], b = units[to];
  return a && b && a[0] === b[0] ? a[1] / b[1] : NaN;
}

const text = (value,max = 100) => typeof value === 'string' && value.length <= max;
const positive = value => Number.isFinite(value) && value > 0 && value <= 1e9;
const nonnegative = value => Number.isFinite(value) && value >= 0 && value <= 1e9;
const isUnit = value => Object.hasOwn(measures,value);
const safeDate = value => text(value,10) && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
const key = value => text(value,36) && /^[a-f0-9-]{36}$/.test(value);

const optionalCost = value => text(value,32) && (value === '' || nonnegative(decimal(value)));
export const costSettingsId = '00000000-0000-4000-a000-000000000010';
export function validCostSettings(item) {
  return item?.id === costSettingsId && optionalCost(item.hour) && optionalCost(item.print);
}

export function validSupply(item) {
  return item && text(item.name) && item.name.trim() && text(item.category) && item.category.trim() &&
    text(item.price,32) && nonnegative(decimal(item.price)) && text(item.size,32) && positive(decimal(item.size)) &&
    isUnit(item.purchaseUnit) && (item.purchaseUnit !== 'sheet' || Number.isInteger(decimal(item.size))) &&
    text(item.supplier) && safeDate(item.priceDate) && (item.impression === undefined || optionalCost(item.impression)) &&
    (item.rollWidth === undefined || text(item.rollWidth,32) && (item.rollWidth === '' || positive(decimal(item.rollWidth))));
}

export function validProduction(item) {
  if (!item || typeof item.materialsEnabled !== 'boolean' || typeof item.timeEnabled !== 'boolean' ||
      ['manualSheets','manualSheetsQuantity'].some(field=>item[field]!==undefined&&!text(item[field],32)) ||
      !['margin','markup'].includes(item.method) || !Array.isArray(item.materials) || item.materials.length > 40 ||
      !Array.isArray(item.steps) || item.steps.length > 40) return false;
  return item.materials.every(row=>row && key(row.id) && (row.supplyId === '' || key(row.supplyId)) &&
    text(row.name) && isUnit(row.purchaseUnit) && isUnit(row.useUnit) &&
    ['price','size','amount','yield','impression'].every(field=>text(row[field],32)) &&
    (row.consumptionMode === undefined || ['length','area'].includes(row.consumptionMode)) &&
    ['rollWidth','pieceWidth','pieceHeight','pieces','actualSheets','actualQuantity'].every(field=>row[field] === undefined || text(row[field],32))) &&
    item.steps.every(row=>row && Object.hasOwn(processes,row.process) && Object.hasOwn(bases,row.basis) &&
      text(row.minutes,32) && (row.sheetId === '' || row.sheetId === 'manual' || key(row.sheetId)));
}

export function materialProblems(row) {
  const problems=[];
  const add=(field,message)=>problems.push({field,message});
  const perSheet=row.useUnit==='sheet';
  const area=row.consumptionMode==='area' && ['m','cm'].includes(row.useUnit);
  const factor=conversion(row.purchaseUnit,row.useUnit);
  const size=decimal(row.size)*factor;
  if(!row.name.trim())add('name','Escolha um material cadastrado ou informe o nome do material.');
  if(!nonnegative(decimal(row.price)))add('price','Informe o valor pago pelo pacote ou rolo. Use zero apenas se não houve custo.');
  if(!Number.isFinite(factor))add('useUnit','Escolha uma unidade de consumo compatível com a unidade de compra.');
  if(!positive(decimal(row.size)) || Number.isFinite(factor)&&!positive(size))
    add('size','Informe a quantidade que veio no pacote ou o comprimento do rolo. Exemplo: 250 folhas.');
  else if(perSheet && !Number.isInteger(size))add('size','A quantidade de folhas no pacote precisa ser um número inteiro, como 1, 50 ou 250.');
  if(perSheet){
    if(row.actualSheets && (!Number.isSafeInteger(decimal(row.actualSheets))||decimal(row.actualSheets)<1||decimal(row.actualSheets)>100000))
      add('actualSheets','Informe uma quantidade inteira de folhas utilizadas ou deixe em branco para calcular automaticamente.');
    const count=decimal(row.yield);
    if(!Number.isSafeInteger(count)||count<1||count>100000)
      add('yield','Informe quantas peças cabem em UMA folha. Exemplo: 20 apliques por folha.');
    if(row.impression.trim()&&!nonnegative(decimal(row.impression)))
      add('impression','Informe o custo de impressão de uma folha ou desmarque a impressão se este material não for impresso.');
  }else if(!area && !positive(decimal(row.amount)))add('amount','Informe quanto deste material é usado em cada peça ou kit.');
  if(area){
    const width=decimal(row.rollWidth),w=decimal(row.pieceWidth),h=decimal(row.pieceHeight),pieces=decimal(row.pieces??'1');
    if(!positive(width))add('rollWidth','Informe a largura do rolo em centímetros.');
    if(!positive(w))add('pieceWidth','Informe a largura do recorte em centímetros.');
    if(!positive(h))add('pieceHeight','Informe a altura do recorte em centímetros.');
    if(!Number.isSafeInteger(pieces)||pieces<1||pieces>100000)add('pieces','Informe uma quantidade inteira de recortes por peça ou kit.');
    if(positive(width)&&positive(w)&&positive(h)&&w>width&&h>width)
      add('pieceWidth','O recorte não cabe na largura do rolo. Confira as medidas.');
    if(!problems.length && !positive(w*h*pieces/width*conversion('cm',row.useUnit)))
      add('pieces','O consumo calculado está acima do limite. Confira as medidas e a quantidade de recortes.');
  }
  return problems;
}

export function calculateProduction(model,quantity,manualSheets = 0) {
  const errors = [];
  const materials = [];
  const issues = [];
  const seen = new Set();
  if (model.materialsEnabled && !model.materials.length) errors.push('Adicione um insumo à calculadora de materiais.');
  for (const [index,row] of (model.materialsEnabled ? model.materials : []).entries()) {
    const price = decimal(row.price);
    const size = decimal(row.size) * conversion(row.purchaseUnit,row.useUnit);
    const perSheet = row.useUnit === 'sheet';
    const areaMode = row.consumptionMode === 'area' && ['m','cm'].includes(row.useUnit);
    const rollWidth = decimal(row.rollWidth);
    const pieceWidth = decimal(row.pieceWidth);
    const pieceHeight = decimal(row.pieceHeight);
    const pieces = decimal(row.pieces ?? '1');
    const impression = row.impression.trim() ? decimal(row.impression) : 0;
    const yieldPerSheet = decimal(row.yield);
    const perPiece = areaMode ? pieceWidth * pieceHeight * pieces / rollWidth *
      conversion('cm',row.useUnit) : decimal(row.amount);
    const problems=materialProblems(row);
    if(problems.length){
      for(const problem of problems){
        const message='Material '+(index+1)+(row.name.trim()?' ('+row.name.trim()+')':'')+': '+problem.message;
        issues.push({id:row.id,field:problem.field,message});
        errors.push(message);
      }
      continue;
    }
    const nameKey = row.name.trim().replace(/\s+/g,' ').toLocaleLowerCase('pt-BR');
    if (seen.has(nameKey) || (row.supplyId && seen.has(row.supplyId))) {
      const message='O material “'+row.name+'” está repetido. Some o consumo em uma única linha e remova a duplicada.';
      errors.push(message);issues.push({id:row.id,field:'supplyId',message});
      continue;
    }
    seen.add(nameKey);
    if (row.supplyId) seen.add(row.supplyId);
    const unitCost = price / size;
    const minimumSheets=perSheet?Math.ceil(quantity/yieldPerSheet):0;
    const actual=perSheet&&sheetOverride(row.actualSheets,row.actualQuantity,quantity);
    const used=perSheet?(actual?decimal(row.actualSheets):minimumSheets):perPiece*quantity;
    if(actual&&used<minimumSheets){
      const message='Material '+(index+1)+' ('+row.name+'): com o rendimento informado, este pedido precisa de pelo menos '+minimumSheets+' folhas. Confira as folhas utilizadas ou o rendimento.';
      errors.push(message);issues.push({id:row.id,field:'actualSheets',message});continue;
    }
    const capacity = perSheet ? used * yieldPerSheet : null;
    materials.push({id:row.id,name:row.name,actual,useUnit:row.useUnit,unitCost,used,capacity,
      surplus:perSheet ? capacity - quantity : null,area:areaMode ? pieceWidth*pieceHeight*pieces*quantity : null,cost:used * (unitCost + (perSheet ? impression : 0))});
  }

  let minutes = 0;
  const stepTimes=[];
  if (model.timeEnabled && !model.steps.length) errors.push('Adicione uma etapa de produção.');
  for (const [index,row] of (model.timeEnabled ? model.steps : []).entries()) {
    const duration = decimal(row.minutes);
    let multiplier = row.basis === 'order' ? 1 : quantity;
    if (row.basis === 'sheet') {
      const sheets = materials.filter(item=>item.useUnit === 'sheet');
      multiplier = model.materialsEnabled ?
        (sheets.find(item=>item.id===row.sheetId) ?? (!row.sheetId && sheets.length===1 ? sheets[0] : undefined))?.used :
        manualSheets;
    }
    if (!nonnegative(duration) || !(multiplier > 0)) {
      errors.push(!nonnegative(duration)?processes[row.process]+': informe o tempo em minutos:segundos (ex. 2:31) ou em minutos decimais.':processes[row.process]+': selecione o material para contar as folhas.');
      continue;
    }
    minutes += duration * multiplier;
    stepTimes.push({process:row.process,basis:row.basis,minutes:duration*multiplier,multiplier});
  }
  return {errors,issues,materials,stepTimes,minutes,material:materials.reduce((total,line)=>total+line.cost,0)};
}
