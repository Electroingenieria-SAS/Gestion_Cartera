"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import AppShell from "../components/AppShell";
import { getCargaActual } from "../../lib/cartera";
import { supabase } from "../../lib/supabase";
import { calcularPuntaje } from "../../lib/prediccion";
import { pesos, num } from "../../lib/format";
import { etapaCobranza, ETAPAS_ORDEN } from "../../lib/etapas";
import { Target } from "lucide-react";
import { esVencida } from "../../lib/categorias";

export default function Prediccion() {
  const [estado, setEstado] = useState("cargando");
  const [lista, setLista] = useState([]);
  // Filtro por etapa de cobranza. null = todas.
  const [etapaSel, setEtapaSel] = useState(null);
  const [busqueda, setBusqueda] = useState("");

  useEffect(() => {
    (async () => {
      const { carga, docs } = await getCargaActual();
      if (!carga) { setEstado("vacio"); return; }

      const cli = {};
      for (const d of docs) {
        const k = d.nit;
        if (!cli[k]) cli[k] = { nit: k, nombre: d.nombre_cliente, total: 0, vencido: 0, dias: 0, plazo: null };
        const s = Number(d.saldo) || 0;
        cli[k].total += s;
        if (esVencida(d.categoria)) cli[k].vencido += s;
        // Días de mora = factura más vieja con saldo; su condición de pago es el plazo de referencia.
        const dv = parseInt(d.dias_vencidos) || 0;
        if (s > 0 && (dv > cli[k].dias || (dv === cli[k].dias && cli[k].plazo === null))) {
          cli[k].dias = dv;
          cli[k].plazo = d.condicion_pago || null;
        }
      }

      const { data: acu } = await supabase.from("acuerdos_pago").select("cliente_nit, estado");
      const cumplidos = {}, incumplidos = {};
      for (const a of acu || []) {
        if (a.estado === "Cumplido") cumplidos[a.cliente_nit] = (cumplidos[a.cliente_nit] || 0) + 1;
        if (a.estado === "Incumplido") incumplidos[a.cliente_nit] = (incumplidos[a.cliente_nit] || 0) + 1;
      }

      // Última gestión por cliente, GUARDANDO su resultado.
      const { data: gest } = await supabase.from("gestiones").select("cliente_nit, fecha, resultado");
      const ultima = {}, ultimoResultado = {};
      for (const g of gest || []) {
        if (!ultima[g.cliente_nit] || new Date(g.fecha) > new Date(ultima[g.cliente_nit])) {
          ultima[g.cliente_nit] = g.fecha;
          ultimoResultado[g.cliente_nit] = g.resultado;
        }
      }

      const filas = Object.values(cli).map((c) => {
        const pred = calcularPuntaje({
          diasMora: c.dias,
          plazo: c.plazo,
          pctVencida: c.total > 0 ? c.vencido / c.total : 0,
          cumplidos: cumplidos[c.nit] || 0,
          incumplidos: incumplidos[c.nit] || 0,
          ultimoResultado: ultimoResultado[c.nit] || null,
        });
        const etapa = etapaCobranza(c.dias);
        return { ...c, ...pred, etapa };
      });

      filas.sort((a, b) => a.puntaje - b.puntaje);
      setLista(filas);
      setEstado("ok");
    })();
  }, []);

  // Resumen por etapa: cuántos clientes y puntaje de pago promedio.
  const resumenEtapas = useMemo(() => {
    const r = {};
    ETAPAS_ORDEN.forEach((e) => { r[e.id] = { etapa: e, count: 0, sumaPuntaje: 0, vencido: 0 }; });
    for (const f of lista) {
      r[f.etapa.id].count += 1;
      r[f.etapa.id].sumaPuntaje += f.puntaje;
      r[f.etapa.id].vencido += f.vencido;
    }
    // Puntaje promedio por etapa.
    ETAPAS_ORDEN.forEach((e) => {
      const x = r[e.id];
      x.puntajeProm = x.count > 0 ? Math.round(x.sumaPuntaje / x.count) : 0;
    });
    return r;
  }, [lista]);

  // Lista filtrada por etapa y por búsqueda (nombre o NIT).
  const hayBusqueda = busqueda.trim().length > 0;
  const mostradas = useMemo(() => {
    let r = etapaSel ? lista.filter((f) => f.etapa.id === etapaSel) : lista;
    if (hayBusqueda) {
      const b = busqueda.trim().toLowerCase();
      r = r.filter((f) => `${f.nombre || ""} ${f.nit || ""}`.toLowerCase().includes(b));
    }
    return r;
  }, [lista, etapaSel, busqueda, hayBusqueda]);

  let contenido;
  if (estado === "cargando") {
    contenido = <p className="muted">Analizando clientes…</p>;
  } else if (estado === "vacio") {
    contenido = (
      <div className="empty">
        <div className="empty-ico"><Target size={30} strokeWidth={2} /></div>
        <h2>Aún no hay cartera cargada</h2>
        <p>Sube tu archivo de Siesa para calcular los puntajes.</p>
        <Link href="/cargar" className="btn btn-primary">Subir archivo de Siesa</Link>
      </div>
    );
  } else {
    const c = { Bajo: 0, Medio: 0, Alto: 0, Crítico: 0 };
    mostradas.forEach((f) => c[f.nivel]++);
    contenido = (
      <>
        <div className="pred-explica">
          <b>¿Cómo se calcula?</b> Cada cliente parte de <b>+20 puntos</b> (88/100) y se suman o restan puntos:
          días de mora medidos contra su plazo de pago (hasta −30 cuando la mora llega a 4 veces el plazo),
          % del saldo vencido (hasta −20), cada acuerdo cumplido (+8) o incumplido (−12), y la última gestión
          (de +10 por pago total a −5 por número errado). La suma se lleva a una escala de 0 a 100: 0 pts = 50.
          Es un índice de riesgo, no una probabilidad calibrada. Riesgo: Bajo ≥70 · Medio 45–69 · Alto 25–44 · Crítico &lt;25.
          Abre un cliente para ver sus puntos factor por factor.
        </div>

        {/* === Resumen por etapa de cobranza === */}
        <div className="etapas-resumen">
          {ETAPAS_ORDEN.map((e) => {
            const r = resumenEtapas[e.id];
            const activo = etapaSel === e.id;
            return (
              <button
                key={e.id}
                className={`etapa-card ${activo ? "on" : ""}`}
                style={{ borderColor: e.color, background: activo ? e.bg : "var(--blanco)" }}
                onClick={() => setEtapaSel(activo ? null : e.id)}
                title={e.descripcion}
              >
                <span className="etapa-dot" style={{ background: e.color }} />
                <div className="etapa-info">
                  <strong>{e.label}</strong>
                  <span className="etapa-rango">{e.descripcion}</span>
                </div>
                <div className="etapa-cifras">
                  <b style={{ color: e.color }}>{r.count}</b>
                  <span className="muted">Puntaje prom. {r.puntajeProm}</span>
                </div>
              </button>
            );
          })}
        </div>

        <div className="filtros" style={{ marginTop: 14 }}>
          <input
            placeholder="Buscar cliente o NIT…"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
          />
          {etapaSel && (
            <button className="btn-ghost-light" onClick={() => setEtapaSel(null)}>
              Quitar filtro de etapa
            </button>
          )}
          {hayBusqueda && (
            <button className="btn-ghost-light" onClick={() => setBusqueda("")}>
              Limpiar búsqueda
            </button>
          )}
          <span className="muted" style={{ alignSelf: "center" }}>Mostrando {mostradas.length} clientes</span>
        </div>

        <div className="pred-resumen" style={{ marginTop: 12 }}>
          <span style={{ color: "var(--rojo)" }}><b>{c["Crítico"]}</b> crítico</span>
          <span style={{ color: "var(--amarillo)" }}><b>{c["Alto"]}</b> alto</span>
          <span style={{ color: "var(--azul)" }}><b>{c["Medio"]}</b> medio</span>
          <span style={{ color: "var(--verde)" }}><b>{c["Bajo"]}</b> bajo</span>
        </div>

        <div className="panel" style={{ padding: 0, overflow: "hidden" }}>
          <div className="tabla-wrap">
            <table className="data tabla-ancha">
              <colgroup>
                <col style={{ width: "22%" }} /><col style={{ width: "12%" }} />
                <col style={{ width: "12%" }} /><col style={{ width: "7%" }} />
                <col style={{ width: "15%" }} /><col style={{ width: "10%" }} />
                <col style={{ width: "22%" }} />
              </colgroup>
              <thead>
                <tr>
                  <th>Cliente</th>
                  <th>Etapa</th>
                  <th style={{ textAlign: "right" }}>Vencido</th>
                  <th style={{ textAlign: "right" }}>Mora</th>
                  <th>Puntaje de pago</th>
                  <th>Riesgo</th>
                  <th>Recomendación</th>
                </tr>
              </thead>
              <tbody>
                {mostradas.map((f) => (
                  <tr key={f.nit}>
                    <td><b>{f.nombre || f.nit}</b><br /><span className="muted">{f.nit}</span></td>
                    <td>
                      <span className="pill" style={{ background: f.etapa.bg, color: f.etapa.color }}>
                        {f.etapa.label}
                      </span>
                    </td>
                    <td style={{ textAlign: "right", color: "var(--rojo)", fontWeight: 700, whiteSpace: "nowrap" }}>{pesos(f.vencido)}</td>
                    <td style={{ textAlign: "right" }}>{f.dias}d{f.plazo ? <><br /><span className="muted">plazo {parseInt(f.plazo, 10)}</span></> : null}</td>
                    <td>
                      <div className="prob-row">
                        <span style={{ color: f.color, fontWeight: 800 }}>{f.puntaje}</span>
                        <div className="prob-bar"><i style={{ width: `${f.puntaje}%`, background: f.color }} /></div>
                      </div>
                    </td>
                    <td><span className="pill" style={{ background: f.color + "22", color: f.color }}>{f.nivel}</span></td>
                    <td className="muted">{f.recomendacion}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </>
    );
  }

  return (
    <AppShell active="prediccion" titulo="Puntaje de pago" subtitulo="Índice de riesgo de pago por cliente (0 a 100)">
      {contenido}
    </AppShell>
  );
}
