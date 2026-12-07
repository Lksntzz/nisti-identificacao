import test from 'node:test';
import assert from 'node:assert/strict';
import {marketRead,marketImport,marketSales} from '../src/ga/commerce-market-intelligence-store.js';

test('inteligência de mercado bloqueia todas as consultas e gravações em preview antes de acessar o banco',async()=>{
 const env={APP_ENV:'preview',COMMERCE_DATA_SCOPE:'preview'};
 await assert.rejects(marketRead(env,2025),/sandbox comercial/);
 await assert.rejects(marketImport(env,{year:2025,rows:[],filename:'synthetic.csv',actor:'test'}),/sandbox comercial/);
 await assert.rejects(marketSales(env,{period:{start:'2025-01-01',end:'2025-12-31'},sex:'F'}),/sandbox comercial/);
 await assert.rejects(marketSales({...env,COMMERCE_DATA_SCOPE:'live'},{period:{start:'2025-01-01',end:'2025-12-31'},sex:'F'}),/não pode acessar/);
});
