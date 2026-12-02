// PUNTAJE DE PAGO (0 a 100).
// Es un índice de riesgo, NO una probabilidad: los pesos se fijaron a mano y
// todavía no se han calibrado contra pagos reales.
//
// Cómo se calcula:
//   1. Cada factor aporta "puntos" (positivos suben, negativos bajan).
//   2. Se suman los puntos.
//   3. La suma se convierte a la escala 0-100 con una curva logística (sigmoide):
//      0 puntos = 50, +20 = 88, −20 = 12.
// Los puntos que ve el usuario son exactamente los que se suman.

function sigmoid(z) {
  return 1 / (1 + Math.exp(-z));
}

// Pesos en puntos (máximo efecto de cada factor).
const PUNTOS = {
  partida: 20,      // cliente al día y sin historial: 88/100
  mora: -30,        // mora máxima (4 o más veces su plazo de pago)
  pctVencida: -20,  // 100% del saldo vencido
  cumplido: 8,      // por cada acuerdo cumplido (máx. 3)
  incumplido: -12,  // por cada acuerdo incumplido (máx. 3)
};

// Mora relativa a la condición de pago:
// la mora llega a su peso máximo cuando los días vencidos equivalen a
// VECES_PLAZO veces el plazo del cliente.
const VECES_PLAZO = 4;
// Plazos menores a este se tratan como este (evita que un plazo de 5 días
// castigue al máximo con solo 20 días de mora).
const PLAZO_MINIMO = 30;
// Sin condición de pago se usa este plazo: 4 × 90 = 360 días, casi igual a la
// regla anterior (mora / 365).
const PLAZO_SIN_DATO = 90;

// Puntos según el RESULTADO de la última gestión.
const PUNTOS_RESULTADO = {
  "Pago total": 10,
  "Pago parcial": 6,
  "Compromiso de pago": 4,
  "Contactado": 2,
  "Requiere seguimiento": 0,
  "No contesta": -3,
  "Número errado": -5,
};

// "060", "60", 60 -> 60. Cualquier otra cosa -> null.
export function plazoEnDias(condicion) {
  const n = parseInt(String(condicion ?? "").trim(), 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function calcularPuntaje({ diasMora, plazo, pctVencida, cumplidos, incumplidos, ultimoResultado }) {
  const dias = Math.max(diasMora || 0, 0);
  const plazoReal = plazoEnDias(plazo);
  const plazoUsado = plazoReal ? Math.max(plazoReal, PLAZO_MINIMO) : PLAZO_SIN_DATO;
  const moraRel = Math.min(dias / (plazoUsado * VECES_PLAZO), 1);
  const pv = Math.min(Math.max(pctVencida || 0, 0), 1);
  const cum = Math.min(cumplidos || 0, 3);
  const inc = Math.min(incumplidos || 0, 3);
  const ptsResultado = PUNTOS_RESULTADO[ultimoResultado] ?? 0;

  const valorMora = plazoReal
    ? `${dias} días (${(dias / plazoReal).toFixed(1).replace(".", ",")} veces su plazo de ${plazoReal})`
    : `${dias} días (sin condición de pago)`;

  const factores = [
    { nombre: "Punto de partida", valor: "cliente al día", puntos: PUNTOS.partida },
    { nombre: "Días de mora", valor: valorMora, puntos: Math.round(PUNTOS.mora * moraRel) },
    { nombre: "% del saldo vencido", valor: Math.round(pv * 100) + "%", puntos: Math.round(PUNTOS.pctVencida * pv) },
    { nombre: "Acuerdos cumplidos", valor: cum, puntos: PUNTOS.cumplido * cum },
    { nombre: "Acuerdos incumplidos", valor: inc, puntos: PUNTOS.incumplido * inc },
    { nombre: "Última gestión", valor: ultimoResultado || "sin gestión", puntos: ptsResultado },
  ].map((f) => ({ ...f, efecto: f.puntos > 0 ? "sube" : f.puntos < 0 ? "baja" : "neutro" }));

  // Se suman los puntos ya redondeados para que la explicación cuadre exacto.
  const total = factores.reduce((s, f) => s + f.puntos, 0);
  const puntaje = Math.round(sigmoid(total / 10) * 100);

  // Mayor impacto primero; el punto de partida siempre arriba.
  const [partida, ...resto] = factores;
  resto.sort((a, b) => Math.abs(b.puntos) - Math.abs(a.puntos));

  return { puntaje, total, factores: [partida, ...resto], ...clasificar(puntaje) };
}

// +12, −8, 0 (con el signo menos tipográfico).
export function conSigno(n) {
  return n > 0 ? "+" + n : n < 0 ? "−" + Math.abs(n) : "0";
}

export function clasificar(puntaje) {
  if (puntaje >= 70) return { nivel: "Bajo", color: "var(--verde)", recomendacion: "Seguimiento estándar y monitoreo de cumplimiento." };
  if (puntaje >= 45) return { nivel: "Medio", color: "var(--azul)", recomendacion: "Contactar en los próximos días y registrar un compromiso de pago." };
  if (puntaje >= 25) return { nivel: "Alto", color: "var(--amarillo)", recomendacion: "Gestión telefónica esta semana y acuerdo formal de pago." };
  return { nivel: "Crítico", color: "var(--rojo)", recomendacion: "Gestión inmediata y seguimiento diario; evaluar acciones de cobro." };
}
