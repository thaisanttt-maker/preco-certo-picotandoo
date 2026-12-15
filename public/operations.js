import {validPhotos} from './order-photos.js';
export const statuses = {
  progress:'Em andamento', approved:'Arte aprovada', finished:'Finalizado', canceled:'Cancelado'
};
export const paymentStatuses = {
  unknown:'Não informado', pending:'Pendente', half:'50% pago', partial:'Pagamento parcial', paid:'Pago total'
};
export const paymentLabel = value => paymentStatuses[Object.hasOwn(paymentStatuses,value) ? value : 'unknown'];
export const operationalKeys = ['orders','materials','receipts','recipes','stockAdjustments'];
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

export const orderItems = order => order.items ?? [{product:order.product,quantity:order.quantity,total:order.total,rules:order.rules}];
const validItem = item => item && isText(item.product) && item.product.trim() &&
  Number.isSafeInteger(item.quantity) && item.quantity>0 && item.quantity<=100000 &&
  (item.total===null || Number.isFinite(item.total)&&item.total>=0&&item.total<=1e9) && validRules(item.rules);
const validItems = order => order.items===undefined || Array.isArray(order.items) &&
  order.items.length>0 && order.items.length<=30 && order.items.every(validItem) &&
  (order.items.some(item=>item.total===null) ? order.total===null :
   Math.round(order.total*100)===order.items.reduce((sum,item)=>sum+Math.round(item.total*100),0));

export const operationalValidators = {
  orders: item => validPhotos(item.photos) && validItems(item) && isText(item.product) && item.product.trim() && validClient(item) &&
    Number.isSafeInteger(item.quantity) && item.quantity > 0 && item.quantity <= 100000 &&
    Object.hasOwn(statuses,item.status) && dated(item.stockDate) && isText(item.notes,800) &&
    (item.total === null || (Number.isFinite(item.total) && item.total >= 0 && item.total <= 1e9)) && validRules(item.rules),
  materials: item => isText(item.name) && item.name.trim() && isText(item.unit,25) && item.unit.trim() &&
    Number.isFinite(item.minimum) && item.minimum >= 0 && item.minimum <= 1e9 &&
    Number.isSafeInteger(item.ageLimit) && item.ageLimit >= 1 && item.ageLimit <= 3650 &&
    (item.restockDate === undefined || dated(item.restockDate)),
  stockAdjustments: item => hasId(item.materialId) && Number.isFinite(item.delta) && Math.abs(item.delta)>=0.000001 && Math.abs(item.delta)<=1e9 && dated(item.date),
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
  for(const adjustment of workspace.stockAdjustments??[]){
    if(adjustment.date<=today)addEvent(adjustment.materialId,adjustment.delta>0?{date:adjustment.date,received:adjustment.delta}:{date:adjustment.date,received:0,used:-adjustment.delta});
  }
  for (const order of workspace.orders) {
    if (order.status === 'canceled' || order.stockDate > today) continue;
    for (const [materialId,used] of orderConsumption(order)) {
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
    const dates=workspace.receipts.filter(receipt=>receipt.materialId===material.id&&receipt.date<=today).map(receipt=>receipt.date);
    const lastRestockDate=material.restockDate??dates.sort().at(-1)??'';
    return {...material,balance,age,agingAmount,lastRestockDate,low:balance <= material.minimum};
  });
}

export function monthlyOrders(orders, month) {
  return orders.filter(order => order.orderDate.startsWith(month + '-'));
}

export function ranking(orders) {
  const products = new Map();
  for (const order of orders) {
    if (order.status === 'canceled') continue;
    const inOrder = new Map();
    for(const item of orderItems(order)){
      const key=normalizeName(item.product);
      const combined=inOrder.get(key) ?? {product:item.product,quantity:0};
      combined.quantity+=item.quantity;
      inOrder.set(key,combined);
    }
    for(const [name,item] of inOrder){
      const entry = products.get(name) ?? {product:item.product,orders:0,units:0};
      entry.orders++;
      entry.units+=item.quantity;
      products.set(name,entry);
    }
  }
  return [...products.values()].sort((a,b) => b.orders - a.orders || b.units - a.units ||
    a.product.localeCompare(b.product,'pt-BR'));
}


export function orderConsumption(order){
  const all=new Map();
  for(const item of orderItems(order)){
    for(const [id,amount] of consumption(item.rules,item.quantity)) all.set(id,rounded((all.get(id)??0)+amount));
  }
  return all;
}
