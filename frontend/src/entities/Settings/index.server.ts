import "server-only";
import { cache } from "react";
import { settingsApi } from "./api/api";

/**
 * The settings, loaded once per server render: generateMetadata and the
 * layout both need them (a Supabase call isn't deduped like a plain GET).
 */
export const getSettings = cache(settingsApi.get);
