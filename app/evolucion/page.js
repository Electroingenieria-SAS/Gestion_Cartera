"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import AppShell from "../components/AppShell";
import { supabase } from "../../lib/supabase";
import { getPerfil } from "../../lib/auth";
import { millones, num, pct } from "../../lib/format";
import { inicioSemana, etiquetaSemana } from "../../lib/recaudo";
import { exportarExcelEstilizado, hoyISO } from "../../lib/exportar";
import { ArrowDown, ArrowUp, ArrowRight, CalendarDays } from "lucide-react";
import css from "./evolucion.module.css";
import {
  LineChart, Line, BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer,
  CartesianGrid, Legend,
} from "recharts";

// =========================================================
//  /evolucion — Cómo ha cambiado la cartera desde la primera carga.
//  Solo supervisor. Todo sale de datos que la app ya guarda:
//    cargas               -> % vencido, cartera vencida, clientes en mora
//    recaudo_por_rango    -> mora +90 de cada carga (saldo inicial del periodo)
//                            y recaudo de +90
//    recaudo_periodos     -> recaudo total medido
//    gestiones, acuerdos_pago, clientes, juridico_historial
// =========================================================

const MAS_90 = "Vencido 91 >";
const ZONA = "-05:00"; // Colombia, para filtrar por día calendario

const S = {
  panel: { background: "var(--blanco)", border: "1px solid var(--borde)", borderRadius: "var(--r-lg)", padding: "var(--sp-5)", boxShadow: "var(--sh-1)" },
  h3: { fontSize: 15, fontWeight: 700, color: "var(--texto)", marginBottom: "var(--sp-4)" },
  h2: { fontSize: 13, fontWeight: 700, color: "var(--texto-suave)", textTransform: "uppercase", letterSpacing: ".5px", margin: "var(--sp-5) 0 var(--sp-3)" },
  grid: (min) => ({ display: "grid", gridTemplateColumns: `repeat(auto-fit, minmax(${min}px, 1fr))`, gap: "var(--sp-3)" }),
  card: { background: "var(--blanco)", border: "1px solid var(--borde)", borderRadius: "var(--r-md)", padding: "var(--sp-4)" },
  label: { fontSize: 12, fontWeight: 600, color: "var(--texto-suave)" },
  bigNum: (color = "var(--texto)") => ({ fontSize: 26, fontWeight: 800, color, marginTop: "var(--sp-1)" }),
  sub: { fontSize: 12, color: "var(--texto-suave)", marginTop: "var(--sp-1)" },
};

const fechaCorta = (d) => new Date(d).toLocaleDateString("es-CO", { day: "numeric", month: "short", timeZone: "America/Bogota" });
const fechaLarga = (d) => new Date(d).toLocaleDateString("es-CO", { day: "numeric", month: "long", year: "numeric", timeZone: "America/Bogota" });
const diaISO = (d) => new Date(d).toLocaleDateString("en-CA", { timeZone: "America/Bogota" }); // YYYY-MM-DD
const fechaCampo = (iso) => iso
  ? new Date(iso + "T12:00:00").toLocaleDateString("es-CO", { day: "numeric", month: "short", year: "numeric" }).replace(".", "")
  : "—";

// Rangos rápidos. Cada uno devuelve [desde, hasta] en YYYY-MM-DD.
function restarDias(iso, n) {
  const d = new Date(iso + "T12:00:00");
  d.setDate(d.getDate() - n);
  return d.toLocaleDateString("en-CA");
}
const RANGOS = [
  { id: "inicio", label: "Desde el inicio", calc: (hoy, primera) => [primera, hoy] },
  { id: "mes", label: "Este mes", calc: (hoy) => [hoy.slice(0, 8) + "01", hoy] },
  { id: "30", label: "Últimos 30 días", calc: (hoy) => [restarDias(hoy, 29), hoy] },
  { id: "90", label: "Últimos 90 días", calc: (hoy) => [restarDias(hoy, 89), hoy] },
];

// Campo de fecha con texto legible; el input nativo (invisible) abre el calendario.
function CampoFecha({ etiqueta, valor, min, max, onChange }) {
  return (
    <label className={css.fecha}>
      <span className={css.fechaEtiqueta}>{etiqueta}</span>
      <span className={css.fechaValor}>{fechaCampo(valor)}</span>
      <input
        type="date" value={valor} min={min} max={max} aria-label={etiqueta}
        onChange={(e) => e.target.value && onChange(e.target.value)}
        onClick={(e) => { try { e.currentTarget.showPicker?.(); } catch {} }}
      />
    </label>
  );
}

// Supabase devuelve como máximo 1000 filas por consulta: se pagina.
async function todas(consulta) {
  const filas = [];
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await consulta().range(desde, desde + 999);
    if (error) throw error;
    filas.push(...(data || []));
    if (!data || data.length < 1000) return filas;
  }
}

async function contar(consulta) {
  const { count, error } = await consulta;
  if (error) throw error;
  return count || 0;
}

// Tarjeta "inicio vs hoy". En todos estos indicadores bajar es bueno.
function Comparacion({ titulo, inicio, fin, formato, fechaIni, fechaFin }) {
  const cambio = inicio ? ((fin - inicio) / inicio) * 100 : null;
  const baja = fin < inicio;
  const color = fin === inicio ? "var(--texto-suave)" : baja ? "#15a36b" : "#d23b3b";
  return (
    <div style={S.card}>
      <div style={S.label}>{titulo}</div>
      <div style={S.bigNum()}>{formato(fin)}</div>
      <div style={S.sub}>
        {fechaCorta(fechaIni)}: <b>{formato(inicio)}</b> → {fechaCorta(fechaFin)}
      </div>
      {cambio != null && (
        <div style={{ ...S.sub, color, fontWeight: 700 }}>
          {baja ? <ArrowDown size={12} style={{ verticalAlign: "-1px" }} /> : <ArrowUp size={12} style={{ verticalAlign: "-1px" }} />}
          {" "}{Math.abs(cambio).toFixed(1).replace(".", ",")}% desde el inicio
        </div>
      )}
    </div>
  );
}

function Dato({ titulo, valor, sub, color }) {
  return (
    <div style={S.card}>
      <div style={S.label}>{titulo}</div>
      <div style={S.bigNum(color)}>{valor}</div>
      {sub && <div style={S.sub}>{sub}</div>}
    </div>
  );
}

export default function Evolucion() {
  const [estado, setEstado] = useState("cargando");
  const [mounted, setMounted] = useState(false);
  const [base, setBase] = useState(null);       // cargas + periodos (todo el histórico)
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const [actividad, setActividad] = useState(null);
  const [exportando, setExportando] = useState(false);

  useEffect(() => { setMounted(true); }, []);

  // 1. Histórico completo de cargas y periodos de recaudo (pocas filas).
  useEffect(() => {
    async function cargar() {
      const perfil = await getPerfil();
      if (perfil?.rol !== "supervisor") { setEstado("sin-permiso"); return; }

      const [cargas, periodos] = await Promise.all([
        todas(() => supabase.from("cargas")
          .select("id, fecha_carga, cartera_total, cartera_vencida, pct_vencida, clientes_mora")
          .order("fecha_carga", { ascending: true })),
        todas(() => supabase.from("recaudo_periodos")
          .select("id, carga_anterior_id, fecha_hasta, recaudo_total, recaudo_por_rango(categoria, saldo_inicial, recaudo)")
          .order("fecha_hasta", { ascending: true })),
      ]);
      if (!cargas.length) { setEstado("vacio"); return; }

      // Mora +90 de cada carga = saldo inicial "Vencido 91 >" del periodo que arranca en ella.
      const mas90 = {};
      for (const p of periodos) {
        const r = (p.recaudo_por_rango || []).find((x) => x.categoria === MAS_90);
        if (p.carga_anterior_id) mas90[p.carga_anterior_id] = Number(r?.saldo_inicial) || 0;
      }
      // La última carga (y cualquiera sin periodo medido) se suma directo de sus documentos.
      for (const c of cargas.filter((c) => mas90[c.id] == null)) {
        const docs = await todas(() => supabase.from("cartera_documentos")
          .select("saldo").eq("carga_id", c.id).eq("categoria", MAS_90));
        mas90[c.id] = docs.reduce((s, d) => s + (Number(d.saldo) || 0), 0);
      }

      const serie = cargas.map((c) => ({ ...c, vencida_90: mas90[c.id] || 0, dia: diaISO(c.fecha_carga) }));
      setBase({ cargas: serie, periodos });
      setDesde(serie[0].dia);
      setHasta(diaISO(new Date()));
      setEstado("ok");
    }
    cargar().catch(() => setEstado("error"));
  }, []);

  // 2. Actividad del equipo dentro del rango elegido.
  useEffect(() => {
    if (estado !== "ok" || !desde || !hasta || desde > hasta) return;
    let activo = true;
    const ini = `${desde}T00:00:00${ZONA}`;
    const fin = `${hasta}T23:59:59.999${ZONA}`;

    async function cargarActividad() {
      const [gestiones, masivas, acuerdos, enJuridico, enviosJuridico] = await Promise.all([
        contar(supabase.from("gestiones").select("id", { count: "exact", head: true }).gte("fecha", ini).lte("fecha", fin)),
        contar(supabase.from("gestiones").select("id", { count: "exact", head: true }).eq("es_masiva", true).gte("fecha", ini).lte("fecha", fin)),
        todas(() => supabase.from("acuerdos_pago").select("estado, valor_comprometido").gte("creado_en", ini).lte("creado_en", fin)),
        contar(supabase.from("clientes").select("nit", { count: "exact", head: true }).eq("cobro_juridico", true)),
        contar(supabase.from("juridico_historial").select("id", { count: "exact", head: true }).eq("accion", "Enviado").gte("creado_en", ini).lte("creado_en", fin)),
      ]);
      const por = (e) => acuerdos.filter((a) => a.estado === e);
      const suma = (l) => l.reduce((s, a) => s + (Number(a.valor_comprometido) || 0), 0);
      const cumplidos = por("Cumplido").length;
      const incumplidos = por("Incumplido").length;
      if (activo) {
        setActividad({
          gestiones, masivas, enJuridico, enviosJuridico,
          acuerdos: acuerdos.length,
          valorAcuerdos: suma(acuerdos),
          cumplidos, incumplidos,
          reprogramados: por("Reprogramado").length,
          parciales: por("Parcial").length,
          pendientes: por("Pendiente").length,
          valorCumplido: suma(por("Cumplido")),
          valorIncumplido: suma(por("Incumplido")),
          // Reprogramados no cuentan: su resultado queda en el acuerdo nuevo.
          // Parciales tampoco: no son cumplidos (no inflan la tasa); se muestran aparte.
          tasa: cumplidos + incumplidos ? (cumplidos / (cumplidos + incumplidos)) * 100 : null,
        });
      }
    }
    setActividad(null);
    cargarActividad().catch(() => activo && setEstado("error"));
    return () => { activo = false; };
  }, [estado, desde, hasta]);

  // 3. Cifras derivadas del rango (cargas y recaudo).
  const vista = useMemo(() => {
    if (!base || !desde || !hasta) return null;
    const cargas = base.cargas.filter((c) => c.dia >= desde && c.dia <= hasta);
    const periodos = base.periodos.filter((p) => {
      const d = diaISO(p.fecha_hasta);
      return d >= desde && d <= hasta;
    });
    let recaudo = 0, recaudo90 = 0;
    const semanas = {};
    for (const p of periodos) {
      const r90 = Number((p.recaudo_por_rango || []).find((x) => x.categoria === MAS_90)?.recaudo) || 0;
      recaudo += Number(p.recaudo_total) || 0;
      recaudo90 += r90;
      const ini = inicioSemana(p.fecha_hasta);
      const k = ini.toISOString().slice(0, 10);
      if (!semanas[k]) semanas[k] = { k, semana: etiquetaSemana(ini), Total: 0, "Mora +90": 0 };
      semanas[k].Total += Number(p.recaudo_total) || 0;
      semanas[k]["Mora +90"] += r90;
    }
    const recaudoSemanal = Object.values(semanas)
      .sort((a, b) => a.k.localeCompare(b.k))
      .map((s) => ({ ...s, Total: Math.round(s.Total / 1e6), "Mora +90": Math.round(s["Mora +90"] / 1e6) }));
    const grafica = cargas.map((c) => ({
      fecha: fechaCorta(c.fecha_carga),
      pct: Number(Number(c.pct_vencida).toFixed(1)),
      Vencida: Math.round(c.cartera_vencida / 1e6),
      "Mora +90": Math.round(c.vencida_90 / 1e6),
    }));
    return { cargas, primera: cargas[0], ultima: cargas[cargas.length - 1], recaudo, recaudo90, recaudoSemanal, grafica };
  }, [base, desde, hasta]);

  async function exportar() {
    if (!vista?.primera || !actividad) return;
    setExportando(true);
    try {
      const { primera: a, ultima: b } = vista;
      const filas = [
        { concepto: "% de cartera vencida", inicio: pct(a.pct_vencida), fin: pct(b.pct_vencida) },
        { concepto: "Cartera vencida", inicio: millones(a.cartera_vencida), fin: millones(b.cartera_vencida) },
        { concepto: "Clientes en mora", inicio: num(a.clientes_mora), fin: num(b.clientes_mora) },
        { concepto: "Cartera con mora +90 días", inicio: millones(a.vencida_90), fin: millones(b.vencida_90) },
        { concepto: "Gestiones registradas", fin: `${num(actividad.gestiones)} (${num(actividad.masivas)} masivas)` },
        { concepto: "Acuerdos de pago firmados", fin: `${num(actividad.acuerdos)} por ${millones(actividad.valorAcuerdos)}` },
        { concepto: "Acuerdos cumplidos / incumplidos / parciales", fin: `${num(actividad.cumplidos)} / ${num(actividad.incumplidos)} / ${num(actividad.parciales)}` },
        { concepto: "% de cumplimiento de acuerdos", fin: actividad.tasa == null ? "—" : pct(actividad.tasa) },
        { concepto: "Recaudo medido total", fin: millones(vista.recaudo) },
        { concepto: "Recaudo de cartera con mora +90", fin: millones(vista.recaudo90) },
        { concepto: "Clientes en cobro jurídico (hoy)", fin: num(actividad.enJuridico) },
      ];
      await exportarExcelEstilizado(`EvolucionCartera_${hoyISO()}`, filas, [
        { header: "Indicador", key: "concepto", width: 38, bold: true },
        { header: `Inicio (${fechaLarga(a.fecha_carga)})`, key: "inicio", width: 26 },
        { header: `Fin (${fechaLarga(b.fecha_carga)})`, key: "fin", width: 32 },
      ], {
        nombreHoja: "Evolución",
        titulo: "Evolución de la cartera — Electroingeniería S.A.S.",
        subtitulo: `Del ${fechaLarga(a.fecha_carga)} al ${fechaLarga(b.fecha_carga)}`,
      });
    } finally {
      setExportando(false);
    }
  }

  const shell = (hijos, sub = "Cómo ha cambiado la cartera desde que se usa la app") => (
    <AppShell active="evolucion" titulo="Evolución de la cartera" subtitulo={sub}>{hijos}</AppShell>
  );

  if (estado === "cargando") return shell(<p className="muted">Calculando la evolución…</p>);
  if (estado === "sin-permiso") {
    return shell(<div className="empty"><h2>Página solo para supervisor</h2><p>Pídele acceso al supervisor de cartera.</p></div>);
  }
  if (estado === "vacio") {
    return shell(
      <div className="empty">
        <h2>Aún no hay cartera cargada</h2>
        <p>Sube tu archivo de Siesa para empezar a medir la evolución.</p>
        <Link href="/cargar" className="btn btn-primary">Subir archivo de Siesa</Link>
      </div>
    );
  }
  if (estado === "error") return shell(<div className="upload-msg error">No se pudieron cargar los indicadores. Recarga la página.</div>);

  const rangoValido = desde && hasta && desde <= hasta;
  const { primera, ultima } = vista || {};
  const hoy = diaISO(new Date());
  const primeraDia = base.cargas[0].dia;

  return shell(
    <>
      <div className={css.barra}>
        <div className={css.rapidos} role="group" aria-label="Rangos rápidos">
          {RANGOS.map((r) => {
            const [d, h] = r.calc(hoy, primeraDia);
            const on = desde === d && hasta === h;
            return (
              <button key={r.id} type="button" aria-pressed={on}
                className={`${css.chip} ${on ? css.chipOn : ""}`}
                onClick={() => { setDesde(d); setHasta(h); }}>
                {r.label}
              </button>
            );
          })}
        </div>
        <div className={css.rango}>
          <CalendarDays size={17} className={css.icono} />
          <CampoFecha etiqueta="Desde" valor={desde} min={primeraDia} max={hasta} onChange={setDesde} />
          <ArrowRight size={14} className={css.flecha} />
          <CampoFecha etiqueta="Hasta" valor={hasta} min={desde} max={hoy} onChange={setHasta} />
        </div>
        <span className={css.espacio} />
        <button className="btn btn-primary" onClick={exportar} disabled={!primera || !actividad || exportando}>
          {exportando ? "Exportando…" : "Exportar a Excel"}
        </button>
      </div>

      {!rangoValido || !primera ? (
        <p className="muted">No hay cargas de cartera en ese rango de fechas.</p>
      ) : (
        <>
          <p className="muted">
            Comparación entre la carga del <b>{fechaLarga(primera.fecha_carga)}</b> y la del <b>{fechaLarga(ultima.fecha_carga)}</b> ({num(vista.cargas.length)} cargas).
          </p>

          <h2 style={S.h2}>Cartera: inicio vs. fin del periodo</h2>
          <div style={S.grid(210)}>
            <Comparacion titulo="% de cartera vencida" inicio={primera.pct_vencida} fin={ultima.pct_vencida} formato={pct} fechaIni={primera.fecha_carga} fechaFin={ultima.fecha_carga} />
            <Comparacion titulo="Cartera vencida" inicio={primera.cartera_vencida} fin={ultima.cartera_vencida} formato={millones} fechaIni={primera.fecha_carga} fechaFin={ultima.fecha_carga} />
            <Comparacion titulo="Clientes en mora" inicio={primera.clientes_mora} fin={ultima.clientes_mora} formato={num} fechaIni={primera.fecha_carga} fechaFin={ultima.fecha_carga} />
            <Comparacion titulo="Cartera con mora +90 días" inicio={primera.vencida_90} fin={ultima.vencida_90} formato={millones} fechaIni={primera.fecha_carga} fechaFin={ultima.fecha_carga} />
          </div>

          <h2 style={S.h2}>Gestión del equipo en el periodo</h2>
          {!actividad ? <p className="muted">Calculando…</p> : (
            <div style={S.grid(190)}>
              <Dato titulo="Gestiones registradas" valor={num(actividad.gestiones)} sub={`${num(actividad.masivas)} masivas · ${num(actividad.gestiones - actividad.masivas)} individuales`} />
              <Dato titulo="Acuerdos de pago" valor={num(actividad.acuerdos)} sub={`por ${millones(actividad.valorAcuerdos)}`} />
              <Dato
                titulo="Cumplimiento de acuerdos"
                valor={actividad.tasa == null ? "—" : pct(actividad.tasa)}
                color="#15a36b"
                sub={`${num(actividad.cumplidos)} cumplidos (${millones(actividad.valorCumplido)}) · ${num(actividad.incumplidos)} incumplidos (${millones(actividad.valorIncumplido)}) · ${num(actividad.parciales)} parciales (fuera del %)`}
              />
              <Dato titulo="Recaudo medido" valor={millones(vista.recaudo)} sub={`${millones(vista.recaudo90)} de cartera con mora +90`} />
              <Dato titulo="Cobro jurídico" valor={num(actividad.enJuridico)} sub={`clientes hoy · ${num(actividad.enviosJuridico)} envíos en el periodo`} />
            </div>
          )}
          {actividad && (actividad.reprogramados > 0 || actividad.pendientes > 0) && (
            <p className="muted" style={{ marginTop: 8, fontSize: 12 }}>
              El cumplimiento cuenta solo acuerdos cerrados como cumplidos o incumplidos. Aparte hay {num(actividad.reprogramados)} reprogramados y {num(actividad.pendientes)} pendientes.
            </p>
          )}

          {mounted && (
            <>
              <div style={{ ...S.grid(420), marginTop: "var(--sp-5)" }}>
                <div style={S.panel}>
                  <h3 style={S.h3}>% de cartera vencida por carga</h3>
                  <ResponsiveContainer width="100%" height={280}>
                    <LineChart data={vista.grafica} margin={{ left: 0, right: 16 }}>
                      <CartesianGrid stroke="#eef2f8" />
                      <XAxis dataKey="fecha" tick={{ fontSize: 11 }} minTickGap={16} />
                      <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => v + "%"} domain={["auto", "auto"]} />
                      <Tooltip formatter={(v) => pct(v)} />
                      <Line type="monotone" dataKey="pct" name="% vencido" stroke="#d23b3b" strokeWidth={2.5} dot={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
                <div style={S.panel}>
                  <h3 style={S.h3}>Cartera vencida y mora +90 (millones)</h3>
                  <ResponsiveContainer width="100%" height={280}>
                    <LineChart data={vista.grafica} margin={{ left: 10, right: 16 }}>
                      <CartesianGrid stroke="#eef2f8" />
                      <XAxis dataKey="fecha" tick={{ fontSize: 11 }} minTickGap={16} />
                      <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => "$" + num(v)} />
                      <Tooltip formatter={(v) => "$" + num(v) + " M"} />
                      <Legend />
                      <Line type="monotone" dataKey="Vencida" stroke="#00378a" strokeWidth={2.5} dot={false} />
                      <Line type="monotone" dataKey="Mora +90" stroke="#d23b3b" strokeWidth={2.5} dot={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
              <div style={{ ...S.panel, marginTop: "var(--sp-4)" }}>
                <h3 style={S.h3}>Recaudo medido por semana (millones)</h3>
                {vista.recaudoSemanal.length === 0 ? <p className="muted">No hay recaudo medido en este rango.</p> : (
                  <ResponsiveContainer width="100%" height={280}>
                    <BarChart data={vista.recaudoSemanal} margin={{ left: 10, right: 16 }}>
                      <CartesianGrid vertical={false} stroke="#eef2f8" />
                      <XAxis dataKey="semana" tick={{ fontSize: 11 }} minTickGap={8} />
                      <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => "$" + num(v)} />
                      <Tooltip formatter={(v) => "$" + num(v) + " M"} />
                      <Legend />
                      <Bar dataKey="Total" fill="#00378a" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="Mora +90" fill="#d23b3b" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </>
          )}

          <p className="muted" style={{ marginTop: 18, fontSize: 12 }}>
            Mora +90 = categoría &quot;Vencido 91 &gt;&quot; del Excel de Siesa. El recaudo se mide comparando cada carga con la anterior, documento por documento.
          </p>
        </>
      )}
    </>
  );
}
