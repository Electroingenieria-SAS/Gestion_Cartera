// Categorías (rangos) que trae la columna "Categoria" del Excel de Siesa.
// "Al Día" = factura pagada (saldo <= 0). No es vigente ni vencida.
export const AL_DIA = "Al Día";

export const CATEGORIAS = [
  AL_DIA,
  "Vigente",
  "Vencido 1 a 30",
  "Vencido 31 a 60",
  "Vencido 61 a 90",
  "Vencido 91 >",
];

// Una factura cuenta como vencida si tiene categoría y no es "Vigente" ni "Al Día".
export function esVencida(categoria) {
  return !!categoria && categoria !== "Vigente" && categoria !== AL_DIA;
}
