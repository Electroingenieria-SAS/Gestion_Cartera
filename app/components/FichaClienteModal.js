"use client";

// =========================================================
//  Ficha rápida del cliente en ventana emergente.
//  Se abre desde "Ver ficha" en Clientes: muestra el resumen
//  sin salir del listado. Para registrar gestiones se pasa a
//  la ficha completa con el botón "Gestionar".
//  En celular se abre desde abajo y ocupa casi toda la pantalla.
// =========================================================

import { useEffect, useState } from "react";
import Link from "next/link";
import { X, Scale } from "lucide-react";
import { supabase } from "../../lib/supabase";
import { getResumenCliente } from "../../lib/cartera";
import { calcularPuntaje } from "../../lib/prediccion";
import { resumirCliente } from "../../lib/resumenCliente";
import { pesos } from "../../lib/format";

export default function FichaClienteModal({ nit, onClose }) {
  const [estado, setEstado] = useState("cargando");
  const [datos, setDatos] = useState(null);

  // Esc cierra; el fondo no se desplaza mientras está abierta
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);

  useEffect(() => {
    let activo = true;
    (async () => {
      setEstado("cargando");
      const [resumen, cli, acu, hist] = await Promise.all([
        getResumenCliente(nit),
        supabase.from("clientes").select("en_seguro, cobro_juridico").eq("nit", nit).maybeSingle(),
        supabase.from("acuerdos_pago").select("estado, fecha_compromiso, valor_comprometido").eq("cliente_nit", nit),
        supabase.from("gestiones").select("fecha, tipo, resultado").eq("cliente_nit", nit).order("fecha", { ascending: false }).limit(3),
      ]);
      if (!activo) return;
      if (acu.error || hist.error) { setEstado("error"); return; }

      const acuerdos = acu.data || [];
      const historial = hist.data || [];
      const enSeguro = cli.data?.en_seguro || false;
      const cobroJuridico = cli.data?.cobro_juridico || false;

      // Mismo cálculo de puntaje que la ficha completa
      let pred = null;
      if (resumen && resumen.saldo > 0) {
        const cumplidos = acuerdos.filter((a) => a.estado === "Cumplido").length;
        const incumplidos = acuerdos.filter((a) => a.estado === "Incumplido").length;
        pred = calcularPuntaje({
          diasMora: resumen.dias, plazo: resumen.plazoMora, pctVencida: resumen.vencida / resumen.saldo,
          cumplidos, incumplidos, ultimoResultado: historial[0]?.resultado || null,
        });
      }

      setDatos({
        resumen, historial, enSeguro, cobroJuridico, pred,
        texto: resumirCliente({ resumen, acuerdos, historial, cobroJuridico, enSeguro }),
      });
      setEstado("ok");
    })();
    return () => { activo = false; };
  }, [nit]);

  const r = datos?.resumen;
  const sinDatos = !r || !r.documentos;

  return (
    <div className="ficha-modal-fondo" onClick={onClose}>
      <div
        className="ficha-modal"
        role="dialog"
        aria-modal="true"
        aria-label={`Ficha de ${r?.nombre || nit}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ficha-modal-cab">
          <div style={{ minWidth: 0 }}>
            <h2>{r?.nombre || nit}</h2>
            <span className="muted">NIT {nit}</span>
          </div>
          <button className="ficha-modal-cerrar" onClick={onClose} aria-label="Cerrar">
            <X size={20} />
          </button>
        </div>

        <div className="ficha-modal-cuerpo">
          {estado === "cargando" && <p className="muted">Cargando ficha…</p>}
          {estado === "error" && <p style={{ color: "var(--rojo)" }}>No se pudo cargar la ficha. Intenta de nuevo.</p>}

          {estado === "ok" && (
            <>
              {datos.cobroJuridico && (
                <div className="ficha-modal-aviso" style={{ background: "#fdeaea", borderColor: "#f2c2c2", color: "#8a1f1f" }}>
                  <Scale size={16} style={{ flexShrink: 0 }} /> En cobro jurídico
                </div>
              )}
              {datos.enSeguro && (
                <div className="ficha-modal-aviso" style={{ background: "#eef0ff", borderColor: "#c5caed", color: "#3b42a0" }}>
                  🛡️ En manos del seguro
                </div>
              )}

              <p className="ficha-modal-resumen">{datos.texto}</p>

              {!sinDatos && (
                <div className="ficha-modal-cifras">
                  <div><span>Saldo</span><b>{pesos(r.saldo)}</b></div>
                  <div><span>Vencido</span><b style={{ color: "var(--rojo)" }}>{pesos(r.vencida)}</b></div>
                  <div><span>Días de mora</span><b>{r.dias}</b></div>
                  <div><span>Facturas</span><b>{r.documentos}</b></div>
                </div>
              )}

              <div className="dato"><span>Ciudad</span><b>{r?.ciudad || "—"}</b></div>
              <div className="dato"><span>Vendedor</span><b>{r?.vendedor || "—"}</b></div>
              <div className="dato"><span>Condición de pago</span><b>{r?.condicion_pago || "—"}</b></div>
              {datos.pred && (
                <div className="dato">
                  <span>Puntaje de pago</span>
                  <b style={{ color: datos.pred.color }}>{datos.pred.puntaje}/100 · Riesgo {datos.pred.nivel}</b>
                </div>
              )}

              <h3 className="ficha-modal-sub">Últimas gestiones</h3>
              {datos.historial.length === 0 ? (
                <p className="muted">Nunca se ha gestionado.</p>
              ) : (
                <ul className="ficha-modal-hist">
                  {datos.historial.map((h, i) => (
                    <li key={i}>
                      <span className="muted">{new Date(h.fecha).toLocaleDateString("es-CO")}</span>
                      <span>{h.tipo} · {h.resultado}</span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>

        <div className="ficha-modal-pie">
          <button className="ficha-modal-btn-sec" onClick={onClose}>Cerrar</button>
          <Link href={`/cliente/${encodeURIComponent(nit)}`} className="ficha-modal-btn">Gestionar</Link>
        </div>
      </div>
    </div>
  );
}
