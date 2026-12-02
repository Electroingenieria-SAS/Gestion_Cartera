import { esVencida } from "./categorias";

// =========================================================
//  lib/cambiosCarga.js
//  "Qué cambió hoy": compara la carga nueva del Excel de Siesa
//  con la carga anterior, factura por factura.
// =========================================================

export const COLUMNAS_CAMBIOS = "nit, nombre_cliente, tipo_docto, numero_docto, fecha_vencimiento, saldo, categoria, dias_vencidos";

// Umbral para avisar que la cartera total cambió demasiado de un día a otro.
const VARIACION_SOSPECHOSA = 0.2;

// Misma clave que la Meta del mes: una factura a cuotas trae una fila por cuota.
function clave(d) {
  return `${d.nit}|${d.tipo_docto || ""}|${d.numero_docto || ""}|${d.fecha_vencimiento || ""}`;
}

function agrupar(docs) {
  const mapa = new Map();
  for (const d of docs || []) {
    const k = clave(d);
    const s = Number(d.saldo) || 0;
    const prev = mapa.get(k);
    if (prev) { prev.saldo += s; prev.vencida = prev.vencida || esVencida(d.categoria); }
    else mapa.set(k, { nit: String(d.nit), nombre: d.nombre_cliente || String(d.nit), saldo: s, vencida: esVencida(d.categoria) });
  }
  return mapa;
}

// Días de mora por cliente (factura más vieja con saldo).
function moraPorCliente(docs) {
  const m = new Map();
  for (const d of docs || []) {
    if ((Number(d.saldo) || 0) <= 0) continue;
    const nit = String(d.nit);
    m.set(nit, Math.max(m.get(nit) || 0, parseInt(d.dias_vencidos) || 0));
  }
  return m;
}

function bolsa() { return { facturas: 0, valor: 0, clientes: new Map() }; }
function sumar(b, f, valor) {
  b.facturas += 1;
  b.valor += valor;
  const c = b.clientes.get(f.nit) || { nit: f.nit, nombre: f.nombre, valor: 0 };
  c.valor += valor;
  b.clientes.set(f.nit, c);
}
function cerrar(b, top = 5) {
  const clientes = [...b.clientes.values()].sort((a, z) => z.valor - a.valor);
  return { facturas: b.facturas, valor: b.valor, numClientes: clientes.length, top: clientes.slice(0, top) };
}

export function compararCargas({ docsPrev, docsActual, totalPrev, totalActual, otraCargaHoy = false }) {
  const prev = agrupar(docsPrev);
  const act = agrupar(docsActual);

  const pagos = bolsa(), nuevas = bolsa(), vencieron = bolsa();
  let cambios = 0;

  for (const [k, p] of prev) {
    if (p.saldo <= 0) continue;
    const a = act.get(k);
    const saldoHoy = a ? Math.max(0, a.saldo) : 0; // si ya no aparece, se pagó o se cruzó
    const bajo = p.saldo - saldoHoy;
    if (bajo > 0) { sumar(pagos, p, bajo); cambios++; }
    if (a && a.saldo > 0 && !p.vencida && a.vencida) sumar(vencieron, a, a.saldo);
  }
  for (const [k, a] of act) {
    if (a.saldo > 0 && !(prev.get(k)?.saldo > 0)) { sumar(nuevas, a, a.saldo); cambios++; }
  }

  // Clientes que cruzaron los 90 días de mora.
  const moraPrev = moraPorCliente(docsPrev);
  const moraAct = moraPorCliente(docsActual);
  const nombres = new Map([...act.values()].map((f) => [f.nit, f.nombre]));
  const a90 = [];
  for (const [nit, dias] of moraAct) {
    if (dias > 90 && (moraPrev.get(nit) || 0) <= 90) a90.push({ nit, nombre: nombres.get(nit) || nit, dias });
  }
  a90.sort((a, z) => z.dias - a.dias);

  // Revisiones del archivo.
  const avisos = [];
  if (otraCargaHoy) avisos.push("Hoy ya se había cargado otro archivo. Esta carga reemplaza a la anterior en los indicadores.");
  if (docsPrev.length && cambios === 0) avisos.push("El archivo parece idéntico a la carga anterior: ningún saldo cambió. Revisa que sea el reporte de hoy.");
  if (totalPrev > 0) {
    const variacion = (totalActual - totalPrev) / totalPrev;
    if (Math.abs(variacion) > VARIACION_SOSPECHOSA) {
      avisos.push(`La cartera total ${variacion > 0 ? "subió" : "bajó"} ${Math.round(Math.abs(variacion) * 100)}% frente a la carga anterior. Revisa que el archivo esté completo.`);
    }
  }

  return { pagos: cerrar(pagos), nuevas: cerrar(nuevas), vencieron: cerrar(vencieron), a90, avisos };
}
