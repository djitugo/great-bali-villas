import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { BlogPost } from "../blog";
import { AREA_COORDS } from "../geo";
import { postSeoDefaults, resolveSeo, STATIC_PAGES, villaSeoDefaults, type ResolvedSeo } from "../seo";
import { DEFAULT_TEXTS } from "../texts";
import type { Property } from "../types";
import { fetchImage } from "./image";
import {
  assertLocalImages,
  commitChange,
  deployStatus,
  listChanges,
  readContent,
  undoChange,
  UserError,
  type Content,
} from "./store";

const INSTRUCTIONS = `Manages greatbalivillas.com, the website of Great Bali Villas (private villa rental and villa management in Bali).

How it works: every change is published to the live site within one to three minutes and is kept in a history. publish_status shows whether it is live, undo_change reverses it.
Each write rebuilds the site, so group related edits into one call; the write tools accept lists.

House style: warm, concise British-leaning English, no em dashes. Site texts exist in English (en) and Indonesian (id); keep both in step. Villa facts (bedrooms, prices, facilities, location) must come from the person or from existing data.

SEO: titles up to about 60 characters and descriptions of about 70 to 160 characters display in full in Google. seo_audit lists what needs work.

Not editable here: layout and design, contact details, and the package tables on the villa management page. Those are in the code, with the developer.`;

const PAGE_SIZE = 50;
const slugSchema = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "lowercase words joined by dashes").max(100);
const imageSchema = z
  .string()
  .max(500)
  .regex(
    /^(?:\/[\w\-./]+\.(?:webp|jpe?g|png)|https:\/\/a0\.muscache\.com\/[^\s"'<>]+)$/i,
    "an image path on this site (from add_image) or an a0.muscache.com photo already used by a villa"
  )
  .refine((s) => !s.includes(".."), "invalid path");
const dateSchema = z.iso.date();

const villaFields = {
  name: z.string().min(3).max(120),
  description: z.string().max(6000).describe("Plain text, paragraphs separated by a blank line"),
  features: z.array(z.string().min(1).max(60)).max(80),
  images: z.array(imageSchema).min(1).max(100).describe("Full list in display order; the first is the cover"),
  bedrooms: z.number().int().min(0).max(50).nullable(),
  bathrooms: z.number().min(0).max(50).nullable(),
  area: z.string().max(40).describe("Destination used by the filters, e.g. Canggu"),
  address: z.string().max(200),
  type: z.enum(["Private Villa", "Villa", "Room", "Bungalow", "Cottage"]),
  kind: z.enum(["rental", "longterm"]).describe("longterm villas also appear on /longterm-villa"),
  rates: z
    .object({
      daily: z.number().int().positive().nullable().optional(),
      monthly: z.number().int().positive().nullable().optional(),
      yearly: z.number().int().positive().nullable().optional(),
    })
    .describe("'Start from' prices in IDR, shown publicly. null removes one"),
  airbnb_url: z
    .string()
    .regex(/^https:\/\/www\.airbnb\.com\/rooms\/\d+$/, "https://www.airbnb.com/rooms/<number>")
    .describe("Target of the booking button"),
};

const postFields = {
  title: z.string().min(5).max(150),
  excerpt: z.string().min(20).max(600).describe("Summary shown in lists and, by default, in Google"),
  date: dateSchema.describe("YYYY-MM-DD"),
  cover: imageSchema,
  body: z
    .array(z.string().min(1).max(5000))
    .min(1)
    .max(200)
    .describe(
      "Blocks in order. A block is a paragraph, a '## Heading', a '### Subheading', or a list whose lines all start with '- '. Inline: **bold** and [text](/properties or https://...)"
    ),
};

const villaPath = (p: Property) => `/properties/${p.slug}`;
const postPath = (p: BlogPost) => `/blog/${p.slug}`;
const isLive = (p: Property) => !p.hidden && p.images.length > 0;

type PageInfo = { path: string; group: "pages" | "villas" | "articles"; seo: ResolvedSeo };

function allPages(c: Content): PageInfo[] {
  return [
    ...Object.entries(STATIC_PAGES).map(([path, d]) => ({ path, group: "pages" as const, seo: resolveSeo(path, d, c.seo) })),
    ...c.properties.filter(isLive).map((p) => ({
      path: villaPath(p),
      group: "villas" as const,
      seo: resolveSeo(villaPath(p), villaSeoDefaults(p), c.seo),
    })),
    ...c.posts.map((p) => ({
      path: postPath(p),
      group: "articles" as const,
      seo: resolveSeo(postPath(p), postSeoDefaults(p), c.seo),
    })),
  ];
}

const livePaths = (c: Content) => new Set(allPages(c).map((p) => p.path));

function seoIssues(p: PageInfo, titles: Map<string, number>, descriptions: Map<string, number>): string[] {
  const { title, description, noindex } = p.seo;
  const out: string[] = [];
  if (noindex) out.push("hidden from Google (noindex)");
  if (title.length > 60) out.push(`title is ${title.length} characters, may be cut off`);
  if (title.length < 25) out.push(`title is only ${title.length} characters`);
  if (description.length > 160) out.push(`description is ${description.length} characters, may be cut off`);
  if (description.length < 70) out.push(`description is only ${description.length} characters`);
  if (titles.get(title)! > 1) out.push("same title as another page");
  if (descriptions.get(description)! > 1) out.push("same description as another page");
  return out;
}

function find<T extends { slug: string }>(list: T[], slug: string, what: string): T {
  const item = list.find((x) => x.slug === slug);
  if (!item) throw new UserError(`No ${what} with slug "${slug}".`);
  return item;
}

function checkArea(c: Content, area: string | undefined) {
  if (!area) return;
  const known = new Set([...Object.keys(AREA_COORDS), ...c.properties.map((p) => p.area)]);
  if (!known.has(area)) throw new UserError(`Unknown area "${area}". Choose one of: ${[...known].sort().join(", ")}`);
}

function assertPathFree(c: Content, path: string) {
  const clash = c.seo.redirects.find((r) => {
    const prefix = r.from.replace(/\/:path\*$/, "");
    return r.from === path || (prefix !== r.from && (path === prefix || path.startsWith(prefix + "/")));
  });
  if (clash) throw new UserError(`${path} is currently redirected (${clash.from}). Remove that redirect first.`);
}

type VillaPatch = Partial<{ [K in keyof typeof villaFields]: z.infer<(typeof villaFields)[K]> }> & { hidden?: boolean };

function applyVilla(c: Content, p: Property, patch: VillaPatch) {
  checkArea(c, patch.area);
  const { rates, airbnb_url, hidden, images, ...rest } = patch;
  Object.assign(p, Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined)));
  if (images) {
    p.images = images;
    p.cover = images[0];
  }
  if (airbnb_url) p.url = airbnb_url;
  if (hidden !== undefined) {
    if (hidden) p.hidden = true;
    else delete p.hidden;
  }
  if (rates) {
    const merged = Object.fromEntries(Object.entries({ ...p.rates, ...rates }).filter(([, v]) => v));
    if (Object.keys(merged).length) p.rates = merged;
    else delete p.rates;
  }
}

const placeholders = (s: string) => (s.match(/\{\w+\}/g) || []).sort().join();

const PUBLISHING = "Saved. The live site updates in one to three minutes; publish_status confirms it.";
const read = { readOnlyHint: true, openWorldHint: false };
const write = { readOnlyHint: false, destructiveHint: false, openWorldHint: true };
const destructive = { readOnlyHint: false, destructiveHint: true, openWorldHint: true };

export function createServer(who: string) {
  const server = new McpServer(
    { name: "great-bali-villas", title: "Great Bali Villas website", version: "1.0.0" },
    { instructions: INSTRUCTIONS }
  );

  function tool<S extends z.ZodRawShape>(
    name: string,
    title: string,
    description: string,
    inputSchema: S,
    annotations: typeof read,
    run: (args: z.infer<z.ZodObject<S>>) => Promise<unknown>
  ) {
    const handler = async (args: unknown) => {
      try {
        const result = await run(args as z.infer<z.ZodObject<S>>);
        return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 1) }] };
      } catch (e) {
        if (!(e instanceof UserError)) console.error(`[mcp] ${name} failed for ${who}`, e);
        const text = e instanceof UserError ? e.message : "Something went wrong on the server. Nothing was published.";
        return { content: [{ type: "text" as const, text }], isError: true };
      }
    };
    server.registerTool(name, { title, description, inputSchema: z.strictObject(inputSchema), annotations }, handler);
  }

  const save = async (summary: string, change: (c: Content) => void, extra: object = {}) => ({
    ...(await commitChange(who, summary, change)),
    message: PUBLISHING,
    ...extra,
  });

  // ---- Overview -------------------------------------------------------------
  tool("site_overview", "Site overview", "Counts, fixed pages, destinations and site-wide SEO settings.", {}, read, async () => {
    const c = await readContent();
    const areas: Record<string, number> = {};
    for (const p of c.properties.filter(isLive)) areas[p.area] = (areas[p.area] || 0) + 1;
    return {
      site: "https://www.greatbalivillas.com",
      signed_in_as: who,
      fixed_pages: Object.keys(STATIC_PAGES),
      villas_live: c.properties.filter(isLive).length,
      villas_hidden: c.properties.filter((p) => !isLive(p)).length,
      villas_by_area: areas,
      articles: c.posts.length,
      redirects: c.seo.redirects.length,
      site_seo: c.seo.site,
      publishing: await deployStatus(),
    };
  });

  // ---- Villas ---------------------------------------------------------------
  tool(
    "list_villas",
    "List villas",
    `Search and filter villas, ${PAGE_SIZE} per page, in short form.`,
    {
      search: z.string().max(100).optional().describe("Words in the name, slug or address"),
      area: z.string().max(40).optional(),
      kind: z.enum(["rental", "longterm"]).optional(),
      missing: z.enum(["description", "rates"]).optional().describe("Only villas without this"),
      hidden: z.boolean().optional().describe("true lists only villas taken off the site"),
      page: z.number().int().min(1).default(1),
    },
    read,
    async ({ search, area, kind, missing, hidden, page }) => {
      const words = (search || "").toLowerCase().split(/\s+/).filter(Boolean);
      const list = (await readContent()).properties.filter(
        (p) =>
          isLive(p) === !hidden &&
          words.every((w) => `${p.name} ${p.slug} ${p.address}`.toLowerCase().includes(w)) &&
          (!area || p.area.toLowerCase() === area.toLowerCase()) &&
          (!kind || p.kind === kind) &&
          (!missing || !p[missing])
      );
      return {
        total: list.length,
        page,
        pages: Math.ceil(list.length / PAGE_SIZE),
        villas: list.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((p) => ({
          slug: p.slug,
          name: p.name,
          area: p.area,
          kind: p.kind,
          bedrooms: p.bedrooms,
          rates: p.rates,
          description_length: p.description.length,
          photos: p.images.length,
        })),
      };
    }
  );

  tool("get_villa", "Read a villa", "Everything about one villa, including how it appears in Google.", { slug: slugSchema }, read, async ({ slug }) => {
    const c = await readContent();
    const p = find(c.properties, slug, "villa");
    return { ...p, path: villaPath(p), google: resolveSeo(villaPath(p), villaSeoDefaults(p), c.seo) };
  });

  tool(
    "update_villas",
    "Update villas",
    "Change one or more villas. Only the fields given change. Lists (features, images) are replaced as a whole. hidden: true takes a villa off the site and keeps its data.",
    {
      villas: z
        .array(z.strictObject({ slug: slugSchema, ...z.object(villaFields).partial().shape, hidden: z.boolean().optional() }))
        .min(1)
        .max(50),
    },
    destructive,
    async ({ villas }) => {
      await assertLocalImages(villas.flatMap((v) => v.images || []));
      const what = villas.length === 1 ? villas[0].slug : `${villas.length} villas`;
      return save(`Update ${what}`, (c) => {
        for (const { slug, ...patch } of villas) applyVilla(c, find(c.properties, slug, "villa"), patch);
      });
    }
  );

  tool(
    "add_villa",
    "Add a villa",
    "Add a new villa page. Photos must be on the site first (add_image).",
    {
      slug: slugSchema.describe("Used in the address: /properties/<slug>. Cannot be changed later"),
      ...z.object(villaFields).partial({ rates: true, airbnb_url: true, address: true }).shape,
    },
    write,
    async ({ slug, ...fields }) => {
      await assertLocalImages(fields.images);
      return save(
        `Add villa ${slug}`,
        (c) => {
          if (c.properties.some((p) => p.slug === slug)) throw new UserError(`The slug "${slug}" is already in use.`);
          assertPathFree(c, `/properties/${slug}`);
          const p: Property = {
            slug,
            kind: fields.kind,
            name: fields.name,
            url: `https://greatbalivillas.com/properties/${slug}`,
            priceText: "",
            price: null,
            currency: "IDR",
            period: null,
            type: fields.type,
            bedrooms: null,
            bathrooms: null,
            area: fields.area,
            city: "",
            state: "Bali",
            zip: "",
            country: "Indonesia",
            address: `${fields.area}, Bali`,
            description: "",
            features: [],
            images: [],
          };
          applyVilla(c, p, fields);
          c.properties.push(p);
        },
        { path: `/properties/${slug}` }
      );
    }
  );

  // ---- Articles -------------------------------------------------------------
  tool("list_articles", "List articles", "All journal (blog) articles, newest first.", {}, read, async () =>
    (await readContent()).posts
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((p) => ({ slug: p.slug, title: p.title, date: p.date, words: p.body.join(" ").split(/\s+/).length }))
  );

  tool("get_article", "Read an article", "The full text of one article, including how it appears in Google.", { slug: slugSchema }, read, async ({ slug }) => {
    const c = await readContent();
    const p = find(c.posts, slug, "article");
    return { ...p, path: postPath(p), google: resolveSeo(postPath(p), postSeoDefaults(p), c.seo) };
  });

  tool(
    "create_article",
    "Publish an article",
    "Publish a new journal article at /blog/<slug>.",
    { slug: slugSchema, ...postFields },
    write,
    async ({ slug, ...post }) => {
      await assertLocalImages([post.cover]);
      return save(
        `Add article ${slug}`,
        (c) => {
          if (c.posts.some((p) => p.slug === slug)) throw new UserError(`The slug "${slug}" is already in use.`);
          assertPathFree(c, `/blog/${slug}`);
          c.posts.push({ slug, ...post });
        },
        { path: `/blog/${slug}` }
      );
    }
  );

  tool(
    "update_article",
    "Update an article",
    "Change parts of an article. Only the fields given change; body is replaced as a whole.",
    { slug: slugSchema, ...z.object(postFields).partial().shape },
    destructive,
    async ({ slug, ...patch }) => {
      await assertLocalImages([patch.cover]);
      return save(`Update article ${slug}`, (c) => {
        const p = find(c.posts, slug, "article");
        Object.assign(p, Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)));
      });
    }
  );

  tool("delete_article", "Delete an article", "Remove an article from the site. undo_change brings it back.", { slug: slugSchema }, destructive, async ({ slug }) =>
    save(`Delete article ${slug}`, (c) => {
      find(c.posts, slug, "article");
      if (c.posts.length === 1) throw new UserError("The journal needs at least one article.");
      c.posts = c.posts.filter((p) => p.slug !== slug);
      delete c.seo.pages[`/blog/${slug}`];
    })
  );

  // ---- SEO ------------------------------------------------------------------
  tool(
    "seo_audit",
    "SEO audit",
    "Checks every page's Google title and description, thin villa and article texts, and broken redirects. Returns totals and the pages with issues.",
    {
      group: z.enum(["pages", "villas", "articles"]).optional(),
      page: z.number().int().min(1).default(1),
    },
    read,
    async ({ group, page }) => {
      const c = await readContent();
      const pages = allPages(c);
      const count = (pick: (s: ResolvedSeo) => string) => {
        const m = new Map<string, number>();
        for (const p of pages) m.set(pick(p.seo), (m.get(pick(p.seo)) || 0) + 1);
        return m;
      };
      const titles = count((s) => s.title);
      const descriptions = count((s) => s.description);
      const thin = new Map<string, string>();
      for (const p of c.properties.filter(isLive))
        if (p.description.length < 300) thin.set(villaPath(p), `villa text is only ${p.description.length} characters`);
      for (const p of c.posts) {
        const text = p.body.join(" ");
        const words = text.split(/\s+/).length;
        if (words < 300) thin.set(postPath(p), `article has only ${words} words`);
        else if (!text.includes("](/")) thin.set(postPath(p), "article has no links to villas or other pages");
      }
      const found = pages
        .map((p) => ({
          path: p.path,
          group: p.group,
          issues: [...seoIssues(p, titles, descriptions), ...(thin.has(p.path) ? [thin.get(p.path)!] : [])],
        }))
        .filter((p) => p.issues.length);
      const live = livePaths(c);
      const selected = found.filter((p) => !group || p.group === group);
      const per = (g: string) => found.filter((p) => p.group === g).length;
      return {
        pages_checked: pages.length,
        pages_with_issues: { pages: per("pages"), villas: per("villas"), articles: per("articles") },
        site: [
          ...(c.seo.site.googleVerification ? [] : ["no Google Search Console verification code set here (it may be verified through DNS)"]),
          ...(c.seo.site.googleAnalyticsId ? [] : ["Google Analytics is not connected"]),
          ...c.seo.redirects.filter((r) => !live.has(r.to)).map((r) => `redirect ${r.from} leads to a missing page: ${r.to}`),
        ],
        page,
        pages: Math.ceil(selected.length / PAGE_SIZE),
        results: selected.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map(({ path, issues }) => ({ path, issues })),
      };
    }
  );

  tool(
    "get_page_seo",
    "Read page SEO",
    "The Google title, description, share image and index setting of pages. Give paths, or a group to list them.",
    {
      paths: z.array(z.string().max(200)).max(100).optional(),
      group: z.enum(["pages", "villas", "articles"]).default("pages"),
      page: z.number().int().min(1).default(1),
    },
    read,
    async ({ paths, group, page }) => {
      const c = await readContent();
      const list = allPages(c).filter((p) => (paths ? paths.includes(p.path) : p.group === group));
      return {
        total: list.length,
        pages: Math.ceil(list.length / PAGE_SIZE),
        results: list
          .slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
          .map((p) => ({ path: p.path, ...p.seo, customised: p.path in c.seo.pages })),
      };
    }
  );

  tool(
    "update_page_seo",
    "Update page SEO",
    "Set the Google title, description, share image or index setting of up to 100 pages. null returns a field to its default. The title is used exactly as given, so include the brand name if wanted.",
    {
      pages: z
        .array(
          z.strictObject({
            path: z.string().max(200).describe("e.g. / or /villa-management or /properties/<slug>"),
            title: z.string().min(5).max(120).nullable().optional(),
            description: z.string().min(20).max(320).nullable().optional(),
            image: imageSchema.nullable().optional(),
            noindex: z.boolean().nullable().optional().describe("true asks Google not to show the page"),
          })
        )
        .min(1)
        .max(100),
    },
    destructive,
    async ({ pages }) => {
      await assertLocalImages(pages.map((p) => p.image ?? undefined));
      const what = pages.length === 1 ? pages[0].path : `${pages.length} pages`;
      return save(`SEO: update ${what}`, (c) => {
        const live = livePaths(c);
        for (const { path, ...patch } of pages) {
          if (!live.has(path)) throw new UserError(`There is no page at ${path}.`);
          const next = Object.fromEntries(
            Object.entries({ ...c.seo.pages[path], ...patch }).filter(([, v]) => v !== null && v !== undefined && v !== false)
          );
          if (Object.keys(next).length) c.seo.pages[path] = next;
          else delete c.seo.pages[path];
        }
      });
    }
  );

  tool(
    "update_site_seo",
    "Update site-wide SEO settings",
    "Connect Google Search Console, Bing Webmaster Tools and Google Analytics. An empty text removes a setting.",
    {
      googleVerification: z.string().regex(/^[\w-]{0,100}$/, "only the content value of the meta tag").optional(),
      bingVerification: z.string().regex(/^\w{0,64}$/, "only the content value of the meta tag").optional(),
      googleAnalyticsId: z.string().regex(/^(?:G-[A-Z0-9]{4,20})?$/, "looks like G-XXXXXXXXXX").optional(),
    },
    destructive,
    async (patch) =>
      save("SEO: update site settings", (c) => {
        Object.assign(c.seo.site, Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)));
      })
  );

  tool("list_redirects", "List redirects", "Old addresses that are forwarded to current pages.", {}, read, async () => (await readContent()).seo.redirects);

  tool(
    "update_redirects",
    "Update redirects",
    "Forward old addresses to current pages permanently, so their Google ranking is kept, or remove such redirects. End `from` with /:path* to cover everything below it.",
    {
      add: z
        .array(
          z.strictObject({
            from: z
              .string()
              .max(300)
              .regex(/^\/[\w\-.~%/]*[\w\-~%](?:\/:path\*)?$/, "a path such as /property/old-villa or /property/:path*"),
            to: z.string().max(200).describe("The path of an existing page"),
          })
        )
        .max(500)
        .default([]),
      remove: z.array(z.string().max(300)).max(500).default([]),
    },
    destructive,
    async ({ add, remove }) =>
      save(`SEO: redirects, ${add.length} added, ${remove.length} removed`, (c) => {
        const live = livePaths(c);
        const map = new Map(c.seo.redirects.map((r) => [r.from, r]));
        for (const from of remove) if (!map.delete(from)) throw new UserError(`There is no redirect from ${from}.`);
        for (const { from, to } of add) {
          const prefix = from.replace(/\/:path\*$/, "");
          if (/^\/(?:api|_next|uploads|hero|brand|destinations|villas|icon\.png|apple-icon\.png|sitemap\.xml|robots\.txt)(?:\/|$)/.test(prefix))
            throw new UserError(`${from} is used by the site itself and cannot be redirected.`);
          if (live.has(prefix) || (prefix !== from && [...live].some((p) => p.startsWith(prefix + "/"))))
            throw new UserError(`${from} would take over a page that is live.`);
          if (!live.has(to)) throw new UserError(`There is no page at ${to}.`);
          map.set(from, { from, to });
        }
        if (map.size > 1500) throw new UserError("The site can hold at most 1,500 redirects.");
        // Exact addresses first, so a wildcard never shadows them.
        c.seo.redirects = [...map.values()].sort((a, b) => Number(a.from.endsWith("*")) - Number(b.from.endsWith("*")));
      })
  );

  // ---- Site texts -----------------------------------------------------------
  tool(
    "search_texts",
    "Search site texts",
    "Find the headings, buttons and paragraphs of the fixed pages by key or wording, in English and Indonesian.",
    { search: z.string().max(100).default("").describe("Part of the wording or key; keys start with the page, e.g. hero., vm., about.") },
    read,
    async ({ search }) => {
      const { texts } = await readContent();
      const q = search.toLowerCase();
      return Object.keys(DEFAULT_TEXTS.en)
        .map((k) => {
          const key = k as keyof typeof DEFAULT_TEXTS.en;
          return { key, en: texts.en[k] ?? DEFAULT_TEXTS.en[key], id: texts.id[k] ?? DEFAULT_TEXTS.id[key] };
        })
        .filter((t) => `${t.key} ${t.en} ${t.id}`.toLowerCase().includes(q));
    }
  );

  tool(
    "update_texts",
    "Update site texts",
    "Change texts of the fixed pages. null returns a text to its original. Keep placeholders such as {n}.",
    {
      texts: z
        .array(
          z.strictObject({
            key: z.string().max(60),
            en: z.string().min(1).max(2000).nullable().optional(),
            id: z.string().min(1).max(2000).nullable().optional(),
          })
        )
        .min(1)
        .max(100),
    },
    destructive,
    async ({ texts }) =>
      save(`Update texts: ${texts.map((t) => t.key).join(", ")}`, (c) => {
        for (const t of texts) {
          if (!Object.hasOwn(DEFAULT_TEXTS.en, t.key)) throw new UserError(`There is no text with key "${t.key}".`);
          const key = t.key as keyof typeof DEFAULT_TEXTS.en;
          for (const lang of ["en", "id"] as const) {
            const value = t[lang];
            if (value === undefined) continue;
            if (value === null || value === DEFAULT_TEXTS[lang][key]) {
              delete c.texts[lang][key];
              continue;
            }
            const need = placeholders(DEFAULT_TEXTS[lang][key]);
            if (placeholders(value) !== need)
              throw new UserError(`"${key}" (${lang}) must keep these placeholders: ${need || "none"}`);
            c.texts[lang][key] = value;
          }
        }
      })
  );

  // ---- Images ---------------------------------------------------------------
  tool(
    "add_image",
    "Add an image",
    "Copy a photo from a public link (including a Google Drive file shared with anyone who has the link) onto the site, resized and compressed. Returns the path to use for villa photos, article covers or share images. Only use photos the business may publish.",
    { url: z.url().max(2000), name: slugSchema.max(60).describe("Descriptive file name, good for image search") },
    write,
    async ({ url, name }) => {
      const img = await fetchImage(url, name);
      const { id } = await commitChange(who, `Add image ${name}`, () => {}, [{ path: `public${img.path}`, data: img.data }]);
      return { id, path: img.path, width: img.width, height: img.height, kilobytes: Math.round(img.data.length / 1024) };
    }
  );

  // ---- History --------------------------------------------------------------
  tool("publish_status", "Publishing status", "Whether the latest change is live yet.", {}, read, deployStatus);

  tool(
    "list_changes",
    "List changes",
    "Recent changes to the site: what, when and by whom.",
    { limit: z.number().int().min(1).max(100).default(20) },
    read,
    async ({ limit }) => listChanges(limit)
  );

  tool(
    "undo_change",
    "Undo a change",
    "Restore what one earlier change replaced. Later edits to other villas, articles or texts are kept.",
    { id: z.string().regex(/^[0-9a-f]{10,40}$/, "an id from list_changes") },
    destructive,
    async ({ id }) => ({ ...(await undoChange(who, id)), message: PUBLISHING })
  );

  return server;
}
