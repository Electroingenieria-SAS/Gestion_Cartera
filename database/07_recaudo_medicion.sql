-- =========================================================
-- 07 — Medición de recaudo
-- Versiona lo que ya existe en producción (extraído de Supabase el 2026-11-30).
-- Requiere 02_cartera.sql. Idempotente.
--
-- Compara cada carga con la anterior, documento por documento, y guarda:
--   * recaudo_periodos  -> totales del periodo entre dos cargas
--   * recaudo_por_rango -> recaudo y tasa por categoría de mora
-- v_tasas_recaudo resume las tasas observadas (las usa el Pronóstico).
-- =========================================================

-- 1. Tablas
create table if not exists public.recaudo_periodos (
  id                    bigint generated always as identity primary key,
  carga_anterior_id     uuid references public.cargas(id) on delete cascade,
  carga_actual_id       uuid references public.cargas(id) on delete cascade,
  fecha_desde           timestamptz,
  fecha_hasta           timestamptz,
  dias                  numeric default 0,
  saldo_inicial         numeric default 0,
  saldo_final           numeric default 0,
  recaudo_parcial       numeric default 0,
  recaudo_desaparecidos numeric default 0,
  recaudo_total         numeric default 0,
  facturacion_nueva     numeric default 0,
  aumentos              numeric default 0,
  docs_pagados_total    int default 0,
  docs_pagados_parcial  int default 0,
  docs_desaparecidos    int default 0,
  docs_nuevos           int default 0,
  calculado_en          timestamptz default now(),
  unique (carga_anterior_id, carga_actual_id)
);
create index if not exists idx_recper_hasta on public.recaudo_periodos(fecha_hasta desc);

create table if not exists public.recaudo_por_rango (
  id            bigint generated always as identity primary key,
  periodo_id    bigint references public.recaudo_periodos(id) on delete cascade,
  categoria     text,
  saldo_inicial numeric default 0,
  recaudo       numeric default 0,
  tasa          numeric default 0
);
create index if not exists idx_recrango_periodo on public.recaudo_por_rango(periodo_id);

-- 2. RLS: solo lectura para usuarios con sesión.
--    Las escrituras las hacen las funciones de abajo (security definer).
alter table public.recaudo_periodos  enable row level security;
alter table public.recaudo_por_rango enable row level security;

drop policy if exists "recper_sel" on public.recaudo_periodos;
create policy "recper_sel" on public.recaudo_periodos
  for select to authenticated using (true);

drop policy if exists "recrango_sel" on public.recaudo_por_rango;
create policy "recrango_sel" on public.recaudo_por_rango
  for select to authenticated using (true);

-- 3. Cálculo del recaudo entre dos cargas.
create or replace function public.fn_calcular_recaudo(p_anterior uuid, p_actual uuid)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_periodo_id bigint;
  v_desde timestamptz;
  v_hasta timestamptz;
begin
  select fecha_carga into v_desde from public.cargas where id = p_anterior;
  select fecha_carga into v_hasta from public.cargas where id = p_actual;

  if v_desde is null or v_hasta is null then
    return null;
  end if;

  -- Recalcular limpio
  delete from public.recaudo_periodos
   where carga_anterior_id = p_anterior and carga_actual_id = p_actual;

  -- ── Comparación documento por documento ──
  with ant as (
    select nit,
           coalesce(tipo_docto, '')   as tipo,
           coalesce(numero_docto, '') as numero,
           sum(coalesce(saldo, 0))    as saldo,
           min(coalesce(categoria, 'Sin categoría')) as categoria
      from public.cartera_documentos
     where carga_id = p_anterior
     group by 1, 2, 3
  ),
  act as (
    select nit,
           coalesce(tipo_docto, '')   as tipo,
           coalesce(numero_docto, '') as numero,
           sum(coalesce(saldo, 0))    as saldo
      from public.cartera_documentos
     where carga_id = p_actual
     group by 1, 2, 3
  ),
  j as (
    select coalesce(a.saldo, 0)  as s_ant,
           coalesce(b.saldo, 0)  as s_act,
           a.categoria,
           (a.nit is null)       as es_nuevo,
           (b.nit is null)       as desaparecio
      from ant a
      full outer join act b
        on a.nit = b.nit and a.tipo = b.tipo and a.numero = b.numero
  )
  insert into public.recaudo_periodos (
    carga_anterior_id, carga_actual_id, fecha_desde, fecha_hasta, dias,
    saldo_inicial, saldo_final,
    recaudo_parcial, recaudo_desaparecidos, recaudo_total,
    facturacion_nueva, aumentos,
    docs_pagados_total, docs_pagados_parcial, docs_desaparecidos, docs_nuevos
  )
  select
    p_anterior, p_actual, v_desde, v_hasta,
    round(extract(epoch from (v_hasta - v_desde)) / 86400.0, 2),

    sum(case when not es_nuevo then s_ant else 0 end),
    sum(s_act),

    -- Recaudo de documentos que siguen apareciendo y bajaron de saldo
    sum(case when not es_nuevo and not desaparecio and s_ant > s_act
             then s_ant - s_act else 0 end),

    -- Recaudo de documentos que ya no aparecen en el reporte
    sum(case when desaparecio then s_ant else 0 end),

    -- Total
    sum(case when not es_nuevo and not desaparecio and s_ant > s_act
             then s_ant - s_act else 0 end)
    + sum(case when desaparecio then s_ant else 0 end),

    sum(case when es_nuevo then s_act else 0 end),
    sum(case when not es_nuevo and not desaparecio and s_act > s_ant
             then s_act - s_ant else 0 end),

    count(*) filter (where not es_nuevo and s_ant > 0 and s_act = 0),
    count(*) filter (where not es_nuevo and not desaparecio and s_ant > s_act and s_act > 0),
    count(*) filter (where desaparecio),
    count(*) filter (where es_nuevo)
  from j
  returning id into v_periodo_id;

  -- ── Detalle por rango de mora ──
  with ant as (
    select nit,
           coalesce(tipo_docto, '')   as tipo,
           coalesce(numero_docto, '') as numero,
           sum(coalesce(saldo, 0))    as saldo,
           min(coalesce(categoria, 'Sin categoría')) as categoria
      from public.cartera_documentos
     where carga_id = p_anterior
     group by 1, 2, 3
  ),
  act as (
    select nit,
           coalesce(tipo_docto, '')   as tipo,
           coalesce(numero_docto, '') as numero,
           sum(coalesce(saldo, 0))    as saldo
      from public.cartera_documentos
     where carga_id = p_actual
     group by 1, 2, 3
  ),
  j as (
    select a.categoria,
           a.saldo as s_ant,
           coalesce(b.saldo, 0) as s_act,
           (b.nit is null) as desaparecio
      from ant a
      left join act b
        on a.nit = b.nit and a.tipo = b.tipo and a.numero = b.numero
  )
  insert into public.recaudo_por_rango (periodo_id, categoria, saldo_inicial, recaudo, tasa)
  select
    v_periodo_id,
    categoria,
    sum(s_ant),
    sum(case when desaparecio then s_ant
             when s_ant > s_act then s_ant - s_act
             else 0 end),
    case when sum(s_ant) > 0
         then round(
                sum(case when desaparecio then s_ant
                         when s_ant > s_act then s_ant - s_act
                         else 0 end) / sum(s_ant), 4)
         else 0 end
  from j
  group by categoria;

  return v_periodo_id;
end;
$$;

-- 4. Recalcular el periodo entre las dos cargas más recientes.
create or replace function public.fn_calcular_recaudo_ultimo()
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_act uuid;
  v_ant uuid;
begin
  select id into v_act from public.cargas order by fecha_carga desc limit 1;
  select id into v_ant from public.cargas order by fecha_carga desc limit 1 offset 1;

  if v_act is null or v_ant is null then
    return null;   -- todavía no hay dos cargas que comparar
  end if;

  return public.fn_calcular_recaudo(v_ant, v_act);
end;
$$;

-- 5. Recalcular todo el histórico (cada carga contra la anterior).
create or replace function public.fn_recalcular_recaudo_historico()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  v_prev uuid := null;
  v_n int := 0;
begin
  for r in
    select id from public.cargas order by fecha_carga asc
  loop
    if v_prev is not null then
      perform public.fn_calcular_recaudo(v_prev, r.id);
      v_n := v_n + 1;
    end if;
    v_prev := r.id;
  end loop;
  return v_n;
end;
$$;

-- 6. Tasas observadas por categoría (periodos entre 0,5 y 14 días).
--    security_invoker: respeta la RLS de quien consulta.
create or replace view public.v_tasas_recaudo
with (security_invoker = true) as
select r.categoria,
       count(*) as periodos,
       sum(r.saldo_inicial) as saldo_observado,
       sum(r.recaudo) as recaudo_observado,
       case when sum(r.saldo_inicial) > 0
            then round(sum(r.recaudo) / sum(r.saldo_inicial), 4)
            else 0 end as tasa_periodo,
       round(avg(p.dias), 2) as dias_promedio,
       case when sum(r.saldo_inicial) > 0 and avg(p.dias) > 0
            then least(round((sum(r.recaudo) / sum(r.saldo_inicial)) * (7.0 / avg(p.dias)), 4), 1.0)
            else 0 end as tasa_semanal
  from public.recaudo_por_rango r
  join public.recaudo_periodos p on p.id = r.periodo_id
 where p.dias >= 0.5 and p.dias <= 14
 group by r.categoria;

-- Permisos de ejecución: ver 11_cerrar_acceso_anonimo.sql.
