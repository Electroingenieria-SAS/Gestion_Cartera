// =========================================================
//  lib/diasHabiles.js
//  Festivos de Colombia y días hábiles del mes.
//
//  Los festivos se calculan solos para cualquier año
//  (Ley 51 de 1983, "Ley Emiliani"), así no hay que
//  actualizar una lista cada enero.
// =========================================================

function sumarDias(fecha, n) {
  return new Date(fecha.getFullYear(), fecha.getMonth(), fecha.getDate() + n);
}

// Si no cae lunes, pasa al lunes siguiente.
function aLunes(fecha) {
  const dow = fecha.getDay(); // 0 domingo … 6 sábado
  return dow === 1 ? fecha : sumarDias(fecha, (8 - dow) % 7);
}

// Domingo de Pascua (algoritmo de Meeus/Jones/Butcher, calendario gregoriano).
function pascua(anio) {
  const a = anio % 19, b = Math.floor(anio / 100), c = anio % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(anio, mes - 1, dia);
}

const cache = new Map();

// Set de "AAAA-MM-DD" con los festivos del año.
export function festivosColombia(anio) {
  if (cache.has(anio)) return cache.get(anio);
  const f = (m, d) => new Date(anio, m - 1, d);
  const p = pascua(anio);
  const lista = [
    // Fijos
    f(1, 1), f(5, 1), f(7, 20), f(8, 7), f(12, 8), f(12, 25),
    // Se corren al lunes
    aLunes(f(1, 6)), aLunes(f(3, 19)), aLunes(f(6, 29)), aLunes(f(8, 15)),
    aLunes(f(10, 12)), aLunes(f(11, 1)), aLunes(f(11, 11)),
    // Dependen de la Pascua
    sumarDias(p, -3),  // Jueves Santo
    sumarDias(p, -2),  // Viernes Santo
    sumarDias(p, 43),  // Ascensión (lunes)
    sumarDias(p, 64),  // Corpus Christi (lunes)
    sumarDias(p, 71),  // Sagrado Corazón (lunes)
  ];
  const set = new Set(lista.map(clave));
  cache.set(anio, set);
  return set;
}

function clave(d) {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${dd}`;
}

export function esHabil(fecha, { sabadoHabil = false } = {}) {
  const dow = fecha.getDay();
  if (dow === 0) return false;
  if (dow === 6 && !sabadoHabil) return false;
  return !festivosColombia(fecha.getFullYear()).has(clave(fecha));
}

// Días hábiles entre dos fechas, ambas incluidas.
export function contarHabiles(desde, hasta, opciones) {
  let n = 0;
  let d = new Date(desde.getFullYear(), desde.getMonth(), desde.getDate());
  const fin = new Date(hasta.getFullYear(), hasta.getMonth(), hasta.getDate());
  while (d <= fin) {
    if (esHabil(d, opciones)) n++;
    d = sumarDias(d, 1);
  }
  return n;
}

// Fecha calendario (sin hora) en Colombia. En el servidor (Vercel corre en
// UTC) evita que después de las 7 p. m. "hoy" sea ya el día siguiente.
export function fechaBogota(v = new Date()) {
  const [a, m, d] = new Date(v).toLocaleDateString("en-CA", { timeZone: "America/Bogota" }).split("-").map(Number);
  return new Date(a, m - 1, d);
}
