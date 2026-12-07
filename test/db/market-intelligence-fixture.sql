-- Banco PostgreSQL descartável de CI, sem credenciais ou dados reais.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create table public.commerce_sales_import_batches(id bigint primary key,platform_code text,status text,snapshot_id bigint);
create table public.commerce_sales_import_stage_summary(batch_id bigint,period_start date,period_end date);
create table public.commerce_sales_listing_daily_v1(batch_id bigint,sale_date date,sku_norm text,units int);
create table public.commerce_shopee_sales_sku_daily_v1(batch_id bigint,sale_date date,sku_norm text,units int);
create table public.commerce_shopee_order_extras_daily_v1(batch_id bigint,sale_date date,sku_norm text,units int,uf_units jsonb);
create table public.commerce_shopee_sku_owner_reviewed_v1(source_sku_norm text,canonical_sku_norm text);
create table public.commerce_current_sales_listing_daily_v1(platform_code text,sale_date date,sku_norm text,units int);
grant select on all tables in schema public to service_role;
-- Dia 1: snapshot atual nativo, anterior e aberto ignorados.
-- Dia 2: fallback por SKU com alias, destino parcialmente conhecido.
-- Dia 3: extra inconsistente deve ficar sem destino.
insert into public.commerce_sales_import_batches values (1,'SHOPEE','COMMITTED',1),(2,'SHOPEE','COMMITTED',2),(3,'SHOPEE','OPEN',3),(4,'SHOPEE','COMMITTED',4),(5,'SHOPEE','COMMITTED',5);
insert into public.commerce_sales_import_stage_summary values (1,'2098-01-01','2098-01-01'),(2,'2098-01-01','2098-01-01'),(3,'2098-01-01','2098-01-01'),(5,'2098-01-03','2098-01-03');
insert into public.commerce_sales_listing_daily_v1 values (1,'2098-01-01','VACMNATEST',12),(2,'2098-01-01','VACMNATEST',10),(3,'2098-01-01','VACMNATEST',20),(5,'2098-01-03','VACMNATEST',4);
insert into public.commerce_shopee_sales_sku_daily_v1 values (4,'2098-01-02','OLD_TEST',6);
insert into public.commerce_shopee_sku_owner_reviewed_v1 values ('OLD_TEST','VACMNATEST');
insert into public.commerce_current_sales_listing_daily_v1 values ('SHOPEE','2098-01-01','VACMNATEST',10),('SHOPEE','2098-01-02','VACMNATEST',6),('SHOPEE','2098-01-03','VACMNATEST',4),('SHOPEE','2098-01-01','VACMNOTEST',2),('ML_NOVO','2098-01-01','VACMNATEST',999);
insert into public.commerce_shopee_order_extras_daily_v1 values
(1,'2098-01-01','VACMNATEST',12,'{"São Paulo":12}'),(2,'2098-01-01','VACMNATEST',10,'{"São Paulo":7,"Bahia":3}'),
(3,'2098-01-01','VACMNATEST',20,'{"São Paulo":20}'),(4,'2098-01-02','OLD_TEST',6,'{"Minas Gerais":4,"Desconhecido":2}'),
(5,'2098-01-03','VACMNATEST',4,'{"São Paulo":5}');

create table public.commerce_products(id bigint primary key,name text);
create table public.commerce_product_skus(product_id bigint,sku text,valid_from_year int,valid_to_year int);
insert into public.commerce_products values (1,'Caderneta teste feminino'),(2,'Caderneta teste masculino');
insert into public.commerce_product_skus values (1,'VACMNA-TEST',null,null),(2,'VACMNO-TEST',null,null);
grant select on public.commerce_products,public.commerce_product_skus to service_role;
