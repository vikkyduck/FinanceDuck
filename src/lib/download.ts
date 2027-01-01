/**
 * Имя файла из заголовка Content-Disposition: сначала имя в UTF-8 (`filename*`),
 * затем запасное латинское (`filename`), затем своё. Сервер отчётов шлёт оба имени,
 * и имя клиента кириллицей есть только в первом.
 */
export function fileNameFromContentDisposition(header: string | null, fallback: string): string {
  const value = header ?? "";
  const utf = value.match(/filename\*\s*=\s*UTF-8''([^;]+)/i);
  if (utf) {
    try {
      return decodeURIComponent(utf[1].trim());
    } catch {
      // Имя в UTF-8 испорчено: берём запасное.
    }
  }
  return value.match(/filename\s*=\s*"?([^";]+)"?/i)?.[1] ?? fallback;
}
