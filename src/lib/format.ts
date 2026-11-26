/** Склонение по числу: pluralRu(2, ['ритм', 'ритма', 'ритмов']) даёт «ритма» */
export function pluralRu(n: number, forms: [string, string, string]): string {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return forms[2];
  if (b > 1 && b < 5) return forms[1];
  if (b === 1) return forms[0];
  return forms[2];
}

export function rhythmsWord(n: number): string {
  return `${n} ${pluralRu(n, ['ритм', 'ритма', 'ритмов'])}`;
}
