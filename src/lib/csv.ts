export function toCsv(headers: string[], rows: (string | number | null | undefined)[][]): string {
  const esc = (v: string | number | null | undefined) => {
    let s = v == null ? "" : String(v);
    // Spreadsheet formula-injection guard: TEXT cells starting with = + - @ get
    // a leading apostrophe (Excel/Sheets convention). Numbers stay untouched.
    if (typeof v === "string" && /^[\s\u0000-\u001f\u007f-\u009f]*[=+\-@]/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [headers.map(esc).join(","), ...rows.map((r) => r.map(esc).join(","))].join("\n");
}
