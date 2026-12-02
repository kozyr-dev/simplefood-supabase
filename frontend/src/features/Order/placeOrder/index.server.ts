import "server-only";

/*
 * The slice's server-only public API (FSD's index.server.ts convention for
 * Next.js): index.ts is imported by Client Components, so nothing that needs
 * the server goes there.
 */
export { orderConfirmation, orderShopNotification } from "./server/orderEmails";
export { handlePlaceOrder, ORDER_LIMIT } from "./server/placeOrderRoute";
export type { PlaceOrderDeps } from "./server/placeOrderRoute";
