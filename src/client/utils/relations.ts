// Draws the tables that link to each other as one picture of how their things
// connect: users to roles to permissions, or problems to the people who posed them.
// The tables stay as they are in the table view; this is a projection of them.

import type { DbSnapshot, ForeignKey } from '../../types';
import { humanize, isPanel, sentence, type InfographicDesign, type RelationLayer, type RelationLink, type RelationNode } from './infographic';

type Table = DbSnapshot[string];
type Row = Record<string, any>;
interface Column {
  name: string;
  type: string;
  pk?: number;
}

/** Links between the things in two tables, read from a link table or a child's foreign key. */
interface Relation {
  from: string;
  to: string;
  links: RelationLink[];
  /** The link table, which is drawn as part of the picture rather than on its own. */
  via?: string;
}

const MAX_NODES = 16;
// A grid of two kinds reads well up to this many on each side; more, and lines are clearer.
const MAX_GRID_SIDE = 12;
// A kind of link, like read or write, has few values and short names.
const MAX_LINK_KINDS = 6;
const MAX_LINK_KIND_LENGTH = 18;
// A description long enough to say what a thing is.
const NOTE_LENGTH = 20;
// Room for a grid: its row names, then a column for each thing across the top.
const GRID_LABEL_WIDTH = 170;
const GRID_COLUMN = 44;
// Room for a network: a column of names per kind, with space between for the lines.
const NETWORK_COLUMN = 150;
const NETWORK_GAP = 70;
const WIDE_LAYERS = 3;
const DATE = /^(\d{4}|\d{4}-\d{2}(-\d{2})?|\d{1,2} \w+ \d{4})$/;

const text = (value: unknown) => (value == null ? '' : String(value).trim());
const visible = (schema: Column[]) => schema.filter((c) => !c.name.startsWith('_'));
const isId = (col: Column) => /(^id$|_id$|^id_)/i.test(col.name) || (!!col.pk && /int/i.test(col.type));

/** The column other tables point at, or the one that names each row. */
function keyColumn(name: string, tables: DbSnapshot): string | undefined {
  for (const t of Object.values(tables)) {
    const fk = t.foreignKeys?.find((f) => f.table === name);
    if (fk) return fk.to;
  }
  const schema = tables[name]!.schema as Column[];
  return schema.find((c) => c.pk)?.name ?? labelColumn(name, tables);
}

/** The column a row is called by: a name, or else the first short text. */
function labelColumn(name: string, tables: DbSnapshot): string | undefined {
  const t = tables[name]!;
  const fks = new Set(t.foreignKeys?.map((f) => f.from));
  const texts = visible(t.schema).filter((c) => !fks.has(c.name) && !isId(c) && t.rows.some((r) => typeof r[c.name] === 'string'));
  return (texts.find((c) => /^(name|title|label|term)$/i.test(c.name)) ?? texts[0])?.name;
}

/** Each row of a table as a thing to draw, keyed as other tables refer to it. */
function nodesOf(name: string, tables: DbSnapshot): RelationNode[] {
  const t = tables[name]!;
  const key = keyColumn(name, tables);
  const label = labelColumn(name, tables) ?? key;
  if (!key || !label) return [];
  const fks = new Set(t.foreignKeys?.map((f) => f.from));
  const notes = visible(t.schema).filter((c) => c.name !== key && c.name !== label && !fks.has(c.name));
  return t.rows.map((row) => ({
    key: text(row[key]),
    label: text(row[label]) || text(row[key]),
    note: notes.map((c) => text(row[c.name])).find((v) => v.length >= NOTE_LENGTH),
  }));
}

/** A short text column with few values, like read or write, names the kind of each link. */
function linkKind(t: Table, fks: ForeignKey[]): string | undefined {
  const taken = new Set(fks.map((f) => f.from));
  return visible(t.schema).find((c) => {
    if (taken.has(c.name)) return false;
    const values = t.rows.map((r) => text(r[c.name])).filter(Boolean);
    return values.length && new Set(values).size <= MAX_LINK_KINDS && values.every((v) => v.length <= MAX_LINK_KIND_LENGTH && isNaN(Number(v)));
  })?.name;
}

/** A table that only pairs up the rows of two others, with nothing to measure. */
function isLinkTable(t: Table, fks: ForeignKey[]): boolean {
  if (fks.length < 2) return false;
  const taken = new Set(fks.map((f) => f.from));
  return !visible(t.schema).some((c) => !taken.has(c.name) && t.rows.some((r) => typeof r[c.name] === 'number'));
}

function relationsOf(tables: DbSnapshot): Relation[] {
  const relations: Relation[] = [];
  for (const [name, t] of Object.entries(tables)) {
    const fks = (t.foreignKeys ?? []).filter((f) => tables[f.table] && f.table !== name);
    if (isLinkTable(t, fks)) {
      const [a, b] = fks;
      if (a!.table === b!.table) continue;
      const kind = linkKind(t, fks);
      relations.push({
        from: a!.table,
        to: b!.table,
        via: name,
        links: t.rows
          .map((r) => ({ from: text(r[a!.from]), to: text(r[b!.from]), label: kind ? text(r[kind]) || undefined : undefined }))
          .filter((l) => l.from && l.to),
      });
    } else if (fks.length) {
      // A child points at its parent: each person in one department. A table keyed by its foreign key,
      // like a country's GDP, only adds columns to its parent, and links nothing new.
      const key = keyColumn(name, tables);
      if (!key || fks.some((f) => f.from === key)) continue;
      for (const fk of fks) {
        const links = t.rows.map((r) => ({ from: text(r[key]), to: text(r[fk.from]) })).filter((l) => l.from && l.to && l.from !== l.to);
        // Only parents that gather several children make a picture worth drawing.
        const parents = new Set(links.map((l) => l.to));
        if (parents.size < links.length) relations.push({ from: name, to: fk.table, links });
      }
    }
  }
  return relations.filter((r) => r.links.length);
}

/** The longest run of kinds joined end to end, like users, roles, permissions. */
function longestChain(relations: Relation[]): Relation[] {
  let best: Relation[] = [];
  const walk = (at: string, used: Relation[], seen: Set<string>) => {
    if (used.length > best.length) best = used;
    for (const r of relations) {
      if (used.includes(r)) continue;
      const next = r.from === at ? r.to : r.to === at ? r.from : null;
      if (next && !seen.has(next)) walk(next, [...used, r], new Set([...seen, next]));
    }
  };
  for (const r of relations) {
    walk(r.to, [r], new Set([r.from, r.to]));
    walk(r.from, [r], new Set([r.from, r.to]));
  }
  return best;
}

/** The kinds along a chain, facing the way most of its links point. */
function orient(chain: Relation[]): { kinds: string[]; links: RelationLink[][] } {
  const start = chain.length === 1 ? chain[0]!.from : [chain[0]!.from, chain[0]!.to].find((k) => k !== chain[1]!.from && k !== chain[1]!.to)!;
  const kinds = [start];
  const links: RelationLink[][] = [];
  for (const r of chain) {
    const forward = r.from === kinds.at(-1);
    kinds.push(forward ? r.to : r.from);
    links.push(forward ? r.links : r.links.map((l) => ({ ...l, from: l.to, to: l.from })));
  }
  const forwards = chain.filter((r, i) => r.from === kinds[i]).length;
  if (forwards * 2 >= chain.length) return { kinds, links };
  return { kinds: [...kinds].reverse(), links: [...links].reverse().map((ls) => ls.map((l) => ({ ...l, from: l.to, to: l.from }))) };
}

/** Orders each column by where its links lead, so lines cross as little as they can. */
function untangle(layers: RelationLayer[], links: RelationLink[][]): RelationLayer[] {
  const sorted = layers.map((l) => [...l.nodes]);
  const sortBy = (i: number, neighbours: RelationNode[], edges: Array<[string, string]>) => {
    const at = new Map(neighbours.map((n, k) => [n.key, k]));
    const mean = new Map(
      sorted[i]!.map((n) => {
        const ks = edges.filter(([mine]) => mine === n.key).map(([, other]) => at.get(other)).filter((k): k is number => k !== undefined);
        return [n.key, ks.length ? ks.reduce((a, b) => a + b, 0) / ks.length : Infinity];
      }),
    );
    sorted[i] = sorted[i]!.map((n, k) => ({ n, k })).sort((a, b) => mean.get(a.n.key)! - mean.get(b.n.key)! || a.k - b.k).map((x) => x.n);
  };
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 1; i < sorted.length; i++) sortBy(i, sorted[i - 1]!, links[i - 1]!.map((l) => [l.to, l.from]));
    for (let i = sorted.length - 2; i >= 0; i--) sortBy(i, sorted[i + 1]!, links[i]!.map((l) => [l.from, l.to]));
  }
  return layers.map((l, i) => ({ ...l, nodes: sorted[i]! }));
}

const given = (t: Table | undefined, key: string) => {
  const v = t?.rows[0]?.[key];
  return typeof v === 'string' && v.trim() ? v.trim() : undefined;
};

const list = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

function chainDesign(chain: Relation[], tables: DbSnapshot): InfographicDesign {
  const { kinds, links } = orient(chain);
  let layers: RelationLayer[] = kinds.map((kind, i) => {
    const own = nodesOf(kind, tables);
    // Things a link names that their own table leaves out are still drawn.
    const named = new Set(own.map((n) => n.key));
    const linked = [...(links[i - 1]?.map((l) => l.to) ?? []), ...(links[i]?.map((l) => l.from) ?? [])];
    const extra = [...new Set(linked.filter((k) => !named.has(k)))].map((key) => ({ key, label: key }));
    return { name: humanize(kind), nodes: [...own, ...extra].slice(0, MAX_NODES) };
  });
  layers = untangle(layers, links);
  const via = chain.map((r) => r.via).filter((v): v is string => !!v);
  // A link table's headline is the picture's; a kind's own headline stays with its own panel.
  const titled = via.map((v) => tables[v]).find((t) => given(t, '_title'));
  const grid = layers.length === 2 && !!chain[0]!.via && layers.every((l) => l.nodes.length <= MAX_GRID_SIDE);
  const names = kinds.map((k) => sentence(k).toLowerCase());
  return {
    table: `relation:${kinds.join('>')}`,
    sources: [...new Set([...kinds, ...via])],
    title: given(titled, '_title') ?? sentence(list(names)),
    subtitle: given(titled, '_subtitle') ?? `How each of the ${list(names)} connect`,
    kind: grid ? 'grid' : 'network',
    measure: null,
    hero: null,
    stats: [],
    items: layers.flatMap((l) => l.nodes.map((n) => ({ label: n.label, value: null, display: '', ratio: 1, details: [] }))),
    wide: !grid && layers.length >= WIDE_LAYERS,
    minWidth: grid
      ? GRID_LABEL_WIDTH + layers[1]!.nodes.length * GRID_COLUMN
      : layers.length * NETWORK_COLUMN + (layers.length - 1) * NETWORK_GAP,
    layers,
    links,
  };
}

/** The base table whose rows a column's values name, so its things can say what they are. */
function tableOfKeys(values: string[], tables: DbSnapshot): string | undefined {
  let best: { name: string; hits: number } | undefined;
  for (const name of Object.keys(tables)) {
    if (isPanel(name)) continue;
    const keys = new Set(nodesOf(name, tables).flatMap((n) => [n.key, n.label]));
    const hits = values.filter((v) => keys.has(v)).length;
    if (hits * 2 >= values.length && hits > (best?.hits ?? 0)) best = { name, hits };
  }
  return best?.name;
}

/**
 * A panel of paths through linked tables, one row per path, as a network or a grid:
 * (user, role, permission) rows become columns of users, roles and permissions with a line for each link.
 */
export function designPaths(table: string, schema: Column[], rows: Row[], kind: 'network' | 'grid', tables: DbSnapshot): InfographicDesign {
  // Dates aren't things a reader follows a link to; a path through them says nothing a timeline wouldn't.
  const columns = visible(schema).filter((c) => !rows.every((r) => DATE.test(text(r[c.name]))));
  // Sentences describe the thing before them rather than being things themselves.
  const describes = (c: Column) => {
    const values = rows.map((r) => text(r[c.name])).filter(Boolean);
    return values.reduce((sum, v) => sum + v.length, 0) / (values.length || 1) > NOTE_LENGTH * 1.5;
  };
  // A grid's third column, if any, is the kind of each link.
  let path = kind === 'grid' ? columns.slice(0, 2) : columns.filter((c) => !describes(c));
  const kindCol = kind === 'grid' ? columns[2]?.name : undefined;
  const notes = new Map<string, string>();
  columns.forEach((c, i) => {
    const thing = columns[i - 1];
    if (kind === 'network' && thing && describes(c) && !describes(thing)) for (const r of rows) notes.set(text(r[thing.name]), text(r[c.name]));
  });
  // A column whose links follow from the one before last, like every colour of a phone sold in every
  // region the phone is, is a cross product rather than links of its own: stop before it.
  const valuesBy = (by: Column, of: Column) => {
    const sets = new Map<string, Set<string>>();
    for (const r of rows) sets.set(text(r[by.name]), (sets.get(text(r[by.name])) ?? new Set()).add(text(r[of.name])));
    return sets;
  };
  const same = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every((v) => b.has(v));
  for (let i = 2; i < path.length; i++) {
    const viaParent = valuesBy(path[i - 2]!, path[i]!);
    const viaThing = valuesBy(path[i - 1]!, path[i]!);
    const inherited = rows.every((r) => {
      const parent = viaParent.get(text(r[path[i - 2]!.name]))!;
      return parent.size > 1 && same(parent, viaThing.get(text(r[path[i - 1]!.name]))!);
    });
    if (inherited) {
      path = path.slice(0, i);
      break;
    }
  }
  let layers: RelationLayer[] = path.map((col) => {
    const values = [...new Set(rows.map((r) => text(r[col.name])).filter(Boolean))];
    const source = tableOfKeys(values, tables);
    const known = new Map(source ? nodesOf(source, tables).flatMap((n) => [[n.key, n], [n.label, n]] as const) : []);
    // The query names each column for its part in the path: predator and prey, both species.
    return {
      name: humanize(col.name),
      nodes: values.slice(0, MAX_NODES).map((v) => ({ key: v, label: known.get(v)?.label ?? v, note: notes.get(v) ?? known.get(v)?.note })),
    };
  });
  const links: RelationLink[][] = path.slice(1).map((col, i) => {
    const seen = new Set<string>();
    return rows.flatMap((r) => {
      const from = text(r[path[i]!.name]);
      const to = text(r[col.name]);
      const key = `${from}\u0000${to}`;
      if (!from || !to || seen.has(key)) return [];
      seen.add(key);
      return [{ from, to, label: kindCol ? text(r[kindCol]) || undefined : undefined }];
    });
  });
  layers = untangle(layers, links);
  const grid = kind === 'grid' && layers.length === 2;
  return {
    table,
    title: given({ schema, rows }, '_title') ?? sentence(list(layers.map((l) => l.name.toLowerCase()))),
    subtitle: given({ schema, rows }, '_subtitle'),
    kind: grid ? 'grid' : 'network',
    measure: null,
    hero: null,
    stats: [],
    items: layers.flatMap((l) => l.nodes.map((n) => ({ label: n.label, value: null, display: '', ratio: 1, details: [] }))),
    wide: !grid && layers.length >= WIDE_LAYERS,
    minWidth: grid ? GRID_LABEL_WIDTH + layers[1]!.nodes.length * GRID_COLUMN : layers.length * NETWORK_COLUMN + (layers.length - 1) * NETWORK_GAP,
    layers,
    links,
  };
}

/**
 * Pictures of how the tables' things link up, and the tables they take the place of:
 * link tables, and tables of things with nothing to say beyond their names.
 */
export function designRelations(tables: DbSnapshot): { designs: InfographicDesign[]; drawn: Set<string> } {
  let relations = relationsOf(tables);
  const designs: InfographicDesign[] = [];
  while (relations.length) {
    const chain = longestChain(relations);
    designs.push(chainDesign(chain, tables));
    relations = relations.filter((r) => !chain.includes(r));
  }
  const drawn = new Set<string>();
  for (const d of designs) {
    for (const name of d.sources ?? []) {
      const t = tables[name]!;
      const fks = (t.foreignKeys ?? []).filter((f) => tables[f.table]);
      if (isLinkTable(t, fks)) drawn.add(name);
      // A table of names alone is all in the picture.
      const key = keyColumn(name, tables);
      const label = labelColumn(name, tables);
      const said = visible(t.schema).filter((c) => c.name !== key && c.name !== label && !fks.some((f) => f.from === c.name) && !isId(c));
      if (!said.length) drawn.add(name);
    }
  }
  return { designs, drawn };
}
