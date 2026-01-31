/**
 * Splits SQL string into individual statements, respecting quotes
 */
export function splitSqlStatements(sql: string): string[] {
  const statements: string[] = [];
  let current = "";
  let inSingleQuote = false;
  let inDoubleQuote = false;

  for (let i = 0; i < sql.length; i++) {
    const char = sql[i];

    if (char === "'" && !inDoubleQuote) {
      if (inSingleQuote) {
        if (sql[i + 1] === "'") {
          current += "''";
          i++;
          continue;
        }
        inSingleQuote = false;
      } else {
        inSingleQuote = true;
      }
    } else if (char === '"' && !inSingleQuote) {
      if (inDoubleQuote) {
        if (sql[i + 1] === '"') {
          current += '""';
          i++;
          continue;
        }
        inDoubleQuote = false;
      } else {
        inDoubleQuote = true;
      }
    }

    if (char === ";" && !inSingleQuote && !inDoubleQuote) {
      const trimmed = current.trim();
      if (trimmed) statements.push(trimmed);
      current = "";
    } else {
      current += char;
    }
  }

  const trimmed = current.trim();
  if (trimmed) statements.push(trimmed);

  return statements;
}
