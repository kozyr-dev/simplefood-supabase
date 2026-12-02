import type { Media, Settings } from "@/shared/api";

/** The columns settingsApi selects. */
export interface SettingsRow {
  site_name: string;
  phone: string | null;
  address: string | null;
  working_hours: string | null;
  taking_orders_hours: string | null;
  facebook: string | null;
  instagram: string | null;
  seo_title: string | null;
  seo_description: string | null;
  share: Media | null;
}

export function toSettings(row: SettingsRow): Settings {
  return {
    siteName: row.site_name,
    phone: row.phone,
    address: row.address,
    workingHours: row.working_hours,
    takingOrdersHours: row.taking_orders_hours,
    facebook: row.facebook,
    instagram: row.instagram,
    seo: { title: row.seo_title, description: row.seo_description, shareImage: row.share },
  };
}
