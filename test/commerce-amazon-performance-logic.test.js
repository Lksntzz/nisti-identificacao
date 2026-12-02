import test from 'node:test';
import assert from 'node:assert/strict';
import { perfItemFor, perfStatus } from '../src/ga/commerce-platform-scope-logic.js';

const amazon = { reports: [{ id: 7, start: '2026-01-01', end: '2026-11-29' }], selected: { id: 7, start: '2026-01-01', end: '2026-11-29' },
  items: { B0ABC12345: { visits: 1000, conversion_pct: 3.1 } } };

test('item da Amazon só vale para linha AMAZON com o mesmo ASIN e relatório importado', () => {
  assert.equal(perfItemFor({ platform: 'AMAZON', external_id: 'B0ABC12345' }, { amazon }).visits, 1000);
  assert.equal(perfItemFor({ platform: 'AMAZON', external_id: 'B0ZZZ12345' }, { amazon }), null);
  assert.equal(perfItemFor({ platform: 'SHOPEE', external_id: 'B0ABC12345' }, { amazon }), null);
  assert.equal(perfItemFor({ platform: 'AMAZON', external_id: 'B0ABC12345' }, { amazon: { reports: [], items: {} } }), null);
  assert.equal(perfItemFor({ platform: 'AMAZON', external_id: 'B0ABC12345' }, {}), null);
  assert.equal(perfItemFor({ platform: 'AMAZON', external_id: 'constructor' }, { amazon }), null);
});

test('perfStatus: Amazon mostra só o relatório selecionado; Todas inclui; outras contas não herdam', () => {
  assert.deepEqual(perfStatus('AMAZON', { amazon }), { has: true, notes: ['Amazon 01/01 a 29/11'] });
  assert.equal(perfStatus('AMAZON', {}).has, false);
  assert.equal(perfStatus('SHOPEE', { amazon }).has, false);
  assert.ok(perfStatus('TODAS', { amazon }).notes.includes('Amazon 01/01 a 29/11'));
});
