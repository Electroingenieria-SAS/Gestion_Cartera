import { parseFechaSiesa, MS_DIA } from "./fechas";
import { contarHabiles } from "./diasHabiles";

// =========================================================
//  lib/metaMes.js
//  META DEL MES de la analista de cartera.
//
//  La meta se arma con la cartera al inicio del mes (carga
//  base) y no cambia durante el mes. El recaudo es lo que
//  bajó el saldo de esas mismas facturas en la carga más
//  reciente. Las reglas viven en business_rules/meta_rules.json.
// =========================================================

export const GRUPOS = {
  vence_mes: "Vencen en el mes",
  vencida: "Vencidas",
};

// NIT + tipo + número + vencimiento: una factura a cuotas trae una fila
// por cuota con el mismo número, y cada cuota vence en un mes distinto.
function clave(d) {
  return `${d.nit}|${d.tipo_docto || ""}|${d.numero_docto || ""}|${d.fecha_vencimiento || ""}`;
}

// Si Siesa repite exactamente la misma fila, se suman.
function agrupar(docs) {
  const mapa = new Map();
  for (const d of docs || []) {
    const k = clave(d);
    const s = Number(d.saldo) || 0;
    const prev = mapa.get(k);
    if (prev) prev.saldo += s;
    else mapa.set(k, { doc: d, saldo: s });
  }
  return mapa;
}

function vacio() {
  return { facturas: 0, saldo: 0 };
}

function sumar(acum, saldo) {
  acum.facturas += 1;
  acum.saldo += saldo;
}

// mes = "AAAA-MM"
export function limitesMes(mes) {
  const [a, m] = mes.split("-").map(Number);
  return { inicio: new Date(a, m - 1, 1), fin: new Date(a, m, 0) };
}

export function calcularMetaMes({ docsBase, docsActual, mes, nitsJuridico = new Set(), reglas }) {
  const { inicio, fin } = limitesMes(mes);
  const min = Number(reglas.dias_mora_min ?? 1);
  const max = Number(reglas.dias_mora_max ?? 180);
  const base = agrupar(docsBase);
  const actual = agrupar(docsActual);

  const facturas = [];
  const fuera = {
    mas_de_max: vacio(),
    juridico: vacio(),
    vencen_despues: vacio(),
    sin_fecha: vacio(),
  };

  for (const [k, { doc, saldo: saldoInicial }] of base) {
    if (saldoInicial <= 0) continue;

    const fv = parseFechaSiesa(doc.fecha_vencimiento);
    if (!fv) { sumar(fuera.sin_fecha, saldoInicial); continue; }

    // Días de vencida contados al día 1 del mes (negativo = aún no vence).
    const dias = Math.round((inicio - fv) / MS_DIA);

    let grupo = null;
    if (reglas.incluir_vencen_en_el_mes && fv >= inicio && fv <= fin) grupo = "vence_mes";
    else if (dias >= min && dias <= max) grupo = "vencida";

    if (!grupo) {
      sumar(dias > max ? fuera.mas_de_max : fuera.vencen_despues, saldoInicial);
      continue;
    }

    const nit = String(doc.nit);
    if (reglas.excluir_cobro_juridico && nitsJuridico.has(nit)) {
      sumar(fuera.juridico, saldoInicial);
      continue;
    }

    const act = actual.get(k);
    const ausente = !act;
    const saldoActual = ausente
      ? (reglas.factura_ausente_cuenta_como_pagada ? 0 : saldoInicial)
      : act.saldo;
    // Un saldo que sube (ajuste, nueva causación) no resta lo ya recaudado.
    const recaudado = Math.min(saldoInicial, Math.max(0, saldoInicial - saldoActual));

    facturas.push({
      clave: k,
      nit,
      nombre_cliente: doc.nombre_cliente || "",
      vendedor: doc.vendedor || "",
      tipo_docto: doc.tipo_docto || "",
      numero_docto: doc.numero_docto || "",
      fecha_vencimiento: fv,
      dias_al_inicio: dias,
      grupo,
      saldo_inicial: saldoInicial,
      saldo_actual: Math.max(0, saldoActual),
      recaudado,
      faltante: saldoInicial - recaudado,
      ausente,
    });
  }

  const totales = resumir(facturas);
  const porGrupo = {};
  for (const g of Object.keys(GRUPOS)) porGrupo[g] = resumir(facturas.filter((f) => f.grupo === g));

  return { mes, inicio, fin, facturas, totales, porGrupo, porCliente: porCliente(facturas), fuera };
}

function resumir(lista) {
  let meta = 0, recaudado = 0;
  for (const f of lista) { meta += f.saldo_inicial; recaudado += f.recaudado; }
  return {
    facturas: lista.length,
    meta,
    recaudado,
    faltante: meta - recaudado,
    avance: meta > 0 ? recaudado / meta : 0,
  };
}

function porCliente(facturas) {
  const mapa = new Map();
  for (const f of facturas) {
    if (!mapa.has(f.nit)) mapa.set(f.nit, { nit: f.nit, nombre_cliente: f.nombre_cliente, vendedor: f.vendedor, lista: [] });
    mapa.get(f.nit).lista.push(f);
  }
  return [...mapa.values()].map((c) => ({ ...c, ...resumir(c.lista) }));
}

// ---------------------------------------------------------
// RITMO de la meta frente a los días hábiles del mes.
// Días hábiles = lunes a viernes (sábado según reglas) sin
// festivos de Colombia. El día de la carga cuenta como
// transcurrido: el avance que se ve es el de esa carga.
//   corte  = fecha (local) de la carga con que se mide el avance
//   cerrado = true si el mes ya terminó
// ---------------------------------------------------------
export function calcularRitmo({ mes, corte, totales, reglas, cerrado = false }) {
  const { inicio, fin } = limitesMes(mes);
  const opciones = { sabadoHabil: !!reglas.sabado_es_habil };
  const tolerancia = Number(reglas.tolerancia_ritmo_puntos ?? 3) / 100;

  const total = contarHabiles(inicio, fin, opciones);
  const hasta = cerrado ? fin : corte < inicio ? null : corte > fin ? fin : corte;
  const transcurridos = hasta ? contarHabiles(inicio, hasta, opciones) : 0;
  const restantes = total - transcurridos;
  const esperado = total > 0 ? transcurridos / total : 0;
  const diferencia = totales.avance - esperado;
  const porDia = restantes > 0 ? totales.faltante / restantes : null;

  let estado;
  if (totales.meta > 0 && totales.faltante <= 0) estado = "cumplida";
  else if (cerrado || restantes === 0) estado = "cerrado";
  else if (diferencia > tolerancia) estado = "adelante";
  else if (diferencia >= -tolerancia) estado = "al_dia";
  else estado = "atras";

  return { total, transcurridos, restantes, esperado, diferencia, porDia, estado };
}
