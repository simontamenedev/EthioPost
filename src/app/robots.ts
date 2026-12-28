import type { MetadataRoute } from "next";
import { SITE } from "../lib/seo";

export default function robots(): MetadataRoute.Robots {
  return {
    // Private pages are not disallowed here: crawlers must reach them to see "noindex".
    rules: { userAgent: "*", allow: "/", disallow: "/api/" },
    sitemap: `${SITE.url}/sitemap.xml`,
  };
}
