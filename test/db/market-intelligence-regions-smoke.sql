-- Rodar após fixtures e criação das funções; verificar também o papel real usado pelo Worker.
begin;
set local role service_role;
do $$
declare r jsonb;
begin
  r:=public.commerce_market_shopee_regions_v1('2098-01-01','2098-01-03','F');
  if (r-'details') is distinct from '{"national":20,"identified":14,"unidentified":6,"states":{"35":7,"29":3,"31":4}}'::jsonb then raise exception 'Regiões divergentes: %',r; end if;
  if jsonb_array_length(r->'details')<>1 or r->'details'->0->>'sku'<>'VACMNATEST' or r->'details'->0->>'name'<>'Caderneta teste feminino' or (r->'details'->0->>'national')::int<>20 or (r->'details'->0->'states'->>'35')::int<>7 then raise exception 'Detalhamento feminino divergente: %',r; end if;
  r:=public.commerce_market_shopee_regions_v1('2098-01-01','2098-01-03','M');
  if (r-'details') is distinct from '{"national":2,"identified":0,"unidentified":2,"states":{}}'::jsonb then raise exception 'Sexo misturado: %',r; end if;
  r:=public.commerce_market_shopee_regions_v1('2098-02-01','2098-02-28','F');
  if (r-'details') is distinct from '{"national":null,"identified":0,"unidentified":null,"states":{}}'::jsonb then raise exception 'Ausência virou zero: %',r; end if;
  if r->'details' is distinct from '[]'::jsonb then raise exception 'Detalhes sem registros: %',r; end if;
end $$;
rollback;
