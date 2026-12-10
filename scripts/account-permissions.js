'use strict';

const accountPermissionKeys = Object.freeze([
  'account.avatar',
  'account.username',
  'account.full_name',
  'account.email',
  'account.biography',
  'account.connections',
  'account.two_factor',
  'account.passkeys',
]);
const configured = 'account.permissions.configured';

function roleGrants(role, stored) {
  const grants = typeof stored === 'string' ? JSON.parse(stored) : stored;
  const permissions = Array.isArray(grants) ? grants : [];
  const administrative = role === 'user' ? [] : permissions.filter(key => typeof key === 'string' && !key.startsWith('account.'));
  const account = permissions.includes(configured)
    ? accountPermissionKeys.filter(key => permissions.includes(key))
    : accountPermissionKeys;
  return [...administrative, ...account];
}

const storeRoleGrants = (permissions) => JSON.stringify([...permissions, configured]);

async function requireAccountPermission(canUser, userId, key) {
  if (!(await canUser(userId, 'account.' + key))) {
    throw Object.assign(new Error('Your role does not allow this account change.'), { status: 403 });
  }
}

module.exports = { accountPermissionKeys, roleGrants, storeRoleGrants, requireAccountPermission };
