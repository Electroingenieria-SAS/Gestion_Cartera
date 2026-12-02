# Gestión de Cartera

Plataforma web para la gestión integral de cartera y cobranzas. Reemplaza el
trabajo manual en Excel por indicadores en tiempo real, un plan diario de cobro
priorizado, gestión de clientes, acuerdos de pago, cobro jurídico y alertas por
correo.

**Construido para Electroingeniería S.A.S. — Desarrollado por Juan Camilo Montoya**

---

## Tecnología

- **Next.js 14** (React) — interfaz web, desplegada en **Vercel**.
- **Supabase** (PostgreSQL + Auth) — base de datos, autenticación y seguridad por
  filas (RLS).
- **Nodemailer** sobre **SMTP (Office 365)** — envío de los correos de alertas y
  reportes.
- **SheetJS / ExcelJS** — lectura del Excel de Siesa y exportación de reportes.
- **jsPDF**, **Recharts** — generación de PDF e indicadores visuales.

Todo el flujo corre sobre planes gratuitos / de la empresa, sin servidores
propios que administrar.

---

## Módulos

| Módulo | Qué hace |
| --- | --- |
| **Cargar archivo de Siesa** | Sube el Excel diario, muestra qué cambió frente a la carga anterior (pagos, facturas que vencieron, nuevas, clientes que pasaron a +90 días y avisos si el archivo parece raro) y envía solo el reporte a directivos con la primera carga del día. |
| **Seguimiento en Cartera** (dashboard) | Indicadores y análisis de la cartera. |
| **Plan diario** | Clientes ordenados por prioridad de cobro. |
| **Cartera** | Detalle de facturas. |
| **Clientes** | Listado de clientes de la cartera actual. |
| **Ficha de cliente** | Resumen en lenguaje simple, detalle, gestiones y traslado a cobro jurídico. |
| **Acuerdos de pago** | Seguimiento a los compromisos. Sugiere si cada acuerdo pendiente parece cumplido, parcial o incumplido según lo que bajó el saldo en el Excel; la auxiliar confirma. |
| **Alertas** | Lo que requiere atención hoy, incluidas las facturas grandes por vencer (reglas en `business_rules/alertas_rules.json`). |
| **Gestión masiva** | Registrar una gestión a varios clientes a la vez. |
| **Cobro jurídico** | Clientes trasladados a cobranza jurídica. |
| **Predicción de pago** | Probabilidad de pago y riesgo por cliente. |
| **Meta del mes** | Meta de recaudo de la analista (facturas que vencen en el mes + vencidas de 1 a 180 días, fijada el día 1) y su avance. Incluye el ritmo frente a los días hábiles del mes (sin festivos de Colombia) y cuánto hay que recaudar por día hábil. Reglas en `business_rules/meta_rules.json`. |
| **Trazabilidad** | Historial de gestiones y actividad del equipo. |

---

## Correos automáticos

Tareas programadas de Vercel (`vercel.json`, horas en UTC; Colombia = UTC−5). Solo corren en producción y solo en días hábiles (lunes a viernes sin festivos de Colombia):

| Hora Colombia | Qué hace |
| --- | --- |
| 7 a. m. | Envía el correo de alertas a `CORREO_ALERTAS`. |
| 11 a. m. | Si todavía no se ha cargado el Excel del día, avisa a `CORREO_ALERTAS`. |

Vercel se autentica con la variable `CRON_SECRET`. En el plan Hobby la hora puede variar hasta 59 minutos.

## Roles de usuario

El acceso se controla por rol, y las reglas se aplican tanto en la interfaz como
en la base de datos (RLS), no solo en el front:

- **auxiliar** — gestiona la cartera del día a día (cargar, registrar gestiones,
  acuerdos, enviar correos).
- **supervisor** — todo lo del auxiliar, más acceso a la trazabilidad.
- **consulta** — solo lectura.
- **juridico** — bandeja con los clientes en cobro jurídico; puede registrar
  gestiones y acuerdos, editar clientes y devolver clientes a cartera.

---

## Seguridad

- Autenticación con Supabase Auth. Ningún dato es accesible sin sesión válida.
- **Row Level Security (RLS)** en todas las tablas: la base de datos es la línea
  real de defensa. La `anon key` solo puede hacer lo que las políticas permiten.
- Los endpoints de correo (`app/api/enviar-*`) validan la sesión y el rol del
  usuario antes de ejecutarse.
- Las tablas de auditoría e historial jurídico son inmutables desde la app (sin
  políticas de modificación/borrado).
- Todas las claves viven en variables de entorno, nunca en el código.

---

## Despliegue

1. El código vive en este repositorio de **GitHub**.
2. **Vercel** está conectado al repositorio: cada cambio subido a GitHub se
   publica automáticamente. Si el build falla, la versión anterior sigue activa.
3. La base de datos y los usuarios viven en **Supabase**.

No hace falta instalar nada en el computador: Vercel instala las dependencias y
construye el proyecto.

---

## Variables de entorno

Se configuran en **Vercel → Settings → Environment Variables**, nunca dentro del
código. Se agrupan en:

- **Supabase:** URL del proyecto y llaves de acceso.
- **SMTP:** usuario y contraseña de la cuenta de correo saliente.
- **Correos destino:** direcciones a las que se envían alertas y reportes.

El archivo `.env.example` lista las variables necesarias como referencia.

---

## Base de datos

Los scripts SQL versionados están en la carpeta `database/` y reflejan la
estructura real de producción (verificado contra Supabase el 2026-11-30).
Se ejecutan en orden numérico en el SQL Editor de Supabase; todos son
idempotentes (se pueden correr varias veces):

| Archivo | Contenido |
| --- | --- |
| `01_perfiles_y_roles.sql` | Perfiles, roles y alta automática de usuarios |
| `02_cartera.sql` | Cargas diarias, documentos de cartera y clientes |
| `03_gestiones_acuerdos.sql` | Gestiones y acuerdos de pago |
| `04_seguridad_roles.sql` | RLS por rol y función `mi_rol()` |
| `05_auditoria.sql` | Trazabilidad automática por triggers |
| `06_juridico.sql` | Marca de cobro jurídico e historial |
| `07_recaudo_medicion.sql` | Medición de recaudo entre cargas y `v_tasas_recaudo` |
| `08_juridico_soportes.sql` | Soportes del traslado a jurídico (obligatorios, mínimo 1) |
| `09_acuerdos_seguimiento.sql` | Creador/cierre de acuerdos, historial y `v_cumplimiento_acuerdos` |
| `10_ajustes_produccion.sql` | Columnas extra, permisos actuales del rol jurídico y bucket de Storage |
| `11_cerrar_acceso_anonimo.sql` | Sin acceso anónimo a vistas y funciones |

Única diferencia conocida: en producción `clientes.cobro_juridico` admite nulos
(hoy no hay ninguno); en estos scripts es `not null`.
