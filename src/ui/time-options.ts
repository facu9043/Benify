/** Horas cada 15 minutos en formato de 24 h, más la que ya esté guardada si no cae en la grilla. */
export function timeOptions(current?: string, withEndOfDay = false): string[] {
  const options: string[] = [];
  for (let minutes = 0; minutes < 24 * 60; minutes += 15) {
    options.push(`${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`);
  }
  if (withEndOfDay) options.push("23:59");
  if (current && /^\d{2}:\d{2}$/.test(current) && !options.includes(current)) {
    options.push(current);
    options.sort();
  }
  return options;
}
