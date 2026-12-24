// Content lives in JSON files in the GitHub repo. Every edit is one commit on the
// live branch, which Vercel deploys, so the history doubles as audit log and undo.
import type { Property } from "../types";
import type { BlogPost } from "../blog";
import type { SeoData } from "../seo";
import type { TextOverrides } from "../texts";

const REPO_NAME = process.env.MCP_GITHUB_REPO || "djitugo/great-bali-villas";
const BRANCH = process.env.MCP_GITHUB_BRANCH || "main";
const API = "https://api.github.com";
const MARK = "Via: Claude MCP";
const MAX_CHANGES_PER_HOUR = 30;

/** An error whose message is safe and useful to show to the person. */
export class UserError extends Error {}

export interface Content {
  properties: Property[];
  posts: BlogPost[];
  seo: SeoData;
  texts: TextOverrides;
}
type Name = keyof Content;

const FILES: Record<Name, string> = {
  properties: "src/data/properties.json",
  posts: "src/data/blog.json",
  seo: "src/data/seo.json",
  texts: "src/data/texts.json",
};
const NAMES = Object.keys(FILES) as Name[];

/** Paths are relative to the repo, except /graphql. */
async function gh(path: string, init: { method?: string; body?: unknown; raw?: boolean } = {}) {
  const token = process.env.MCP_GITHUB_TOKEN;
  if (!token) throw new UserError("The server is not connected to GitHub yet (MCP_GITHUB_TOKEN is missing).");
  const res = await fetch(path === "/graphql" ? API + path : `${API}/repos/${REPO_NAME}${path}`, {
    method: init.method || "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: init.raw ? "application/vnd.github.raw+json" : "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  if (res.status === 401) throw new UserError("GitHub rejected the server's token; it has probably expired.");
  return res;
}

async function ghJson<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await gh(path, init);
  if (!res.ok) throw new Error(`GitHub ${res.status} on ${init?.method || "GET"} ${path}: ${await res.text()}`);
  return res.json() as Promise<T>;
}

type Commit = { sha: string; parents: { sha: string }[]; commit: { message: string; author: { date: string } } };

// Right after a commit GitHub can briefly still answer with the previous one. Remember
// what this instance just replaced, so a read after a write never shows old content.
const replaced = new Map<string, { by: string; at: number }>();

async function head(): Promise<string> {
  let { sha } = (await ghJson<{ object: { sha: string } }>(`/git/ref/heads/${BRANCH}`)).object;
  for (let r = replaced.get(sha); r && Date.now() - r.at < 60_000; r = replaced.get(sha)) sha = r.by;
  return sha;
}

async function readRaw(name: Name, sha: string): Promise<string> {
  const res = await gh(`/contents/${FILES[name]}?ref=${sha}`, { raw: true });
  if (!res.ok) throw new Error(`GitHub ${res.status} reading ${FILES[name]}`);
  return res.text();
}

async function readAt(sha: string) {
  const raw = await Promise.all(NAMES.map((n) => readRaw(n, sha)));
  const content = Object.fromEntries(NAMES.map((n, i) => [n, JSON.parse(raw[i])])) as unknown as Content;
  return { content, raw: Object.fromEntries(NAMES.map((n, i) => [n, raw[i]])) as Record<Name, string> };
}

/** The current content on the live branch, including edits still being deployed. */
export const readContent = async () => (await readAt(await head())).content;

/** Refuse image paths on our own domain that don't exist in the repo. */
export async function assertLocalImages(paths: (string | undefined)[]) {
  const local = [...new Set(paths.filter((p): p is string => !!p?.startsWith("/")))];
  await Promise.all(
    local.map(async (p) => {
      const res = await gh(`/contents/public${encodeURI(p)}?ref=${encodeURIComponent(BRANCH)}`);
      if (res.status === 404) throw new UserError(`Image not found on the site: ${p}`);
    })
  );
}

const recentCommits = (sha: string, query: string) => ghJson<Commit[]>(`/commits?sha=${sha}&${query}`);
const summaryOf = (c: Commit) => c.commit.message.split("\n")[0];
const authorOf = (c: Commit) => c.commit.message.match(/Via: Claude MCP \((.+)\)/)?.[1] ?? null;

const COMMIT = `mutation ($input: CreateCommitOnBranchInput!) {
  createCommitOnBranch(input: $input) { commit { oid } }
}`;

/**
 * Apply `change` to the live content and commit it. GitHub only accepts the commit if
 * the branch is still at the version we read (expectedHeadOid); otherwise re-read and
 * re-apply, so two people saving at once never overwrite each other.
 */
export async function commitChange(
  who: string,
  summary: string,
  change: (c: Content) => void,
  binaries: { path: string; data: Buffer }[] = []
): Promise<{ id: string }> {
  for (let attempt = 0; attempt < 6; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, attempt * 300 + Math.random() * 500));
    const sha = await head();
    const since = new Date(Date.now() - 3600_000).toISOString();
    const [{ content, raw }, recent] = await Promise.all([
      readAt(sha),
      recentCommits(sha, `since=${since}&per_page=100`),
    ]);
    if (recent.filter((c) => authorOf(c)).length >= MAX_CHANGES_PER_HOUR)
      throw new UserError(
        `Limit of ${MAX_CHANGES_PER_HOUR} changes per hour reached (each one rebuilds the site). Try again later, and put several edits in one call.`
      );

    change(content);

    const additions = NAMES.map((n) => ({
      path: FILES[n],
      before: raw[n],
      after: JSON.stringify(content[n], null, 2) + (raw[n].endsWith("\n") ? "\n" : ""),
    }))
      .filter((f) => f.after !== f.before)
      .map((f) => ({ path: f.path, contents: Buffer.from(f.after).toString("base64") }))
      .concat(binaries.map((b) => ({ path: b.path, contents: b.data.toString("base64") })));
    if (!additions.length) throw new UserError("Nothing to change: the site already has these values.");

    const { data, errors } = await ghJson<{
      data?: { createCommitOnBranch: { commit: { oid: string } } | null };
      errors?: { type?: string; message: string }[];
    }>("/graphql", {
      method: "POST",
      body: {
        query: COMMIT,
        variables: {
          input: {
            branch: { repositoryNameWithOwner: REPO_NAME, branchName: BRANCH },
            expectedHeadOid: sha,
            message: { headline: summary.replace(/\s+/g, " ").slice(0, 120), body: `${MARK} (${who})` },
            fileChanges: { additions },
          },
        },
      },
    });
    const oid = data?.createCommitOnBranch?.commit.oid;
    if (oid) {
      replaced.set(sha, { by: oid, at: Date.now() });
      return { id: oid.slice(0, 10) };
    }
    // Someone committed in between. GitHub reports this as STALE_DATA or, when both land
    // at the same moment, as FORBIDDEN with "is at <sha> but expected <sha>".
    const moved = errors?.some((e) => e.type === "STALE_DATA" || /but expected [0-9a-f]{40}/.test(e.message));
    if (!moved) throw new Error(`GitHub commit failed: ${JSON.stringify(errors)}`);
  }
  throw new UserError("Someone else is editing right now. Try again in a minute.");
}

export async function listChanges(limit: number) {
  const commits = await recentCommits(await head(), `per_page=${limit}`);
  return commits.map((c) => ({
    id: c.sha.slice(0, 10),
    date: c.commit.author.date,
    summary: summaryOf(c),
    by: authorOf(c) ?? "developer",
    can_undo: !!authorOf(c),
  }));
}

export async function deployStatus() {
  const sha = await head();
  const res = await gh(`/commits/${sha}/status`);
  const state = res.ok ? ((await res.json()) as { state: string; total_count: number }) : null;
  const meaning: Record<string, string> = {
    success: "Live: the site shows the latest change.",
    pending: "Publishing: usually takes one to three minutes.",
    failure: "The latest change failed to build, so the site still shows the previous version. Undo that change or contact the developer.",
  };
  const key = !state ? "" : state.state === "error" ? "failure" : state.state;
  return { latest_change: sha.slice(0, 10), status: meaning[key] || "Unknown: GitHub did not report a status." };
}

// Undo works per item (one villa, one article, one text), so later edits to other
// items survive.
type Items = Record<string, unknown>;

function toItems(c: Content): Items {
  const out: Items = {};
  for (const p of c.properties) out[`villa ${p.slug}`] = p;
  for (const p of c.posts) out[`article ${p.slug}`] = p;
  out["site settings"] = c.seo.site;
  for (const [k, v] of Object.entries(c.seo.pages)) out[`seo ${k}`] = v;
  for (const r of c.seo.redirects) out[`redirect ${r.from}`] = r;
  for (const lang of ["en", "id"] as const)
    for (const [k, v] of Object.entries(c.texts[lang])) out[`text ${lang} ${k}`] = v;
  return out;
}

function setItem(c: Content, key: string, value: unknown) {
  const [kind, id, textKey] = key.split(" ");
  const inList = <T,>(list: T[], idOf: (x: T) => string) => {
    const i = list.findIndex((x) => idOf(x) === id);
    if (value === undefined) {
      if (i >= 0) list.splice(i, 1);
    } else if (i >= 0) list[i] = value as T;
    else list.push(value as T);
  };
  const inMap = (map: Record<string, unknown>, k: string) => {
    if (value === undefined) delete map[k];
    else map[k] = value;
  };
  if (kind === "villa") inList(c.properties, (p) => p.slug);
  else if (kind === "article") inList(c.posts, (p) => p.slug);
  else if (kind === "redirect") inList(c.seo.redirects, (r) => r.from);
  else if (kind === "site") c.seo.site = value as SeoData["site"];
  else if (kind === "seo") inMap(c.seo.pages, id);
  else inMap(c.texts[id as "en" | "id"], textKey);
}

export async function undoChange(who: string, id: string) {
  const res = await gh(`/commits/${id}`);
  if (!res.ok) throw new UserError(`No change with id ${id}. Use list_changes to find it.`);
  const target = (await res.json()) as Commit;
  if (!authorOf(target)) throw new UserError("Only changes made through this connector can be undone here.");
  const [before, after] = await Promise.all([readAt(target.parents[0].sha), readAt(target.sha)]);
  const a = toItems(before.content);
  const b = toItems(after.content);
  const same = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y);
  const touched = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => !same(a[k], b[k]));
  if (!touched.length) throw new UserError("That change only added an image, so there is nothing to undo.");
  const result = await commitChange(who, `Undo: ${summaryOf(target)}`, (c) => {
    const now = toItems(c);
    const clash = touched.filter((k) => !same(now[k], b[k]));
    if (clash.length) throw new UserError(`These were edited again later, undo that newer change first: ${clash.join(", ")}`);
    for (const k of touched) setItem(c, k, a[k]);
  });
  return { ...result, restored: touched };
}
