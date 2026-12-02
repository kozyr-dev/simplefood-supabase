import ShoppingCartIcon from '@mui/icons-material/ShoppingCart';
import Box from '@mui/material/Box';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import {
  Button,
  Confirm,
  Datagrid,
  DateField,
  DateInput,
  FunctionField,
  Labeled,
  List,
  NumberField,
  ReferenceField,
  SearchInput,
  SelectInput,
  Show,
  SimpleShowLayout,
  TextField,
  TopToolbar,
  useCanAccess,
  useNotify,
  useRecordContext,
  useRefresh,
  type RaRecord,
  type ResourceProps,
} from 'react-admin';
import { OrderStatusField } from '../components/fields';
import { MoneyField } from '../components/money';
import { displayHryvnias } from '../lib/money';
import { nextStatuses } from '../lib/orders';
import { adminActions } from '../providers/actions';
import { supabase } from '../providers/supabase';

const STATUSES = [
  { id: 'new', name: 'New' },
  { id: 'processing', name: 'Processing' },
  { id: 'completed', name: 'Completed' },
  { id: 'declined', name: 'Declined' },
];

/** What the button for moving to each status says. */
const ACTION_LABELS: Record<string, string> = {
  processing: 'Start processing',
  completed: 'Complete',
  declined: 'Decline',
};

type OrderRecord = RaRecord & { status: string; number: number };

/**
 * The moves allowed from the order's status, as buttons. The update is
 * conditional on the status shown: if someone else moved the order
 * meanwhile, it fails with "changed meanwhile" instead of overwriting.
 */
function StatusActions() {
  const order = useRecordContext<OrderRecord>();
  const notify = useNotify();
  const refresh = useRefresh();
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!order) return null;

  const change = async (status: string) => {
    setBusy(true);
    try {
      await adminActions.changeOrderStatus(order.id, status, order.status);
      notify(`Order ${order.number}: ${status}`, { type: 'success' });
    } catch (error) {
      notify((error as Error).message, { type: 'error' });
    } finally {
      setBusy(false);
      setConfirming(null);
      refresh();
    }
  };

  return (
    <TopToolbar>
      {nextStatuses(order.status).map((status) => (
        <Button
          key={status}
          label={ACTION_LABELS[status] ?? status}
          disabled={busy}
          variant={status === 'declined' ? 'outlined' : 'contained'}
          color={status === 'declined' ? 'error' : 'primary'}
          onClick={() =>
            status === 'declined' ? setConfirming(status) : void change(status)
          }
        />
      ))}
      <Confirm
        isOpen={confirming !== null}
        title={`Decline order ${order.number}?`}
        content="A declined order can't be reopened."
        onConfirm={() => void change(confirming as string)}
        onClose={() => setConfirming(null)}
      />
    </TopToolbar>
  );
}

interface OrderItem {
  title: string;
  unit_price: number;
  quantity: number;
  line_total: number;
  position: number;
}

/** The lines, when there are any (imported orders have only their old text). */
function OrderItems(_props: { label?: string }) {
  const order = useRecordContext();
  const { data: items = [] } = useQuery({
    queryKey: ['order-items', order?.id],
    enabled: !!order,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('order_item')
        .select('title, unit_price, quantity, line_total, position')
        .eq('order_id', String(order?.id))
        .order('position');
      if (error) throw error;
      return data as OrderItem[];
    },
  });
  if (!items.length) return null;
  return (
    <Labeled label="Items">
      <Table size="small">
        <TableHead>
          <TableRow>
            <TableCell>Title</TableCell>
            <TableCell align="right">Price</TableCell>
            <TableCell align="right">Quantity</TableCell>
            <TableCell align="right">Line total</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {items.map((item) => (
            <TableRow key={item.position}>
              <TableCell>{item.title}</TableCell>
              <TableCell align="right">
                {displayHryvnias(item.unit_price)}
              </TableCell>
              <TableCell align="right">{item.quantity}</TableCell>
              <TableCell align="right">
                {displayHryvnias(item.line_total)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Labeled>
  );
}

/** Guest or account; admins see the account's name (editors can't read accounts). */
function AccountField(_props: { label?: string }) {
  const order = useRecordContext();
  const { canAccess: canSeeUsers } = useCanAccess({
    resource: 'users',
    action: 'list',
  });
  if (!order?.user_id) return <span>Guest</span>;
  if (!canSeeUsers) return <span>Registered account</span>;
  return (
    <ReferenceField source="user_id" reference="users" link="edit">
      <TextField source="name" />
    </ReferenceField>
  );
}

const orderFilters = [
  <SearchInput
    key="q"
    source="q"
    alwaysOn
    placeholder="Number, name, phone, email"
  />,
  <SelectInput key="s" source="status" choices={STATUSES} />,
  <DateInput key="f" source="from" label="Placed from" />,
  <DateInput key="t" source="to" label="Placed before" />,
];

export const orders: ResourceProps = {
  name: 'orders',
  icon: ShoppingCartIcon,
  list: () => (
    <List
      sort={{ field: 'created_at', order: 'DESC' }}
      filters={orderFilters}
      exporter={false}
    >
      <Datagrid rowClick="show" bulkActionButtons={false}>
        <NumberField source="number" label="№" />
        <DateField source="created_at" label="Placed" showTime />
        <OrderStatusField label="Status" sortable={false} />
        <TextField source="name" sortable={false} />
        <TextField source="phone" sortable={false} />
        <TextField source="shipping_method" label="Shipping" sortable={false} />
        <MoneyField source="subtotal" label="Total" />
        <NumberField source="item_count" label="Items" sortable={false} />
      </Datagrid>
    </List>
  ),
  show: () => (
    <Show actions={<StatusActions />}>
      <SimpleShowLayout>
        <NumberField source="number" label="Order №" />
        <OrderStatusField label="Status" />
        <DateField source="created_at" label="Placed" showTime />
        <TextField source="name" />
        <TextField source="phone" />
        <TextField source="email" />
        <TextField source="shipping_method" label="Shipping" />
        <TextField source="address" emptyText="—" />
        <TextField source="comments" emptyText="—" />
        <AccountField label="Account" />
        <OrderItems label="Items" />
        <FunctionField
          label="Dishes (imported from the old site)"
          render={(order: { legacy_dishes_text: string | null }) =>
            order.legacy_dishes_text ? (
              <Box sx={{ whiteSpace: 'pre-line' }}>
                {order.legacy_dishes_text}
              </Box>
            ) : null
          }
        />
        <MoneyField source="subtotal" label="Total" />
      </SimpleShowLayout>
    </Show>
  ),
  recordRepresentation: (order) => `№${order.number}`,
};
