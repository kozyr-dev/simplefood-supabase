import type { Database } from "./database.types";

/*
 * The site's shapes, camelCase, as the widgets use them. The data comes
 * from Supabase (snake_case rows, get_page's JSON); each entity's mappers
 * turn it into these. Hand-written since phase 7 (the Nest OpenAPI file is
 * gone); get_page's output keeps the names of the Nest DTOs, so the section
 * types are the same as before, except Media.
 */

type Enums = Database["public"]["Enums"];

/** A file in the public Storage bucket `media`: `path` is its key there. */
export interface Media {
  id: string;
  path: string;
  /** Empty or null: a decorative image. */
  alt: string | null;
  /** Null when unknown (a fallback size is used). */
  width: number | null;
  height: number | null;
}

export interface Seo {
  /** `<title>`; null falls back to the site's. */
  title: string | null;
  description: string | null;
  /** The Open Graph image; null falls back to the site's. */
  shareImage: Media | null;
}

export interface ButtonLink {
  text: string;
  url: string;
}

export interface PaginationMeta {
  /** The page, starting at 1. */
  page: number;
  pageSize: number;
  /** Items across all pages. */
  total: number;
  /** 0 when there are no items. */
  pageCount: number;
}

export interface Settings {
  siteName: string;
  phone: string | null;
  address: string | null;
  workingHours: string | null;
  takingOrdersHours: string | null;
  facebook: string | null;
  instagram: string | null;
  /** The site's defaults, for pages that don't set their own. */
  seo: Seo;
}

export type MenuKey = Enums["menu_key"];

export interface MenuItem {
  id: string;
  title: string;
  /** A path, a full URL or `#`. */
  link: string;
  className: string | null;
  /** `main` for most items; the dropdown also has a `list` group. */
  group: Enums["menu_item_group"];
}

export interface ProductCategory {
  id: string;
  name: string;
  slug: string;
}

export interface Product {
  id: string;
  slug: string;
  title: string;
  /** Sanitized HTML. */
  description: string | null;
  /** Kopiykas. */
  price: number;
  weight: number | null;
  calories: number | null;
  available: boolean;
  featured: boolean;
  favorite: boolean;
  image: Media | null;
  categories: ProductCategory[];
}

export interface SectionItem {
  icon: Media | null;
  title: string | null;
  text: string | null;
}

export interface BlogCategory {
  id: string;
  name: string;
  slug: string;
}

interface SectionBase {
  id: string;
  title: string | null;
}

export interface ImageBannerSection extends SectionBase {
  type: "image-banner";
  button: ButtonLink | null;
  image: Media | null;
  /** Sanitized HTML. */
  text: string | null;
  backgroundColor: string | null;
}

export interface ProductsSection extends SectionBase {
  type: "products";
  source: "featured" | "favorite" | "category" | "selected";
  layout: "slider" | "grid";
  products: Product[];
  anchorId: string | null;
  className: string | null;
}

export interface BenefitsSection extends SectionBase {
  type: "benefits";
  button: ButtonLink | null;
  items: SectionItem[];
}

export interface ArticlesSection extends SectionBase {
  type: "articles";
  button: ButtonLink | null;
  items: SectionItem[];
  anchorId: string | null;
  className: string | null;
}

export interface ImageGallerySection extends SectionBase {
  type: "image-gallery";
  images: Media[];
}

export interface VideoSection extends SectionBase {
  type: "video";
  placeholderImage: Media | null;
  /** Sanitized HTML. */
  description: string | null;
  videoUrl: string | null;
}

export interface NewsSection extends SectionBase {
  type: "news";
  layout: "slider" | "list";
  blogCategory: BlogCategory | null;
}

export interface ContentSection extends SectionBase {
  type: "content";
  button: ButtonLink | null;
  image: Media | null;
  /** Sanitized HTML. */
  content: string | null;
  /** An allowed iframe only, or null. */
  embedCode: string | null;
}

export interface ContactSection extends SectionBase {
  type: "contact";
  /** Sanitized HTML. */
  content: string | null;
  /** Sanitized HTML. */
  secondaryContent: string | null;
  /** An allowed iframe only, or null. */
  mapEmbedCode: string | null;
  showForm: boolean;
  formTitle: string | null;
}

export interface PromoSection extends SectionBase {
  type: "promo";
  button: ButtonLink | null;
  icon: Media | null;
  image: Media | null;
  text: string | null;
  invertLayout: boolean;
}

export type PageSection =
  | ImageBannerSection
  | ProductsSection
  | BenefitsSection
  | ArticlesSection
  | ImageGallerySection
  | VideoSection
  | NewsSection
  | ContentSection
  | ContactSection
  | PromoSection;

export type SectionType = PageSection["type"];
/** One section type's fields: `SectionOf<"products">`. */
export type SectionOf<T extends SectionType> = Extract<PageSection, { type: T }>;

export interface Page {
  id: string;
  slug: string;
  title: string;
  seo: Seo;
  sections: PageSection[];
}

export interface BlogPostSummary {
  id: string;
  slug: string;
  title: string;
  /** Up to 160 characters of the text, markdown stripped. */
  excerpt: string;
  /** ISO 8601. */
  publishedAt: string;
  image: Media | null;
  categories: BlogCategory[];
}

export interface BlogPost extends BlogPostSummary {
  /** Markdown. */
  text: string;
  seo: Seo;
  updatedAt: string;
}

export type UserRole = Enums["user_role"];

/** The signed-in account: its profile plus what Auth knows. */
export interface User {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  address: string | null;
  role: UserRole;
  /** ISO 8601. */
  createdAt: string;
  /** The new address while an email change waits for confirmation. */
  pendingEmail: string | null;
}

export type ShippingMethod = Enums["shipping_method"];
export type OrderStatus = Enums["order_status"];

export interface OrderLine {
  productId: string;
  quantity: number;
}

/** What the checkout sends to /api/orders (prices come from the database). */
export interface CreateOrder {
  items: OrderLine[];
  name: string;
  email: string;
  phone: string;
  shippingMethod: ShippingMethod;
  /** Required for delivery; left out for pickup. */
  address?: string;
  comments?: string;
}

export interface OrderItem {
  /** Null once the product has been deleted. */
  productId: string | null;
  title: string;
  /** Kopiykas. */
  unitPrice: number;
  quantity: number;
  /** Kopiykas. */
  lineTotal: number;
}

/** An order in the customer's history. */
export interface Order {
  id: string;
  number: number;
  status: OrderStatus;
  shippingMethod: ShippingMethod;
  name: string;
  email: string;
  phone: string;
  address: string | null;
  comments: string | null;
  /** Kopiykas. */
  subtotal: number;
  /** ISO 8601. */
  createdAt: string;
  /** Empty for orders from the old site. */
  items: OrderItem[];
  /** Old-site orders only: their dish list as free text. */
  legacyItemsText: string | null;
}

/** A response body: `{data}`. */
export interface DataResponse<T> {
  data: T;
}

/** A page of a list: `{data, meta}`. */
export interface Paginated<T> {
  data: T[];
  meta: PaginationMeta;
}
