-- =========================================================
-- 11 — Cerrar acceso anónimo (aplicado en producción el 2026-11-30
--      como migración "cerrar_acceso_anonimo").
-- =========================================================
alter view public.v_tasas_recaudo set (security_invoker = true);
alter view public.v_cumplimiento_acuerdos set (security_invoker = true);
revoke all on public.v_tasas_recaudo, public.v_cumplimiento_acuerdos from anon;

revoke execute on function
  public.handle_new_user(), public.fn_auditoria(), public.fn_acuerdos_sellar(),
  public.fn_acuerdos_historial(), public.fn_calcular_recaudo(uuid, uuid),
  public.fn_calcular_recaudo_ultimo(), public.fn_recalcular_recaudo_historico(),
  public.mi_rol(), public.enviar_a_juridico(text, text, jsonb),
  public.devolver_de_juridico(text, text)
from public, anon;

grant execute on function
  public.handle_new_user(), public.fn_auditoria(), public.fn_acuerdos_sellar(),
  public.fn_acuerdos_historial(), public.fn_calcular_recaudo(uuid, uuid),
  public.fn_calcular_recaudo_ultimo(), public.fn_recalcular_recaudo_historico(),
  public.mi_rol(), public.enviar_a_juridico(text, text, jsonb),
  public.devolver_de_juridico(text, text)
to authenticated, service_role;
