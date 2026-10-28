/**
 * Converts Wikipedia's rendered (Parsoid) HTML into compact Markdown, keeping
 * prose, lists, tables and infoboxes and dropping citations, navigation and media.
 * Also collects the article's links, so table cells can link to the same pages.
 * Uses HTMLRewriter, which both Bun and Workers provide.
 */

const SKIPPED_TAGS = new Set(["head", "style", "script", "figure", "noscript"]);
/** Caps spans so a stray colspan="100" can't blow up a table. */
const MAX_SPAN = 10;
const SKIPPED_CLASSES = [
  "reference",
  "mw-ref",
  "reflist",
  "mw-references-wrap",
  "references",
  "hatnote",
  "shortdescription",
  "navbox",
  "navbox-styles",
  "vertical-navbox",
  "sidebar",
  "metadata",
  "ambox",
  "noprint",
  "gallery",
  "mw-empty-elt",
  "sistersitebox",
  "portalbox",
];
const VOID_TAGS = new Set(["br", "img", "hr", "link", "meta", "input", "wbr", "source", "col", "area"]);
const BLOCK_TAGS = new Set(["p", "li", "dt", "dd", "blockquote", "h1", "h2", "h3", "h4", "h5", "h6"]);
/** Links into these namespaces aren't articles. */
const NON_ARTICLE_TITLE = /^(file|image|category|help|wikipedia|template|special|portal|talk|module|draft|user):/i;
/** Sections with no facts worth sending to the model. */
const SKIPPED_SECTIONS =
  /^(references|notes|see also|external links|further reading|bibliography|sources|citations|footnotes|explanatory notes|gallery)$/i;

interface Cell {
  text: string;
  rowspan: number;
  colspan: number;
}

interface Block {
  text: string;
  /** Heading level, for dropping whole sections. */
  heading?: number;
}

export interface ConvertedArticle {
  markdown: string;
  /** Article titles keyed by text that refers to them: each target's own title first, then link text. */
  links: Map<string, string>;
}

export async function wikipediaHtmlToMarkdown(html: Response | string): Promise<ConvertedArticle> {
  const blocks: Block[] = [];
  let line = "";
  let lineHeading: number | undefined;
  let skipping = false;
  let tableDepth = 0;
  let rows: Cell[][] = [];
  let caption = "";
  let cell: string | null = null;
  let inCaption = false;
  const linkTitles = new Map<string, string>();
  const linkTexts = new Map<string, string>();
  let link: { title: string; text: string } | null = null;

  const flush = () => {
    const text = clean(line);
    if (text && text !== "-") blocks.push({ text, heading: lineHeading });
    line = "";
    lineHeading = undefined;
  };

  const skip = (el: { onEndTag(handler: () => void): void }) => {
    skipping = true;
    el.onEndTag(() => void (skipping = false));
  };

  const write = (text: string) => {
    if (skipping) return;
    if (link) link.text += text;
    if (tableDepth > 0) {
      if (cell !== null) cell += text;
    } else {
      line += text;
    }
  };

  const rewriter = new HTMLRewriter()
    .on("*", {
      element(el) {
        // Only the outermost skipped element is tracked; its end tag ends the skip.
        if (skipping) return;
        const tag = el.tagName.toLowerCase();
        if (VOID_TAGS.has(tag) || el.selfClosing) {
          if (tag === "br") write(" ");
          return;
        }

        if (isSkipped(tag, el.getAttribute("class"))) {
          skip(el);
          return;
        }

        if (tag === "a") {
          const title = articleTitle(el.getAttribute("href"), el.getAttribute("title"), el.getAttribute("class"));
          if (title) {
            const current = { title, text: "" };
            link = current;
            if (!linkTitles.has(title)) linkTitles.set(title, title);
            el.onEndTag(() => {
              const text = clean(current.text);
              if (text && !linkTexts.has(text)) linkTexts.set(text, title);
              link = null;
            });
          }
        }

        if (tag === "math") {
          write(` $${mathSource(el.getAttribute("alttext") ?? "")}$ `);
          skip(el);
          return;
        }

        if (tag === "table") {
          tableDepth++;
          if (tableDepth === 1) {
            flush();
            rows = [];
            caption = "";
          }
          el.onEndTag(() => {
            if (tableDepth === 1) {
              const table = renderTable(rows);
              if (caption) blocks.push({ text: `**${caption}**` });
              if (table) blocks.push({ text: table });
            }
            tableDepth--;
          });
          return;
        }

        if (tableDepth > 0) {
          if (tableDepth > 1) {
            write(" ");
            return;
          }
          if (tag === "tr") {
            rows.push([]);
          } else if (tag === "td" || tag === "th") {
            cell = "";
            const rowspan = span(el.getAttribute("rowspan"));
            const colspan = span(el.getAttribute("colspan"));
            el.onEndTag(() => {
              rows.at(-1)?.push({ text: clean(cell ?? "").replace(/\|/g, "\\|"), rowspan, colspan });
              cell = null;
            });
          } else if (tag === "caption") {
            cell = "";
            inCaption = true;
            el.onEndTag(() => {
              caption = clean(cell ?? "");
              cell = null;
              inCaption = false;
            });
          } else if (cell !== null && !inCaption && (BLOCK_TAGS.has(tag) || tag === "div")) {
            cell += " ";
          }
          return;
        }

        if (BLOCK_TAGS.has(tag)) {
          flush();
          const level = /^h([1-6])$/.exec(tag)?.[1];
          if (level) {
            lineHeading = Number(level);
            line = `${"#".repeat(lineHeading)} `;
          } else if (tag === "li" || tag === "dd") {
            line = "- ";
          }
          el.onEndTag(flush);
        } else if (tag === "div" || tag === "ul" || tag === "ol" || tag === "dl") {
          flush();
        }
      },
    })
    .onDocument({
      text(chunk) {
        write(decodeEntities(chunk.text));
      },
    });

  const response = typeof html === "string" ? new Response(html) : html;
  await rewriter.transform(response).arrayBuffer();
  flush();

  const markdown = dropSkippedSections(blocks)
    .map((b) => b.text)
    .join("\n");
  for (const [text, title] of linkTexts) if (!linkTitles.has(text)) linkTitles.set(text, title);
  return { markdown, links: linkTitles };
}

/** The article a link points to, or null for citations, red links and non-article pages. */
function articleTitle(href: string | null, title: string | null, className: string | null): string | null {
  if (!href?.startsWith("./") || !title || href.includes("redlink=1")) return null;
  if (className?.split(/\s+/).includes("new")) return null;
  if (NON_ARTICLE_TITLE.test(title)) return null;
  return title;
}

function isSkipped(tag: string, className: string | null): boolean {
  if (SKIPPED_TAGS.has(tag)) return true;
  if (!className) return false;
  const classes = className.split(/\s+/);
  return SKIPPED_CLASSES.some((c) => classes.includes(c));
}

function dropSkippedSections(blocks: Block[]): Block[] {
  const kept: Block[] = [];
  let skippingLevel: number | null = null;
  for (const block of blocks) {
    if (block.heading !== undefined) {
      if (skippingLevel !== null && block.heading > skippingLevel) continue;
      skippingLevel = SKIPPED_SECTIONS.test(block.text.replace(/^#+\s*/, "")) ? block.heading : null;
    }
    if (skippingLevel === null) kept.push(block);
  }
  return kept;
}

function span(value: string | null): number {
  const n = Number(value);
  return Number.isInteger(n) && n > 1 ? Math.min(n, MAX_SPAN) : 1;
}

/** Lays cells out on a grid, repeating spanned cells so every row stands alone. */
function resolveSpans(rows: Cell[][]): string[][] {
  const grid: string[][] = [];
  rows.forEach((row, r) => {
    grid[r] ??= [];
    let col = 0;
    for (const cell of row) {
      while (grid[r]![col] !== undefined) col++;
      for (let dr = 0; dr < cell.rowspan && r + dr < rows.length; dr++) {
        grid[r + dr] ??= [];
        for (let dc = 0; dc < cell.colspan; dc++) grid[r + dr]![col + dc] = cell.text;
      }
      col += cell.colspan;
    }
  });
  return grid.map((row) => Array.from(row, (c) => c ?? ""));
}

function renderTable(rows: Cell[][]): string {
  const filled = resolveSpans(rows).filter((row) => row.some((c) => c));
  if (filled.length === 0) return "";
  const width = Math.max(...filled.map((row) => row.length));
  const line = (row: string[]) => `| ${Array.from({ length: width }, (_, i) => row[i] ?? "").join(" | ")} |`;
  const [header, ...body] = filled;
  return [line(header!), line(Array(width).fill("---")), ...body.map(line)].join("\n");
}

/** Wikipedia's MathML carries the TeX source; `{\displaystyle x}` becomes `x`. */
function mathSource(alttext: string): string {
  const match = /^\{\\(?:displaystyle|textstyle)\s*([\s\S]*)\}$/.exec(alttext.trim());
  return (match?.[1] ?? alttext).trim();
}

function clean(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

const NAMED_ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** HTMLRewriter hands over text as written in the source, entities included. */
function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, code: string) => {
    if (code[0] === "#") {
      const n = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : entity;
    }
    return NAMED_ENTITIES[code.toLowerCase()] ?? entity;
  });
}
