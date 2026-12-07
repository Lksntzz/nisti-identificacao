-- GA-033 — reversão manual. A função é só leitura: nada mais depende dela além da rota /imports/status.
drop function if exists public.commerce_import_status_v1();
