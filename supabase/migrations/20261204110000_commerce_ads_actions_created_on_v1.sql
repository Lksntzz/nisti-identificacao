-- GA-017: commerce_ads_actions_v1 passa a devolver 'created_on' (data de criação do anúncio, de commerce_listing_creation_v1; vazia quando não cadastrada).
-- Só acrescenta um left join (1 linha por plataforma+anúncio, sem duplicar linhas) e um campo no JSON. Nada mais muda.
DO $do$
declare d text;
begin
 d:=pg_get_functiondef('public.commerce_ads_actions_v1(integer)'::regprocedure);
 d:=replace(d,E'coalesce(lq.u_cur,0) as l_ucur\n   from allrows a\n   left join lsales lq on lq.pc=a.pc and lq.ext=a.ext',
   E'coalesce(lq.u_cur,0) as l_ucur,cr.created_on\n   from allrows a\n   left join lsales lq on lq.pc=a.pc and lq.ext=a.ext\n   left join public.commerce_listing_creation_v1 cr on cr.external_listing_id=a.ext and cr.platform=(case when a.pc like ''ML%'' then ''ML'' else a.pc end)');
 d:=replace(d,'''lost_revenue'',lost,''last_sale'',last_sale,','''lost_revenue'',lost,''created_on'',created_on,''last_sale'',last_sale,');
 if position('cr.created_on' in d)=0 or position('''created_on'',created_on' in d)=0 then raise exception 'substituição não aplicada'; end if;
 execute d;
end $do$;
