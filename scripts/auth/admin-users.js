'use strict';

const bcrypt = require('bcryptjs');
const { validEmailAddress } = require('./email-address');
const { roleGrants } = require('../account-permissions');

function registerAdminUserCreation({ app, auth, requirePermission, pool, limiter }) {
  const loadCreationOptions = async (connection, actorId, lock = false) => {
    const [actors] = await connection.execute(
      'SELECT u.role,u.is_primary_admin,r.permissions FROM users u LEFT JOIN roles r ON r.role_key=u.role WHERE u.id=?' + (lock ? ' FOR UPDATE' : ''),
      [actorId],
    );
    const actor = actors[0];
    if (!actor) return { roles: [], canEnableUser: false };
    const administrator = actor.is_primary_admin || actor.role === 'administrator';
    const grants = administrator ? [] : roleGrants(actor.role, actor.permissions);
    if (!administrator && !grants.includes('users.create')) return { roles: [], canEnableUser: false };
    const [roles] = await connection.execute(
      'SELECT role_key AS roleKey,name,permissions FROM roles ORDER BY is_system DESC,name' + (lock ? ' FOR UPDATE' : ''),
    );
    const availableRoles = roles.filter(role => administrator || (
      role.roleKey !== 'administrator' &&
      (role.roleKey === 'user' || grants.includes('users.role')) &&
      roleGrants(role.roleKey, role.permissions).every(key => grants.includes(key))
    ));
    return { roles: availableRoles, canEnableUser: Boolean(administrator) };
  };

  app.get('/api/admin/users/creation-options', auth, requirePermission('users.create'), async (req, res, next) => {
    try {
      const { roles, canEnableUser } = await loadCreationOptions(pool, req.session.user.id);
      res.json({ roles: roles.map(({ roleKey, name }) => ({ roleKey, name })), canEnableUser });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/admin/users', auth, requirePermission('users.create'), limiter, async (req, res, next) => {
    const { username, email, password, roleKey, fullName = '', mustChangePassword = true, enableUser = false } = req.body || {};
    if (
      typeof username !== 'string' || !/^[\p{L}\p{N}_-]{2,60}$/u.test(username.trim()) ||
      typeof fullName !== 'string' || !/^[\p{L}\p{M} ]{0,120}$/u.test(fullName.trim()) ||
      typeof email !== 'string' || !validEmailAddress(email.trim()) ||
      typeof password !== 'string' || password.length < 8 || Buffer.byteLength(password, 'utf8') > 72 ||
      !/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password) ||
      !/[!@#$%^&*(),.?":{}|<>_+\-=\[\]\\/]/.test(password) ||
      typeof roleKey !== 'string' || !roleKey || roleKey.length > 64 || typeof mustChangePassword !== 'boolean' || typeof enableUser !== 'boolean'
    ) return res.status(400).json({ error: 'Revisa los datos de la cuenta y los requisitos de contraseña.' });

    let connection;
    let inTransaction = false;
    try {
      const passwordHash = await bcrypt.hash(password, 12);
      connection = await pool.getConnection();
      await connection.beginTransaction();
      inTransaction = true;
      const { roles, canEnableUser } = await loadCreationOptions(connection, req.session.user.id, true);
      const denied = enableUser && !canEnableUser
        ? 'Solo un administrador puede habilitar la cuenta sin verificar el correo.'
        : roles.some(role => role.roleKey === roleKey) ? null : 'No puedes asignar este rol.';
      if (denied) {
        await connection.rollback();
        inTransaction = false;
        return res.status(403).json({ error: denied });
      }
      const [result] = await connection.execute(
        'INSERT INTO users (username,email,password_hash,role,must_change_password,verified_at) VALUES (?,?,?,?,?,CASE WHEN ? THEN UTC_TIMESTAMP() ELSE NULL END)',
        [username.trim(), email.trim().toLowerCase(), passwordHash, roleKey, Number(mustChangePassword), Number(enableUser)],
      );
      if (fullName.trim())
        await connection.execute('INSERT INTO user_profiles (user_id,full_name) VALUES (?,?)', [result.insertId, fullName.trim()]);
      await connection.commit();
      inTransaction = false;
      res.status(201).json({ id: result.insertId, enabled: enableUser });
    } catch (error) {
      if (inTransaction) await connection.rollback().catch(() => {});
      if (['ER_DUP_ENTRY', 'SQLITE_CONSTRAINT_UNIQUE'].includes(error.code) || error.errcode === 2067)
        return res.status(409).json({ error: 'Ese correo o nombre de usuario ya está registrado.' });
      next(error);
    } finally {
      connection?.release();
    }
  });
}

module.exports = { registerAdminUserCreation };
