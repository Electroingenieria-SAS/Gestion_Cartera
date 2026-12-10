"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { X, ExternalLink } from "lucide-react";
import FichaCliente from "./FichaCliente";

// Panel lateral con la ficha del cliente. La lista de atrás sigue montada,
// así que al cerrar se conserva la búsqueda y la posición del scroll.
export default function PanelFicha({ nit, nombreInicial, onCerrar }) {
  const [nombre, setNombre] = useState(nombreInicial || "");

  useEffect(() => {
    const alTeclear = (e) => { if (e.key === "Escape") onCerrar(); };
    document.addEventListener("keydown", alTeclear);
    const overflowPrevio = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", alTeclear);
      document.body.style.overflow = overflowPrevio;
    };
  }, [onCerrar]);

  return (
    <div className="panel-ficha-fondo" onClick={onCerrar}>
      <aside
        className="panel-ficha"
        role="dialog"
        aria-modal="true"
        aria-label={`Ficha de ${nombre || nit}`}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="panel-ficha-cab">
          <div style={{ minWidth: 0 }}>
            <h2>{nombre || nit}</h2>
            <span className="muted">NIT {nit}</span>
          </div>
          <div className="panel-ficha-acciones">
            <Link href={`/cliente/${encodeURIComponent(nit)}`} className="btn-mini" title="Abrir la ficha en página completa">
              <ExternalLink size={14} style={{ verticalAlign: "-2px", marginRight: 4 }} />Página completa
            </Link>
            <button className="panel-ficha-cerrar" onClick={onCerrar} aria-label="Cerrar ficha" title="Cerrar (Esc)">
              <X size={20} />
            </button>
          </div>
        </header>
        <div className="panel-ficha-cuerpo">
          <FichaCliente key={nit} nit={nit} enPanel onNombre={(n) => n && setNombre(n)} />
        </div>
      </aside>
    </div>
  );
}
