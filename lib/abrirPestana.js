// Abre en una pestaña nueva un enlace que primero hay que pedir al servidor
// (por ejemplo, el enlace firmado de un adjunto en Supabase).
//
// Safari (Mac e iPad) bloquea las pestañas que se abren después de esperar
// una respuesta, porque ya no las considera fruto del clic. Por eso la pestaña
// se abre en el mismo clic, vacía, y luego se le pone la dirección.
// Devuelve true si se abrió el enlace; false si no hubo enlace (la pestaña se cierra).
export async function abrirEnPestana(obtenerUrl) {
  const pestana = window.open("", "_blank");
  let url = null;
  try {
    url = await obtenerUrl();
  } catch {
    url = null;
  }
  if (!url) {
    if (pestana) pestana.close();
    return false;
  }
  if (pestana) pestana.location.href = url;
  else window.location.assign(url); // si aun así la bloquearon, abre en la misma pestaña
  return true;
}
