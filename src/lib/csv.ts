/**
 * Hardened CSV cell sanitizer against CSV / Excel Formula Injection (Resolves BUG-19).
 * Neutralizes leading =, +, -, @, \t, \r, \n (even when preceded by whitespace/control chars).
 */
export function sanitizeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '""';
  if (typeof value === "number") {
    return Number.isFinite(value) ? String(value) : '""';
  }

  const str = String(value);
  const trimmedLeading = str.replace(/^[\s\u0000-\u001F]+/, "");
  const isDangerous =
    /^[=+\-@]/.test(trimmedLeading) || /^[\t\r\n]/.test(str);

  const neutralized = isDangerous ? `'${str}` : str;
  const escaped = neutralized.replace(/"/g, '""');
  return `"${escaped}"`;
}
