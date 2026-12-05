export function decimal(raw) {
  const value = String(raw ?? '').trim();
  return /^\d+(?:[.,]\d+)?$/.test(value) ? Number(value.replace(',', '.')) : NaN;
}

export function estimateLayout({width, height, usableWidth, usableHeight, gap}) {
  if (![width, height, usableWidth, usableHeight].every(value => value > 0) ||
      usableWidth > 21 || usableHeight > 29.7 || !(gap >= 0)) return null;
  const fit = (space, size) => Math.floor((space + gap + 1e-9) / (size + gap));
  return Math.max(
    fit(usableWidth, width) * fit(usableHeight, height),
    fit(usableWidth, height) * fit(usableHeight, width)
  );
}

export function quote(data) {
  const errors = [];
  const number = key => decimal(data[key]);
  const quantity = number('quantity');
  const sheetOrder = data.unit === 'sheet';
  const marketplace = data.channel === 'market';
  const estimate = sheetOrder && data.method === 'estimate';
  const yieldPerSheet = estimate ? estimateLayout(Object.fromEntries(
    ['width','height','usableWidth','usableHeight','gap'].map(key => [key, number(key)])
  )) : number('yield');
  if (!data.name.trim()) errors.push('Informe o nome do produto.');
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100000) errors.push('Informe uma quantidade inteira de 1 a 100.000.');
  if (sheetOrder && (!Number.isInteger(yieldPerSheet) || yieldPerSheet < 1 || yieldPerSheet > 100000)) {
    errors.push(estimate ? 'Confira as medidas, o espaçamento e a área útil da A4.' : 'Informe quantas peças cabem na folha, conforme o teste de corte.');
  }
  const costKeys = sheetOrder ? ['paper', 'print', 'pieceCost'] : ['pieceCost'];
  costKeys.push('minutes', 'hour', 'extras', 'margin');
  if (marketplace) costKeys.push('rate', 'fixedFee');
  const values = Object.fromEntries(costKeys.map(key => [key, data[key] === '' ? 0 : number(key)]));
  if (costKeys.some(key => !Number.isFinite(values[key]) || values[key] > 1000000)) errors.push('Confira os custos, o tempo e as taxas. Use valores numéricos positivos ou zero.');
  const rate = marketplace ? values.rate : 0;
  const fixedFee = marketplace ? values.fixedFee : 0;
  if (values.margin + rate >= 100) errors.push('A margem e a taxa percentual somadas precisam ficar abaixo de 100%.');
  if (errors.length) return {errors, estimate};
  const round = value => Math.round((value + Number.EPSILON) * 100) / 100;
  const sheets = sheetOrder ? Math.ceil(quantity / yieldPerSheet) : 0;
  const material = round(sheets * ((values.paper || 0) + (values.print || 0)) + quantity * values.pieceCost);
  const labor = round(values.minutes * values.hour / 60);
  const cost = round(material + labor + values.extras);
  if (cost <= 0) return {errors:['Informe pelo menos um custo de produção positivo.'], estimate};
  const unitPrice = Math.ceil((cost + fixedFee) / quantity / (1 - (values.margin + rate) / 100) * 100 - 1e-8) / 100;
  const total = round(unitPrice * quantity);
  const fees = round(total * rate / 100 + fixedFee);
  return {errors, estimate, sheets, yieldPerSheet, material, labor, cost, unitPrice, total, fees, profit: round(total - cost - fees)};
}
