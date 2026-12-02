import type { Order } from "@/shared/api";
import type { Database } from "@/shared/api/database.types";

type OrderRow = Database["public"]["Tables"]["customer_order"]["Row"];
type ItemRow = Database["public"]["Tables"]["order_item"]["Row"];

/** The columns ordersApi.mine selects. */
export type MyOrderRow = Pick<
  OrderRow,
  | "id"
  | "number"
  | "status"
  | "shipping_method"
  | "name"
  | "email"
  | "phone"
  | "address"
  | "comments"
  | "subtotal"
  | "legacy_dishes_text"
  | "created_at"
> & {
  items: Pick<ItemRow, "product_id" | "title" | "unit_price" | "quantity" | "line_total" | "position">[];
};

export function toOrder(row: MyOrderRow): Order {
  return {
    id: row.id,
    number: row.number,
    status: row.status,
    shippingMethod: row.shipping_method,
    name: row.name,
    email: row.email,
    phone: row.phone,
    address: row.address,
    comments: row.comments,
    subtotal: row.subtotal,
    createdAt: row.created_at,
    items: [...row.items]
      .sort((a, b) => a.position - b.position)
      .map((item) => ({
        productId: item.product_id,
        title: item.title,
        unitPrice: item.unit_price,
        quantity: item.quantity,
        lineTotal: item.line_total,
      })),
    legacyItemsText: row.legacy_dishes_text,
  };
}
