import { supabase } from "./supabase";

// Lectura de cargas y documentos para la Meta del mes.

const ZONA = "America/Bogota";

// "AAAA-MM" de una fecha, en hora de Colombia.
export function mesDe(fecha) {
  return new Date(fecha).toLocaleDateString("en-CA", { timeZone: ZONA }).slice(0, 7);
}

export async function getCargas() {
  const { data, error } = await supabase
    .from("cargas")
    .select("id, fecha_carga")
    .order("fecha_carga", { ascending: true });
  if (error) throw error;
  return data || [];
}

// Meses con al menos una carga, más el mes en curso aunque todavía no
// tenga carga (su meta sale de la última carga del mes anterior).
export function mesesDisponibles(cargas, mesActual) {
  const meses = new Set(cargas.map((c) => mesDe(c.fecha_carga)));
  if (mesActual) meses.add(mesActual);
  return [...meses].sort().reverse();
}

// Base = última carga ANTES del mes (la cartera con que arranca el mes).
// Si no existe (primer mes con datos), la primera carga del mes.
// Actual = última carga dentro del mes.
export function elegirCargas(cargas, mes) {
  const antes = cargas.filter((c) => mesDe(c.fecha_carga) < mes);
  const delMes = cargas.filter((c) => mesDe(c.fecha_carga) === mes);
  const base = antes.length ? antes[antes.length - 1] : delMes[0] || null;
  const actual = delMes.length ? delMes[delMes.length - 1] : base;
  return { base, actual };
}

const COLUMNAS = "nit, nombre_cliente, vendedor, tipo_docto, numero_docto, fecha_vencimiento, saldo";

export async function getDocsCarga(cargaId, columnas = COLUMNAS) {
  const docs = [];
  const SIZE = 1000;
  for (let from = 0; ; from += SIZE) {
    const { data, error } = await supabase
      .from("cartera_documentos")
      .select(columnas)
      .eq("carga_id", cargaId)
      .order("id", { ascending: true })
      .range(from, from + SIZE - 1);
    if (error) throw error;
    if (!data || data.length === 0) break;
    docs.push(...data);
    if (data.length < SIZE) break;
  }
  return docs;
}
