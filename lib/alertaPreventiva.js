import { parseFechaSiesa, MS_DIA } from "./fechas";

// =========================================================
//  Alerta preventiva: facturas grandes que están por vencer.
//  Reglas en business_rules/alertas_rules.json.
//  Devuelve una entrada por cliente, la más próxima primero.
// =========================================================
export function clientesPorVencer(docs, hoy, reglas) {
  const dias = Number(reglas.por_vencer_dias ?? 5);
  const minimo = Number(reglas.por_vencer_monto_minimo ?? 0);
  const base = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());

  const porCliente = new Map();
  for (const d of docs || []) {
    const saldo = Number(d.saldo) || 0;
    if (saldo < minimo || saldo <= 0) continue;
    const fv = parseFechaSiesa(d.fecha_vencimiento);
    if (!fv) continue;
    const faltan = Math.round((fv - base) / MS_DIA);
    if (faltan < 0 || faltan > dias) continue;

    const nit = String(d.nit);
    if (!porCliente.has(nit)) porCliente.set(nit, { nit, nombre: d.nombre_cliente || nit, facturas: 0, total: 0, faltan, vence: fv });
    const c = porCliente.get(nit);
    c.facturas += 1;
    c.total += saldo;
    if (faltan < c.faltan) { c.faltan = faltan; c.vence = fv; }
  }
  return [...porCliente.values()].sort((a, b) => a.faltan - b.faltan || b.total - a.total);
}

// "vence hoy" · "vence mañana" · "vence en 3 días (vie 5 dic)"
export function textoPorVencer(c, formatoPesos) {
  const cuando = c.faltan === 0 ? "hoy" : c.faltan === 1 ? "mañana" : `en ${c.faltan} días`;
  const fecha = c.vence.toLocaleDateString("es-CO", { weekday: "short", day: "numeric", month: "short" });
  const que = c.facturas === 1 ? "Factura de" : `${c.facturas} facturas por`;
  return `${que} ${formatoPesos(c.total)} · ${c.facturas === 1 ? "vence" : "la primera vence"} ${cuando} (${fecha})`;
}
