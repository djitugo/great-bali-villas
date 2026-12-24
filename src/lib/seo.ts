import type { Metadata } from "next";
import raw from "@/data/seo.json";
import { SITE } from "./site";
import type { Property } from "./types";
import type { BlogPost } from "./blog";

/** The host that actually answers 200 (the bare domain redirects to www). */
export const BASE_URL = "https://www.greatbalivillas.com";

export interface PageSeo {
  title?: string;
  description?: string;
  image?: string;
  noindex?: boolean;
}

export interface SeoData {
  site: { googleVerification: string; bingVerification: string; googleAnalyticsId: string };
  /** Overrides by path, e.g. "/about" or "/properties/some-villa". */
  pages: Record<string, PageSeo>;
  redirects: { from: string; to: string }[];
}

export const SEO = raw as SeoData;

const TITLE_SUFFIX = ` · ${SITE.name}`;
const DEFAULT_IMAGE = "/hero/tanah-lot.webp";

/** Default title and description of every fixed page. */
export const STATIC_PAGES: Record<string, { title: string; description: string }> = {
  "/": { title: `${SITE.name} | Private Villa Rental in Bali`, description: SITE.description },
  "/properties": {
    title: "All Villas" + TITLE_SUFFIX,
    description: "Browse handpicked private villas across Bali. Filter by destination, bedrooms and price.",
  },
  "/longterm-villa": {
    title: "Long-term Villas" + TITLE_SUFFIX,
    description:
      "Villas for monthly and long-stay rentals across Bali. Tell us your dates and budget, and we'll match you with the right home.",
  },
  "/villa-management": {
    title: "Villa Management" + TITLE_SUFFIX,
    description:
      "Full-service villa management and marketing in Bali since 2014: operations, OTA marketing, guest care, property care and transparent owner reporting.",
  },
  "/about": {
    title: "About" + TITLE_SUFFIX,
    description:
      "Great Bali Villas is a boutique villa rental and management company based in Bali since 2014, with a local team and hotel-grade service.",
  },
  "/blog": {
    title: "Journal" + TITLE_SUFFIX,
    description:
      "Bali travel guides, local gems, beaches, beach clubs, cafes and where to stay, from the Great Bali Villas team.",
  },
  "/contact": {
    title: "Contact" + TITLE_SUFFIX,
    description: "Get in touch with the Great Bali Villas team via WhatsApp, phone or email. We reply within hours.",
  },
  "/greatbalivillas": {
    title: "Links" + TITLE_SUFFIX,
    description: "Connect with Great Bali Villas on WhatsApp, Instagram, Facebook, TikTok, LinkedIn and our website.",
  },
};

export type ResolvedSeo = { title: string; description: string; image: string; noindex: boolean };

/** What a page shows in Google: its own defaults, with any override on top. */
export function resolveSeo(
  path: string,
  defaults: { title: string; description: string; image?: string },
  data: SeoData = SEO
): ResolvedSeo {
  const o = data.pages[path] || {};
  return {
    title: o.title || defaults.title,
    description: o.description || defaults.description,
    image: o.image || defaults.image || DEFAULT_IMAGE,
    noindex: o.noindex ?? false,
  };
}

export const villaSeoDefaults = (p: Property) => ({
  title: p.name + TITLE_SUFFIX,
  description: p.description?.slice(0, 155) || `${p.type} in ${p.area}, Bali.`,
  image: p.images[0],
});

export const postSeoDefaults = (p: BlogPost) => ({
  title: p.title + TITLE_SUFFIX,
  description: p.excerpt,
  image: p.cover,
});

export function toMetadata(path: string, s: ResolvedSeo): Metadata {
  return {
    title: { absolute: s.title },
    description: s.description,
    alternates: { canonical: path },
    robots: s.noindex ? { index: false, follow: true } : undefined,
    openGraph: {
      type: path.startsWith("/blog/") ? "article" : "website",
      siteName: SITE.name,
      title: s.title,
      description: s.description,
      url: path,
      images: [s.image],
    },
  };
}

export const pageMetadata = (path: keyof typeof STATIC_PAGES) =>
  toMetadata(path, resolveSeo(path, STATIC_PAGES[path]));
