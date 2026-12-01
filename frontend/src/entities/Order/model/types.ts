import type { Database } from "@/shared/api/database.types";

export type { Order, CreateOrder, ShippingMethod } from "@/shared/api";

export interface PlacedOrderItem {
  productId: string;
  title: string;
  /** Kopiykas. */
  unitPrice: number;
  quantity: number;
  /** Kopiykas. */
  lineTotal: number;
}

/**
 * What public.place_order returns (Nest's OrderDto shape): the order as
 * stored, for the emails and the checkout's answer.
 */
export interface PlacedOrder {
  id: string;
  number: number;
  status: Database["public"]["Enums"]["order_status"];
  shippingMethod: Database["public"]["Enums"]["shipping_method"];
  name: string;
  email: string;
  phone: string;
  address: string | null;
  comments: string | null;
  /** Kopiykas. */
  subtotal: number;
  /** ISO 8601. */
  createdAt: string;
  items: PlacedOrderItem[];
}
