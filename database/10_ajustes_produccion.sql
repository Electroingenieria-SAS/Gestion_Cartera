-- =========================================================
-- 10 — Ajustes que existen en producción y no estaban versionados
-- Extraído de Supabase el 2026-11-30. Idempotente.
-- Requiere 01 a 09.
-- =========================================================

-- 1. Clientes asegurados (lo marca la ficha de cliente).
alter table public.clientes add column if not exists en_seguro boolean default false;
create index if not exists idx_clientes_en_seguro on public.clientes(nit) where en_seguro = true;

-- 2. Gestiones: adjunto y marca de gestión masiva.
alter table public.gestiones add column if not exists archivo_url text;
alter table public.gestiones add column if not exists es_masiva  boolean not null default false;
create index if not exists idx_gestiones_masiva_fecha on public.gestiones(es_masiva, fecha desc);

-- 3. Historial jurídico: restricciones de producción.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'juridico_historial_accion_check') then
    alter table public.juridico_historial
      add constraint juridico_historial_accion_check check (accion in ('Enviado','Devuelto'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'juridico_historial_usuario_id_fkey') then
    alter table public.juridico_historial
      add constraint juridico_historial_usuario_id_fkey foreign key (usuario_id) references auth.users(id);
  end if;
end $$;

-- 4. Permisos del rol 'juridico' tal como están HOY en producción.
--    Difieren de 04_seguridad_roles.sql: jurídico también puede registrar y
--    editar gestiones y acuerdos, y editar clientes.
--    PENDIENTE DE DECISIÓN de negocio: confirmar si jurídico debe tener estos permisos.
drop policy if exists "gestiones_ins" on public.gestiones;
drop policy if exists "gestiones_upd" on public.gestiones;
create policy "gestiones_ins" on public.gestiones for insert to authenticated
  with check (public.mi_rol() in ('auxiliar','supervisor','juridico'));
create policy "gestiones_upd" on public.gestiones for update to authenticated
  using (public.mi_rol() in ('auxiliar','supervisor','juridico'))
  with check (public.mi_rol() in ('auxiliar','supervisor','juridico'));

drop policy if exists "acuerdos_ins" on public.acuerdos_pago;
drop policy if exists "acuerdos_upd" on public.acuerdos_pago;
create policy "acuerdos_ins" on public.acuerdos_pago for insert to authenticated
  with check (public.mi_rol() in ('auxiliar','supervisor','juridico'));
create policy "acuerdos_upd" on public.acuerdos_pago for update to authenticated
  using (public.mi_rol() in ('auxiliar','supervisor','juridico'))
  with check (public.mi_rol() in ('auxiliar','supervisor','juridico'));

drop policy if exists "clientes_upd" on public.clientes;
create policy "clientes_upd" on public.clientes for update to authenticated
  using (public.mi_rol() in ('auxiliar','supervisor','juridico'))
  with check (public.mi_rol() in ('auxiliar','supervisor','juridico'));

-- 5. Storage: bucket privado de adjuntos y sus políticas.
insert into storage.buckets (id, name, public)
values ('gestiones-adjuntos', 'gestiones-adjuntos', false)
on conflict (id) do nothing;

drop policy if exists "Usuarios autenticados pueden subir adjuntos" on storage.objects;
create policy "Usuarios autenticados pueden subir adjuntos" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'gestiones-adjuntos');

drop policy if exists "Usuarios autenticados pueden ver adjuntos" on storage.objects;
create policy "Usuarios autenticados pueden ver adjuntos" on storage.objects
  for select to authenticated
  using (bucket_id = 'gestiones-adjuntos');
