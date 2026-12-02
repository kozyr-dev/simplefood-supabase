/*
 * Which status an order may move to: the same table as the database trigger
 * private.check_order_status() (phase 4), which stays the authority (it
 * refuses anything else with INVALID_TRANSITION). Here it only picks the
 * buttons to show.
 */
export type OrderStatus = 'new' | 'processing' | 'declined' | 'completed';

export const NEXT_STATUSES: Record<OrderStatus, readonly OrderStatus[]> = {
  new: ['processing', 'declined'],
  processing: ['completed', 'declined'],
  declined: [],
  completed: [],
};

export const nextStatuses = (status: string): readonly OrderStatus[] =>
  NEXT_STATUSES[status as OrderStatus] ?? [];
