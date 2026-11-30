"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "../../lib/supabase";
import { pesos } from "../../lib/format";
import { ArrowRight } from "lucide-react";

// =========================================================
//  BannerCompromisos
//  Franja única de avisos del Dashboard: acuerdos de pago PENDIENTES
//  que vencen hoy o ya vencieron, más el conteo de alertas
//  (prop `alertas`). Reemplaza los dos avisos apilados que había antes.
//
//  Consulta directamente la tabla acuerdos_pago (es pequeña),
//  NO descarga toda la cartera.
// =========================================================

const MS_DIA = 86400000;

export default function BannerCompromisos({ alertas = 0 }) {
  const [datos, setDatos] = useState(null);

  useEffect(() => {
    let activo = true;

    (async () => {
      try {
        const hoy = new Date();
        hoy.setHours(0, 0, 0, 0);

        const { data: acu } = await supabase
          .from("acuerdos_pago")
          .select("id, cliente_nit, fecha_compromiso, valor_comprometido")
          .eq("estado", "Pendiente")
          .lte("fecha_compromiso", hoy.toISOString().slice(0, 10))
          .order("fecha_compromiso", { ascending: true });

        const lista = acu || [];
        if (lista.length === 0) {
          if (activo) setDatos({ vencenHoy: [], vencidos: [] });
          return;
        }

        // Nombres de los clientes involucrados
        const nits = [...new Set(lista.map((a) => a.cliente_nit))];
        const nombres = {};
        const { data: cli } = await supabase.from("clientes").select("nit, nombre").in("nit", nits);
        for (const c of cli || []) nombres[c.nit] = c.nombre;

        const vencenHoy = [];
        const vencidos = [];

        for (const a of lista) {
          const f = new Date(a.fecha_compromiso + "T00:00:00");
          const dias = Math.floor((hoy - f) / MS_DIA);
          const item = {
            ...a,
            nombre: nombres[a.cliente_nit] || a.cliente_nit,
            dias,
          };
          if (dias === 0) vencenHoy.push(item);
          else if (dias > 0) vencidos.push(item);
        }

        vencidos.sort((a, b) => b.dias - a.dias);
        if (activo) setDatos({ vencenHoy, vencidos });
      } catch {
        if (activo) setDatos({ vencenHoy: [], vencidos: [] });
      }
    })();

    return () => { activo = false; };
  }, []);

  if (!datos) return null;

  const { vencenHoy, vencidos } = datos;
  if (vencenHoy.length === 0 && vencidos.length === 0 && alertas === 0) return null;

  const hayVencidos = vencidos.length > 0;
  // Rojo si hay compromisos vencidos; amarillo en cualquier otro caso.
  const tono = hayVencidos
    ? { "--franja-color": "#d23b3b", "--franja-fondo": "#fdeaea", "--franja-borde": "#f3c4c4" }
    : { "--franja-color": "#b38700", "--franja-fondo": "#fff7d6", "--franja-borde": "#f0e2a0" };

  const totalHoy = vencenHoy.reduce((s, a) => s + (Number(a.valor_comprometido) || 0), 0);
  const totalVencido = vencidos.reduce((s, a) => s + (Number(a.valor_comprometido) || 0), 0);

  // Hasta 4 clientes de muestra, priorizando los ya vencidos.
  const muestra = [...vencidos, ...vencenHoy].slice(0, 4);
  const sobrantes = vencidos.length + vencenHoy.length - muestra.length;
  const hayCompromisos = muestra.length > 0;

  return (
    <div className="franja-avisos" style={tono}>
      <div className="franja-fila">
        {vencidos.length > 0 && (
          <span className="franja-dato">
            <span className="num" style={{ color: "#d23b3b" }}>{vencidos.length}</span>
            compromiso{vencidos.length > 1 ? "s" : ""} vencido{vencidos.length > 1 ? "s" : ""} por <b>{pesos(totalVencido)}</b>
          </span>
        )}
        {vencenHoy.length > 0 && (
          <span className="franja-dato">
            <span className="num" style={{ color: "#b38700" }}>{vencenHoy.length}</span>
            vence{vencenHoy.length > 1 ? "n" : ""} hoy por <b>{pesos(totalHoy)}</b>
          </span>
        )}
        {alertas > 0 && (
          <span className="franja-dato">
            <span className="num" style={{ color: "var(--texto)" }}>{alertas}</span>
            alerta{alertas > 1 ? "s" : ""} por revisar
          </span>
        )}
        <span className="franja-links">
          {hayCompromisos && <Link href="/acuerdos">Ver acuerdos <ArrowRight size={14} /></Link>}
          {alertas > 0 && <Link href="/alertas">Ver alertas <ArrowRight size={14} /></Link>}
        </span>
      </div>

      {/* Clientes concretos, para que la auxiliar sepa a quién llamar sin salir del dashboard */}
      {hayCompromisos && (
        <div className="franja-chips">
          {muestra.map((a) => (
            <Link key={a.id} href={`/cliente/${encodeURIComponent(a.cliente_nit)}`} className="franja-chip">
              <b>{a.nombre}</b>
              <span className="muted">{pesos(a.valor_comprometido)}</span>
              <span style={{ color: a.dias > 0 ? "#d23b3b" : "#b38700", fontWeight: 700 }}>
                {a.dias === 0 ? "vence hoy" : `hace ${a.dias}d`}
              </span>
            </Link>
          ))}
          {sobrantes > 0 && <span className="muted" style={{ alignSelf: "center", fontSize: 12 }}>y {sobrantes} más…</span>}
        </div>
      )}
    </div>
  );
}
