import type { MetadataRoute } from "next";
import { SITE } from "../lib/seo";

// Public pages only. Never list dashboard routes.
export default function sitemap(): MetadataRoute.Sitemap {
  return ["", "/about"].map((path) => ({ url: `${SITE.url}${path}` }));
}
