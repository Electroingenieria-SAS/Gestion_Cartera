import { supabase } from "./supabase";

// =========================================================
//  lib/recaudo.js
//  Acceso al histórico de RECAUDO REAL MEDIDO.
//
//  Los números de aquí no son estimaciones: salen de comparar
//  la carga de un día contra la del día anterior, documento
//  por documento. Si un saldo bajó, esa plata entró.
//
//  Toda la matemática vive en Postgres (07_recaudo_medicion.sql).
//  Este archivo solo lee los resultados.
// =========================================================

// Manda recalcular el periodo más reciente. Se llama después de cada carga.
export async function calcularRecaudoUltimo() {
  const { data, error } = await supabase.rpc("fn_calcular_recaudo_ultimo");
  if (error) throw error;
  return data;
}

// =========================================================
//  Agrupación de periodos en SEMANAS calendario
//  (los periodos son día a día; los directivos piensan en semanas)
// =========================================================

// Lunes de la semana a la que pertenece una fecha.
export function inicioSemana(fecha) {
  const d = new Date(fecha);
  d.setHours(0, 0, 0, 0);
  const dia = d.getDay();              // 0 = domingo
  const resta = dia === 0 ? 6 : dia - 1; // queremos que la semana arranque el lunes
  d.setDate(d.getDate() - resta);
  return d;
}

export function etiquetaSemana(inicio) {
  const fin = new Date(inicio);
  fin.setDate(fin.getDate() + 6);
  const f = (x) => x.toLocaleDateString("es-CO", { day: "numeric", month: "short" });
  return `${f(inicio)} – ${f(fin)}`;
}
