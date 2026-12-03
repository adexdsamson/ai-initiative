import AdminUsers from '../../../pages/AdminUsers';

export function UsersSettingsSection() {
  return <AdminUsers embedSection="users" />;
}

export function RolesSettingsSection() {
  return <AdminUsers embedSection="roles" />;
}
