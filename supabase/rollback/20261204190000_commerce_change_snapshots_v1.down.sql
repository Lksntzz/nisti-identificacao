-- Desfaz GA-031. Apaga as fotos de "o que mudou" (só servem para a comparação entre importações).
drop function if exists public.commerce_change_snapshot_v1(text,int,jsonb);
drop function if exists public.commerce_import_marker_v1();
drop table if exists public.commerce_change_snapshots_v1;
