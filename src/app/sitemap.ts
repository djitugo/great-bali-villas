import type { MetadataRoute } from "next";
import { getAllSlugs } from "@/lib/properties";
import { getPostSlugs } from "@/lib/blog";
import { BASE_URL as BASE, SEO } from "@/lib/seo";

const hidden = (path: string) => SEO.pages[path]?.noindex;

export default function sitemap(): MetadataRoute.Sitemap {
  const staticRoutes = ["", "/properties", "/longterm-villa", "/villa-management", "/about", "/blog", "/contact"].map((p) => ({
    url: `${BASE}${p}`,
    changeFrequency: "weekly" as const,
    priority: p === "" ? 1 : 0.8,
  }));

  const villas = getAllSlugs().map((slug) => ({
    url: `${BASE}/properties/${slug}`,
    changeFrequency: "weekly" as const,
    priority: 0.7,
  }));

  const posts = getPostSlugs().map((slug) => ({
    url: `${BASE}/blog/${slug}`,
    changeFrequency: "monthly" as const,
    priority: 0.5,
  }));

  return [...staticRoutes, ...villas, ...posts].filter((r) => !hidden(r.url.slice(BASE.length) || "/"));
}
