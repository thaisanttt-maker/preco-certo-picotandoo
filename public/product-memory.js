export function productKey(value) {
 return String(value).normalize('NFD').replace(/\p{Mark}/gu,'').toLowerCase()
  .replace(/(\d),(\d)/g,'$1.$2').replace(/\s*(?:×|x|por)\s*(?=\d)/g,'x')
  .replace(/\bcentimetros?\b/g,'cm').replace(/\s+/g,' ').replace(/[.\s]+$/g,'').trim();
}
export function validLayout(row) {
 return row && typeof row.product==='string' && row.product.trim().length>0 && row.product.length<=100 &&
  Number.isSafeInteger(row.yield) && row.yield>0 && row.yield<=100000;
}
export function rememberedLayout(workspace,product) {
 return (workspace.layouts??[]).find(row=>productKey(row.product)===productKey(product));
}
