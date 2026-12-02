import { throwIfError, type Order, type Paginated } from "@/shared/api";
import { supabase } from "@/shared/supabase/client";
import { paginationMeta } from "@/shared/utils/helpers/pagination";
import { toOrder, type MyOrderRow } from "./mappers";

const COLUMNS =
  "id, number, status, shipping_method, name, email, phone, address, comments, subtotal, legacy_dishes_text, created_at, items:order_item(product_id, title, unit_price, quantity, line_total, position)";

export const ordersApi = {
  /**
   * The user's own orders, newest first. Filtered by user_id on purpose:
   * RLS lets staff read every order, so an editor's "my orders" would
   * otherwise list the whole shop's.
   */
  mine: async (userId: string, page = 1, pageSize = 10): Promise<Paginated<Order>> => {
    const from = (page - 1) * pageSize;
    const { data, error, count } = await supabase()
      .from("customer_order")
      .select(COLUMNS, { count: "exact" })
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, from + pageSize - 1);
    throwIfError(error);
    return { data: (data as unknown as MyOrderRow[]).map(toOrder), meta: paginationMeta(page, pageSize, count ?? 0) };
  },
};
