import {paymentLabel, paymentStatuses} from './operations.js';

const money = new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
const quantity = new Intl.NumberFormat('pt-BR');
const showDate = value => value ? value.split('-').reverse().join('/') : 'A combinar';

export function setupPaymentSelect(select) {
  select.replaceChildren(...Object.entries(paymentStatuses).map(([value,label])=>new Option(label,value)));
}

function element(tag,text,className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function detail(label,value) {
  const row = element('div');
  row.append(element('dt',label),element('dd',value));
  return row;
}

function renderDocument(order,title) {
  const sheet = element('article',undefined,'client-sheet');
  const header = element('header',undefined,'client-sheet-header');
  header.append(element('p','PICOTANDOO','client-sheet-brand'),element('h2',title),
    element('p','Papelaria personalizada','client-sheet-subtitle'));
  sheet.append(header);
  if (order.status === 'canceled') sheet.append(element('p','Pedido cancelado','client-sheet-canceled'));

  const details = element('dl',undefined,'client-sheet-details');
  details.append(detail('Cliente',order.customer),detail('Data do pedido',showDate(order.orderDate)),
    detail('Data de entrega',showDate(order.dueDate)),detail('Pagamento',paymentLabel(order.payment)));
  if (order.paymentMethod) details.append(detail('Forma de pagamento',order.paymentMethod));
  sheet.append(details);

  const table = element('table',undefined,'client-sheet-table');
  const headings = table.createTHead().insertRow();
  const row = table.createTBody().insertRow();
  const hasUnitPrice = Number.isFinite(order.unitPrice);
  const values = [
    ['Produto',order.product],
    ['Qtd.',quantity.format(order.quantity)],
    ...(hasUnitPrice ? [[order.approximateUnit ? 'Valor unitário aprox.' : 'Valor unitário',money.format(order.unitPrice)]] : []),
    ['Total',Number.isFinite(order.total) ? money.format(order.total) : 'A combinar']
  ];
  for (const [label,value] of values) {
    const th = element('th',label);
    th.scope = 'col';
    headings.append(th);
    row.insertCell().textContent = value;
  }
  sheet.append(table);

  if (Number.isFinite(order.total) && order.status !== 'canceled') {
    const total = Math.round(order.total * 100);
    const amounts = element('dl',undefined,'client-sheet-amounts');
    const paid = {pending:0,half:Math.round(total / 2),paid:total}[order.payment];
    if (Number.isFinite(paid)) {
      amounts.append(detail('Valor pago',money.format(paid / 100)),
        detail('Saldo a pagar',money.format((total - paid) / 100)));
    }
    amounts.append(detail('Valor total',money.format(total / 100)));
    sheet.append(amounts);
  }
  if (order.estimate) {
    sheet.append(element('p','Valor sujeito à confirmação do aproveitamento da folha.','client-sheet-note'));
  }
  return sheet;
}

export function previewClientDocument(order,title) {
  const sheet = renderDocument(order,title);
  document.getElementById('client-preview-content').replaceChildren(sheet);
  document.getElementById('client-print').replaceChildren(sheet.cloneNode(true));
  const preview = document.getElementById('client-preview');
  const print = document.getElementById('print-client');
  print.onclick = () => {
    const originalTitle = document.title;
    document.title = title+' - Picotandoo';
    window.addEventListener('afterprint',()=>{ document.title = originalTitle; },{once:true});
    window.print();
  };
  preview.addEventListener('close',()=>{
    document.getElementById('client-print').replaceChildren();
  },{once:true});
  preview.showModal();
}
