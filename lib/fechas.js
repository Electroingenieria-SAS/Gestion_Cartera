// Fechas que vienen del archivo de Siesa.

export const MS_DIA = 86400000;

// ---------------------------------------------------------
// Siesa entrega las fechas como texto en varios formatos.
// Esta función los normaliza todos a un Date real.
//   "20260703"    -> 3 de julio de 2026
//   "2026-07-03"  -> 3 de julio de 2026
//   "03/07/2026"  -> 3 de julio de 2026
//   45841 (serial de Excel) -> su fecha equivalente
// ---------------------------------------------------------
export function parseFechaSiesa(v) {
  if (!v) return null;
  const s = String(v).trim();
  if (!s) return null;

  // AAAAMMDD
  if (/^\d{8}$/.test(s)) {
    const a = +s.slice(0, 4), m = +s.slice(4, 6), d = +s.slice(6, 8);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) return new Date(a, m - 1, d);
  }
  // AAAA-MM-DD
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    const [a, m, d] = s.slice(0, 10).split("-").map(Number);
    return new Date(a, m - 1, d);
  }
  // DD/MM/AAAA
  if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(s)) {
    const [d, m, a] = s.split("/").map(Number);
    return new Date(a, m - 1, d);
  }
  // Serial de Excel (días desde 1899-12-30)
  if (/^\d{5}$/.test(s)) {
    return new Date(Date.UTC(1899, 11, 30) + Number(s) * MS_DIA);
  }

  const f = new Date(s);
  return isNaN(f) ? null : f;
}
