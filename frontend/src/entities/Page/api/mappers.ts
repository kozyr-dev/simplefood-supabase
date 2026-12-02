import type { Page, PageSection, Product } from "@/shared/api";
import { sanitizeEmbed, sanitizeRichHtml } from "@/shared/lib/sanitize";

/*
 * get_page's JSON (phase 4) already has the site's field names; what's left
 * is cleaning the HTML staff wrote (S11): the fields Nest cleaned on save
 * (RICH_HTML_FIELDS, EMBED_FIELDS in api/src/content/services/section-writes.ts)
 * plus product descriptions. The admin writes straight to the tables now, so
 * the site cleans on read.
 */

/** Rich HTML, or null when nothing allowed is left. */
function rich(html: string | null): string | null {
  return html ? sanitizeRichHtml(html) || null : null;
}

function embed(html: string | null): string | null {
  return html ? sanitizeEmbed(html) : null;
}

function cleanProduct(product: Product): Product {
  return { ...product, description: rich(product.description) };
}

function cleanSection(section: PageSection): PageSection {
  switch (section.type) {
    case "image-banner":
      return { ...section, text: rich(section.text) };
    case "video":
      return { ...section, description: rich(section.description) };
    case "content":
      return { ...section, content: rich(section.content), embedCode: embed(section.embedCode) };
    case "contact":
      return {
        ...section,
        content: rich(section.content),
        secondaryContent: rich(section.secondaryContent),
        mapEmbedCode: embed(section.mapEmbedCode),
      };
    case "products":
      return { ...section, products: section.products.map(cleanProduct) };
    default:
      return section;
  }
}

/** get_page's result for the site: every HTML field sanitized. */
export function toPage(raw: Page): Page {
  return { ...raw, sections: raw.sections.map(cleanSection) };
}
