import {validProduct} from './products.js';
import {operationalKeys, operationalValidators, idPattern, validClient} from './operations.js';

import {validProduction, validSupply, validCostSettings} from './production.js';

import {validCustomer} from './customers.js';

import {validLayout} from './product-memory.js';

import {validTransaction} from './finance.js';

export const defaults = {
  name:'Adesivo de vinil branco', quantity:'50', unit:'sheet', registration:'yes',
  method:'confirmed', yield:'', width:'', height:'', usableWidth:'', usableHeight:'',
  gap:'0,2', paper:'1,35', print:'0,19', pieceCost:'0', extras:'0', minutes:'',
  hour:'', channel:'direct', margin:'30', rate:'', fixedFee:''
};

const pricingKeys = ['templates','history'];
const optionalKeys = [...operationalKeys,'supplies','costSettings','customers','layouts','transactions','products'];
const keys = [...pricingKeys,...optionalKeys];
const validPriceRecord = record => (record.client === undefined || validClient(record.client)) &&
  (record.production === undefined || validProduction(record.production)) && Object.keys(defaults).every(field =>
  typeof record.form?.[field] === 'string' && record.form[field].length <= 100
);
const validRecord = record => record && typeof record.id === 'string' && idPattern.test(record.id) &&
  Number.isSafeInteger(record.updated) && record.updated > 0;

export function validData(value) {
  return value?.version === 1 && keys.every(key => {
    if (!Object.hasOwn(value,key)) return optionalKeys.includes(key);
    const validator = {supplies:validSupply,costSettings:validCostSettings,customers:validCustomer,layouts:validLayout,transactions:validTransaction,products:validProduct}[key] ?? operationalValidators[key] ?? validPriceRecord;
    return Array.isArray(value[key]) && value[key].every(record => validRecord(record) && validator(record));
  });
}

export function mergeData(...sources) {
  return {version:1, ...Object.fromEntries(keys.map(key => {
    const records = new Map();
    for (const source of sources) {
      for (const record of source[key] ?? []) {
        if ((records.get(record.id)?.updated ?? 0) <= record.updated) records.set(record.id, record);
      }
    }
    return [key, [...records.values()].sort((a,b) => b.updated - a.updated || a.id.localeCompare(b.id))];
  }))};
}
