type QuoteState = "none" | "single" | "double";

export function splitSqlStatements(sql: string): string[] {
  const statements: string[] = [];
  let current = "";
  let quote: QuoteState = "none";

  for (let i = 0; i < sql.length; i++) {
    const char = sql[i];
    const nextChar = sql[i + 1];

    if (quote === "none") {
      if (char === "'") quote = "single";
      else if (char === '"') quote = "double";
      else if (char === ";") {
        const trimmed = current.trim();
        if (trimmed) statements.push(trimmed);
        current = "";
        continue;
      }
    } else if (quote === "single" && char === "'") {
      if (nextChar === "'") {
        // Escaped quote - add both quotes and skip the next one
        current += char;
        i++;
      } else {
        quote = "none";
      }
    } else if (quote === "double" && char === '"') {
      if (nextChar === '"') {
        current += char;
        i++;
      } else {
        quote = "none";
      }
    }

    current += char;
  }

  const trimmed = current.trim();
  if (trimmed) statements.push(trimmed);

  return statements;
}
