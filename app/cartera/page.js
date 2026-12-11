"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import AppShell from "../components/AppShell";
import { useEstadoGuardado } from "../../lib/navegacion";
import FiltroMultiple from "../components/FiltroMultiple";
import { getCargaActual } from "../../lib/cartera";
import { CATEGORIAS, esVencida } from "../../lib/categorias";
import { pesos, num } from "../../lib/format";
import { exportarExcel, exportarPDF, hoyISO } from "../../lib/exportar";
import { supabase } from "../../lib/supabase";
import { parseFechaSiesa } from "../../lib/fechas";

function fmtFechaSiesa(v) {
  const f = parseFechaSiesa(v);
  return f ? f.toLocaleDateString("es-CO") : "—";
}

const COL_CAT = {
  "Al Día": "#5b6b86",
  "Vigente": "#15a36b", "Vencido 1 a 30": "#ddbc00",
  "Vencido 31 a 60": "#e8930c", "Vencido 61 a 90": "#e2632b", "Vencido 91 >": "#d23b3b",
};
const MAX_FILAS = 500;

export default function Cartera() {
  const [estado, setEstado] = useState("cargando");
  const [docs, setDocs] = useState([]);
  const [busqueda, setBusqueda] = useEstadoGuardado("cartera.busqueda", "");
  const [selVendedores, setSelVendedores] = useEstadoGuardado("cartera.selVendedores", []); // vacío = todos
  const [selCiudades, setSelCiudades] = useEstadoGuardado("cartera.selCiudades", []); // vacío = todos
  const [selRangos, setSelRangos] = useEstadoGuardado("cartera.selRangos", []); // vacío = todos
  const [vista, setVista] = useEstadoGuardado("cartera.vista", "clientes"); // "clientes" | "facturas"
  const [orden, setOrden] = useEstadoGuardado("cartera.orden", { campo: "saldo", dir: "desc" }); // campo: "saldo" | "dias"
  const [abiertos, setAbiertos] = useEstadoGuardado("cartera.abiertos", {}); // NIT -> true cuando el grupo está desplegado
  const [enviando, setEnviando] = useState(false);
  const [envioMsg, setEnvioMsg] = useState(null);

  useEffect(() => {
    (async () => {
      const { carga, docs } = await getCargaActual();
      if (!carga) { setEstado("vacio"); return; }
      setDocs(docs);
      setEstado("ok");
    })();
  }, []);

  async function enviarReporte() {
    setEnviando(true);
    setEnvioMsg(null);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const r = await fetch("/api/enviar-cartera-vencida", {
        headers: { Authorization: `Bearer ${session?.access_token}` },
      });
      const data = await r.json();
      if (data.ok) setEnvioMsg({ tipo: "listo", txt: `Reporte enviado a ${data.destino}: ${data.facturas} facturas vencidas de ${data.clientes} clientes.` });
      else setEnvioMsg({ tipo: "error", txt: data.error || "No se pudo enviar." });
    } catch (e) {
      setEnvioMsg({ tipo: "error", txt: "Error de conexión al enviar." });
    } finally {
      setEnviando(false);
    }
  }

  const router = useRouter();

  const vendedores = useMemo(() => [...new Set(docs.map((d) => d.vendedor).filter(Boolean))].sort(), [docs]);
  const ciudades = useMemo(() => [...new Set(docs.map((d) => d.ciudad).filter(Boolean))].sort(), [docs]);

  const filtrados = useMemo(() => {
    const b = busqueda.trim().toLowerCase();
    return docs.filter((d) => {
      if (b && !(`${d.nombre_cliente || ""} ${d.nit || ""}`.toLowerCase().includes(b))) return false;
      if (selVendedores.length && !selVendedores.includes(d.vendedor)) return false;
      if (selCiudades.length && !selCiudades.includes(d.ciudad)) return false;
      if (selRangos.length && !selRangos.includes(d.categoria)) return false;
      return true;
    });
  }, [docs, busqueda, selVendedores, selCiudades, selRangos]);

  // Facturas ordenadas según la columna elegida (Días o Saldo).
  const ordenados = useMemo(() => {
    const signo = orden.dir === "asc" ? 1 : -1;
    const valor = (d) => (orden.campo === "dias" ? parseInt(d.dias_vencidos) || 0 : Number(d.saldo) || 0);
    return [...filtrados].sort((a, b) => signo * (valor(a) - valor(b)));
  }, [filtrados, orden]);

  // Agrupación por cliente: total, días máximos y sus facturas (ya ordenadas).
  const grupos = useMemo(() => {
    const porNit = new Map();
    for (const d of ordenados) {
      let g = porNit.get(d.nit);
      if (!g) {
        g = { nit: d.nit, nombre: d.nombre_cliente, ciudad: d.ciudad, vendedor: d.vendedor, saldo: 0, dias: null, docs: [] };
        porNit.set(d.nit, g);
      }
      g.saldo += Number(d.saldo) || 0;
      const dias = parseInt(d.dias_vencidos) || 0;
      g.dias = g.dias === null ? dias : Math.max(g.dias, dias);
      g.docs.push(d);
    }
    const signo = orden.dir === "asc" ? 1 : -1;
    return [...porNit.values()].sort((a, b) => signo * (a[orden.campo] - b[orden.campo]));
  }, [ordenados, orden]);

  function ordenarPor(campo) {
    setOrden((o) => (o.campo === campo ? { campo, dir: o.dir === "desc" ? "asc" : "desc" } : { campo, dir: "desc" }));
  }

  function alternarGrupo(nit) {
    setAbiertos((a) => ({ ...a, [nit]: !a[nit] }));
  }

  const hayFiltros = Boolean(busqueda || selVendedores.length || selCiudades.length || selRangos.length);

  const sumaFiltrada = useMemo(() => filtrados.reduce((s, d) => s + (Number(d.saldo) || 0), 0), [filtrados]);

  function limpiar() { setBusqueda(""); setSelVendedores([]); setSelCiudades([]); setSelRangos([]); }

  function exportarAExcel() {
    const filas = ordenados.map((d) => ({
      NIT: d.nit,
      Cliente: d.nombre_cliente || "",
      Ciudad: d.ciudad || "",
      Vendedor: d.vendedor || "",
      Documento: d.numero_docto || "",
      Vencimiento: d.fecha_vencimiento || "",
      "Días vencido": parseInt(d.dias_vencidos) || 0,
      Rango: d.categoria || "",
      Saldo: Number(d.saldo) || 0,
    }));
    exportarExcel(`Cartera_${hoyISO()}`, filas, "Cartera");
  }

  function exportarAPDF() {
    const columnas = [
      { header: "NIT", key: "nit" }, { header: "Cliente", key: "cliente" },
      { header: "Ciudad", key: "ciudad" }, { header: "Vendedor", key: "vendedor" },
      { header: "Documento", key: "doc" }, { header: "Días", key: "dias" },
      { header: "Rango", key: "rango" }, { header: "Saldo", key: "saldo" },
    ];
    const filas = ordenados.map((d) => ({
      nit: d.nit, cliente: d.nombre_cliente || "", ciudad: d.ciudad || "", vendedor: d.vendedor || "",
      doc: d.numero_docto || "", dias: d.dias_vencidos || 0, rango: d.categoria || "", saldo: pesos(d.saldo),
    }));
    // El subtítulo deja constancia de los filtros aplicados.
    const filtrosTxt = [
      selRangos.length && `Rangos: ${selRangos.join(", ")}`,
      selVendedores.length && `Vendedores: ${selVendedores.join(", ")}`,
      selCiudades.length && `Ciudades: ${selCiudades.join(", ")}`,
    ].filter(Boolean).join(" · ");
    exportarPDF(
      "Cartera",
      `${filtrados.length} facturas · ${new Date().toLocaleDateString("es-CO")}${filtrosTxt ? " · " + filtrosTxt : ""}`,
      columnas, filas,
    );
  }

  function flecha(campo) {
    if (orden.campo !== campo) return null;
    return <span className="orden-flecha">{orden.dir === "desc" ? " ↓" : " ↑"}</span>;
  }

  function pillRango(cat) {
    return (
      <span className="pill" style={{ background: (COL_CAT[cat] || "#888") + "22", color: COL_CAT[cat] || "#555" }}>
        {cat || "—"}
      </span>
    );
  }

  // Rango del cliente = el de su factura con más días vencido.
  function rangoDe(dias, docs) {
    const peor = docs.find((d) => (parseInt(d.dias_vencidos) || 0) === dias);
    return peor ? peor.categoria : "";
  }

  function filaFactura(d, anidada) {
    return (
      <tr
        key={d.id}
        onClick={() => router.push(`/cliente/${encodeURIComponent(d.nit)}`)}
        title="Ver ficha del cliente"
        className={`fila-click ${anidada ? "fila-anidada" : ""}`}
      >
        <td className="celda-nit" title={anidada ? undefined : d.nit}>{anidada ? "" : d.nit}</td>
        <td>{anidada ? <span className="muted">{d.numero_docto || "—"}</span> : <b style={{ color: "var(--azul)" }}>{d.nombre_cliente || "—"}</b>}</td>
        <td>{anidada ? "" : d.ciudad || "—"}</td>
        <td>{anidada ? "" : d.vendedor || "—"}</td>
        <td>{anidada ? "" : d.numero_docto || "—"}</td>
        <td>{fmtFechaSiesa(d.fecha_vencimiento)}</td>
        <td style={{ textAlign: "right" }}>{d.dias_vencidos}</td>
        <td>{pillRango(d.categoria)}</td>
        <td style={{ textAlign: "right", fontWeight: anidada ? 500 : 700 }}>{pesos(d.saldo)}</td>
      </tr>
    );
  }

  let contenido;
  if (estado === "cargando") {
    contenido = <p className="muted">Cargando cartera…</p>;
  } else if (estado === "vacio") {
    contenido = (
      <div className="empty">
        <div className="empty-ico">▤</div>
        <h2>Aún no hay cartera cargada</h2>
        <p>Sube tu archivo de Siesa para ver las facturas.</p>
        <Link href="/cargar" className="btn btn-primary">Subir archivo de Siesa</Link>
      </div>
    );
  } else {
    contenido = (
      <>
        <div className="alert-toolbar">
          <button className="btn btn-primary" onClick={enviarReporte} disabled={enviando}>
            {enviando ? "Enviando…" : "Enviar cartera vencida a mi correo"}
          </button>
          <button className="btn-ghost-light" onClick={exportarAExcel}>Exportar Excel</button>
          <button className="btn-ghost-light" onClick={exportarAPDF}>Exportar PDF</button>
          {envioMsg && <span className={`envio-msg ${envioMsg.tipo}`}>{envioMsg.txt}</span>}
        </div>

        <div className="filtros">
          <input placeholder="Buscar cliente o NIT…" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
          <FiltroMultiple
            opciones={vendedores} valor={selVendedores} onChange={setSelVendedores}
            todos="Todos los vendedores" nombre="vendedores"
          />
          <FiltroMultiple
            opciones={ciudades} valor={selCiudades} onChange={setSelCiudades}
            todos="Todas las ciudades" nombre="ciudades"
          />
          <FiltroMultiple
            opciones={CATEGORIAS} valor={selRangos} onChange={setSelRangos}
            todos="Todos los rangos" nombre="rangos"
            atajos={[{ label: "Solo vencidos", valores: CATEGORIAS.filter(esVencida) }]}
          />
          <button className="btn-ghost-light" onClick={limpiar}>Limpiar</button>
        </div>

        <div className="resumen-filtro">
          <span><b>{num(grupos.length)}</b> clientes</span>
          <span><b>{num(filtrados.length)}</b> facturas</span>
          <span>Saldo filtrado: <b>{pesos(sumaFiltrada)}</b></span>
          <div className="segmentado" role="group" aria-label="Vista">
            <button className={vista === "clientes" ? "on" : ""} onClick={() => setVista("clientes")}>Por cliente</button>
            <button className={vista === "facturas" ? "on" : ""} onClick={() => setVista("facturas")}>Facturas</button>
          </div>
        </div>

        {filtrados.length === 0 ? (
          <div className="sin-resultados">
            <p>Ninguna factura coincide con los filtros.</p>
            {hayFiltros && <button className="btn-ghost-light" onClick={limpiar}>Limpiar filtros</button>}
          </div>
        ) : (
        <div className="panel" style={{ padding: 0, overflow: "hidden" }}>
          <div className="tabla-wrap">
            <table className="data tabla-cartera">
              <colgroup>
                <col style={{ width: "10%" }} /><col style={{ width: "20%" }} />
                <col style={{ width: "9%" }} /><col style={{ width: "12%" }} />
                <col style={{ width: "7%" }} /><col style={{ width: "10%" }} />
                <col style={{ width: "7%" }} /><col style={{ width: "12%" }} />
                <col style={{ width: "13%" }} />
              </colgroup>
              <thead>
                <tr>
                  <th>NIT</th><th>Cliente</th><th>Ciudad</th><th>Vendedor</th>
                  <th>{vista === "clientes" ? "Facturas" : "Documento"}</th>
                  <th>{vista === "clientes" ? "" : "Vencimiento"}</th>
                  <th style={{ textAlign: "right" }}>
                    <button className="th-orden" onClick={() => ordenarPor("dias")} title="Ordenar por días vencido">
                      {vista === "clientes" ? "Días máx." : "Días"}{flecha("dias")}
                    </button>
                  </th>
                  <th>Rango</th>
                  <th style={{ textAlign: "right" }}>
                    <button className="th-orden" onClick={() => ordenarPor("saldo")} title="Ordenar por saldo">
                      Saldo{flecha("saldo")}
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody>
                {vista === "facturas"
                  ? ordenados.slice(0, MAX_FILAS).map((d) => filaFactura(d, false))
                  : grupos.slice(0, MAX_FILAS).map((g) => (
                    <Fragment key={g.nit}>
                      <tr
                        className="fila-click fila-grupo"
                        onClick={() => alternarGrupo(g.nit)}
                        aria-expanded={Boolean(abiertos[g.nit])}
                        title={abiertos[g.nit] ? "Ocultar facturas" : "Ver facturas"}
                      >
                        <td className="celda-nit" title={g.nit}>{g.nit}</td>
                        <td>
                          <span className="grupo-flecha">{abiertos[g.nit] ? "▾" : "▸"}</span>
                          <b style={{ color: "var(--azul)" }}>{g.nombre || "—"}</b>
                        </td>
                        <td>{g.ciudad || "—"}</td>
                        <td>{g.vendedor || "—"}</td>
                        <td>{num(g.docs.length)}</td>
                        <td>
                          <Link href={`/cliente/${encodeURIComponent(g.nit)}`} className="btn-mini" onClick={(e) => e.stopPropagation()}>
                            Ver ficha
                          </Link>
                        </td>
                        <td style={{ textAlign: "right", fontWeight: 700 }}>{g.dias}</td>
                        <td>{pillRango(rangoDe(g.dias, g.docs))}</td>
                        <td style={{ textAlign: "right", fontWeight: 700 }}>{pesos(g.saldo)}</td>
                      </tr>
                      {abiertos[g.nit] && g.docs.map((d) => filaFactura(d, true))}
                    </Fragment>
                  ))}
              </tbody>
            </table>
          </div>
          {(vista === "facturas" ? filtrados.length : grupos.length) > MAX_FILAS && (
            <p className="muted" style={{ padding: "12px 16px" }}>
              Mostrando los primeros {num(MAX_FILAS)} de{" "}
              {vista === "facturas" ? `${num(filtrados.length)} facturas` : `${num(grupos.length)} clientes`}. Usa los filtros para afinar.
            </p>
          )}
        </div>
        )}
      </>
    );
  }

  return (
    <AppShell active="cartera" titulo="Cartera" subtitulo="Detalle de facturas">
      {contenido}
    </AppShell>
  );
}
