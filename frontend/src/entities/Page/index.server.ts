import "server-only";
import { cache } from "react";
import { pageApi } from "./api/api";

export { pageApi };

/**
 * A page, loaded once per server render: generateMetadata and the page both
 * need it, and get_page is a POST RPC, which Next doesn't dedupe.
 */
export const getPage = cache(pageApi.get);
