import HistoryIcon from '@mui/icons-material/History';
import {
  AutocompleteInput,
  Datagrid,
  DateField,
  FunctionField,
  List,
  ReferenceInput,
  SelectInput,
  TextField,
  type ResourceProps,
} from 'react-admin';

/*
 * Who changed what, and when (admins only): the database writes one entry
 * per insert, real update or delete on the admin-edited tables, with the
 * changed column NAMES only, never values. Read-only; kept 90 days.
 * A block or unblock shows no actor (it reaches profiles through Auth).
 */

const TABLES = [
  'product',
  'product_category',
  'product_to_category',
  'blog_post',
  'blog_category',
  'blog_post_to_category',
  'page',
  'page_section',
  'menu',
  'menu_item',
  'site_settings',
  'media',
  'profiles',
  'customer_order',
  'contact_submission',
].map((id) => ({ id, name: id }));

const OPERATIONS = ['insert', 'update', 'delete'].map((id) => ({
  id,
  name: id,
}));

export const auditLog: ResourceProps = {
  name: 'audit-log',
  icon: HistoryIcon,
  options: { label: 'Audit log' },
  list: () => (
    <List
      sort={{ field: 'at', order: 'DESC' }}
      filters={[
        <SelectInput
          key="t"
          source="table_name"
          label="Table"
          choices={TABLES}
          alwaysOn
        />,
        <SelectInput key="o" source="operation" choices={OPERATIONS} />,
        <ReferenceInput key="a" source="actor" reference="users">
          <AutocompleteInput optionText="name" label="Who" />
        </ReferenceInput>,
      ]}
      exporter={false}
    >
      <Datagrid bulkActionButtons={false} rowClick={false}>
        <DateField source="at" label="When" showTime />
        <TextField
          source="actor_name"
          label="Who"
          emptyText="(system)"
          sortable={false}
        />
        <TextField source="table_name" label="Table" />
        <TextField source="operation" />
        <TextField source="record_id" label="Record" sortable={false} />
        <FunctionField
          label="Changed"
          sortable={false}
          render={(entry: { changed_columns: string[] | null }) =>
            entry.changed_columns?.join(', ') ?? ''
          }
        />
      </Datagrid>
    </List>
  ),
};
