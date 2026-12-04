import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const sql = readFileSync(new URL('../supabase/migrations/20261202240000_commerce_ads_actions_v1.sql', import.meta.url), 'utf8');

test('commerce_ads_actions_v1: só leitura, janelas 30/60/90 e acesso só do service_role', () => {
  assert.match(sql, /commerce_ads_actions_v1\(p_days integer DEFAULT 30\)/);
  assert.match(sql, /p_days not in \(30,60,90\)/);
  assert.match(sql, /STABLE/);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.commerce_ads_actions_v1\(integer\) FROM public, anon, authenticated/);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.commerce_ads_actions_v1\(integer\) TO service_role/);
  assert.doesNotMatch(sql, /\b(insert into|update public|delete from|drop |truncate)\b/i);
});

test('commerce_ads_actions_v1: totais por anúncio vêm da view; variação nunca passa do total do anúncio', () => {
  assert.equal((sql.match(/commerce_current_sales_listing_daily_v1/g) || []).length >= 1, true);
  assert.match(sql, /with cs as materialized/);
  assert.match(sql, /commerce_shopee_sku_owner_reviewed_v1/);
  assert.match(sql, /Sem variação identificada/);
  assert.match(sql, /vrows as \(/);
  assert.match(sql, /k_uc/);
});

test('commerce_ads_actions_v1: mesma régua de Anúncios com problema (70% da base, base >= 10, 50% da conversão da loja)', () => {
  assert.match(sql, /u_base>=10/);
  assert.match(sql, /0\.7\*\(b\.u_base::numeric\/b\.base_days\*p_days\)/);
  assert.match(sql, /0\.5\*\(select conv from store\)/);
  assert.match(sql, /1\.3\*/);
  assert.match(sql, /'PAROU'.*'QUEDA'.*'PIOR'.*'NUNCA'.*'SOBE'.*'INATIVO'/s);
});

test('migração created_on: só acrescenta o campo e um left join, sem apagar nada', () => {
  const m = readFileSync(new URL('../supabase/migrations/20261204110000_commerce_ads_actions_created_on_v1.sql', import.meta.url), 'utf8');
  assert.match(m, /commerce_listing_creation_v1/); assert.match(m, /created_on/);
  assert.doesNotMatch(m, /\b(drop |delete from|truncate|insert into)\b/i);
});

test('GA-021: migração acrescenta listings (nível anúncio) sem mexer em rows', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261204150000_commerce_ads_actions_listings_v1.sql', import.meta.url), 'utf8');
  assert.match(sql, /lbase as/); assert.match(sql, /lgrp as/); assert.match(sql, /''listings'',coalesce/);
  assert.match(sql, /b\.active and b\.u_all>0 and b\.u_cur<0\.5 then ''PAROU''/);
  assert.match(sql, /b\.u_cur<=0\.7\*\(b\.u_base::numeric\/b\.base_days\*p_days\) then ''QUEDA''/);
  assert.match(sql, /raise exception 'substituição não aplicada'/);
});
