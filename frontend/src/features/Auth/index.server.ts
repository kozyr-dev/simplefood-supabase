import "server-only";

/*
 * The slice's server-only public API (FSD's index.server.ts convention for
 * Next.js).
 */
export { confirmTarget, safePath } from "./server/confirm";
export type { VerifyLink } from "./server/confirm";
