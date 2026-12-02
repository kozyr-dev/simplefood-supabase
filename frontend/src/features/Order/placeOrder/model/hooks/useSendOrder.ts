import type { PlacedOrder } from "@/entities/Order";
import { checkoutFormApi, type PlaceOrderRequest } from "../../api/api";

export function useSendOrder() {
  return (order: PlaceOrderRequest): Promise<PlacedOrder> => checkoutFormApi.placeOrder(order);
}
