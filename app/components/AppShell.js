"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { supabase } from "../../lib/supabase";
import { getAlertas } from "../../lib/alertas";
import { inicioDelRol, recordarModulo } from "../../lib/navegacion";
import BuscadorClientes from "./BuscadorClientes";
import {
  LayoutDashboard,
  Upload,
  ClipboardList,
  TrendingUp,
  Target,
  Wallet,
  Users,
  Handshake,
  Bell,
  ShieldCheck,
  History,
  Gavel,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  LineChart,
} from "lucide-react";

const ROLES = {
  auxiliar: "Auxiliar de cartera",
  supervisor: "Supervisor",
  consulta: "Consulta",
  juridico: "Cobranza jurídica",
};

// Roles "de cartera" (todo el que NO es jurídico ve el menú normal).
const CARTERA = ["auxiliar", "supervisor", "consulta"];

// Menú principal. Cada ítem define qué roles lo ven.
// El rol 'juridico' SOLO ve su bandeja de cobro jurídico.
// Preferencia del menú lateral (oculto/visible), guardada en este navegador.
const CLAVE_MENU = "menu-lateral-oculto";

const NAV = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard, href: "/dashboard", roles: CARTERA },
  { id: "cargar", label: "Cargar", icon: Upload, href: "/cargar", roles: CARTERA },
  { id: "plan", label: "Plan diario", icon: ClipboardList, href: "/plan", roles: CARTERA },
  { id: "prediccion", label: "Puntaje de pago", icon: TrendingUp, href: "/prediccion", roles: CARTERA },
  { id: "meta", label: "Meta del mes", icon: Target, href: "/meta", roles: CARTERA },
  { id: "cartera", label: "Cartera", icon: Wallet, href: "/cartera", roles: CARTERA },
  { id: "clientes", label: "Clientes", icon: Users, href: "/clientes", roles: CARTERA },
  { id: "acuerdos", label: "Acuerdos", icon: Handshake, href: "/acuerdos", roles: CARTERA },
  { id: "juridico", label: "Cobro jurídico", icon: Gavel, href: "/juridico", roles: ["supervisor", "juridico"] },
  { id: "evolucion", label: "Evolución", icon: LineChart, href: "/evolucion", roles: ["supervisor"] },
  { id: "alertas", label: "Alertas", icon: Bell, href: "/alertas", roles: CARTERA },
  { id: "auditoria", label: "Trazabilidad", icon: History, href: "/auditoria", roles: CARTERA },
];

// Estructura común (sidebar lateral + título de página) para todas las páginas internas.
// `ficha`: la página es la ficha de un cliente (no es un módulo del menú; `active`
// marca el módulo desde el que se llegó y no se recuerda como último módulo).
export default function AppShell({ active, titulo, subtitulo, children, ficha = false }) {
  const router = useRouter();
  const pathname = usePathname();
  const [cargando, setCargando] = useState(true);
  const [perfil, setPerfil] = useState(null);
  const [alertas, setAlertas] = useState(0);
  const [menuOculto, setMenuOculto] = useState(false);

  useEffect(() => {
    try { setMenuOculto(localStorage.getItem(CLAVE_MENU) === "1"); } catch {}
  }, []);

  function alternarMenu() {
    setMenuOculto((v) => {
      try { localStorage.setItem(CLAVE_MENU, v ? "0" : "1"); } catch {}
      return !v;
    });
  }

  useEffect(() => {
    let activo = true;
    async function verificar() {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        router.replace("/login");
        return;
      }
      const { data } = await supabase
        .from("profiles")
        .select("nombre, rol")
        .eq("id", session.user.id)
        .single();
      if (activo) {
        setPerfil({
          nombre: data?.nombre || session.user.email,
          rol: data?.rol || "consulta",
        });
        setCargando(false);
      }
    }
    verificar();
    return () => { activo = false; };
  }, [router]);

  // Conteo de alertas para la campana (no bloquea el render).
  useEffect(() => {
    let activo = true;
    getAlertas().then((a) => { if (activo) setAlertas(a.length); }).catch(() => {});
    return () => { activo = false; };
  }, []);

  // Recuerda el módulo abierto para que la ficha del cliente sepa a dónde volver.
  useEffect(() => {
    if (!ficha && pathname && NAV.some((n) => n.id === active && n.href === pathname)) {
      recordarModulo(active, pathname);
    }
  }, [active, pathname, ficha]);

  async function salir() {
    await supabase.auth.signOut();
    router.replace("/login");
  }

  if (cargando) return <div className="loading">Cargando…</div>;

  const iniciales = (perfil.nombre || "U")
    .split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase();

  const navVisible = NAV.filter((item) => !item.roles || item.roles.includes(perfil.rol));
  const esJuridico = perfil.rol === "juridico";

  return (
    <div className={`app-shell ${menuOculto ? "menu-oculto" : ""}`}>
      <aside className="sidebar">
        <Link href={esJuridico ? inicioDelRol(perfil.rol).href : "/dashboard"} className="sidebar-brand" aria-label="Inicio">
          <Image src="/simbolo-ei.png" alt="ei" width={27} height={39} priority />
          <span><strong>Gestión</strong><small>de cartera</small></span>
        </Link>
        <div className="sidebar-section-label">Navegación</div>
        <nav className="sidebar-nav" aria-label="Menú principal">
          {navVisible.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.id}
                href={item.href}
                title={item.label}
                className={`sidebar-item ${active === item.id ? "on" : ""}`}
              >
                <Icon size={17} strokeWidth={2} />
                <span>{item.label}</span>
                {item.id === "alertas" && alertas > 0 && (
                  <span className="sidebar-count">{alertas > 99 ? "99+" : alertas}</span>
                )}
              </Link>
            );
          })}
        </nav>
        <div className="sidebar-user">
          <div className="avatar">{iniciales}</div>
          <div className="user-meta">
            <strong>{perfil.nombre}</strong>
            <span>{ROLES[perfil.rol] || perfil.rol}</span>
          </div>
          <button className="logout" onClick={salir} title="Cerrar sesión" aria-label="Cerrar sesión">
            <LogOut size={16} strokeWidth={2} />
          </button>
        </div>
      </aside>

      <div className="main">
        <header className="app-top">
          <button
            type="button"
            className="menu-toggle"
            onClick={alternarMenu}
            title={menuOculto ? "Mostrar menú" : "Ocultar menú"}
            aria-label={menuOculto ? "Mostrar menú" : "Ocultar menú"}
            aria-expanded={!menuOculto}
          >
            {menuOculto ? <PanelLeftOpen size={20} strokeWidth={2} /> : <PanelLeftClose size={20} strokeWidth={2} />}
          </button>
          <div className="app-top-titulo">
            <h1 className="app-title">{titulo}</h1>
            <p className="app-date">{subtitulo}</p>
          </div>
          {!esJuridico && <BuscadorClientes />}
          {!esJuridico && (
            <Link href="/alertas" className="bell" aria-label="Alertas">
              <Bell size={20} strokeWidth={2} />
              {alertas > 0 && <span className="bell-count">{alertas > 99 ? "99+" : alertas}</span>}
            </Link>
          )}
        </header>
        <div className="app-body">{children}</div>
      </div>
    </div>
  );
}
