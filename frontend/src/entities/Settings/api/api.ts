import { throwIfError, type Settings } from "@/shared/api";
import { publicClient } from "@/shared/supabase/public";
import { toSettings, type SettingsRow } from "./mappers";

/** The one settings row; the share image resolved. */
const COLUMNS =
  "site_name, phone, address, working_hours, taking_orders_hours, facebook, instagram, seo_title, seo_description, share:media!seo_share_image_id(id, path, alt, width, height)";

export const settingsApi = {
  get: async (): Promise<Settings> => {
    const { data, error } = await publicClient().from("site_settings").select(COLUMNS).single();
    throwIfError(error);
    return toSettings(data as unknown as SettingsRow);
  },
};
