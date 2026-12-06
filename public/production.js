export function decimal(raw) {
  const value = String(raw ?? '').trim();
  return /^\d+(?:[.,]\d+)?$/.test(value) ? Number(value.replace(',', '.')) : NaN;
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
      !['margin','markup'].includes(item.method) || !Array.isArray(item.materials) || item.materials.length > 40 ||
      !Array.isArray(item.steps) || item.steps.length > 40) return false;
  return item.materials.every(row=>row && key(row.id) && (row.supplyId === '' || key(row.supplyId)) &&
    text(row.name) && isUnit(row.purchaseUnit) && isUnit(row.useUnit) &&
    ['price','size','amount','yield','impression'].every(field=>text(row[field],32)) &&
    (row.consumptionMode === undefined || ['length','area'].includes(row.consumptionMode)) &&
    ['rollWidth','pieceWidth','pieceHeight','pieces'].every(field=>row[field] === undefined || text(row[field],32))) &&
    item.steps.every(row=>row && Object.hasOwn(processes,row.process) && Object.hasOwn(bases,row.basis) &&
      text(row.minutes,32) && (row.sheetId === '' || row.sheetId === 'manual' || key(row.sheetId)));
}

export function calculateProduction(model,quantity,manualSheets = 0) {
  const errors = [];
  const materials = [];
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
    if (areaMode && (![rollWidth,pieceWidth,pieceHeight].every(positive) ||
        !Number.isSafeInteger(pieces) || pieces < 1 || pieces > 100000 ||
        pieceWidth > rollWidth && pieceHeight > rollWidth)) {
      errors.push('Confira a largura do rolo, as medidas e a quantidade de recortes do insumo '+(index+1)+'. O recorte precisa caber na largura do rolo.');
      continue;
    }
    if (!row.name.trim() || !nonnegative(price) || !positive(size) || (perSheet ?
        !Number.isInteger(size) || !Number.isSafeInteger(yieldPerSheet) || yieldPerSheet < 1 ||
        yieldPerSheet > 100000 || !nonnegative(impression) : !positive(perPiece))) {
      errors.push('Confira os dados do insumo '+(index+1)+'.');
      continue;
    }
    const nameKey = row.name.trim().replace(/\s+/g,' ').toLocaleLowerCase('pt-BR');
    if (seen.has(nameKey) || (row.supplyId && seen.has(row.supplyId))) {
      errors.push('O insumo “'+row.name+'” está repetido. Some o consumo em uma única linha.');
      continue;
    }
    seen.add(nameKey);
    if (row.supplyId) seen.add(row.supplyId);
    const unitCost = price / size;
    const used = perSheet ? Math.ceil(quantity / yieldPerSheet) : perPiece * quantity;
    const capacity = perSheet ? used * yieldPerSheet : null;
    materials.push({id:row.id,name:row.name,useUnit:row.useUnit,unitCost,used,capacity,
      surplus:perSheet ? capacity - quantity : null,area:areaMode ? pieceWidth*pieceHeight*pieces*quantity : null,cost:used * (unitCost + (perSheet ? impression : 0))});
  }

  let minutes = 0;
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
      errors.push('Confira o tempo e a base de cálculo da etapa '+(index+1)+'.');
      continue;
    }
    minutes += duration * multiplier;
  }
  return {errors,materials,minutes,material:materials.reduce((total,line)=>total+line.cost,0)};
}
