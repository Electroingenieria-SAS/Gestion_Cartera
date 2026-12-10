"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import AppShell from "../../components/AppShell";
import FichaCliente from "../../components/FichaCliente";

export default function PaginaFichaCliente() {
  const nit = decodeURIComponent(useParams().nit || "");
  const [nombre, setNombre] = useState("");
  return (
    <AppShell active="plan" titulo={nombre || nit || "Cliente"} subtitulo={nit ? `NIT ${nit}` : ""}>
      <FichaCliente key={nit} nit={nit} onNombre={setNombre} />
    </AppShell>
  );
}
