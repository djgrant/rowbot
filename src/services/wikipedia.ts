/**
 * Looks up Wikipedia articles so the SQL model can work from facts rather than memory.
 */

import { wikipediaHtmlToMarkdown } from "./wikipedia-markdown.ts";

const API_URL = "https://en.wikipedia.org/w/api.php";
const HTML_URL = "https://en.wikipedia.org/api/rest_v1/page/html/";
// Wikimedia asks API clients to identify themselves: https://meta.wikimedia.org/wiki/User-Agent_policy
const USER_AGENT = "RowBot/1.0 (https://github.com/djgrant/rowbot)";
const MAX_TERMS = 3;
const MAX_CHARS_PER_ARTICLE = 10000;
const TIMEOUT_MS = 3000;

export interface WikipediaArticle {
  title: string;
  url: string;
  text: string;
}

/** Parses the term model's output: one search term per line, or NONE. */
export function parseSearchTerms(output: string): string[] {
  const terms = output
    .split("\n")
    .map((line) => line.replace(/[\u0000-\u001f]/g, "").replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").replace(/^["']|["']$/g, "").trim())
    .filter((line) => line && line.toUpperCase() !== "NONE" && !/^```/.test(line));
  return [...new Set(terms)].slice(0, MAX_TERMS);
}

/** Fetches the top article for each term. Lookups that fail or time out are skipped. */
export async function fetchArticles(terms: string[], fetchImpl: typeof fetch = fetch): Promise<WikipediaArticle[]> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  const results = await Promise.allSettled(terms.map((term) => fetchTopArticle(term, fetchImpl, signal)));
  const seen = new Set<string>();
  const articles: WikipediaArticle[] = [];
  for (const result of results) {
    if (result.status === "rejected") {
      console.warn("Wikipedia lookup failed", result.reason);
      continue;
    }
    const article = result.value;
    if (!article || seen.has(article.title)) continue;
    seen.add(article.title);
    articles.push(article);
  }
  return articles;
}

async function fetchTopArticle(
  term: string,
  fetchImpl: typeof fetch,
  signal: AbortSignal,
): Promise<WikipediaArticle | null> {
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    formatversion: "2",
    generator: "search",
    gsrsearch: term,
    gsrlimit: "1",
    prop: "info",
    inprop: "url",
    redirects: "1",
  });
  const init = { headers: { "User-Agent": USER_AGENT }, signal };
  const search = await fetchImpl(`${API_URL}?${params}`, init);
  if (!search.ok) throw new Error(`Wikipedia search failed (${search.status})`);
  const data = (await search.json()) as { query?: { pages?: Array<{ title?: string; fullurl?: string }> } };
  const page = data.query?.pages?.[0];
  if (!page?.title || !page.fullurl) return null;

  // Rendered HTML keeps the tables and infoboxes that plain-text extracts drop.
  const html = await fetchImpl(HTML_URL + encodeURIComponent(page.title.replace(/ /g, "_")), init);
  if (!html.ok) throw new Error(`Wikipedia page fetch failed (${html.status})`);
  const text = trimToLength(await wikipediaHtmlToMarkdown(html));
  return text ? { title: page.title, url: page.fullurl, text } : null;
}

/** Cuts at a line boundary near the length cap. */
function trimToLength(text: string): string {
  if (text.length <= MAX_CHARS_PER_ARTICLE) return text;
  const cut = text.lastIndexOf("\n", MAX_CHARS_PER_ARTICLE);
  return text.slice(0, cut > MAX_CHARS_PER_ARTICLE / 2 ? cut : MAX_CHARS_PER_ARTICLE);
}

export function formatArticles(articles: WikipediaArticle[]): string {
  return articles.map((a) => `### ${a.title}\n${a.text}`).join("\n\n");
}
