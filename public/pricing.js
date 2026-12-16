import {blankProduction,calculateProduction,decimal,sheetOverride} from './production.js';
export {decimal};

export function estimateLayout({width, height, usableWidth, usableHeight, gap}) {
  if (![width, height, usableWidth, usableHeight].every(value => value > 0) ||
      usableWidth > 21 || usableHeight > 29.7 || !(gap >= 0)) return null;
  const fit = (space, size) => Math.floor((space + gap + 1e-9) / (size + gap));
  return Math.max(
    fit(usableWidth, width) * fit(usableHeight, height),
    fit(usableWidth, height) * fit(usableHeight, width)
  );
}

export function quote(data, production = blankProduction) {
  const errors = [];
  const number = key => decimal(data[key]);
  const quantity = number('quantity');
  const automaticMaterials = production.materialsEnabled;
  const automaticTime = production.timeEnabled;
  const sheetOrder = data.unit === 'sheet' && !automaticMaterials;
  const marketplace = data.channel === 'market';
  const markup = production.method === 'markup';
  const exactOrder = automaticMaterials || automaticTime || markup;
  const estimate = sheetOrder && data.method === 'estimate';
  const yieldPerSheet = estimate ? estimateLayout(Object.fromEntries(
    ['width','height','usableWidth','usableHeight','gap'].map(key => [key, number(key)])
  )) : number('yield');
  if (!data.name.trim()) errors.push('Informe o nome do produto.');
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100000) errors.push('Informe uma quantidade inteira de 1 a 100.000.');
  if (sheetOrder && (!Number.isInteger(yieldPerSheet) || yieldPerSheet < 1 || yieldPerSheet > 100000)) {
    errors.push(estimate ? 'Confira as medidas, o espaçamento e a área útil da A4.' : 'Informe quantas peças cabem na folha, conforme o teste de corte.');
  }
  const costKeys = automaticMaterials ? [] : sheetOrder ? ['paper','print','pieceCost'] : ['pieceCost'];
  costKeys.push('hour','extras','margin');
  if (!automaticTime) costKeys.push('minutes');
  if (marketplace) costKeys.push('rate','fixedFee');
  const values = Object.fromEntries(costKeys.map(key => [key, data[key] === '' ? 0 : number(key)]));
  if (costKeys.some(key => !Number.isFinite(values[key]) || values[key] > 1000000)) errors.push('Confira os custos, o tempo e as taxas. Use valores numéricos positivos ou zero.');
  const rate = marketplace ? values.rate : 0;
  const fixedFee = marketplace ? values.fixedFee : 0;
  if (rate >= 100 || (!markup && values.margin + rate >= 100)) {
    errors.push(markup ? 'A taxa percentual precisa ficar abaixo de 100%.' : 'A margem e a taxa percentual somadas precisam ficar abaixo de 100%.');
  }
  const requiredSheets=sheetOrder?Math.ceil(quantity/yieldPerSheet):0;
  const actualSheets=sheetOrder&&sheetOverride(production.manualSheets,production.manualSheetsQuantity,quantity);
  const sheets=actualSheets?decimal(production.manualSheets):requiredSheets;
  if(actualSheets&&(!Number.isSafeInteger(sheets)||sheets<requiredSheets||sheets>100000))
    errors.push('Confira as folhas utilizadas: este pedido precisa de pelo menos '+requiredSheets+' folhas pelo rendimento informado.');
  const breakdown = calculateProduction(production,quantity,sheets);
  errors.push(...breakdown.errors);
  if (errors.length) return {errors,estimate,breakdown};
  const minutes = automaticTime ? breakdown.minutes : values.minutes;
  if (minutes > 0 && !data.hour) return {errors:['Informe o valor da sua hora de produção.'],estimate,breakdown};
  const material = automaticMaterials ? breakdown.material :
    sheets * ((values.paper ?? 0) + (values.print ?? 0)) + quantity * values.pieceCost;
  const labor = minutes * values.hour / 60;
  const cost = material + labor + values.extras;
  if (!(cost > 0)) return {errors:['Informe pelo menos um custo de produção positivo.'],estimate,breakdown};
  const round = value => Math.round((value + Number.EPSILON) * 100) / 100;
  const calculated = markup ? (cost * (1 + values.margin / 100) + fixedFee) / (1 - rate / 100) :
    (cost + fixedFee) / (1 - (values.margin + rate) / 100);
  const total = exactOrder ? round(calculated) :
    round(Math.ceil(calculated / quantity * 100 - 1e-8) / 100 * quantity);
  const unitPrice = total / quantity;
  const approximateUnit = round(round(unitPrice) * quantity) !== total;
  const fees = total * rate / 100 + fixedFee;
  return {errors,estimate,breakdown,sheets,actualSheets,yieldPerSheet,material,labor,minutes,cost,unitPrice,approximateUnit,total,fees,
    profit:total - cost - fees};
}
