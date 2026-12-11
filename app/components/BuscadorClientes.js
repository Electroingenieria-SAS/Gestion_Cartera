"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { supabase } from "../../lib/supabase";

// Buscador de la barra superior: escribe nombre o NIT y abre la ficha del cliente.
// Busca en la cartera actual (última carga), igual que la pantalla Clientes.
export default function BuscadorClientes() {
  const router = useRouter();
  const [texto, setTexto] = useState("");
  const [resultados, setResultados] = useState([]);
  const [buscando, setBuscando] = useState(false);
  const [abierto, setAbierto] = useState(false);
  const [marcado, setMarcado] = useState(0);
  const cargaId = useRef(null);
  const caja = useRef(null);

  // Cierra la lista al tocar fuera del buscador.
  useEffect(() => {
    function fuera(e) { if (caja.current && !caja.current.contains(e.target)) setAbierto(false); }
    document.addEventListener("pointerdown", fuera);
    return () => document.removeEventListener("pointerdown", fuera);
  }, []);

  useEffect(() => {
    // Se quitan los caracteres que rompen el filtro de Supabase.
    const q = texto.replace(/[,()%*\\]/g, " ").trim();
    if (q.length < 2) { setResultados([]); setBuscando(false); return; }
    let vigente = true;
    setBuscando(true);
    const t = setTimeout(async () => {
      try {
        if (!cargaId.current) {
          const { data: c } = await supabase
            .from("cargas").select("id").order("fecha_carga", { ascending: false }).limit(1);
          cargaId.current = c?.[0]?.id || null;
        }
        if (!cargaId.current) { if (vigente) { setResultados([]); setBuscando(false); } return; }
        const { data } = await supabase
          .from("cartera_documentos")
          .select("nit, nombre_cliente")
          .eq("carga_id", cargaId.current)
          .or(`nombre_cliente.ilike.%${q}%,nit.ilike.%${q}%`)
          .limit(500);
        if (!vigente) return;
        const vistos = new Map();
        for (const d of data || []) {
          if (!vistos.has(d.nit)) vistos.set(d.nit, { nit: d.nit, nombre: d.nombre_cliente });
        }
        setResultados([...vistos.values()].slice(0, 8));
        setMarcado(0);
      } catch {
        if (vigente) setResultados([]);
      } finally {
        if (vigente) setBuscando(false);
      }
    }, 250);
    return () => { vigente = false; clearTimeout(t); };
  }, [texto]);

  function abrir(c) {
    setAbierto(false);
    setTexto("");
    router.push(`/cliente/${encodeURIComponent(c.nit)}`);
  }

  function teclas(e) {
    if (e.key === "Escape") { setAbierto(false); return; }
    if (!resultados.length) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setMarcado((m) => Math.min(m + 1, resultados.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setMarcado((m) => Math.max(m - 1, 0)); }
    else if (e.key === "Enter") { e.preventDefault(); abrir(resultados[marcado] || resultados[0]); }
  }

  const q = texto.trim();
  const mostrar = abierto && q.length >= 2;

  return (
    <div className="buscador-global" ref={caja}>
      <Search size={16} strokeWidth={2} className="buscador-global-ico" aria-hidden="true" />
      <input
        type="search"
        placeholder="Buscar cliente o NIT"
        aria-label="Buscar cliente o NIT"
        value={texto}
        onChange={(e) => { setTexto(e.target.value); setAbierto(true); }}
        onFocus={() => setAbierto(true)}
        onKeyDown={teclas}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
      />
      {mostrar && (
        <ul className="buscador-global-lista" role="listbox">
          {buscando && resultados.length === 0 && <li className="buscador-global-vacio">Buscando…</li>}
          {!buscando && resultados.length === 0 && <li className="buscador-global-vacio">Ningún cliente coincide.</li>}
          {resultados.map((c, i) => (
            <li key={c.nit} role="option" aria-selected={i === marcado}>
              <button
                type="button"
                className={i === marcado ? "on" : ""}
                onMouseEnter={() => setMarcado(i)}
                onClick={() => abrir(c)}
              >
                <b>{c.nombre || "—"}</b>
                <span>NIT {c.nit}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
