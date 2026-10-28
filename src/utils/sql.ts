type QuoteState = "none" | "single" | "double";

export function splitSqlStatements(sql: string): string[] {
  const { statements, rest } = takeCompleteStatements(sql);
  const trimmed = rest.trim();
  if (trimmed) statements.push(trimmed);
  return statements;
}

/**
 * Splits off every statement terminated by a semicolon outside quotes.
 * `rest` is the unterminated tail, so streamed SQL can be executed as it arrives.
 */
export function takeCompleteStatements(sql: string): { statements: string[]; rest: string } {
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

  return { statements, rest: current };
}
