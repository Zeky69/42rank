// Les valeurs `pool_month` renvoyees par l'API 42 sont les noms de mois en
// anglais, en minuscules (ex: "july", "august").
const MONTHS = [
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
];

// Les mois dans la langue de la page : `inline` au milieu d'une phrase
// (« juillet », « July »), `label` seul dans une liste.
export function poolMonths(
  locale: string,
): { value: string; label: string; inline: string }[] {
  const format = new Intl.DateTimeFormat(locale, { month: "long", timeZone: "UTC" });
  return MONTHS.map((value, i) => {
    const inline = format.format(new Date(Date.UTC(2024, i, 1)));
    return {
      value,
      inline,
      label: inline.charAt(0).toLocaleUpperCase(locale) + inline.slice(1),
    };
  });
}

export function isPiscineCursus(name: string): boolean {
  return /piscine/i.test(name);
}
