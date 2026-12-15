export function tableDimensions(values: Record<string, string>) {
  return {
    columns: Math.min(8, Math.max(1, Math.trunc(Number(values["Columnas"])) || 3)),
    rows: Math.min(20, Math.max(1, Math.trunc(Number(values["Filas"])) || 2)),
  };
}

export function tableCells(values: Record<string, string>): Record<string, string> | undefined {
  if (!values["Celdas"]) return undefined;
  try {
    const parsed: unknown = JSON.parse(values["Celdas"]);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return undefined;
    return Object.fromEntries(Object.entries(parsed).filter(([key, value]) =>
      /^(?:h|[0-9]|1[0-9]):[0-7]$/.test(key) && typeof value === "string"
    ));
  } catch { return undefined; }
}
