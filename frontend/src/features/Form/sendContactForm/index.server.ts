import "server-only";

/*
 * The slice's server-only public API (FSD's index.server.ts convention for
 * Next.js): index.ts is imported by Client Components, so nothing that needs
 * the server goes there.
 */
export { contactNotification } from "./server/contactEmail";
export { handleContact, CONTACT_LIMIT } from "./server/contactRoute";
export type { ContactDeps } from "./server/contactRoute";
