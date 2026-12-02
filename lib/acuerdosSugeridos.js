import { supabase } from "./supabase";

// =========================================================
//  lib/acuerdosSugeridos.js
//  Sugiere el estado de cada acuerdo PENDIENTE mirando cuánto
//  bajó el saldo del cliente en el Excel de Siesa desde el día
//  en que se hizo el acuerdo. La auxiliar confirma; nada se
//  cambia solo.
//
//    abonó >= lo comprometido           -> Cumplido
//    abonó algo, pero menos             -> Parcial
//    no abonó y la fecha ya pasó        -> Incumplido
//    no abonó y aún está en plazo       -> sin sugerencia
//
//  Abono = lo que bajó el saldo de las facturas que el cliente
//  tenía al hacer el acuerdo (pagos y notas crédito cuentan igual).
// =========================================================

const COLUMNAS = "nit, tipo_docto, numero_docto, fecha_vencimiento, saldo";
const clave = (d) => `${d.tipo_docto || ""}|${d.numero_docto || ""}|${d.fecha_vencimiento || ""}`;

async function docsPorCliente(cargaId, nits) {
  const porNit = new Map();
  const SIZE = 1000;
  for (let from = 0; ; from += SIZE) {
    const { data, error } = await supabase
      .from("cartera_documentos").select(COLUMNAS)
      .eq("carga_id", cargaId).in("nit", nits)
      .order("id", { ascending: true })
      .range(from, from + SIZE - 1);
    if (error) throw error;
    for (const d of data || []) {
      const nit = String(d.nit);
      if (!porNit.has(nit)) porNit.set(nit, new Map());
      const m = porNit.get(nit);
      const k = clave(d);
      m.set(k, (m.get(k) || 0) + (Number(d.saldo) || 0));
    }
    if (!data || data.length < SIZE) break;
  }
  return porNit;
}

// Lo que bajó el saldo entre dos fotos de las facturas de un cliente.
export function abonado(antes, ahora) {
  let total = 0;
  for (const [k, saldo] of antes || []) {
    if (saldo <= 0) continue;
    const hoy = Math.max(0, ahora?.get(k) ?? 0); // si ya no aparece, se pagó o se cruzó
    total += Math.max(0, saldo - hoy);
  }
  return total;
}

export function estadoSugerido({ abono, valor, fechaCompromiso, hoy = new Date() }) {
  const v = Number(valor) || 0;
  if (abono > 0 && abono >= v) return "Cumplido";
  if (abono > 0) return "Parcial";
  const inicioHoy = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  if (fechaCompromiso && new Date(fechaCompromiso + "T00:00:00") < inicioHoy) return "Incumplido";
  return null;
}

// Devuelve { [acuerdoId]: { estado, abono, desde } } para los acuerdos pendientes.
export async function sugerirEstados(acuerdos) {
  const pendientes = (acuerdos || []).filter((a) => a.estado === "Pendiente" && a.creado_en);
  if (pendientes.length === 0) return {};

  const { data: cargas, error } = await supabase
    .from("cargas").select("id, fecha_carga").order("fecha_carga", { ascending: true });
  if (error) throw error;
  if (!cargas?.length) return {};
  const actual = cargas[cargas.length - 1];

  // Foto base de cada acuerdo: la última carga hecha antes de crearlo.
  const porBase = new Map();
  for (const a of pendientes) {
    const creado = new Date(a.creado_en);
    const base = [...cargas].reverse().find((c) => new Date(c.fecha_carga) <= creado);
    if (!base || base.id === actual.id) continue; // todavía no hay carga posterior al acuerdo
    if (!porBase.has(base.id)) porBase.set(base.id, { base, lista: [] });
    porBase.get(base.id).lista.push(a);
  }
  if (porBase.size === 0) return {};

  const nitsTodos = [...new Set(pendientes.map((a) => String(a.cliente_nit)))];
  const docsActual = await docsPorCliente(actual.id, nitsTodos);

  const res = {};
  for (const { base, lista } of porBase.values()) {
    const nits = [...new Set(lista.map((a) => String(a.cliente_nit)))];
    const docsBase = await docsPorCliente(base.id, nits);
    for (const a of lista) {
      const nit = String(a.cliente_nit);
      const abono = abonado(docsBase.get(nit), docsActual.get(nit));
      const estado = estadoSugerido({ abono, valor: a.valor_comprometido, fechaCompromiso: a.fecha_compromiso });
      if (estado) res[a.id] = { estado, abono, desde: base.fecha_carga };
    }
  }
  return res;
}
