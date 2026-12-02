import { FunctionsHttpError } from '@supabase/supabase-js';
import { HttpError, type Identifier } from 'react-admin';
import { dataProvider, rpc } from './dataProvider';
import { supabase } from './supabase';

/*
 * The calls that aren't CRUD, for the screens that need them. Each throws a
 * translated HttpError (its message is ready to show).
 */

export interface Dashboard {
  ordersByStatus: Record<
    'new' | 'processing' | 'declined' | 'completed',
    number
  >;
  ordersToday: number;
  ordersLast7Days: number;
  unhandledMessages: number;
  latestOrders: {
    id: string;
    number: number;
    name: string;
    status: string;
    subtotal: number;
    createdAt: string;
  }[];
}

export type UserAction = 'block' | 'unblock' | 'send-reset';

/** The admin-users Edge Function's `{ error: { code, message } }`, as an HttpError. */
async function functionError(error: unknown): Promise<HttpError> {
  if (error instanceof FunctionsHttpError) {
    const response = error.context as Response;
    const body = (await response.json().catch(() => null)) as {
      error?: { code?: string; message?: string };
    } | null;
    return new HttpError(
      body?.error?.message ?? response.statusText,
      response.status,
      body?.error,
    );
  }
  return new HttpError((error as Error).message ?? 'The action failed', 500);
}

export const adminActions = {
  /** Only from the status the screen shows (409 when it changed meanwhile). */
  changeOrderStatus: (id: Identifier, status: string, previousStatus: string) =>
    dataProvider.update('orders', {
      id,
      data: { status },
      previousData: { id, status: previousStatus },
    }),

  reorderSections: (pageId: Identifier, ids: Identifier[]) =>
    rpc(supabase, 'reorder_page_sections', { p_page_id: pageId, p_ids: ids }),

  reorderMenuItems: (menuId: Identifier, group: string, ids: Identifier[]) =>
    rpc(supabase, 'reorder_menu_items', {
      p_menu_id: menuId,
      p_group: group,
      p_ids: ids,
    }),

  dashboard: () => rpc<Dashboard>(supabase, 'admin_dashboard'),

  /** Block, unblock or email a reset link (admins only; the function checks). */
  async user(action: UserAction, userId: Identifier): Promise<void> {
    const { error } = await supabase.functions.invoke('admin-users', {
      body: { action, userId },
    });
    if (error) throw await functionError(error);
  },
};
