"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";

// =========================================================
//  FiltroMultiple
//  Lista desplegable con casillas para elegir varias opciones.
//  - valor: arreglo con lo elegido. Vacío = "todos" (sin filtro).
//  - todos: texto cuando no hay nada elegido ("Todos los rangos").
//  - nombre: plural para el resumen ("rangos" -> "4 rangos").
//  - atajos: [{ label, valores }] botones rápidos, p. ej. "Solo vencidos".
// =========================================================

export default function FiltroMultiple({ opciones, valor, onChange, todos, nombre, atajos = [] }) {
  const [abierto, setAbierto] = useState(false);
  const [buscar, setBuscar] = useState("");
  const ref = useRef(null);

  // Cerrar al hacer clic fuera o con Escape.
  useEffect(() => {
    if (!abierto) return;
    const fuera = (e) => { if (ref.current && !ref.current.contains(e.target)) setAbierto(false); };
    const esc = (e) => { if (e.key === "Escape") setAbierto(false); };
    document.addEventListener("mousedown", fuera);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", fuera); document.removeEventListener("keydown", esc); };
  }, [abierto]);

  function alternar(op) {
    onChange(valor.includes(op) ? valor.filter((v) => v !== op) : [...valor, op]);
  }

  const resumen =
    valor.length === 0 ? todos : valor.length === 1 ? valor[0] : `${valor.length} ${nombre}`;

  const conBuscador = opciones.length > 8;
  const b = buscar.trim().toLowerCase();
  const visibles = b ? opciones.filter((o) => o.toLowerCase().includes(b)) : opciones;

  return (
    <div className="fmulti" ref={ref}>
      <button
        type="button"
        className={`fmulti-btn ${valor.length ? "activo" : ""}`}
        onClick={() => setAbierto((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={abierto}
      >
        <span className="fmulti-resumen">{resumen}</span>
        <ChevronDown size={16} />
      </button>

      {abierto && (
        <div className="fmulti-panel" role="listbox" aria-multiselectable="true">
          {(atajos.length > 0 || valor.length > 0) && (
            <div className="fmulti-atajos">
              {atajos.map((a) => (
                <button key={a.label} type="button" onClick={() => onChange(a.valores)}>{a.label}</button>
              ))}
              {valor.length > 0 && <button type="button" onClick={() => onChange([])}>Quitar filtro</button>}
            </div>
          )}
          {conBuscador && (
            <input
              className="fmulti-buscar"
              placeholder="Buscar…"
              value={buscar}
              onChange={(e) => setBuscar(e.target.value)}
              autoFocus
            />
          )}
          <div className="fmulti-lista">
            {visibles.map((op) => (
              <label key={op} className="fmulti-op">
                <input type="checkbox" checked={valor.includes(op)} onChange={() => alternar(op)} />
                <span>{op}</span>
              </label>
            ))}
            {visibles.length === 0 && <p className="muted" style={{ padding: "8px 10px", fontSize: 13 }}>Sin coincidencias</p>}
          </div>
        </div>
      )}
    </div>
  );
}
