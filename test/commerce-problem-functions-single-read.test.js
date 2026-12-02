import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const sql = readFileSync(new URL('../supabase/migrations/20261202230000_commerce_problem_functions_single_read_v1.sql', import.meta.url), 'utf8');
const parts = sql.split('CREATE OR REPLACE FUNCTION ').slice(1);

test('as duas funções de problemas leem a view de vendas uma única vez, via CTE cs', () => {
  assert.equal(parts.length, 2);
  for (const p of parts) {
    assert.equal((p.match(/commerce_current_sales_listing_daily_v1/g) || []).length, 1);
    assert.match(p, /with cs as materialized/);
    assert.match(p, /from cs group by 1/);
    assert.match(p, /from cs s join win w on w\.pc=s\.platform_code/);
  }
});

test('mesma assinatura, janelas 30/60/90 e sem apagar dados', () => {
  assert.match(parts[0], /^public\.commerce_platform_diagnosis_v1\(p_days integer DEFAULT 30\)/);
  assert.match(parts[1], /^public\.commerce_problem_groups_v1\(p_days integer DEFAULT 30\)/);
  assert.equal((sql.match(/p_days not in \(30,60,90\)/g) || []).length, 2);
  assert.doesNotMatch(sql, /\b(drop|delete from|truncate)\b/i);
});
