import PeopleIcon from '@mui/icons-material/People';
import Alert from '@mui/material/Alert';
import { useState } from 'react';
import {
  BooleanField,
  Button,
  Confirm,
  Datagrid,
  DateField,
  Edit,
  EmailField,
  Labeled,
  List,
  SaveButton,
  SearchInput,
  SelectInput,
  SimpleForm,
  TextField,
  Toolbar,
  TopToolbar,
  useNotify,
  useRecordContext,
  useRefresh,
  type RaRecord,
  type ResourceProps,
} from 'react-admin';
import { adminActions, type UserAction } from '../providers/actions';

const ROLES = [
  { id: 'customer', name: 'Customer' },
  { id: 'editor', name: 'Editor' },
  { id: 'admin', name: 'Admin' },
];

const DONE: Record<UserAction, string> = {
  block: 'Blocked: the account can no longer sign in',
  unblock: 'Unblocked',
  'send-reset': 'The link is on its way',
};

/**
 * Block / unblock and "email a reset link": the admin-users Edge Function
 * (Auth's admin API; it checks the caller is an admin, never their own
 * account). The role is the form below (set_user_role).
 */
function AccountActions() {
  const user = useRecordContext<
    RaRecord & { blocked: boolean; name: string }
  >();
  const notify = useNotify();
  const refresh = useRefresh();
  const [busy, setBusy] = useState(false);
  const [confirmBlock, setConfirmBlock] = useState(false);
  if (!user) return null;

  const run = async (action: UserAction) => {
    setBusy(true);
    try {
      await adminActions.user(action, user.id);
      notify(DONE[action], { type: 'success' });
    } catch (error) {
      notify((error as Error).message, { type: 'error' });
    } finally {
      setBusy(false);
      setConfirmBlock(false);
      refresh();
    }
  };

  return (
    <TopToolbar>
      <Button
        label="Email a password-reset link"
        disabled={busy}
        onClick={() => void run('send-reset')}
      />
      {user.blocked ? (
        <Button
          label="Unblock"
          disabled={busy}
          onClick={() => void run('unblock')}
        />
      ) : (
        <Button
          label="Block"
          color="error"
          disabled={busy}
          onClick={() => setConfirmBlock(true)}
        />
      )}
      <Confirm
        isOpen={confirmBlock}
        title={`Block ${user.name}?`}
        content="The account can't sign in until it's unblocked. A session already open ends within 15 minutes."
        onConfirm={() => void run('block')}
        onClose={() => setConfirmBlock(false)}
      />
    </TopToolbar>
  );
}

export const users: ResourceProps = {
  name: 'users',
  icon: PeopleIcon,
  options: { label: 'Accounts' },
  list: () => (
    <List
      sort={{ field: 'created_at', order: 'DESC' }}
      filters={[
        <SearchInput key="q" source="q" alwaysOn />,
        <SelectInput key="r" source="role" choices={ROLES} />,
        <SelectInput
          key="b"
          source="blocked"
          choices={[
            { id: 'true', name: 'Blocked' },
            { id: 'false', name: 'Active' },
          ]}
        />,
      ]}
      exporter={false}
    >
      <Datagrid rowClick="edit" bulkActionButtons={false}>
        <TextField source="name" />
        <EmailField source="email" />
        <TextField source="role" />
        <BooleanField source="blocked" sortable={false} />
        <BooleanField
          source="email_verified"
          label="Verified"
          sortable={false}
        />
        <DateField source="created_at" label="Since" />
      </Datagrid>
    </List>
  ),
  edit: () => (
    <Edit
      mutationMode="pessimistic"
      actions={<AccountActions />}
      redirect="list"
    >
      <SimpleForm
        toolbar={
          <Toolbar>
            <SaveButton />
          </Toolbar>
        }
      >
        <Labeled>
          <TextField source="name" />
        </Labeled>
        <Labeled>
          <EmailField source="email" />
        </Labeled>
        <Labeled>
          <TextField source="phone" emptyText="—" />
        </Labeled>
        <Labeled label="Blocked">
          <BooleanField source="blocked" />
        </Labeled>
        <SelectInput source="role" choices={ROLES} />
        <Alert severity="info">
          A new role takes effect at the account's next token refresh: within 15
          minutes. Blocking ends sign-ins at once; a session already open ends
          within 15 minutes.
        </Alert>
      </SimpleForm>
    </Edit>
  ),
  recordRepresentation: 'name',
};
