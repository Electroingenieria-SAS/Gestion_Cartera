import nodemailer from "nodemailer";
import { verificarAuth } from "../../../../lib/apiAuth";
import { esHabil, fechaBogota } from "../../../../lib/diasHabiles";

// =========================================================
//  /api/cron/recordatorio-carga
//  Tarea programada (vercel.json), cada día hábil a las 11 a. m.
//  Si hoy todavía no se ha cargado el Excel de Siesa, avisa
//  por correo a CORREO_ALERTAS. Sin carga no hay reporte del
//  día para los directivos ni datos frescos en la app.
// =========================================================
export const dynamic = "force-dynamic";

export async function GET(request) {
  const auth = await verificarAuth(request);
  if (auth.error) return auth.error;
  if (auth.usuario.rol !== "sistema") {
    return Response.json({ ok: false, error: "Solo para la tarea programada." }, { status: 403 });
  }

  const hoy = fechaBogota();
  if (!esHabil(hoy)) return Response.json({ ok: true, omitido: "Hoy no es día hábil." });

  const { data: ultima } = await auth.sb
    .from("cargas").select("fecha_carga").order("fecha_carga", { ascending: false }).limit(1);
  const fechaUltima = ultima?.[0] ? fechaBogota(ultima[0].fecha_carga) : null;
  if (fechaUltima && +fechaUltima === +hoy) return Response.json({ ok: true, omitido: "Hoy ya hay carga." });

  const smtpUser = process.env.SMTP_USER;
  const smtpPass = process.env.SMTP_PASS;
  const destino = process.env.CORREO_ALERTAS;
  if (!smtpUser || !smtpPass || !destino) {
    return Response.json({ ok: false, error: "Faltan SMTP_USER, SMTP_PASS o CORREO_ALERTAS." }, { status: 500 });
  }

  const ultimaTxt = fechaUltima
    ? fechaUltima.toLocaleDateString("es-CO", { weekday: "long", day: "numeric", month: "long" })
    : "nunca";
  const html = `
    <div style="font-family:Segoe UI,Arial,sans-serif;color:#0f1b33;max-width:560px">
      <h2 style="color:#00378a;margin:0 0 10px">Falta cargar el Excel de Siesa de hoy</h2>
      <p style="font-size:14px;line-height:1.5">La última carga fue el <b>${ultimaTxt}</b>.
      Mientras no se cargue el archivo del día, la app muestra datos viejos y el reporte diario
      no les llega a los directivos.</p>
      <p style="font-size:12px;color:#5b6b86">Aviso automático de Gestión de Cartera.</p>
    </div>`;

  const transporter = nodemailer.createTransport({
    host: "smtp.office365.com",
    port: 587,
    secure: false,
    auth: { user: smtpUser, pass: smtpPass },
    tls: { ciphers: "SSLv3" },
  });
  try {
    await transporter.sendMail({
      from: `"Gestión de Cartera" <${smtpUser}>`,
      to: destino,
      subject: "Recordatorio: falta cargar el Excel de Siesa de hoy",
      html,
    });
    return Response.json({ ok: true, enviado: destino });
  } catch (err) {
    return Response.json({ ok: false, error: err?.message || "Error al enviar." }, { status: 500 });
  }
}
