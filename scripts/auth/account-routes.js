'use strict';

function registerAccountRoutes(app, {
  DUMMY_HASH, TWO_FACTOR_LIFETIME, auth, backupTimeZone, baseUrl, bcrypt, credentialBinding, emailTemplate,
  enqueueMail, hash, invalidateUserSessions, json, loginAccountLimiter, loginLimiter, getMailer, registrationValidation,
  notifyPasswordReset, notifySecurityChange, notifySuccessfulLogin, persistAuthenticatedSession, pool, publicUserView,
  query, restoreExpiredTemporaryPassword, session, token, twoFactorBinding, userView, validEmailAddress, verifyCaptcha,
}) {
  app.use('/api/auth', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  app.get('/api/auth/me', async (req, res, next) => {
    try {
      if (!req.session.csrfToken) req.session.csrfToken = token();
      const [current] = req.session.user
        ? await query(
            'SELECT id,email,username,role,is_primary_admin,must_change_password,two_factor_secret FROM users WHERE id=?',
            [req.session.user.id],
          )
        : [null];
      if (current) req.session.user = { ...req.session.user, ...userView(current) };
      const [pending] = req.session.pendingVerification
        ? await query('SELECT email,verified_at FROM users WHERE id=?', [req.session.pendingVerification])
        : [null];
      if (req.session.pendingVerification && (!pending || pending.verified_at)) delete req.session.pendingVerification;
      res.json({
        user: await publicUserView(current),
        pendingVerification: pending && !pending.verified_at ? { email: pending.email } : null,
        pendingTwoFactor: !!req.session.pendingTwoFactor,
        csrfToken: req.session.csrfToken,
      });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/auth/register', loginLimiter, async (req, res, next) => {
    let conn;
    try {
      const captchaValid = await verifyCaptcha(req, 'register');
      if (!captchaValid)
        return res.status(400).json({ error: 'Completa la verificación CAPTCHA e inténtalo de nuevo.' });
      const registrationSetting = await query(
        "SELECT setting_value FROM settings WHERE setting_key='registration_enabled' LIMIT 1",
      );
      if (!registrationSetting[0] || !Boolean(json(registrationSetting[0].setting_value)))
        return res.status(403).json({ error: 'Los registros públicos están deshabilitados.' });
      const requiresValidation = await registrationValidation();
      const email = String(req.body.email || '')
          .trim()
          .toLowerCase(),
        username = String(req.body.username || '').trim(),
        password = String(req.body.password || '');
      if (
        !validEmailAddress(email) ||
        !/^[\p{L}\p{N}_-]{2,60}$/u.test(username) ||
        password.length < 8 ||
        Buffer.byteLength(password, 'utf8') > 72 ||
        !/[A-Z]/.test(password) ||
        !/[a-z]/.test(password) ||
        !/[0-9]/.test(password) ||
        !/[!@#$%^&*(),.?":{}|<>_+\-=\[\]\\/]/.test(password)
      )
        return res
          .status(400)
          .json({ error: 'Revisa el correo, nombre de usuario y requisitos de contraseña.' });
      const dup = await query('SELECT id FROM users WHERE email=? OR username=? LIMIT 1', [email, username]);
      if (dup.length)
        return res.status(409).json({ error: 'Ese correo o nombre de usuario ya está registrado.' });
      const passwordHash = await bcrypt.hash(password, 12);
      conn = await pool.getConnection();
      await conn.beginTransaction();
      if (!requiresValidation) {
        await conn.execute('INSERT INTO users (email,username,password_hash,verified_at) VALUES (?,?,?,NOW())', [email, username, passwordHash]);
        await conn.commit();
        return res.status(201).json({ ok: true });
      }
      const result = await conn.execute('INSERT INTO users (email,username,password_hash) VALUES (?,?,?)', [
        email,
        username,
        passwordHash,
      ]);
      const userId = result[0].insertId,
        raw = token();
      await conn.execute(
        "INSERT INTO account_tokens (user_id,token_hash,purpose,expires_at) VALUES (?,?,'verify',DATE_ADD(NOW(),INTERVAL 24 HOUR))",
        [userId, hash(raw)],
      );
      const now = new Date(),
        date = new Intl.DateTimeFormat('es-EC', { dateStyle: 'long', timeZone: backupTimeZone }).format(
          now,
        ),
        hour = new Intl.DateTimeFormat('es-EC', { timeStyle: 'short', timeZone: backupTimeZone }).format(
          now,
        );
      await enqueueMail(
          email,
          'Confirm your account',
          emailTemplate('register.html', {
            username,
            email,
            date,
            hour,
            verify_link: `${baseUrl(req)}/verify?token=${encodeURIComponent(raw)}`,
          }),
          conn,
        );
      await conn.commit();
      await new Promise((resolve, reject) => req.session.regenerate((error) => error ? reject(error) : resolve()));
      req.session.pendingVerification = userId;
      req.session.csrfToken = token();
      req.session.save((error) => error ? next(error) : res.status(202).json({
        pendingVerification: { email },
        csrfToken: req.session.csrfToken,
      }));
    } catch (e) {
      if (conn) await conn.rollback().catch(() => {});
      if (e.code === 'ER_DUP_ENTRY')
        return res.status(409).json({ error: 'Ese correo o nombre de usuario ya está registrado.' });
      next(e);
    } finally {
      conn?.release();
    }
  });

  app.post('/api/auth/resend-verification', loginLimiter, async (req, res, next) => {
    let conn;
    try {
      if (!req.session.pendingVerification)
        return res.status(401).json({ error: 'Inicia sesión para continuar.' });
      if (!(await verifyCaptcha(req, 'verify')))
        return res.status(400).json({ error: 'Completa la verificación CAPTCHA e inténtalo de nuevo.' });
      if (!getMailer()) return res.status(503).json({ error: 'La verificación requiere que SMTP esté configurado.' });
      conn = await pool.getConnection();
      await conn.beginTransaction();
      const [rows] = await conn.execute('SELECT id,email,username,verified_at FROM users WHERE id=? FOR UPDATE', [req.session.pendingVerification]);
      const user = rows[0];
      if (!user || user.verified_at) {
        await conn.rollback();
        return res.status(400).json({ error: 'La cuenta ya está verificada o no existe.' });
      }
      if (!validEmailAddress(user.email)) {
        await conn.rollback();
        return res.status(400).json({ error: 'El correo de la cuenta no es válido.' });
      }
      const raw = token(), now = new Date();
      await conn.execute("UPDATE account_tokens SET used_at=NOW() WHERE user_id=? AND purpose='verify' AND used_at IS NULL", [user.id]);
      await conn.execute("INSERT INTO account_tokens (user_id,token_hash,purpose,expires_at) VALUES (?,?,'verify',DATE_ADD(NOW(),INTERVAL 24 HOUR))", [user.id, hash(raw)]);
      await enqueueMail(user.email, 'Confirm your account', emailTemplate('register.html', {
        username: user.username, email: user.email,
        date: new Intl.DateTimeFormat('es-EC', { dateStyle: 'long', timeZone: backupTimeZone }).format(now),
        hour: new Intl.DateTimeFormat('es-EC', { timeStyle: 'short', timeZone: backupTimeZone }).format(now),
        verify_link: `${baseUrl(req)}/verify?token=${encodeURIComponent(raw)}`,
      }), conn);
      await conn.commit();
      res.json({ ok: true });
    } catch (error) {
      if (conn) await conn.rollback().catch(() => {});
      next(error);
    } finally {
      conn?.release();
    }
  });

  app.post('/api/auth/login', loginLimiter, loginAccountLimiter, async (req, res, next) => {
    try {
      const captchaValid = await verifyCaptcha(req, 'login');
      if (!captchaValid)
        return res.status(400).json({ error: 'Completa la verificación CAPTCHA e inténtalo de nuevo.' });
      const rememberMe = req.body?.rememberMe === true || req.body?.rememberMe === 'on';
      const identifier = String(req.body.email || '')
          .trim()
          .toLowerCase(),
        password = String(req.body.password || '');
      let rows =
        identifier.length <= 254
          ? await query(
              'SELECT id,email,username,password_hash,role,is_primary_admin,verified_at,must_change_password,previous_password_hash,temporary_password_expires_at,two_factor_secret,(must_change_password=1 AND temporary_password_expires_at IS NOT NULL AND temporary_password_expires_at<=UTC_TIMESTAMP()) AS temporaryExpired FROM users WHERE email=? OR username=? LIMIT 1',
              [identifier, identifier],
            )
          : [];
      let u = rows[0];
      if (u?.temporaryExpired) {
        await restoreExpiredTemporaryPassword(u.id);
        rows = await query(
          'SELECT id,email,username,password_hash,role,is_primary_admin,verified_at,must_change_password,previous_password_hash,temporary_password_expires_at,two_factor_secret FROM users WHERE id=?',
          [u.id],
        );
        u = rows[0];
      }
      const passwordWithinLimit = Buffer.byteLength(password, 'utf8') <= 72,
        validPassword = await bcrypt.compare(
          passwordWithinLimit ? password : 'oversized-password-input',
          u?.password_hash || DUMMY_HASH,
        );
      if (!u || !passwordWithinLimit || !validPassword || u.temporaryExpired)
        return res
          .status(401)
          .json({ error: 'No se pudo iniciar sesión. Comprueba tus datos y que tu correo esté confirmado.' });
      await new Promise((resolve, reject) => req.session.regenerate((e) => (e ? reject(e) : resolve())));
      req.session.rememberMe = rememberMe;
      if (!u.verified_at) {
        req.session.pendingVerification = u.id;
        req.session.csrfToken = token();
        return req.session.save((e) => e ? next(e) : res.json({
          pendingVerification: { email: u.email }, csrfToken: req.session.csrfToken,
        }));
      }
      if (u.two_factor_secret) {
        req.session.pendingTwoFactor = { id: u.id, binding: twoFactorBinding(u), expires: Date.now() + TWO_FACTOR_LIFETIME };
        req.session.csrfToken = token();
        return req.session.save((e) => e ? next(e) : res.json({
          pendingTwoFactor: true, csrfToken: req.session.csrfToken,
        }));
      }
      req.session.user = userView(u);
      req.session.credentialBinding = credentialBinding(u.id, u.password_hash);
      req.session.authenticatedAt = Date.now();
      persistAuthenticatedSession(req.session);
      req.session.csrfToken = token();
      req.session.save(async (e) => {
        if (e) return next(e);
        notifySuccessfulLogin(u, req);
        res.json({ user: req.session.user, csrfToken: req.session.csrfToken });
      });
    } catch (e) {
      next(e);
    }
  });

  app.post('/api/auth/logout', async (req, res, next) => {
    req.session.destroy((e) =>
      e
        ? next(e)
        : res
            .clearCookie('teralth.sid', {
              httpOnly: true,
              sameSite: 'strict',
              secure: process.env.NODE_ENV === 'production',
            })
            .json({ ok: true }),
    );
  });

  app.post('/api/auth/password', auth, loginLimiter, async (req, res, next) => {
    try {
      const captchaValid = await verifyCaptcha(req, 'change');
      if (!captchaValid)
        return res.status(400).json({ error: 'Completa la verificación CAPTCHA e inténtalo de nuevo.' });
      const current = String(req.body.currentPassword || ''),
        password = String(req.body.password || '');
      const [u] = await query(
        'SELECT id,email,username,password_hash,role,is_primary_admin,verified_at,must_change_password,previous_password_hash,temporary_password_expires_at,two_factor_secret,(temporary_password_expires_at IS NOT NULL AND temporary_password_expires_at<=UTC_TIMESTAMP()) AS temporaryExpired FROM users WHERE id=?',
        [req.session.user.id],
      );
      if (u?.must_change_password && u.temporaryExpired)
        return res.status(428).json({ error: 'La contraseña temporal venció. Solicita una nueva.' });
      if (!u || !u.verified_at || !(await bcrypt.compare(current, u.password_hash)))
        return res.status(400).json({ error: 'La contraseña actual no es correcta.' });
      if (
        password.length < 8 ||
        Buffer.byteLength(password, 'utf8') > 72 ||
        !/[A-Z]/.test(password) ||
        !/[a-z]/.test(password) ||
        !/[0-9]/.test(password) ||
        !/[!@#$%^&*(),.?":{}|<>_+\-=\[\]\\/]/.test(password)
      )
        return res
          .status(400)
          .json({ error: 'Usa 8 caracteres o más con mayúscula, minúscula, número y símbolo.' });
      if (u.must_change_password && password === current)
        return res.status(400).json({ error: 'La contraseña nueva debe ser distinta de la inicial.' });
      const nextPasswordHash = await bcrypt.hash(password, 12);
      const [updated] = await pool.execute(
        'UPDATE users SET password_hash=?,must_change_password=FALSE,previous_password_hash=NULL,temporary_password_expires_at=NULL WHERE id=? AND password_hash=? AND (temporary_password_expires_at IS NULL OR temporary_password_expires_at>UTC_TIMESTAMP())',
        [nextPasswordHash, u.id, u.password_hash],
      );
      if (!updated.affectedRows)
        return res.status(409).json({ error: 'La contraseña cambió o venció. Vuelve a iniciar sesión.' });
      const notificationQueued = await notifySecurityChange(
        u, 'password_changed.html', 'Password updated',
      );
      const previousTwoFactorBinding = req.session.twoFactorBinding;
      const rememberMe = req.session.rememberMe === true;
      await invalidateUserSessions(u.id);
      await new Promise((resolve, reject) => req.session.regenerate((e) => (e ? reject(e) : resolve())));
      req.session.rememberMe = rememberMe;
      req.session.user = { ...userView(u), mustChangePassword: false };
      req.session.credentialBinding = credentialBinding(u.id, nextPasswordHash);
      req.session.authenticatedAt = Date.now();
      persistAuthenticatedSession(req.session);
      if (previousTwoFactorBinding) req.session.twoFactorBinding = previousTwoFactorBinding;
      req.session.csrfToken = token();
      req.session.save((e) =>
        e ? next(e) : res.json({ ok: true, csrfToken: req.session.csrfToken, notificationQueued }),
      );
    } catch (e) {
      next(e);
    }
  });

  app.post('/api/auth/forgot', loginLimiter, async (req, res, next) => {
    const generic = {
      message: 'Si el correo coincide con una cuenta verificada, recibirás un enlace para restablecer tu contraseña.',
    };
    try {
      const captchaValid = await verifyCaptcha(req, 'forgot');
      if (!captchaValid)
        return res.status(400).json({ error: 'Completa la verificación CAPTCHA e inténtalo de nuevo.' });
      if (!getMailer())
        return res.status(503).json({ error: 'El restablecimiento requiere que SMTP esté configurado.' });
      const email = String(req.body.email || '').trim().toLowerCase();
      const [u] =
        email.length <= 254
          ? await query(
              'SELECT id,email,username FROM users WHERE email=? AND verified_at IS NOT NULL',
              [email],
            )
          : [null];
      if (u && getMailer() && validEmailAddress(u.email)) {
        const raw = token(),
          conn = await pool.getConnection();
        try {
          await conn.beginTransaction();
          const [[current]] = await conn.execute(
            'SELECT email,verified_at FROM users WHERE id=? FOR UPDATE',
            [u.id],
          );
          if (!current?.verified_at || current.email !== u.email) {
            await conn.rollback();
            return res.json(generic);
          }
          await conn.execute(
            "UPDATE account_tokens SET used_at=NOW() WHERE user_id=? AND purpose='reset' AND used_at IS NULL",
            [u.id],
          );
          await conn.execute(
            "INSERT INTO account_tokens (user_id,token_hash,purpose,expires_at) VALUES (?,?,'reset',DATE_ADD(NOW(),INTERVAL 1 HOUR))",
            [u.id, hash(raw)],
          );
          const date = new Intl.DateTimeFormat('es-EC', {
              dateStyle: 'long',
              timeZone: backupTimeZone,
            }).format(new Date()),
            hour = new Intl.DateTimeFormat('es-EC', {
              timeStyle: 'short',
              timeZone: backupTimeZone,
            }).format(new Date());
          await enqueueMail(
            u.email,
            'Reset your password',
            emailTemplate('password_reset.html', {
              username: u.username,
              email: u.email,
              date,
              hour,
              reset_link: `${baseUrl(req)}/reset?token=${encodeURIComponent(raw)}`,
            }),
            conn,
          );
          await conn.commit();
        } catch (error) {
          await conn.rollback().catch(() => {});
          console.error('[Teralth Wiki] Password recovery could not be queued:', error.code || error.name || 'Error');
          return res.json(generic);
        } finally {
          conn.release();
        }
      }
      res.json(generic);
    } catch (e) {
      next(e);
    }
  });

  app.post('/api/auth/reset', loginLimiter, async (req, res, next) => {
    let conn;
    try {
      const captchaValid = await verifyCaptcha(req, 'reset');
      if (!captchaValid)
        return res.status(400).json({ error: 'Completa la verificación CAPTCHA e inténtalo de nuevo.' });
      const raw = String(req.body.token || ''),
        password = String(req.body.password || '');
      if (
        !raw ||
        raw.length > 200 ||
        password.length < 8 ||
        Buffer.byteLength(password, 'utf8') > 72 ||
        !/[A-Z]/.test(password) ||
        !/[a-z]/.test(password) ||
        !/[0-9]/.test(password) ||
        !/[!@#$%^&*(),.?":{}|<>_+\-=\[\]\\/]/.test(password)
      )
        return res
          .status(400)
          .json({ error: 'El enlace no es válido o la contraseña no cumple los requisitos.' });
      conn = await pool.getConnection();
      await conn.beginTransaction();
      const [rows] = await conn.execute(
        "SELECT id,user_id FROM account_tokens WHERE token_hash=? AND purpose='reset' AND used_at IS NULL AND expires_at>NOW() LIMIT 1 FOR UPDATE",
        [hash(raw)],
      );
      const entry = rows[0];
      if (!entry) {
        await conn.rollback();
        return res.status(400).json({ error: 'El enlace venció o ya fue utilizado. Solicita otro.' });
      }
      const [used] = await conn.execute(
        'UPDATE account_tokens SET used_at=NOW() WHERE id=? AND used_at IS NULL',
        [entry.id],
      );
      if (!used.affectedRows) {
        await conn.rollback();
        return res.status(400).json({ error: 'El enlace ya fue utilizado. Solicita otro.' });
      }
      await conn.execute('UPDATE users SET password_hash=?,must_change_password=FALSE,previous_password_hash=NULL,temporary_password_expires_at=NULL WHERE id=?', [
        await bcrypt.hash(password, 12),
        entry.user_id,
      ]);
      await conn.execute(
        "UPDATE account_tokens SET used_at=NOW() WHERE user_id=? AND purpose='reset' AND used_at IS NULL",
        [entry.user_id],
      );
      await conn.commit();
      conn.release();
      conn = null;
      await invalidateUserSessions(entry.user_id);
      await notifyPasswordReset(entry.user_id);
      res.json({ ok: true });
    } catch (e) {
      if (conn) await conn.rollback().catch(() => {});
      next(e);
    } finally {
      conn?.release();
    }
  });

  app.post('/api/auth/reset-account', loginLimiter, async (req, res, next) => {
    try {
      const raw = String(req.body.token || '');
      if (!raw || raw.length > 200) return res.status(400).json({ error: 'El enlace venció o no es válido.' });
      const [entry] = await query(
        "SELECT u.email FROM account_tokens t JOIN users u ON u.id=t.user_id WHERE t.token_hash=? AND t.purpose='reset' AND t.used_at IS NULL AND t.expires_at>NOW() AND u.verified_at IS NOT NULL LIMIT 1",
        [hash(raw)],
      );
      if (!entry) return res.status(400).json({ error: 'El enlace venció o no es válido.' });
      res.set('Cache-Control', 'no-store').json({ email: entry.email });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/auth/verify', async (req, res, next) => {
    let conn;
    try {
      const raw = String(req.body.token || '');
      if (!raw || raw.length > 200) return res.status(400).json({ error: 'El enlace venció o no es válido.' });
      conn = await pool.getConnection();
      await conn.beginTransaction();
      const [rows] = await conn.execute(
        "SELECT id,user_id FROM account_tokens WHERE token_hash=? AND purpose='verify' AND used_at IS NULL AND expires_at>NOW() LIMIT 1 FOR UPDATE",
        [hash(raw)],
      );
      const entry = rows[0];
      if (!entry) {
        await conn.rollback();
        return res.status(400).json({ error: 'El enlace venció o no es válido.' });
      }
      await conn.execute('UPDATE users SET verified_at=NOW() WHERE id=?', [entry.user_id]);
      const [used] = await conn.execute(
        'UPDATE account_tokens SET used_at=NOW() WHERE id=? AND used_at IS NULL',
        [entry.id],
      );
      if (!used.affectedRows) {
        await conn.rollback();
        return res.status(400).json({ error: 'El enlace ya fue utilizado.' });
      }
      await conn.commit();
      if (Number(req.session.pendingVerification) === Number(entry.user_id)) delete req.session.pendingVerification;
      res.json({ ok: true });
    } catch (e) {
      if (conn) await conn.rollback().catch(() => {});
      next(e);
    } finally {
      conn?.release();
    }
  });
}

module.exports = { registerAccountRoutes };
