"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import AppShell from "../components/AppShell";
import PanelFicha from "../components/PanelFicha";
import { getCargaActual } from "../../lib/cartera";
import { pesos, num } from "../../lib/format";
import { esVencida } from "../../lib/categorias";

export default function Clientes() {
  const [estado, setEstado] = useState("cargando");
  const [clientes, setClientes] = useState([]);
  const [busqueda, setBusqueda] = useState("");
  // Ficha abierta en el panel lateral; la lista no se desmonta, así que búsqueda y scroll se conservan.
  const [abierto, setAbierto] = useState(null);      // { nit, nombre } | null
  const [ultimoNit, setUltimoNit] = useState(null);  // resalta la fila revisada al cerrar
  const cerrarFicha = useCallback(() => setAbierto(null), []);

  useEffect(() => {
    (async () => {
      const { carga, docs } = await getCargaActual();
      if (!carga) { setEstado("vacio"); return; }
      const cli = {};
      for (const d of docs) {
        const k = d.nit;
        if (!cli[k]) cli[k] = { nit: k, nombre: d.nombre_cliente, ciudad: d.ciudad, vendedor: d.vendedor, total: 0, vencido: 0 };
        const s = Number(d.saldo) || 0;
        cli[k].total += s;
        if (esVencida(d.categoria)) cli[k].vencido += s;
      }
      setClientes(Object.values(cli).sort((a, b) => b.total - a.total));
      setEstado("ok");
    })();
  }, []);

  const filtrados = useMemo(() => {
    const b = busqueda.trim().toLowerCase();
    if (!b) return clientes;
    return clientes.filter((c) => `${c.nombre || ""} ${c.nit}`.toLowerCase().includes(b));
  }, [clientes, busqueda]);

  let contenido;
  if (estado === "cargando") {
    contenido = <p className="muted">Cargando clientes…</p>;
  } else if (estado === "vacio") {
    contenido = (
      <div className="empty">
        <div className="empty-ico">◍</div>
        <h2>Aún no hay clientes</h2>
        <p>Sube tu archivo de Siesa para ver tus clientes.</p>
        <Link href="/cargar" className="btn btn-primary">Subir archivo de Siesa</Link>
      </div>
    );
  } else {
    contenido = (
      <>
        <div className="filtros">
          <input placeholder="Buscar cliente o NIT…" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
        </div>
        <div className="resumen-filtro"><span><b>{num(filtrados.length)}</b> clientes</span></div>
        {filtrados.length === 0 ? (
          <div className="sin-resultados">
            <p>Ningún cliente coincide con «{busqueda.trim()}».</p>
            <button className="btn-ghost-light" onClick={() => setBusqueda("")}>Limpiar búsqueda</button>
          </div>
        ) : (
        <div className="panel" style={{ padding: 0, overflow: "hidden" }}>
          <div className="tabla-wrap">
            <table className="data tabla-clientes">
              {/* Cliente toma el espacio sobrante; el botón tiene ancho fijo para que nunca se salga */}
              <colgroup>
                <col /><col style={{ width: "12%" }} />
                <col style={{ width: "18%" }} /><col style={{ width: "14%" }} />
                <col style={{ width: "14%" }} /><col style={{ width: "104px" }} />
              </colgroup>
              <thead>
                <tr>
                  <th>Cliente</th><th>Ciudad</th><th>Vendedor</th>
                  <th style={{ textAlign: "right" }}>Saldo total</th>
                  <th style={{ textAlign: "right" }}>Vencido</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {filtrados.slice(0, 500).map((c) => (
                  <tr key={c.nit} className={c.nit === ultimoNit ? "fila-activa" : undefined}>
                    <td><b>{c.nombre || "—"}</b><br /><span className="muted">{c.nit}</span></td>
                    <td>{c.ciudad || "—"}</td>
                    <td className="celda-corta" title={c.vendedor || ""}>{c.vendedor || "—"}</td>
                    <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>{pesos(c.total)}</td>
                    <td style={{ textAlign: "right", whiteSpace: "nowrap", color: "var(--rojo)", fontWeight: 700 }}>{pesos(c.vencido)}</td>
                    <td style={{ textAlign: "right" }}><button type="button" className="btn-mini" onClick={() => { setAbierto({ nit: c.nit, nombre: c.nombre }); setUltimoNit(c.nit); }}>Ver ficha</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        )}
      </>
    );
  }

  return (
    <AppShell active="clientes" titulo="Clientes" subtitulo="Listado de clientes de la cartera actual">
      {contenido}
      {abierto && <PanelFicha nit={abierto.nit} nombreInicial={abierto.nombre} onCerrar={cerrarFicha} />}
    </AppShell>
  );
}
