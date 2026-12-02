import { esVencida } from "./categorias";
import { pesos } from "./format";

// =========================================================
//  Resumen del cliente en lenguaje simple (ficha del cliente).
//  Solo describe datos que ya están en la app; no recomienda.
// =========================================================

const MS_DIA = 86400000;
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
const fechaCorta = (f) => f.toLocaleDateString("es-CO", { day: "numeric", month: "short" });

export function resumirCliente({ resumen, acuerdos = [], historial = [], cobroJuridico = false, enSeguro = false, hoy = new Date() }) {
  const frases = [];
  const inicioHoy = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());

  // 1. Deuda
  const conSaldo = (resumen?.facturas || []).filter((f) => f.saldo > 0);
  if (!resumen || resumen.saldo <= 0 || conSaldo.length === 0) {
    frases.push("No tiene saldo pendiente en la cartera actual.");
  } else {
    const vencidas = conSaldo.filter((f) => esVencida(f.categoria));
    let t = `Debe ${pesos(resumen.saldo)} en ${plural(conSaldo.length, "factura", "facturas")}.`;
    if (vencidas.length === 0) t += " Ninguna está vencida.";
    else if (vencidas.length === conSaldo.length) t += ` ${conSaldo.length === 1 ? "Está vencida" : "Todas están vencidas"}; la más antigua lleva ${plural(resumen.dias, "día", "días")} de mora.`;
    else t += ` ${plural(vencidas.length, "está vencida", "están vencidas")} por ${pesos(resumen.vencida)}; la más antigua lleva ${plural(resumen.dias, "día", "días")} de mora.`;
    frases.push(t);
  }

  // 2. Acuerdos de pago
  const pendientes = acuerdos
    .filter((a) => a.estado === "Pendiente" && a.fecha_compromiso)
    .map((a) => ({ ...a, f: new Date(a.fecha_compromiso + "T00:00:00") }))
    .sort((a, b) => a.f - b.f);
  for (const a of pendientes.slice(0, 2)) {
    const monto = pesos(a.valor_comprometido);
    if (a.f > inicioHoy) frases.push(`Tiene un compromiso de pago de ${monto} para el ${fechaCorta(a.f)}.`);
    else if (+a.f === +inicioHoy) frases.push(`Tiene un compromiso de pago de ${monto} que vence hoy.`);
    else frases.push(`Tenía un compromiso de pago de ${monto} para el ${fechaCorta(a.f)} que sigue sin confirmar.`);
  }
  if (pendientes.length > 2) frases.push(`Tiene ${pendientes.length - 2} compromisos pendientes más.`);
  const cumplidos = acuerdos.filter((a) => a.estado === "Cumplido").length;
  const incumplidos = acuerdos.filter((a) => a.estado === "Incumplido").length;
  const parciales = acuerdos.filter((a) => a.estado === "Parcial").length;
  if (cumplidos + incumplidos + parciales > 0) {
    const extra = parciales ? `, ${parciales} ${parciales === 1 ? "quedó parcial" : "quedaron parciales"}` : "";
    frases.push(`De sus acuerdos cerrados cumplió ${cumplidos}${extra} e incumplió ${incumplidos}.`);
  }

  // 3. Última gestión (el historial llega ordenado del más reciente al más antiguo)
  const ultima = historial[0];
  if (!ultima) {
    frases.push("Nunca se ha gestionado.");
  } else {
    const f = new Date(ultima.fecha);
    const dias = Math.floor((inicioHoy - new Date(f.getFullYear(), f.getMonth(), f.getDate())) / MS_DIA);
    const cuando = dias <= 0 ? "hoy" : dias === 1 ? "ayer" : `hace ${dias} días`;
    frases.push(`La última gestión fue ${cuando} (${ultima.tipo}: ${ultima.resultado}).`);
  }

  // 4. Estado especial
  if (cobroJuridico) frases.push("Está en cobro jurídico.");
  if (enSeguro) frases.push("Está en manos del seguro.");

  return frases.join(" ");
}
