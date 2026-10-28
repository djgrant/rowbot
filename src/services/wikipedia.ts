/**
 * Looks up Wikipedia articles so the SQL model can work from facts rather than memory.
 */

import { wikipediaHtmlToMarkdown } from "./wikipedia-markdown.ts";

const API_URL = "https://en.wikipedia.org/w/api.php";
const HTML_URL = "https://en.wikipedia.org/api/rest_v1/page/html/";
// Wikimedia asks API clients to identify themselves: https://meta.wikimedia.org/wiki/User-Agent_policy
const USER_AGENT = "RowBot/1.0 (https://github.com/djgrant/rowbot)";
const MAX_TERMS = 3;
/** A follow-up on the same topic adds at most this many searches to the articles carried over. */
const MAX_FOLLOW_UP_TERMS = 2;
const MAX_ARTICLES = 4;
const MAX_CHARS_PER_ARTICLE = 10000;
const TIMEOUT_MS = 3000;

export interface WikipediaArticle {
  title: string;
  url: string;
  text: string;
  /** Article titles keyed by text that refers to them. */
  links: Map<string, string>;
}

export type TopicRelation = "same" | "new" | "none";

export interface TermChoice {
  topic: TopicRelation;
  terms: string[];
}

/** Parses the term model's output: a SAME/NEW/NONE line, then one search term per line. */
export function parseTermChoice(output: string): TermChoice {
  const lines = output
    .split("\n")
    .map((line) => line.replace(/[\u0000-\u001f]/g, "").replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").replace(/^["']|["']$/g, "").trim())
    .filter((line) => line && !/^```/.test(line));
  const marker = lines[0]?.toUpperCase();
  const topic: TopicRelation = marker === "SAME" ? "same" : marker === "NONE" ? "none" : "new";
  if (topic === "none") return { topic, terms: [] };
  const terms = [...new Set(marker === "SAME" || marker === "NEW" ? lines.slice(1) : lines)];
  return { topic, terms: terms.slice(0, topic === "same" ? MAX_FOLLOW_UP_TERMS : MAX_TERMS) };
}

/**
 * Titles to fetch: articles carried over from the conversation first, since they
 * hold the topic's data, then new searches in whatever room is left.
 */
export function articlesToFetch(choice: TermChoice, carriedTitles: string[]): string[] {
  const carried = choice.topic === "same" ? carriedTitles : [];
  return [...new Set([...carried, ...choice.terms])].slice(0, MAX_ARTICLES);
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
  const converted = await wikipediaHtmlToMarkdown(html);
  const text = trimToLength(converted.markdown);
  return text ? { title: page.title, url: page.fullurl, text, links: converted.links } : null;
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

export function wikipediaUrl(title: string): string {
  return `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`;
}

/**
 * Wikipedia URLs keyed by lower-cased text that refers to them, across articles in priority order.
 * Case is ignored because the model rarely matches the article's capitalisation.
 */
export function linkIndex(articles: WikipediaArticle[]): Map<string, string> {
  const index = new Map<string, string>();
  const add = (text: string, url: string) => {
    const key = text.toLowerCase();
    if (!index.has(key)) index.set(key, url);
  };
  for (const article of articles) add(article.title, article.url);
  for (const article of articles) {
    for (const [text, title] of article.links) add(text, wikipediaUrl(title));
  }
  return index;
}

// Years, counts and dates would link to pages like "2026 in science".
const UNLINKABLE = /^[\d\s.,:;%/+–—-]*$/;

/** Links for the string cells that exactly match text the articles linked. */
export function cellLinks(tables: Record<string, { rows: Array<Record<string, unknown>> }>, index: Map<string, string>) {
  const links: Record<string, string> = {};
  if (index.size === 0) return links;
  for (const { rows } of Object.values(tables)) {
    for (const row of rows) {
      for (const [column, value] of Object.entries(row)) {
        if (column.startsWith("_") || typeof value !== "string") continue;
        const text = value.trim();
        if (text.length < 2 || UNLINKABLE.test(text) || links[text]) continue;
        const url = index.get(text.toLowerCase());
        if (url) links[text] = url;
      }
    }
  }
  return links;
}
