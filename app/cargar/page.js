"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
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

  useEffect(() => {
    getPerfil().then((p) => setSoloLectura(esSoloLectura(p?.rol))).catch(() => {});
  }, []);

  function elegir(e) {
    const f = e.target.files?.[0];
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
      setMensaje("¡Carga completada correctamente!" + avisoRecaudo);

      // El reporte a directivos sale solo con la primera carga del día.
      enviarReporteDirectivos(true);
    } catch (err) {
      setEstado("error");
      setMensaje(
        "Ocurrió un error al guardar: " +
          (err?.message || "desconocido") +
          ". Revisa que ya ejecutaste el script SQL de la Fase 3 en Supabase."
      );
    }
  }

  async function enviarReporteDirectivos(auto = false) {
    if (envioEstado === "enviando" || soloLectura) return;
    setEnvioEstado("enviando");
    setEnvioMsg("Enviando reporte a los directivos…");
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const r = await fetch(`/api/enviar-reporte-diario${auto ? "?auto=1" : ""}`, {
        headers: { Authorization: `Bearer ${session?.access_token}` },
      });
      const data = await r.json();
      if (data.ok && data.omitido) {
        setEnvioEstado("idle");
        setEnvioMsg(data.omitido);
      } else if (data.ok) {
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

  return (
    <AppShell active="cargar" titulo="Cargar archivo de Siesa" subtitulo="Sube el Excel diario de cartera">
      {soloLectura && (
        <div className="lectura-aviso">Tu rol es de <b>consulta</b> (solo lectura). No puedes cargar cartera.</div>
      )}
      <div className="upload-card">
        <div className="upload-step">
          <span className="step-n">1</span>
          <div style={{ flex: 1 }}>
            <strong>Selecciona el archivo de Siesa</strong>
            <p className="muted">Formato Excel (.xlsx). Los encabezados deben estar en la fila 6.</p>
            <label className="file-input">
              <input type="file" accept=".xlsx,.xls" onChange={elegir} />
              <span>{archivo ? archivo.name : "Elegir archivo…"}</span>
            </label>
          </div>
        </div>

        <div className="upload-step">
          <span className="step-n">2</span>
          <div style={{ flex: 1 }}>
            <strong>Procesar y guardar</strong>
            <p className="muted">El sistema lee el archivo, calcula los indicadores y guarda la carga del día.</p>
            <button className="btn btn-primary" onClick={procesar} disabled={!archivo || estado === "procesando" || soloLectura}>
              {estado === "procesando" ? "Procesando…" : "Procesar archivo"}
            </button>
          </div>
        </div>

        {mensaje && <div className={`upload-msg ${estado}`}>{mensaje}</div>}

        {estado === "listo" && resumen && (
          <div className="upload-resumen">
            <h3>Resumen de la carga</h3>
            <ul>
              <li><span>Cartera total</span><b>{millones(resumen.cartera_total)}</b></li>
              <li><span>Cartera vencida</span><b>{millones(resumen.cartera_vencida)} ({pct(resumen.pct_vencida)})</b></li>
              <li><span>Clientes</span><b>{num(resumen.clientes_totales)}</b></li>
              <li><span>Documentos guardados</span><b>{num(resumen.total_documentos)}</b></li>
            </ul>

            <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center", marginTop: 14 }}>
              <Link href="/dashboard" className="btn btn-primary">Ver el dashboard</Link>
              <button
                className="btn btn-primary"
                onClick={() => enviarReporteDirectivos(false)}
                disabled={envioEstado === "enviando" || soloLectura}
                style={{ background: "#15a36b" }}
              >
                {envioEstado === "enviando" ? "Enviando…" : envioEstado === "listo" ? "Reenviar reporte" : "Enviar reporte a directivos"}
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
              El reporte se envía solo con la primera carga de cada día al Gerente de Suministros y al Director Financiero, con copia a la auxiliar de cartera. El botón sirve para reenviarlo.
            </p>
          </div>
        )}

        {estado === "listo" && cambios && <QueCambio c={cambios} />}
      </div>
    </AppShell>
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
