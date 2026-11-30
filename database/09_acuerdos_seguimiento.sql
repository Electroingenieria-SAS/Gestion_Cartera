-- =========================================================
-- 09 — Seguimiento de acuerdos de pago
-- Versiona lo que ya existe en producción (extraído de Supabase el 2026-11-30).
-- Requiere 03_gestiones_acuerdos.sql y 05_auditoria.sql. Idempotente.
--
--   * Quién creó / cerró cada acuerdo (se sella solo, por trigger).
--   * Reprogramaciones: un acuerdo puede tener un acuerdo "padre".
--   * acuerdos_historial: cada cambio de estado queda registrado.
--   * v_cumplimiento_acuerdos: tasa de cumplimiento global.
-- =========================================================

-- 1. Columnas nuevas en acuerdos_pago.
alter table public.acuerdos_pago add column if not exists creado_por          uuid references auth.users(id);
alter table public.acuerdos_pago add column if not exists creado_por_nombre   text;
alter table public.acuerdos_pago add column if not exists resuelto_en         timestamptz;
alter table public.acuerdos_pago add column if not exists resuelto_por        uuid references auth.users(id);
alter table public.acuerdos_pago add column if not exists resuelto_por_nombre text;
alter table public.acuerdos_pago add column if not exists observacion_cierre  text;
alter table public.acuerdos_pago add column if not exists acuerdo_padre_id    bigint references public.acuerdos_pago(id) on delete set null;

create index if not exists idx_acu_estado on public.acuerdos_pago(estado);
create index if not exists idx_acu_fecha  on public.acuerdos_pago(fecha_compromiso);
create index if not exists idx_acu_padre  on public.acuerdos_pago(acuerdo_padre_id);

-- 2. Historial de estados.
create table if not exists public.acuerdos_historial (
  id                 bigint generated always as identity primary key,
  acuerdo_id         bigint references public.acuerdos_pago(id) on delete cascade,
  cliente_nit        text,
  estado_anterior    text,
  estado_nuevo       text,
  fecha_compromiso   date,
  valor_comprometido numeric,
  fecha              timestamptz not null default now(),
  usuario_id         uuid,
  usuario_nombre     text
);
create index if not exists idx_acuhist_acuerdo on public.acuerdos_historial(acuerdo_id);
create index if not exists idx_acuhist_fecha   on public.acuerdos_historial(fecha desc);
create index if not exists idx_acuhist_nit     on public.acuerdos_historial(cliente_nit);

-- RLS: solo lectura. Sin políticas de escritura => solo el trigger escribe.
alter table public.acuerdos_historial enable row level security;
drop policy if exists "acuhist_sel" on public.acuerdos_historial;
create policy "acuhist_sel" on public.acuerdos_historial
  for select to authenticated using (true);

-- 3. Sellar creador / cierre del acuerdo (BEFORE).
create or replace function public.fn_acuerdos_sellar()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_nombre text;
begin
  select nombre into v_nombre from public.profiles where id = auth.uid();

  if TG_OP = 'INSERT' then
    NEW.creado_por        := coalesce(NEW.creado_por, auth.uid());
    NEW.creado_por_nombre := coalesce(NEW.creado_por_nombre, v_nombre, 'Sistema');

    -- Si nace ya cerrado (caso raro), sellar también el cierre.
    if NEW.estado is distinct from 'Pendiente' then
      NEW.resuelto_en         := now();
      NEW.resuelto_por        := auth.uid();
      NEW.resuelto_por_nombre := coalesce(v_nombre, 'Sistema');
    end if;

  elsif TG_OP = 'UPDATE' and NEW.estado is distinct from OLD.estado then
    if NEW.estado = 'Pendiente' then
      -- Reabierto: se limpia el cierre (el historial conserva la huella).
      NEW.resuelto_en         := null;
      NEW.resuelto_por        := null;
      NEW.resuelto_por_nombre := null;
    else
      NEW.resuelto_en         := now();
      NEW.resuelto_por        := auth.uid();
      NEW.resuelto_por_nombre := coalesce(v_nombre, 'Sistema');
    end if;
  end if;

  return NEW;
end;
$$;

-- 4. Registrar cada cambio de estado (AFTER).
create or replace function public.fn_acuerdos_historial()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_nombre text;
  v_anterior text;
begin
  if TG_OP = 'UPDATE' and NEW.estado is not distinct from OLD.estado then
    return NEW; -- no cambió el estado, no se registra nada
  end if;

  select nombre into v_nombre from public.profiles where id = auth.uid();
  v_anterior := case when TG_OP = 'UPDATE' then OLD.estado else null end;

  insert into public.acuerdos_historial (
    acuerdo_id, cliente_nit, estado_anterior, estado_nuevo,
    fecha_compromiso, valor_comprometido, usuario_id, usuario_nombre
  ) values (
    NEW.id, NEW.cliente_nit, v_anterior, NEW.estado,
    NEW.fecha_compromiso, NEW.valor_comprometido,
    auth.uid(), coalesce(v_nombre, 'Sistema')
  );

  return NEW;
end;
$$;

drop trigger if exists trg_acu_sellar on public.acuerdos_pago;
create trigger trg_acu_sellar before insert or update on public.acuerdos_pago
  for each row execute function public.fn_acuerdos_sellar();

drop trigger if exists trg_acu_historial on public.acuerdos_pago;
create trigger trg_acu_historial after insert or update on public.acuerdos_pago
  for each row execute function public.fn_acuerdos_historial();

-- 5. Cumplimiento global de acuerdos cerrados.
--    security_invoker: respeta la RLS de quien consulta.
create or replace view public.v_cumplimiento_acuerdos
with (security_invoker = true) as
select
  count(*) filter (where estado in ('Cumplido','Incumplido','Reprogramado')) as cerrados,
  count(*) filter (where estado = 'Cumplido')     as cumplidos,
  count(*) filter (where estado = 'Incumplido')   as incumplidos,
  count(*) filter (where estado = 'Reprogramado') as reprogramados,
  coalesce(sum(valor_comprometido) filter (where estado = 'Cumplido'), 0) as valor_cumplido,
  coalesce(sum(valor_comprometido) filter (where estado in ('Cumplido','Incumplido','Reprogramado')), 0) as valor_cerrado,
  case when coalesce(sum(valor_comprometido) filter (where estado in ('Cumplido','Incumplido','Reprogramado')), 0) > 0
       then round(
              coalesce(sum(valor_comprometido) filter (where estado = 'Cumplido'), 0)
              / sum(valor_comprometido) filter (where estado in ('Cumplido','Incumplido','Reprogramado')), 4)
       else 0 end as tasa_cumplimiento
from public.acuerdos_pago;
