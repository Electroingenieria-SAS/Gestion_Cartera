"use client";

import { useEffect, useRef, useState } from "react";

// Ayudas de navegación que se guardan SOLO en esta pestaña del navegador
// (sessionStorage): se borran al cerrar la pestaña y no salen del equipo.

const CLAVE_MODULO = "nav-ultimo-modulo";

// Texto del enlace "Volver …" para cada módulo.
const NOMBRES = {
  dashboard: "al dashboard",
  cargar: "a Cargar",
  plan: "al plan diario",
  prediccion: "a Puntaje de pago",
  meta: "a Meta del mes",
  cartera: "a Cartera",
  clientes: "a Clientes",
  acuerdos: "a Acuerdos",
  juridico: "a Cobro jurídico",
  evolucion: "a Evolución",
  alertas: "a Alertas",
  auditoria: "a Trazabilidad",
};

// Pantalla de inicio de cada rol (logo y "Volver" cuando no se sabe de dónde vino).
export function inicioDelRol(rol) {
  return rol === "juridico"
    ? { id: "juridico", href: "/juridico" }
    : { id: "plan", href: "/plan" };
}

// Lo llama el menú en cada módulo: recuerda cuál fue el último que se abrió.
export function recordarModulo(id, href) {
  if (!id || !NOMBRES[id]) return;
  try { sessionStorage.setItem(CLAVE_MODULO, JSON.stringify({ id, href })); } catch {}
}

// Módulo desde el que se llegó a la ficha del cliente. Si se abrió la ficha
// directamente (enlace pegado, pestaña nueva sin historial), vuelve al inicio del rol.
export function useModuloOrigen(rol) {
  const [guardado, setGuardado] = useState(null);
  useEffect(() => {
    try {
      const v = JSON.parse(sessionStorage.getItem(CLAVE_MODULO) || "null");
      if (v && NOMBRES[v.id] && typeof v.href === "string" && v.href.startsWith("/")) setGuardado(v);
    } catch {}
  }, []);
  // La abogada solo tiene su bandeja: no se le ofrece volver a módulos que no ve.
  const base = guardado && !(rol === "juridico" && guardado.id !== "juridico") ? guardado : inicioDelRol(rol);
  return { ...base, nombre: NOMBRES[base.id] };
}

// Igual que useState, pero el valor se conserva al salir de la pantalla y volver
// (por ejemplo, al entrar a la ficha de un cliente y regresar a la lista).
export function useEstadoGuardado(clave, inicial) {
  const [valor, setValor] = useState(inicial);
  const leido = useRef(false);
  const k = `filtros:${clave}`;

  useEffect(() => {
    try {
      const v = sessionStorage.getItem(k);
      if (v !== null) setValor(JSON.parse(v));
    } catch {}
    leido.current = true;
  }, [k]);

  useEffect(() => {
    if (!leido.current) return; // no pisar lo guardado con el valor inicial
    try { sessionStorage.setItem(k, JSON.stringify(valor)); } catch {}
  }, [k, valor]);

  return [valor, setValor];
}
