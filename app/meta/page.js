"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import AppShell from "../components/AppShell";
import { useEstadoGuardado } from "../../lib/navegacion";
import { getNitsEnJuridico } from "../../lib/juridico";
import { calcularMetaMes, calcularRitmo, GRUPOS } from "../../lib/metaMes";
import { getCargas, mesesDisponibles, elegirCargas, getDocsCarga, mesDe } from "../../lib/metaMesDatos";
import { millones, num, pct, pesos } from "../../lib/format";
import { exportarExcelEstilizado } from "../../lib/exportar";
import reglas from "../../business_rules/meta_rules.json";

const S = {
  panel: {
    background: "#fff", border: "1px solid #e3e9f4", borderRadius: 16,
    padding: "18px 20px", boxShadow: "0 10px 30px rgba(0,55,138,0.06)",
  },
  label: {
    fontSize: 11, fontWeight: 700, color: "#5b6b86",
    textTransform: "uppercase", letterSpacing: ".6px",
  },
};

const MAX_FILAS = 500;

function nombreMes(mes) {
  const [a, m] = mes.split("-").map(Number);
  const t = new Date(a, m - 1, 1).toLocaleDateString("es-CO", { month: "long", year: "numeric" });
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function fechaCorta(d) {
  return new Date(d).toLocaleDateString("es-CO", { day: "numeric", month: "short", year: "numeric" });
}

function Barra({ avance, alto = 10 }) {
  const p = Math.max(0, Math.min(1, avance)) * 100;
  return (
    <div style={{ background: "#eef2f8", borderRadius: 99, height: alto, overflow: "hidden" }}>
      <div style={{ width: `${p}%`, height: "100%", background: "#15a36b", borderRadius: 99 }} />
    </div>
  );
}

function Tarjeta({ titulo, valor, detalle, color = "#0f1b33" }) {
  return (
    <div style={S.panel}>
      <div style={S.label}>{titulo}</div>
      <div style={{ fontSize: 26, fontWeight: 800, color, marginTop: 6 }}>{valor}</div>
      {detalle && <div style={{ fontSize: 12, color: "#5b6b86", marginTop: 4 }}>{detalle}</div>}
    </div>
  );
}

// Fecha (sin hora) de una carga en hora de Colombia.
function fechaLocal(v) {
  const [a, m, d] = new Date(v).toLocaleDateString("en-CA", { timeZone: "America/Bogota" }).split("-").map(Number);
  return new Date(a, m - 1, d);
}

const COLOR_RITMO = {
  adelante: "#15a36b", al_dia: "#00378a", atras: "#c0392b", cumplida: "#15a36b", cerrado: "#5b6b86",
};

// Lectura en lenguaje simple del ritmo de la meta.
function PanelRitmo({ r, t }) {
  const puntos = Math.abs(r.diferencia * 100).toFixed(1).replace(".", ",");
  let titulo, texto;
  if (r.estado === "cumplida") {
    titulo = "Meta cumplida";
    texto = `Se recaudó ${pct(t.avance * 100)} de la meta.`;
  } else if (r.estado === "cerrado") {
    titulo = "Mes cerrado";
    texto = `Terminó con ${pct(t.avance * 100)} de avance. Faltaron ${pesos(t.faltante)}.`;
  } else {
    titulo = { adelante: "Adelante del ritmo", al_dia: "Al ritmo", atras: "Atrasado frente al ritmo" }[r.estado];
    const comparacion = r.estado === "al_dia"
      ? "Va al ritmo esperado."
      : `Va ${puntos} puntos ${r.estado === "adelante" ? "por encima" : "por debajo"} de lo esperado.`;
    texto = `Avance de ${pct(t.avance * 100)} con ${r.transcurridos} de ${r.total} días hábiles transcurridos (${pct(r.esperado * 100)} del mes). ${comparacion} Para cumplir hay que recaudar ${pesos(r.porDia)} por día hábil en los ${r.restantes} días hábiles que quedan.`;
  }
  return (
    <div style={{ ...S.panel, borderLeft: `5px solid ${COLOR_RITMO[r.estado]}`, marginBottom: 14 }}>
      <div style={{ ...S.label, color: COLOR_RITMO[r.estado] }}>{titulo}</div>
      <div style={{ fontSize: 14.5, color: "#0f1b33", marginTop: 6, lineHeight: 1.5 }}>{texto}</div>
      <div className="muted" style={{ fontSize: 11.5, marginTop: 6 }}>
        Días hábiles: lunes a {reglas.sabado_es_habil ? "sábado" : "viernes"}, sin festivos de Colombia. El día de la última carga cuenta como transcurrido.
      </div>
    </div>
  );
}

export default function MetaDelMes() {
  const [estado, setEstado] = useState("cargando");
  const [cargas, setCargas] = useState([]);
  const [mes, setMes] = useState(null);
  const [res, setRes] = useState(null);
  const [usadas, setUsadas] = useState(null);
  const [vista, setVista] = useEstadoGuardado("meta.vista", "clientes");
  const [busqueda, setBusqueda] = useEstadoGuardado("meta.busqueda", "");
  const [grupo, setGrupo] = useEstadoGuardado("meta.grupo", "todos");

  useEffect(() => {
    getCargas()
      .then((cs) => {
        setCargas(cs);
        if (cs.length === 0) { setEstado("vacio"); return; }
        setMes(mesDe(new Date()));
      })
      .catch(() => setEstado("error"));
  }, []);

  useEffect(() => {
    if (!mes || cargas.length === 0) return;
    let vigente = true;
    (async () => {
      setEstado("cargando");
      const { base, actual } = elegirCargas(cargas, mes);
      const [docsBase, docsActual, nitsJuridico] = await Promise.all([
        getDocsCarga(base.id),
        actual.id === base.id ? null : getDocsCarga(actual.id),
        getNitsEnJuridico(),
      ]);
      if (!vigente) return;
      setRes(calcularMetaMes({ docsBase, docsActual: docsActual || docsBase, mes, nitsJuridico, reglas }));
      setUsadas({ base, actual });
      setEstado("ok");
    })().catch(() => vigente && setEstado("error"));
    return () => { vigente = false; };
  }, [mes, cargas]);

  const q = busqueda.trim().toLowerCase();
  const coincide = (x) => !q || x.nombre_cliente.toLowerCase().includes(q) || x.nit.includes(q);

  const facturas = useMemo(() => {
    if (!res) return [];
    return res.facturas
      .filter((f) => (grupo === "todos" || f.grupo === grupo) && coincide(f))
      .sort((a, b) => b.faltante - a.faltante || b.saldo_inicial - a.saldo_inicial);
  }, [res, grupo, q]);

  const clientes = useMemo(() => {
    if (!res) return [];
    return res.porCliente
      .filter((c) => coincide(c) && (grupo === "todos" || c.lista.some((f) => f.grupo === grupo)))
      .sort((a, b) => b.faltante - a.faltante);
  }, [res, grupo, q]);

  async function exportar() {
    const filas = facturas.map((f) => ({
      nit: f.nit,
      cliente: f.nombre_cliente,
      documento: `${f.tipo_docto} ${f.numero_docto}`,
      vence: f.fecha_vencimiento.toLocaleDateString("es-CO"),
      grupo: GRUPOS[f.grupo],
      dias: f.dias_al_inicio > 0 ? f.dias_al_inicio : "",
      meta: f.saldo_inicial,
      recaudado: f.recaudado,
      faltante: f.faltante,
    }));
    await exportarExcelEstilizado(`MetaDelMes_${mes}`, filas, [
      { header: "NIT", key: "nit", width: 14 },
      { header: "Cliente", key: "cliente", width: 36, bold: true },
      { header: "Documento", key: "documento", width: 14 },
      { header: "Vence", key: "vence", width: 12 },
      { header: "Grupo", key: "grupo", width: 18 },
      { header: "Días vencida al día 1", key: "dias", width: 12 },
      { header: "Meta", key: "meta", width: 18, formato: "moneda" },
      { header: "Recaudado", key: "recaudado", width: 18, formato: "moneda" },
      { header: "Faltante", key: "faltante", width: 18, formato: "moneda" },
    ], {
      nombreHoja: "Meta del mes",
      titulo: `Meta del mes — ${nombreMes(mes)}`,
      subtitulo: `Meta ${pesos(res.totales.meta)} · Recaudado ${pesos(res.totales.recaudado)} (${pct(res.totales.avance * 100)})`,
    });
  }

  const titulo = "Meta del mes";
  const subtitulo = "Recaudo de la analista de cartera frente a su meta";

  if (estado === "vacio") {
    return (
      <AppShell active="meta" titulo={titulo} subtitulo={subtitulo}>
        <div className="empty">
          <div className="empty-ico">◎</div>
          <h2>Aún no hay cartera cargada</h2>
          <p>Sube el archivo de Siesa para calcular la meta.</p>
          <Link href="/cargar" className="btn btn-primary">Subir archivo de Siesa</Link>
        </div>
      </AppShell>
    );
  }

  if (estado === "error") {
    return (
      <AppShell active="meta" titulo={titulo} subtitulo={subtitulo}>
        <div className="upload-msg error">No se pudo calcular la meta del mes. Intenta recargar la página.</div>
      </AppShell>
    );
  }

  const meses = mesesDisponibles(cargas, mesDe(new Date()));
  const t = res?.totales;
  const sinAvance = usadas && usadas.base.id === usadas.actual.id;
  const cerrado = mes && mes < mesDe(new Date());
  const ritmo = res && usadas && (!sinAvance || cerrado)
    ? calcularRitmo({ mes, corte: fechaLocal(usadas.actual.fecha_carga), totales: res.totales, reglas, cerrado })
    : null;

  return (
    <AppShell active="meta" titulo={titulo} subtitulo={subtitulo}>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 14 }}>
        <select value={mes || ""} onChange={(e) => setMes(e.target.value)} aria-label="Mes">
          {meses.map((m) => <option key={m} value={m}>{nombreMes(m)}</option>)}
        </select>
        {usadas && (
          <span className="muted" style={{ fontSize: 12.5 }}>
            Meta fijada con la carga del <b>{fechaCorta(usadas.base.fecha_carga)}</b>
            {" · "}avance con la carga del <b>{fechaCorta(usadas.actual.fecha_carga)}</b>
          </span>
        )}
        {estado === "ok" && (
          <button className="btn-ghost-light" style={{ marginLeft: "auto" }} onClick={exportar}>Exportar Excel</button>
        )}
      </div>

      {estado === "cargando" || !res ? (
        <p className="muted">Calculando la meta…</p>
      ) : (
        <>
          {sinAvance && (
            <div className="upload-msg" style={{ marginBottom: 14 }}>
              Todavía no hay cargas posteriores a la que fijó la meta. El avance se verá con la próxima carga.
            </div>
          )}

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 14, marginBottom: 14 }}>
            <Tarjeta titulo="Meta del mes" valor={millones(t.meta)} detalle={`${num(t.facturas)} facturas · ${pesos(t.meta)}`} color="#00378a" />
            <Tarjeta titulo="Recaudado" valor={millones(t.recaudado)} detalle={pesos(t.recaudado)} color="#15a36b" />
            <Tarjeta titulo="Avance" valor={pct(t.avance * 100)} detalle={<Barra avance={t.avance} />} />
            <Tarjeta titulo="Faltante" valor={millones(t.faltante)} detalle={pesos(t.faltante)} color="#c0392b" />
          </div>

          {ritmo && <PanelRitmo r={ritmo} t={t} />}

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 14, marginBottom: 14 }}>
            {Object.entries(GRUPOS).map(([g, nombre]) => {
              const x = res.porGrupo[g];
              const etiqueta = g === "vencida"
                ? `${nombre} de ${reglas.dias_mora_min} a ${reglas.dias_mora_max} días`
                : nombre;
              return (
                <div key={g} style={S.panel}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                    <div style={S.label}>{etiqueta}</div>
                    <b style={{ fontSize: 13 }}>{pct(x.avance * 100)}</b>
                  </div>
                  <div style={{ margin: "10px 0 8px" }}><Barra avance={x.avance} alto={8} /></div>
                  <div style={{ fontSize: 12.5, color: "#5b6b86" }}>
                    {pesos(x.recaudado)} de {pesos(x.meta)} · {num(x.facturas)} facturas
                  </div>
                </div>
              );
            })}
          </div>

          <p className="muted" style={{ fontSize: 12, marginBottom: 14 }}>
            Fuera de la meta: más de {reglas.dias_mora_max} días {millones(res.fuera.mas_de_max.saldo)} ({num(res.fuera.mas_de_max.facturas)} facturas)
            {reglas.excluir_cobro_juridico && <> · cobro jurídico {millones(res.fuera.juridico.saldo)} ({num(res.fuera.juridico.facturas)})</>}
            {" · "}vencen después del mes {millones(res.fuera.vencen_despues.saldo)} ({num(res.fuera.vencen_despues.facturas)}).
            {" "}Recaudado = lo que bajó el saldo de cada factura de la meta.
          </p>

          <div className="filtros">
            <input placeholder="Buscar cliente o NIT…" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
            <select value={grupo} onChange={(e) => setGrupo(e.target.value)} aria-label="Grupo">
              <option value="todos">Toda la meta</option>
              {Object.entries(GRUPOS).map(([g, n]) => <option key={g} value={g}>{n}</option>)}
            </select>
          </div>

          <div className="resumen-filtro">
            <span><b>{num(clientes.length)}</b> clientes</span>
            <span><b>{num(facturas.length)}</b> facturas</span>
            <div className="segmentado" role="group" aria-label="Vista">
              <button className={vista === "clientes" ? "on" : ""} onClick={() => setVista("clientes")}>Por cliente</button>
              <button className={vista === "facturas" ? "on" : ""} onClick={() => setVista("facturas")}>Facturas</button>
            </div>
          </div>

          <div className="panel" style={{ padding: 0, overflow: "hidden" }}>
            <div className="tabla-wrap">
              <table className="data">
                <thead>
                  {vista === "clientes" ? (
                    <tr>
                      <th>Cliente</th><th style={{ textAlign: "right" }}>Facturas</th>
                      <th style={{ textAlign: "right" }}>Meta</th><th style={{ textAlign: "right" }}>Recaudado</th>
                      <th style={{ textAlign: "right" }}>Faltante</th><th style={{ width: 140 }}>Avance</th><th></th>
                    </tr>
                  ) : (
                    <tr>
                      <th>Cliente</th><th>Documento</th><th>Vence</th><th>Grupo</th>
                      <th style={{ textAlign: "right" }}>Meta</th><th style={{ textAlign: "right" }}>Recaudado</th>
                      <th style={{ textAlign: "right" }}>Faltante</th>
                    </tr>
                  )}
                </thead>
                <tbody>
                  {vista === "clientes"
                    ? clientes.slice(0, MAX_FILAS).map((c) => (
                      <tr key={c.nit}>
                        <td><b style={{ color: "var(--azul)" }}>{c.nombre_cliente || "—"}</b><div className="muted" style={{ fontSize: 11.5 }}>{c.nit}</div></td>
                        <td style={{ textAlign: "right" }}>{num(c.facturas)}</td>
                        <td style={{ textAlign: "right" }}>{pesos(c.meta)}</td>
                        <td style={{ textAlign: "right" }}>{pesos(c.recaudado)}</td>
                        <td style={{ textAlign: "right" }}><b>{pesos(c.faltante)}</b></td>
                        <td>
                          <div style={{ fontSize: 11.5, marginBottom: 3 }}>{pct(c.avance * 100)}</div>
                          <Barra avance={c.avance} alto={6} />
                        </td>
                        <td><Link href={`/cliente/${encodeURIComponent(c.nit)}`} className="btn-mini">Ver</Link></td>
                      </tr>
                    ))
                    : facturas.slice(0, MAX_FILAS).map((f) => (
                      <tr key={f.clave}>
                        <td><b style={{ color: "var(--azul)" }}>{f.nombre_cliente || "—"}</b><div className="muted" style={{ fontSize: 11.5 }}>{f.nit}</div></td>
                        <td>{f.tipo_docto} {f.numero_docto}{f.ausente && <div className="muted" style={{ fontSize: 11 }}>ya no aparece en el reporte</div>}</td>
                        <td>{f.fecha_vencimiento.toLocaleDateString("es-CO")}</td>
                        <td>
                          {GRUPOS[f.grupo]}
                          {f.grupo === "vencida" && <div className="muted" style={{ fontSize: 11 }}>{f.dias_al_inicio} días al día 1</div>}
                        </td>
                        <td style={{ textAlign: "right" }}>{pesos(f.saldo_inicial)}</td>
                        <td style={{ textAlign: "right" }}>{pesos(f.recaudado)}</td>
                        <td style={{ textAlign: "right" }}><b>{pesos(f.faltante)}</b></td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
            {(vista === "clientes" ? clientes.length : facturas.length) > MAX_FILAS && (
              <p className="muted" style={{ padding: "12px 16px" }}>Se muestran las primeras {MAX_FILAS} filas. Usa la búsqueda para afinar.</p>
            )}
          </div>
        </>
      )}
    </AppShell>
  );
}
