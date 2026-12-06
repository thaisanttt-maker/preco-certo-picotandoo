export const statuses = {
  progress:'Em andamento', approved:'Arte aprovada', finished:'Finalizado', canceled:'Cancelado'
};
export const paymentStatuses = {
  unknown:'Não informado', pending:'Pendente', half:'50% pago', paid:'Pago total'
};
export const paymentLabel = value => paymentStatuses[Object.hasOwn(paymentStatuses,value) ? value : 'unknown'];
export const operationalKeys = ['orders','materials','receipts','recipes'];
export const normalizeName = value => value.trim().replace(/\s+/g,' ').toLocaleLowerCase('pt-BR');
export const idPattern = /^[a-f0-9-]{36}$/;
const hasId = value => typeof value === 'string' && idPattern.test(value);
const isText = (value, max = 100) => typeof value === 'string' && value.length <= max;
const isAmount = value => Number.isFinite(value) && value >= 0.000001 && value <= 1e9;
export const dateFormatter = new Intl.DateTimeFormat('en-CA',{
  year:'numeric',month:'2-digit',day:'2-digit',timeZone:'America/Bahia'
});
export const localDay = () => dateFormatter.format();
const dated = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
export const validPayment = item =>
  (item.payment === undefined || Object.hasOwn(paymentStatuses,item.payment)) &&
  (item.paymentMethod === undefined || isText(item.paymentMethod,60));
export const validClient = item => item &&
  (item.customerId === undefined || item.customerId === '' || hasId(item.customerId)) && isText(item.customer) && dated(item.orderDate) &&
  (item.dueDate === '' || dated(item.dueDate)) && validPayment(item);
const validRules = rules => Array.isArray(rules) && rules.length <= 40 &&
  rules.every(rule => rule && hasId(rule.materialId) && isAmount(rule.amount) &&
    ['unit','order','batch'].includes(rule.basis) &&
    (rule.basis !== 'batch' || (Number.isSafeInteger(rule.yield) && rule.yield >= 1 && rule.yield <= 100000)));

export const operationalValidators = {
  orders: item => isText(item.product) && item.product.trim() && validClient(item) &&
    Number.isSafeInteger(item.quantity) && item.quantity > 0 && item.quantity <= 100000 &&
    Object.hasOwn(statuses,item.status) && dated(item.stockDate) && isText(item.notes,800) &&
    (item.total === null || (Number.isFinite(item.total) && item.total >= 0 && item.total <= 1e9)) && validRules(item.rules),
  materials: item => isText(item.name) && item.name.trim() && isText(item.unit,25) && item.unit.trim() &&
    Number.isFinite(item.minimum) && item.minimum >= 0 && item.minimum <= 1e9 &&
    Number.isSafeInteger(item.ageLimit) && item.ageLimit >= 1 && item.ageLimit <= 3650,
  receipts: item => hasId(item.materialId) && isAmount(item.amount) && dated(item.date),
  recipes: item => isText(item.product) && item.product.trim() && validRules(item.rules)
};

const rounded = value => Math.round(value * 1e6) / 1e6;
export function consumption(rules, quantity) {
  const amounts = new Map();
  for (const rule of rules) {
    let multiplier = 1;
    if (rule.basis === 'unit') multiplier = quantity;
    if (rule.basis === 'batch') multiplier = Math.ceil(quantity / rule.yield);
    amounts.set(rule.materialId,rounded((amounts.get(rule.materialId) ?? 0) + rule.amount * multiplier));
  }
  return amounts;
}

const daysBetween = (start,end) => Math.round((Date.parse(end) - Date.parse(start)) / 86400000);

export function inventory(workspace, today = localDay()) {
  const events = new Map();
  function addEvent(materialId, event) {
    if (!events.has(materialId)) events.set(materialId,[]);
    events.get(materialId).push(event);
  }
  for (const receipt of workspace.receipts) {
    if (receipt.date <= today) addEvent(receipt.materialId,{date:receipt.date,received:receipt.amount});
  }
  for (const order of workspace.orders) {
    if (order.status === 'canceled' || order.stockDate > today) continue;
    for (const [materialId,used] of consumption(order.rules,order.quantity)) {
      addEvent(materialId,{date:order.stockDate,received:0,used});
    }
  }

  return workspace.materials.map(material => {
    const lots = [];
    let first = 0;
    let debt = 0;
    let balance = 0;
    const sorted = (events.get(material.id) ?? []).sort(
      (a,b) => a.date.localeCompare(b.date) || Number(Boolean(b.received)) - Number(Boolean(a.received))
    );
    for (const event of sorted) {
      if (event.received) {
        balance = rounded(balance + event.received);
        const paid = Math.min(debt,event.received);
        debt = rounded(debt - paid);
        if (event.received > paid) lots.push({date:event.date,amount:rounded(event.received - paid)});
        continue;
      }
      balance = rounded(balance - event.used);
      let remaining = event.used;
      while (remaining > 0 && first < lots.length) {
        const amount = Math.min(remaining,lots[first].amount);
        lots[first].amount = rounded(lots[first].amount - amount);
        remaining = rounded(remaining - amount);
        if (lots[first].amount === 0) first++;
      }
      debt = rounded(debt + remaining);
    }
    const oldest = lots[first];
    const age = oldest ? daysBetween(oldest.date,today) : 0;
    const agingAmount = rounded(lots.slice(first).reduce(
      (total,lot) => total + (daysBetween(lot.date,today) >= material.ageLimit ? lot.amount : 0),0
    ));
    return {...material,balance,age,agingAmount,low:balance <= material.minimum};
  });
}

export function monthlyOrders(orders, month) {
  return orders.filter(order => order.orderDate.startsWith(month + '-'));
}

export function ranking(orders) {
  const products = new Map();
  for (const order of orders) {
    if (order.status === 'canceled') continue;
    const name = normalizeName(order.product);
    const entry = products.get(name) ?? {product:order.product,orders:0,units:0};
    entry.orders++;
    entry.units += order.quantity;
    products.set(name,entry);
  }
  return [...products.values()].sort((a,b) => b.orders - a.orders || b.units - a.units ||
    a.product.localeCompare(b.product,'pt-BR'));
}
