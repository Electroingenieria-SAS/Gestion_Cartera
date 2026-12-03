"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, AlertTriangle, FileSpreadsheet, UploadCloud } from "lucide-react";
import * as XLSX from "xlsx";
import AppShell from "../components/AppShell";
import { supabase } from "../../lib/supabase";
import { getPerfil, esSoloLectura } from "../../lib/auth";
import { millones, num, pct, pesos } from "../../lib/format";
import { calcularRecaudoUltimo } from "../../lib/recaudo";
import { esVencida } from "../../lib/categorias";
import { compararCargas, COLUMNAS_CAMBIOS } from "../../lib/cambiosCarga";
import { getDocsCarga } from "../../lib/metaMesDatos";
import { fechaBogota } from "../../lib/diasHabiles";

const COLUMNAS_REQUERIDAS = [
  "Cliente",
  "Nombre Cliente",
  "Saldo_final",
  "Categoria",
  "Dias_vencidos_f_vcto",
];

export default function Cargar() {
  const [archivo, setArchivo] = useState(null);
  const [estado, setEstado] = useState("idle");
  const [mensaje, setMensaje] = useState("");
  const [resumen, setResumen] = useState(null);
  const [cambios, setCambios] = useState(null); // "Qué cambió hoy" frente a la carga anterior
  const [soloLectura, setSoloLectura] = useState(false);

  // Estado del envío del reporte diario a directivos
  const [envioEstado, setEnvioEstado] = useState("idle"); // idle | enviando | listo | error
  const [envioMsg, setEnvioMsg] = useState("");

  // Historial: últimas cargas y quién las hizo.
  const [historial, setHistorial] = useState(null); // null = cargando
  const [arrastrando, setArrastrando] = useState(false);

  const cargarHistorial = useCallback(async () => {
    try {
      setHistorial(await getHistorialCargas());
    } catch {
      setHistorial({ cargas: [], error: true });
    }
  }, []);

  useEffect(() => {
    getPerfil().then((p) => setSoloLectura(esSoloLectura(p?.rol))).catch(() => {});
    cargarHistorial();
  }, [cargarHistorial]);

  function elegir(e) {
    tomarArchivo(e.target.files?.[0]);
    e.target.value = ""; // permite volver a elegir el mismo archivo
  }

  function soltar(e) {
    e.preventDefault();
    setArrastrando(false);
    if (soloLectura || estado === "procesando") return;
    const f = e.dataTransfer?.files?.[0];
    if (!f) return;
    if (!/\.xlsx?$/i.test(f.name)) {
      setArchivo(null);
      setEstado("error");
      setMensaje(`"${f.name}" no es un archivo de Excel (.xlsx).`);
      return;
    }
    tomarArchivo(f);
  }

  function tomarArchivo(f) {
    if (f) {
      setArchivo(f);
      setEstado("idle");
      setMensaje("");
      setResumen(null);
      setCambios(null);
      setEnvioEstado("idle");
      setEnvioMsg("");
    }
  }

  async function procesar() {
    if (!archivo || soloLectura) return;
    try {
      setEstado("procesando");
      setMensaje("Leyendo el archivo…");

      const buf = await archivo.arrayBuffer();
      const wb = XLSX.read(buf, { type: "array" });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const crudo = XLSX.utils.sheet_to_json(sheet, { range: 5, defval: null });

      const filas = crudo.map((r) => {
        const o = {};
        for (const k in r) o[String(k).trim()] = r[k];
        return o;
      });

      const presentes = filas.length ? Object.keys(filas[0]) : [];
      const faltan = COLUMNAS_REQUERIDAS.filter((c) => !presentes.includes(c));
      if (filas.length === 0 || faltan.length > 0) {
        setEstado("error");
        setMensaje(
          "Este archivo no tiene el formato de Siesa esperado. " +
            (faltan.length ? "Faltan columnas: " + faltan.join(", ") + ". " : "") +
            "Verifica que los encabezados estén en la fila 6."
        );
        return;
      }

      const docs = filas
        .filter((r) => r["Cliente"] != null && String(r["Cliente"]).trim() !== "")
        .map((r) => ({
          nit: String(r["Cliente"]).trim(),
          nombre_cliente: r["Nombre Cliente"] ?? null,
          ciudad: r["Descripcion Mun Cliente"] ?? null,
          vendedor: r["Razon_social_vend"] ?? null,
          nit_vendedor: r["Nit_tercero_vend"] != null ? String(r["Nit_tercero_vend"]) : null,
          tipo_docto: r["Tipo_docto_cruce"] ?? null,
          numero_docto: r["Numero_docto_cruce"] != null ? String(r["Numero_docto_cruce"]) : null,
          fecha_docto: r["Fecha_docto_cruce"] != null ? String(r["Fecha_docto_cruce"]) : null,
          fecha_vencimiento: r["Fecha_vencimiento"] != null ? String(r["Fecha_vencimiento"]) : null,
          condicion_pago: r["Condicion_pago"] != null ? String(r["Condicion_pago"]) : null,
          cupo: Number(r["Cupo Cliente"]) || 0,
          valor_original: Number(r["Valor_original"]) || 0,
          saldo: Number(r["Saldo_final"]) || 0,
          dias_vencidos: parseInt(r["Dias_vencidos_f_vcto"]) || 0,
          categoria: r["Categoria"] ?? null,
        }));

      if (docs.length === 0) {
        setEstado("error");
        setMensaje("No se encontraron filas con datos de clientes en el archivo.");
        return;
      }

      setMensaje("Calculando indicadores…");
      const total = docs.reduce((s, d) => s + d.saldo, 0);
      const vigente = docs.filter((d) => d.categoria === "Vigente").reduce((s, d) => s + d.saldo, 0);
      const vencida = docs.filter((d) => esVencida(d.categoria)).reduce((s, d) => s + d.saldo, 0);
      const nits = new Set(docs.map((d) => d.nit));
      const nitsMora = new Set(
        docs.filter((d) => esVencida(d.categoria) && d.saldo > 0).map((d) => d.nit)
      );
      const nitsRiesgo = new Set(docs.filter((d) => d.categoria === "Vencido 91 >").map((d) => d.nit));

      const indic = {
        total_documentos: docs.length,
        cartera_total: total,
        cartera_vigente: vigente,
        cartera_vencida: vencida,
        pct_vencida: total > 0 ? (vencida / total) * 100 : 0,
        clientes_totales: nits.size,
        clientes_mora: nitsMora.size,
        clientes_riesgo: nitsRiesgo.size,
      };

      // Carga anterior, para comparar ("Qué cambió hoy"). Se lee antes de guardar.
      const { data: previas } = await supabase
        .from("cargas").select("id, fecha_carga, cartera_total")
        .order("fecha_carga", { ascending: false }).limit(1);
      const previa = previas?.[0] || null;

      setMensaje("Guardando la carga…");
      const { data: { session } } = await supabase.auth.getSession();
      const { data: cargaIns, error: e1 } = await supabase
        .from("cargas")
        .insert({ nombre_archivo: archivo.name, usuario_id: session?.user?.id, ...indic })
        .select("id")
        .single();
      if (e1) throw e1;
      const cargaId = cargaIns.id;

      const conCarga = docs.map((d) => ({ ...d, carga_id: cargaId }));
      const LOTE = 500;
      for (let i = 0; i < conCarga.length; i += LOTE) {
        setMensaje(`Guardando documentos… ${Math.min(i + LOTE, conCarga.length)}/${conCarga.length}`);
        const { error: e2 } = await supabase.from("cartera_documentos").insert(conCarga.slice(i, i + LOTE));
        if (e2) throw e2;
      }

      setMensaje("Actualizando clientes…");
      const mapaCli = {};
      for (const d of docs) {
        mapaCli[d.nit] = {
          nit: d.nit,
          nombre: d.nombre_cliente,
          ciudad: d.ciudad,
          vendedor: d.vendedor,
          actualizado_en: new Date().toISOString(),
        };
      }
      const clientes = Object.values(mapaCli);
      for (let i = 0; i < clientes.length; i += LOTE) {
        const { error: e3 } = await supabase.from("clientes").upsert(clientes.slice(i, i + LOTE), { onConflict: "nit" });
        if (e3) throw e3;
      }

      // Medir el recaudo real contra la carga anterior.
      // Si falla (p.ej. todavía no se ha corrido el script 07), la carga
      // NO se pierde: solo se avisa que la medición quedó pendiente.
      setMensaje("Midiendo el recaudo del periodo…");
      let avisoRecaudo = "";
      try {
        const periodo = await calcularRecaudoUltimo();
        if (!periodo) avisoRecaudo = " (primera carga: el recaudo se medirá desde la próxima)";
      } catch {
        avisoRecaudo = " (no se pudo medir el recaudo: revisa que el script 07 esté ejecutado en Supabase)";
      }

      // Qué cambió frente a la carga anterior. Si falla, la carga ya quedó guardada.
      if (previa) {
        setMensaje("Comparando con la carga anterior…");
        try {
          const docsPrev = await getDocsCarga(previa.id, COLUMNAS_CAMBIOS);
          setCambios({
            desde: previa.fecha_carga,
            ...compararCargas({
              docsPrev,
              docsActual: docs,
              totalPrev: Number(previa.cartera_total) || 0,
              totalActual: total,
              otraCargaHoy: +fechaBogota(previa.fecha_carga) === +fechaBogota(new Date()),
            }),
          });
        } catch {
          setCambios(null);
        }
      }

      setResumen(indic);
      setEstado("listo");
      cargarHistorial();
      setMensaje("¡Carga completada correctamente!" + avisoRecaudo);
    } catch (err) {
      setEstado("error");
      setMensaje(
        "Ocurrió un error al guardar: " +
          (err?.message || "desconocido") +
          ". Revisa que ya ejecutaste el script SQL de la Fase 3 en Supabase."
      );
    }
  }

  async function enviarReporteDirectivos() {
    if (envioEstado === "enviando" || soloLectura) return;
    setEnvioEstado("enviando");
    setEnvioMsg("Enviando reporte a los directivos…");
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const r = await fetch("/api/enviar-reporte-diario", {
        headers: { Authorization: `Bearer ${session?.access_token}` },
      });
      const data = await r.json();
      if (data.ok) {
        const dest = (data.destinatarios || []).join(", ");
        setEnvioEstado("listo");
        setEnvioMsg(`Reporte enviado a: ${dest}${data.cc ? ` (con copia a ${data.cc})` : ""}.`);
      } else {
        setEnvioEstado("error");
        setEnvioMsg(data.error || "No se pudo enviar el reporte.");
      }
    } catch (err) {
      setEnvioEstado("error");
      setEnvioMsg("Error de conexión al enviar el reporte.");
    }
  }

  const bloqueado = soloLectura || estado === "procesando";

  return (
    <AppShell active="cargar" titulo="Cargar archivo de Siesa" subtitulo="Sube el Excel diario de cartera">
      {soloLectura && (
        <div className="lectura-aviso">Tu rol es de <b>consulta</b> (solo lectura). No puedes cargar cartera.</div>
      )}

      <div className="cargar-grid">
        <div className="upload-card">
          <div className="upload-step">
            <span className="step-n">1</span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <strong>Selecciona el archivo de Siesa</strong>
              <p className="muted">Formato Excel (.xlsx). Los encabezados deben estar en la fila 6.</p>
              <label
                className={`dropzone${arrastrando ? " activo" : ""}${archivo ? " con-archivo" : ""}${bloqueado ? " bloqueado" : ""}`}
                onDragOver={(e) => { e.preventDefault(); if (!bloqueado) setArrastrando(true); }}
                onDragLeave={() => setArrastrando(false)}
                onDrop={soltar}
              >
                <input type="file" accept=".xlsx,.xls" onChange={elegir} disabled={bloqueado} />
                {archivo ? (
                  <>
                    <FileSpreadsheet size={30} />
                    <span className="dz-titulo">{archivo.name}</span>
                    <span className="dz-sub">{(archivo.size / 1024).toFixed(0)} KB · haz clic o suelta otro archivo para cambiarlo</span>
                  </>
                ) : (
                  <>
                    <UploadCloud size={30} />
                    <span className="dz-titulo">Arrastra aquí el Excel de Siesa</span>
                    <span className="dz-sub">o haz clic para elegirlo</span>
                  </>
                )}
              </label>
            </div>
          </div>

          <div className="upload-step">
            <span className="step-n">2</span>
            <div style={{ flex: 1 }}>
              <strong>Procesar y guardar</strong>
              <p className="muted">El sistema lee el archivo, calcula los indicadores y guarda la carga del día.</p>
              <button className="btn btn-primary" onClick={procesar} disabled={!archivo || bloqueado}>
                {estado === "procesando" ? "Procesando…" : "Procesar archivo"}
              </button>
            </div>
          </div>

          {mensaje && <div className={`upload-msg ${estado}`}>{mensaje}</div>}
        </div>

        <div className="cargar-lateral">
          <EstadoHoy h={historial} />
          <UltimasCargas h={historial} />
        </div>
      </div>

      {estado === "listo" && resumen && (
        <div className="upload-resumen cargar-ancho">
          <h3>Resumen de la carga</h3>
          <ul>
            <li><span>Cartera total</span><b>{millones(resumen.cartera_total)}</b></li>
            <li><span>Cartera vencida</span><b>{millones(resumen.cartera_vencida)} ({pct(resumen.pct_vencida)})</b></li>
            <li><span>Clientes</span><b>{num(resumen.clientes_totales)}</b></li>
            <li><span>Documentos guardados</span><b>{num(resumen.total_documentos)}</b></li>
          </ul>

          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center", marginTop: 14 }}>
            <Link href="/plan" className="btn btn-primary">Ir al Plan diario</Link>
            <Link href="/meta" className="btn btn-outline">Ver Meta del mes</Link>
            <Link href="/dashboard" className="btn btn-outline">Ver el dashboard</Link>
            <button
              className="btn btn-primary"
              onClick={enviarReporteDirectivos}
              disabled={envioEstado === "enviando" || soloLectura}
              style={{ background: "#15a36b" }}
            >
              {envioEstado === "enviando" ? "Enviando…" : "Enviar reporte a directivos"}
            </button>
            {envioMsg && (
              <span
                style={{
                  fontSize: 13,
                  fontWeight: 600,
                  color: envioEstado === "listo" ? "#15a36b" : envioEstado === "error" ? "#d23b3b" : "#5b6b86",
                }}
              >
                {envioMsg}
              </span>
            )}
          </div>
          <p className="muted" style={{ marginTop: 10, fontSize: 12 }}>
            El reporte se envía al Gerente de Suministros y al Director Financiero, con copia a la auxiliar de cartera.
          </p>
        </div>
      )}

      {estado === "listo" && cambios && <div className="cargar-ancho"><QueCambio c={cambios} /></div>}
    </AppShell>
  );
}

// ---------------------------------------------------------
// Historial de cargas: últimas 5 y nombre de quien cargó.
// El nombre sale de la Trazabilidad (solo la puede leer el supervisor);
// para los demás roles se muestra "Tú" si la cargó el usuario actual.
// ---------------------------------------------------------
async function getHistorialCargas() {
  const { data: { session } } = await supabase.auth.getSession();
  const yo = session?.user?.id || null;

  const { data: cargas, error } = await supabase
    .from("cargas")
    .select("id, fecha_carga, nombre_archivo, usuario_id, total_documentos, cartera_total, pct_vencida")
    .order("fecha_carga", { ascending: false })
    .limit(5);
  if (error) throw error;

  const nombres = new Map();
  try {
    const { data: aud } = await supabase
      .from("auditoria").select("usuario_id, usuario_nombre")
      .eq("accion", "Cargó cartera").order("fecha", { ascending: false }).limit(50);
    for (const a of aud || []) if (a.usuario_id && !nombres.has(a.usuario_id)) nombres.set(a.usuario_id, a.usuario_nombre);
  } catch { /* sin permiso: se usa "Tú" / sin nombre */ }

  return {
    cargas: (cargas || []).map((c) => ({
      ...c,
      quien: c.usuario_id === yo ? "Tú" : nombres.get(c.usuario_id) || null,
    })),
  };
}

const hora = (f) => new Date(f).toLocaleTimeString("es-CO", { timeZone: "America/Bogota", hour: "numeric", minute: "2-digit" });
const dia = (f) => new Date(f).toLocaleDateString("es-CO", { timeZone: "America/Bogota", weekday: "short", day: "numeric", month: "short" });

function EstadoHoy({ h }) {
  if (!h) return <div className="cargar-panel muted">Revisando la carga de hoy…</div>;
  const ultima = h.cargas[0];
  const hoy = ultima && +fechaBogota(ultima.fecha_carga) === +fechaBogota(new Date());
  const deHoy = hoy ? h.cargas.filter((c) => +fechaBogota(c.fecha_carga) === +fechaBogota(new Date())).length : 0;

  if (hoy) {
    return (
      <div className="cargar-panel estado-ok">
        <CheckCircle2 size={22} />
        <div>
          <b>La cartera de hoy ya está cargada</b>
          <p>
            A las {hora(ultima.fecha_carga)}{ultima.quien ? ` · ${ultima.quien === "Tú" ? "la cargaste tú" : `por ${ultima.quien}`}` : ""}.
            {deHoy > 1 && ` Hoy hay ${deHoy} cargas; el sistema usa la última.`}
          </p>
        </div>
      </div>
    );
  }
  return (
    <div className="cargar-panel estado-pendiente">
      <AlertTriangle size={22} />
      <div>
        <b>Aún no se ha cargado el Excel de hoy</b>
        <p>
          {ultima
            ? `La última carga fue el ${dia(ultima.fecha_carga)} (${hora(ultima.fecha_carga)}). Plan diario y Meta del mes muestran esos datos.`
            : "Todavía no hay ninguna carga en el sistema."}
        </p>
      </div>
    </div>
  );
}

function UltimasCargas({ h }) {
  return (
    <div className="cargar-panel cargar-historial">
      <h3>Últimas cargas</h3>
      {!h ? (
        <p className="muted">Cargando…</p>
      ) : h.error ? (
        <p className="muted">No se pudo leer el historial.</p>
      ) : h.cargas.length === 0 ? (
        <p className="muted">Aún no hay cargas.</p>
      ) : (
        <table>
          <thead>
            <tr><th>Fecha</th><th className="num">Documentos</th><th className="num">Saldo total</th></tr>
          </thead>
          <tbody>
            {h.cargas.map((c) => (
              <tr key={c.id} title={c.nombre_archivo || ""}>
                <td>
                  <div className="hc-fecha">{dia(c.fecha_carga)} · {hora(c.fecha_carga)}</div>
                  {c.quien && <div className="muted hc-quien">{c.quien}</div>}
                </td>
                <td className="num">{num(c.total_documentos)}</td>
                <td className="num"><b>{millones(c.cartera_total)}</b></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

// ---------------------------------------------------------
// "Qué cambió hoy" frente a la carga anterior.
// ---------------------------------------------------------
function Bloque({ titulo, color, b, vacio, nota }) {
  return (
    <div style={{ border: "1px solid var(--borde)", borderTop: `4px solid ${color}`, borderRadius: 12, padding: "12px 14px" }}>
      <div style={{ fontSize: 11, fontWeight: 700, color, textTransform: "uppercase", letterSpacing: ".5px" }}>{titulo}</div>
      {b.facturas === 0 ? (
        <p className="muted" style={{ margin: "8px 0 0", fontSize: 13 }}>{vacio}</p>
      ) : (
        <>
          <div style={{ fontSize: 20, fontWeight: 800, margin: "6px 0 2px" }}>{pesos(b.valor)}</div>
          <div className="muted" style={{ fontSize: 12 }}>
            {num(b.facturas)} factura{b.facturas === 1 ? "" : "s"} · {num(b.numClientes)} cliente{b.numClientes === 1 ? "" : "s"}{nota ? ` · ${nota}` : ""}
          </div>
          <ul style={{ margin: "8px 0 0", padding: 0, listStyle: "none", fontSize: 12.5 }}>
            {b.top.map((c) => (
              <li key={c.nit} style={{ display: "flex", justifyContent: "space-between", gap: 8, padding: "2px 0" }}>
                <Link href={`/cliente/${encodeURIComponent(c.nit)}`} style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.nombre}</Link>
                <b style={{ whiteSpace: "nowrap" }}>{millones(c.valor)}</b>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function QueCambio({ c }) {
  const desde = new Date(c.desde).toLocaleString("es-CO", { dateStyle: "medium", timeStyle: "short" });
  return (
    <div className="upload-resumen" style={{ marginTop: 16 }}>
      <h3>Qué cambió desde la carga anterior</h3>
      <p className="muted" style={{ marginTop: -4, fontSize: 12.5 }}>Comparado con la carga del {desde}.</p>

      {c.avisos.map((a, i) => (
        <div key={i} className="upload-msg error" style={{ margin: "8px 0" }}>{a}</div>
      ))}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: 12, marginTop: 10 }}>
        <Bloque titulo="Pagos y abonos" color="#15a36b" b={c.pagos} nota="incluye notas crédito" vacio="Ningún saldo bajó." />
        <Bloque titulo="Vencieron" color="#c0392b" b={c.vencieron} vacio="Ninguna factura pasó a vencida." />
        <Bloque titulo="Facturas nuevas" color="#00378a" b={c.nuevas} vacio="No hay facturas nuevas." />
      </div>

      <div style={{ marginTop: 12, fontSize: 13 }}>
        {c.a90.length === 0 ? (
          <span className="muted">Ningún cliente pasó a más de 90 días de mora.</span>
        ) : (
          <>
            <b style={{ color: "#c0392b" }}>{c.a90.length} cliente{c.a90.length === 1 ? "" : "s"} pasaron a más de 90 días de mora:</b>{" "}
            {c.a90.slice(0, 8).map((x, i) => (
              <span key={x.nit}>
                {i > 0 && ", "}
                <Link href={`/cliente/${encodeURIComponent(x.nit)}`}>{x.nombre}</Link> ({x.dias} días)
              </span>
            ))}
            {c.a90.length > 8 && <span className="muted"> y {c.a90.length - 8} más</span>}
          </>
        )}
      </div>
    </div>
  );
}
