'use strict';
const crypto = require('node:crypto');
const multer = require('multer');
const sharp = require('sharp');
const sanitizeHtml = require('sanitize-html');
const fs = require('node:fs/promises');
const path = require('node:path');
const imageStorage = require('./media/upload-storage');
const statements = [
  `CREATE TABLE IF NOT EXISTS public_profiles (user_id BIGINT NOT NULL PRIMARY KEY,is_public INT NOT NULL DEFAULT 0,banner VARCHAR(50) NOT NULL DEFAULT '',biography TEXT NOT NULL,show_name INT NOT NULL DEFAULT 0,show_email INT NOT NULL DEFAULT 0,show_avatar INT NOT NULL DEFAULT 1,show_role INT NOT NULL DEFAULT 1,show_joined INT NOT NULL DEFAULT 0,show_presence INT NOT NULL DEFAULT 0,show_followers INT NOT NULL DEFAULT 1,show_activity INT NOT NULL DEFAULT 0,feed_policy VARCHAR(20) NOT NULL DEFAULT 'nobody',last_seen BIGINT NULL,last_activity VARCHAR(30) NULL)`,
  `CREATE TABLE IF NOT EXISTS profile_follows (follower_id BIGINT NOT NULL,followed_id BIGINT NOT NULL,PRIMARY KEY(follower_id,followed_id))`,
  `CREATE TABLE IF NOT EXISTS profile_feed (id VARCHAR(32) NOT NULL PRIMARY KEY,user_id BIGINT NOT NULL,author_id BIGINT NOT NULL,parent_id VARCHAR(32) NULL,body TEXT NOT NULL,created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS profile_activity (id VARCHAR(32) NOT NULL PRIMARY KEY,user_id BIGINT NOT NULL,action VARCHAR(30) NOT NULL,created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS profile_images (id VARCHAR(32) NOT NULL PRIMARY KEY,user_id BIGINT NOT NULL,filename VARCHAR(50) NOT NULL,content MEDIUMTEXT NOT NULL)`,
];
async function ensurePublicProfileSchema(pool) {
  for (const sql of statements) await pool.query(sql);
  for(const sql of [
    'CREATE INDEX idx_profile_follow_target ON profile_follows (followed_id,follower_id)',
    'CREATE INDEX idx_profile_feed_owner_parent ON profile_feed (user_id,parent_id,created_at,id)',
    'CREATE INDEX idx_profile_activity_owner ON profile_activity (user_id,created_at,id)',
    'CREATE INDEX idx_profile_images_owner ON profile_images (user_id,filename)',
  ])try{await pool.query(sql);}catch(error){if(error.code!=='ER_DUP_KEYNAME'&&!/index .+ already exists/i.test(error.message||''))throw error;}
}
const flags = [
  'show_name',
  'show_email',
  'show_avatar',
  'show_role',
  'show_joined',
  'show_presence',
  'show_followers',
  'show_activity',
];
const activities = [
  'reading_documentation',
  'viewing_profile',
  'editing_profile',
  'editing_documentation',
  'managing_settings',
];
async function profileAvatarAccess({ filename, viewerId, query }) {
  if (!/^\/media\/(?:[A-Za-z0-9_-]{16}|[a-f0-9-]{36}|avatar_[1-9]\d{0,14})\.(?:png|jpg|gif|webp)$/.test(filename || ''))
    return { managed: false, allowed: true, public: true };
  const [row] = await query(
    `SELECT up.user_id,p.is_public,p.show_avatar,u.verified_at
       FROM user_profiles up
       LEFT JOIN public_profiles p ON p.user_id=up.user_id
       JOIN users u ON u.id=up.user_id
      WHERE up.avatar=? LIMIT 1`,
    [filename],
  );
  if (!row) return /^\/media\/avatar_/.test(filename)
    ? { managed: true, allowed: false, public: false }
    : { managed: false, allowed: true, public: true };
  if (Number(viewerId) === Number(row.user_id))
    return { managed: true, allowed: true, public: false };
  const allowed = !!row.verified_at && Number(row.is_public) === 1 && Number(row.show_avatar) === 1;
  return { managed: true, allowed, public: false };
}
const validId = (value) => /^[1-9]\d{0,14}$/.test(String(value)) && Number.isSafeInteger(Number(value));
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
function sanitizeBiography(value, userId) {
  if (typeof value !== 'string' || Buffer.byteLength(value) > 30000)
    throw fail('The biography must not exceed 30 KB.');
  return sanitizeHtml(value, {
    allowedTags: [
      'p',
      'div',
      'br',
      'h2',
      'h3',
      'strong',
      'b',
      'em',
      'i',
      'u',
      's',
      'span',
      'a',
      'img',
      'ul',
      'ol',
      'li',
      'table',
      'thead',
      'tbody',
      'tfoot',
      'tr',
      'td',
      'th',
      'caption',
      'hr',
    ],
    allowedAttributes: {
      '*': ['style'],
      a: ['href', 'title', 'target', 'rel'],
      img: ['src', 'alt', 'width', 'height'],
      td: ['colspan', 'rowspan'],
      th: ['colspan', 'rowspan'],
    },
    allowedSchemes: ['https', 'http', 'mailto'],
    allowProtocolRelative: false,
    allowedStyles: {
      '*': {
        color: [/^#[0-9a-f]{3,8}$/i, /^rgb\([\d, %]+\)$/, /^[a-z]+$/i],
        'background-color': [/^#[0-9a-f]{3,8}$/i, /^rgb\([\d, %]+\)$/, /^[a-z]+$/i],
        'text-align': [/^(left|center|right)$/],
        'text-decoration': [/^(underline|line-through)$/],
      },
    },
    transformTags: {
      a: (_tag, attrs) => ({
        tagName: 'a',
        attribs: {
          href: attrs.href || '',
          title: String(attrs.title || '').slice(0, 200),
          target: '_blank',
          rel: 'noopener noreferrer nofollow ugc',
        },
      }),
      img: (_tag, attrs) => {
        const src = attrs.src || '';
        const safe =
          /^https:\/\/[^\s]+$/i.test(src) ||
          new RegExp(`^/api/users/${Number(userId)}/images/[a-f0-9]{32}$`).test(src);
        return { tagName: 'img', attribs: safe ? { src, alt: String(attrs.alt || '').slice(0, 300) } : {} };
      },
      td: (_tag, attrs) => ({
        tagName: 'td',
        attribs: {
          ...attrs,
          colspan: String(Math.min(20, Math.max(1, Number(attrs.colspan) || 1))),
          rowspan: String(Math.min(20, Math.max(1, Number(attrs.rowspan) || 1))),
        },
      }),
      th: (_tag, attrs) => ({
        tagName: 'th',
        attribs: {
          ...attrs,
          colspan: String(Math.min(20, Math.max(1, Number(attrs.colspan) || 1))),
          rowspan: String(Math.min(20, Math.max(1, Number(attrs.rowspan) || 1))),
        },
      }),
    },
    nestingLimit: 20,
  });
}
const { requireAccountPermission } = require('./account-permissions');

function registerPublicProfileRoutes(app, { pool, query, auth, canUser, limiter, notifyFeedActivity = async () => {}, notifyFollower = async () => {}, uploadsRoot = path.resolve(__dirname, '../uploads') }) {
  let imageJobs=0;
  const ensure = (id) => query("INSERT IGNORE INTO public_profiles (user_id,biography) VALUES (?,'')", [id]);
  const wrap = (callback) => async (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    res.vary('Cookie');
    try {
      await callback(req, res);
    } catch (error) {
      if (error.status) return res.status(error.status).json({ error: error.message });
      next(error);
    }
  };
  const profile = async (req, id = req.params.id, connection = null, allowNickname = false) => {
    const numeric = validId(id);
    const nickname = String(id).replace(/^@/, '');
    if (!numeric && (!allowNickname || !/^[\p{L}\p{N}_-]{2,60}$/u.test(nickname))) throw fail('Profile not found.', 404);
    const run = connection ? async (sql, args) => (await connection.execute(sql, args))[0] : query;
    const [row] = await run(
      'SELECT p.*,u.username,u.email,u.role,u.created_at,up.full_name,up.avatar FROM public_profiles p JOIN users u ON u.id=p.user_id LEFT JOIN user_profiles up ON up.user_id=u.id WHERE ' + (numeric ? 'p.user_id=?' : 'LOWER(u.username)=LOWER(?)') + ' AND u.verified_at IS NOT NULL',
      [numeric ? Number(id) : nickname],
    );
    if (!row || (!Number(row.is_public) && Number(req.session.user?.id) !== Number(row.user_id)))
      throw fail('Profile not found.', 404);
    return row;
  };
  const verified = async (req) => {
    const [user] = await query('SELECT id,username,verified_at,must_change_password FROM users WHERE id=?', [
      req.session.user.id,
    ]);
    if (!user?.verified_at || user.must_change_password)
      throw fail('Verify your account before continuing.', 403);
    return user;
  };
  const project = (row) => {
    const value = {
      id: Number(row.user_id),
      username: row.username,
      biography: sanitizeBiography(row.biography, row.user_id),
      banner: row.banner ? `/api/users/${row.user_id}/banner` : '',
      isPublic: !!Number(row.is_public),
    };
    if (Number(row.show_name)) value.fullName = row.full_name || '';
    if (Number(row.show_email)) value.email = row.email;
    if (Number(row.show_avatar))
      value.avatar = /^\/media\/[A-Za-z0-9_-]+\.(?:png|jpg|webp|gif)$/.test(row.avatar || '')
        ? row.avatar
        : '';
    if (Number(row.show_role)) value.role = row.role;
    if (Number(row.show_joined)) value.joinedAt = row.created_at;
    if (Number(row.show_presence) && activities.includes(row.last_activity)) {
      value.lastSeen = row.last_seen;
      value.lastActivity = row.last_activity;
    }
    value.showActivity = !!Number(row.show_activity);
    value.showFollowers = !!Number(row.show_followers);
    return value;
  };
  const canWrite = async (row, userId, connection = null) => {
    if (Number(row.user_id) === Number(userId)) return true;
    if (row.feed_policy === 'everyone') return true;
    if (row.feed_policy !== 'following') return false;
    const rows = connection
      ? (
          await connection.execute(
            'SELECT follower_id FROM profile_follows WHERE follower_id=? AND followed_id=?',
            [row.user_id, userId],
          )
        )[0]
      : await query('SELECT follower_id FROM profile_follows WHERE follower_id=? AND followed_id=?', [
          row.user_id,
          userId,
        ]);
    return !!rows.length;
  };
  const pageData = (req) => {
    const raw = String(req.query.page || '1');
    if (!/^[1-9]\d{0,5}$/.test(raw)) throw fail('Invalid page.');
    return { page: Number(raw), offset: (Number(raw) - 1) * 10 };
  };
  app.use('/api', (req, res, next) => {
    const id = req.session.user?.id;
    if (!id) return next();
    let action;
    const url = req.originalUrl.split('?')[0];
    if (req.method === 'GET' && /^\/api\/pages(?:\/|$)/.test(url)) action = 'reading_documentation';
    else if (req.method === 'GET' && /^\/api\/(?:users\/\d+|profile)(?:\/|$)/.test(url))
      action = 'viewing_profile';
    else if (['PUT', 'POST', 'DELETE'].includes(req.method) && /^\/api\/profile(?:\/|$)/.test(url))
      action = 'editing_profile';
    else if (['PUT', 'POST', 'DELETE'].includes(req.method) && /^\/api\/admin\/pages(?:\/|$)/.test(url))
      action = 'editing_documentation';
    else if (['PUT', 'POST'].includes(req.method) && /^\/api\/admin\/settings$/.test(url))
      action = 'managing_settings';
    if (action)
      res.once('finish', () => {
        if (res.statusCode >= 400) return;
        (async () => {
          const [row] = await query(
            'SELECT show_presence,show_activity,last_seen,last_activity FROM public_profiles WHERE user_id=?',
            [id],
          );
          if (!row || (!Number(row.show_presence) && !Number(row.show_activity))) return;
          const now = Date.now();
          if (row.last_activity === action && now - Number(row.last_seen) < 60000) return;
          await query('UPDATE public_profiles SET last_seen=?,last_activity=? WHERE user_id=?', [
            now,
            action,
            id,
          ]);
          if (Number(row.show_activity)) {
            await query('INSERT INTO profile_activity (id,user_id,action) VALUES (?,?,?)', [
              crypto.randomBytes(16).toString('hex'),
              id,
              action,
            ]);
            const rows = await query(
              'SELECT id FROM profile_activity WHERE user_id=? ORDER BY created_at DESC,id DESC LIMIT 1000 OFFSET 200',
              [id],
            );
            if (rows.length)
              await query(
                `DELETE FROM profile_activity WHERE user_id=? AND id IN (${rows.map(()=>'?').join(',')})`,
                [id, ...rows.map(row=>row.id)],
              );
          }
        })().catch((error) =>
          console.error('[TxWiki] Profile activity could not be recorded', error.code || error.name),
        );
      });
    next();
  });
  app.get(
    '/api/profile/public',
    auth,
    wrap(async (req, res) => {
      await ensure(req.session.user.id);
      const [settings] = await query('SELECT * FROM public_profiles WHERE user_id=?', [req.session.user.id]);
      res.json({
        settings: { ...settings, banner: settings.banner ? `/api/users/${settings.user_id}/banner` : '' },
      });
    }),
  );
  app.put(
    '/api/profile/public',
    auth,
    limiter,
    wrap(async (req, res) => {
      await verified(req);
      const body = req.body || {};
      for (const key of ['is_public', ...flags])
        if (typeof body[key] !== 'boolean') throw fail('Choose the visibility of each profile field.');
      if (!['nobody', 'everyone', 'following'].includes(body.feed_policy))
        throw fail('Choose who can post on your feed.');
      if (body.biographyHtml !== undefined && !await canUser(req.session.user.id, 'admin.view'))
        throw fail('Only administrators can edit biography HTML.', 403);
      const bio = sanitizeBiography(body.biographyHtml ?? body.biography, req.session.user.id);
      const canEditBio = await canUser(req.session.user.id, 'account.biography');
      await ensure(req.session.user.id);
      if (!canEditBio) {
        const [current] = await query('SELECT biography FROM public_profiles WHERE user_id=?', [req.session.user.id]);
        if (bio !== sanitizeBiography(current?.biography, req.session.user.id))
          throw fail('Your role does not allow this account change.', 403);
      }
      await query(
        `UPDATE public_profiles SET is_public=?,${canEditBio ? 'biography=?,' : ''}${flags.map((key) => key + '=?').join(',')},feed_policy=? WHERE user_id=?`,
        [
          Number(body.is_public),
          ...(canEditBio ? [bio] : []),
          ...flags.map((key) => Number(body[key])),
          body.feed_policy,
          req.session.user.id,
        ],
      );
      res.json({ ok: true, biography: bio });
    }),
  );
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 0 },
  }).single('image');
  const imageUpload = (req, res, next) =>
    upload(req, res, (error) =>
      error
        ? res
            .status(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400)
            .json({ error: 'Choose one JPEG, PNG or WebP image up to 5 MB.' })
        : next(),
    );
  for (const kind of ['banner', 'images'])
    app.post(
      '/api/profile/public/' + kind,
      auth,
      limiter,
      (req, _res, next) => kind === 'images'
        ? requireAccountPermission(canUser, req.session.user.id, 'biography').then(() => next(), next)
        : next(),
      imageUpload,
      wrap(async (req, res) => {
        await verified(req);
        if (!req.file || !['image/jpeg', 'image/png', 'image/webp'].includes(req.file.mimetype))
          throw fail('Choose a JPEG, PNG or WebP image.');
        const bytes=req.file.buffer;
        const raster=bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) || (bytes[0]===255&&bytes[1]===216&&bytes[2]===255) || (bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WEBP');
        if(!raster)throw fail('The image could not be processed.');
        if(imageJobs>=2)throw fail('Image processing is busy. Try again shortly.',429);
        imageJobs++;
        let image;
        try {
          const input = sharp(req.file.buffer, { limitInputPixels: 20000000, animated: false });
          const meta = await input.metadata();
          if (!['jpeg', 'png', 'webp'].includes(meta.format)) throw new Error();
          image = await input
            .rotate()
            .resize({
              width: kind === 'banner' ? 1600 : 1200,
              height: kind === 'banner' ? 480 : 1200,
              fit: kind === 'banner' ? 'cover' : 'inside',
              withoutEnlargement: true,
            })
            .png()
            .toBuffer();
        } catch {
          throw fail('The image could not be processed.');
        } finally {
          imageJobs--;
        }
        await ensure(req.session.user.id);
        const id = crypto.randomBytes(16).toString('hex'),
          filename = kind === 'banner' ? id + '.png' : `profile_${req.session.user.id}_${id.slice(0, 16)}.png`;
        const conn = await pool.getConnection();
        try {
          await conn.beginTransaction();
          const [profiles] = await conn.execute(
            'SELECT banner FROM public_profiles WHERE user_id=? FOR UPDATE',
            [req.session.user.id],
          );
          const [counts] = await conn.execute(
            'SELECT COUNT(*) AS total FROM profile_images WHERE user_id=?',
            [req.session.user.id],
          );
          if (kind !== 'banner' && counts[0].total >= 30)
            throw fail('You can upload up to 30 biography images.');
          await conn.execute('INSERT INTO profile_images (id,user_id,filename,content) VALUES (?,?,?,?)', [
            id,
            req.session.user.id,
            filename,
            image.toString('base64'),
          ]);
          if (kind === 'banner') {
            await conn.execute('UPDATE public_profiles SET banner=? WHERE user_id=?', [
              filename,
              req.session.user.id,
            ]);
            if (profiles[0]?.banner)
              await conn.execute('DELETE FROM profile_images WHERE user_id=? AND filename=?', [
                req.session.user.id,
                profiles[0].banner,
              ]);
          }
          await conn.commit();
        } catch (error) {
          await conn.rollback();
          throw error;
        } finally {
          conn.release();
        }
        await imageStorage.writeImage(path.join(uploadsRoot, kind === 'banner' ? 'banners' : 'wiki-posts'),
          kind === 'banner' ? `banner_${req.session.user.id}.png` : filename, image, { replace: kind === 'banner' });
        res.json({
          url: `/api/users/${req.session.user.id}/` + (kind === 'banner' ? 'banner' : 'images/' + id),
        });
      }),
    );
  app.delete(
    '/api/profile/public/banner',
    auth,
    limiter,
    wrap(async (req, res) => {
      await ensure(req.session.user.id);
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const [rows] = await conn.execute('SELECT banner FROM public_profiles WHERE user_id=? FOR UPDATE', [
          req.session.user.id,
        ]);
        await conn.execute("UPDATE public_profiles SET banner='' WHERE user_id=?", [req.session.user.id]);
        await conn.execute('DELETE FROM profile_images WHERE user_id=? AND filename=?', [
          req.session.user.id,
          rows[0].banner,
        ]);
        await conn.commit();
        await fs.unlink(path.join(uploadsRoot, 'banners', `banner_${req.session.user.id}.png`))
          .catch(error => { if (error.code !== 'ENOENT') throw error; });
        res.json({ ok: true });
      } catch (error) {
        await conn.rollback();
        throw error;
      } finally {
        conn.release();
      }
    }),
  );
  for (const kind of ['banner', 'images/:image'])
    app.get(
      '/api/users/:id/' + kind,
      wrap(async (req, res) => {
        const row = await profile(req);
        let filename = row.banner;
        if (kind !== 'banner') {
          if (!/^[a-f0-9]{32}$/.test(req.params.image)) throw fail('Image not found.', 404);
          const [image] = await query('SELECT filename FROM profile_images WHERE id=? AND user_id=?', [
            req.params.image,
            row.user_id,
          ]);
          filename = image?.filename;
        }
        if (!/^(?:[a-f0-9]{32}\.(?:png|webp)|profile_[1-9]\d{0,14}_[a-f0-9]{16}\.png)$/.test(filename || '')) throw fail('Image not found.', 404);
        const [image] = await query('SELECT content FROM profile_images WHERE filename=? AND user_id=?', [
          filename,
          row.user_id,
        ]);
        if (!image) throw fail('Image not found.', 404);
        const bytes = Buffer.from(image.content, 'base64');
        const png = filename.endsWith('.png') ? bytes : await sharp(bytes, { limitInputPixels: 20000000 }).png().toBuffer();
        const target = path.join(uploadsRoot, kind === 'banner' ? 'banners' : 'wiki-posts');
        const storageName = kind === 'banner' ? `banner_${row.user_id}.png`
          : filename.startsWith('profile_') ? filename : `profile_${row.user_id}_${filename.slice(0, 16)}.png`;
        // Existing database images remain a recovery source while moving to files.
        try { await fs.access(path.join(target, storageName)); }
        catch (error) {
          if (error.code !== 'ENOENT') throw error;
          await imageStorage.writeImage(target, storageName, png, { replace: true });
        }
        res.type('png').set('Cache-Control', 'private, no-store').set('X-Content-Type-Options', 'nosniff').send(png);
      }),
    );
  app.get(
    '/api/users/:id',
    wrap(async (req, res) => {
      const row = await profile(req, req.params.id, null, true),
        own = Number(req.session.user?.id) === Number(row.user_id),
        value = project(row);
      const [followers] = await query('SELECT COUNT(*) AS total FROM profile_follows WHERE followed_id=?', [
        row.user_id,
      ]);
      const [following] = await query('SELECT COUNT(*) AS total FROM profile_follows WHERE follower_id=?', [
        row.user_id,
      ]);
      if (value.showFollowers || own) {
        value.followers = Number(followers.total);
        value.following = Number(following.total);
      }
      value.isFollowing = req.session.user
        ? !!(
            await query('SELECT follower_id FROM profile_follows WHERE follower_id=? AND followed_id=?', [
              req.session.user.id,
              row.user_id,
            ])
          ).length
        : false;
      value.canPost = !!req.session.user && (await canWrite(row, req.session.user.id));
      value.isOwner = own;
      res.json({ profile: value });
    }),
  );
  for (const kind of ['followers', 'following'])
    app.get(
      '/api/users/:id/' + kind,
      wrap(async (req, res) => {
        const row = await profile(req);
        if (!Number(row.show_followers) && Number(req.session.user?.id) !== Number(row.user_id))
          throw fail('Profile not found.', 404);
        const { page, offset } = pageData(req),
          field = kind === 'followers' ? 'followed_id' : 'follower_id',
          other = kind === 'followers' ? 'follower_id' : 'followed_id';
        const [count] = await query(`SELECT COUNT(*) AS total FROM profile_follows WHERE ${field}=?`, [
          row.user_id,
        ]);
        const rows = await query(
          `SELECT u.id,u.username,u.verified_at,p.is_public,p.show_avatar,up.avatar FROM profile_follows f JOIN users u ON u.id=f.${other} LEFT JOIN public_profiles p ON p.user_id=u.id LEFT JOIN user_profiles up ON up.user_id=u.id WHERE f.${field}=? ORDER BY u.id LIMIT 10 OFFSET ?`,
          [row.user_id, offset],
        );
        res.json({
          page,
          total: Number(count.total),
          users: rows.map((user) =>
            Number(user.is_public) && user.verified_at
              ? {
                  id: Number(user.id),
                  username: user.username,
                  avatar: Number(user.show_avatar) ? user.avatar || '' : '',
                }
              : { private: true, ...(kind==='following'&&Number(req.session.user?.id)===Number(row.user_id)?{id:Number(user.id)}:{}) },
          ),
        });
      }),
    );
  for (const method of ['post', 'delete'])
    app[method](
      '/api/users/:id/follow',
      auth,
      limiter,
      wrap(async (req, res) => {
        const actor = await verified(req);
        if(!validId(req.params.id))throw fail('Profile not found.',404);
        if(method==='delete'){
          await query('DELETE FROM profile_follows WHERE follower_id=? AND followed_id=?',[req.session.user.id,Number(req.params.id)]);
          return res.json({ok:true});
        }
        let owner, created;
        const conn = await pool.getConnection();
        try {
          await conn.beginTransaction();
          await conn.execute('SELECT user_id FROM public_profiles WHERE user_id=? FOR UPDATE', [
            req.params.id,
          ]);
          owner = await profile(req, req.params.id, conn);
          if (Number(owner.user_id) === Number(actor.id)) throw fail('You cannot follow yourself.');
          const [result] = await conn.execute(
            'INSERT IGNORE INTO profile_follows (follower_id,followed_id) VALUES (?,?)',
            [actor.id, owner.user_id],
          );
          await conn.commit();
          created = Number(result.affectedRows) > 0;
        } catch (error) {
          await conn.rollback();
          throw error;
        } finally {
          conn.release();
        }
        if (created) await notifyFollower({ owner, actor });
        res.json({ ok: true });
      }),
    );
  app.get(
    '/api/users/:id/feed',
    wrap(async (req, res) => {
      const row = await profile(req),
        { page, offset } = pageData(req);
      const [count] = await query(
        'SELECT COUNT(*) AS total FROM profile_feed WHERE user_id=? AND parent_id IS NULL',
        [row.user_id],
      );
      const posts = await query(
        'SELECT f.id,f.author_id,f.body,f.created_at,u.username FROM profile_feed f JOIN users u ON u.id=f.author_id WHERE f.user_id=? AND f.parent_id IS NULL ORDER BY f.created_at DESC,f.id DESC LIMIT 10 OFFSET ?',
        [row.user_id, offset],
      );
      const result = [];
      for (const post of posts) {
        const replies = await query(
          'SELECT f.id,f.author_id,f.body,f.created_at,u.username FROM profile_feed f JOIN users u ON u.id=f.author_id WHERE f.user_id=? AND f.parent_id=? ORDER BY f.created_at,f.id LIMIT 50',
          [row.user_id, post.id],
        );
        result.push({ ...post, replies });
      }
      res.json({ posts: result, page, total: Number(count.total) });
    }),
  );
  app.post(
    '/api/users/:id/feed',
    auth,
    limiter,
    wrap(async (req, res) => {
      const actor = await verified(req);
      const body = req.body?.body,
        parent = req.body?.parentId ?? null;
      if (
        typeof body !== 'string' ||
        !body.trim() ||
        body.length > 2000 ||
        /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(body)
      )
        throw fail('Write a message of up to 2,000 characters.');
      if (parent !== null && (typeof parent !== 'string' || !/^[a-f0-9]{32}$/.test(parent)))
        throw fail('Post not found.', 404);
      const id = crypto.randomBytes(16).toString('hex');
      const message = body.trim();
      let owner;
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        await conn.execute('SELECT user_id FROM public_profiles WHERE user_id=? FOR UPDATE', [req.params.id]);
        const row = await profile(req, req.params.id, conn);
        if (!(await canWrite(row, req.session.user.id, conn)))
          throw fail('You cannot post on this feed.', 403);
        if (parent) {
          const [parents] = await conn.execute(
            'SELECT id FROM profile_feed WHERE id=? AND user_id=? AND parent_id IS NULL',
            [parent, row.user_id],
          );
          if (!parents.length) throw fail('Post not found.', 404);
          const [counts] = await conn.execute(
            'SELECT COUNT(*) AS total FROM profile_feed WHERE parent_id=? AND user_id=?',
            [parent, row.user_id],
          );
          if (counts[0].total >= 50) throw fail('This post has reached its reply limit.');
        }
        await conn.execute(
          'INSERT INTO profile_feed (id,user_id,author_id,parent_id,body) VALUES (?,?,?,?,?)',
          [id, row.user_id, req.session.user.id, parent, message],
        );
        await conn.commit();
        owner = row;
      } catch (error) {
        await conn.rollback();
        throw error;
      } finally {
        conn.release();
      }
      if (Number(owner.user_id) !== Number(actor.id)) {
        await notifyFeedActivity({ owner, actor, isReply: parent !== null, message });
      }
      res.status(201).json({ id });
    }),
  );
  app.delete(
    '/api/users/:id/feed/:post',
    auth,
    limiter,
    wrap(async (req, res) => {
      const row = await profile(req);
      if (!/^[a-f0-9]{32}$/.test(req.params.post)) throw fail('Post not found.', 404);
      const [post] = await query('SELECT author_id FROM profile_feed WHERE id=? AND user_id=?', [
        req.params.post,
        row.user_id,
      ]);
      if (!post) throw fail('Post not found.', 404);
      if (
        Number(req.session.user.id) !== Number(post.author_id) &&
        Number(req.session.user.id) !== Number(row.user_id)
      )
        throw fail('You cannot delete this post.', 403);
      await query('DELETE FROM profile_feed WHERE user_id=? AND (id=? OR parent_id=?)', [
        row.user_id,
        req.params.post,
        req.params.post,
      ]);
      res.json({ ok: true });
    }),
  );
  app.get(
    '/api/users/:id/activity',
    wrap(async (req, res) => {
      const row = await profile(req);
      if (!Number(row.show_activity)) throw fail('Profile not found.', 404);
      const { page, offset } = pageData(req);
      const [count] = await query('SELECT COUNT(*) AS total FROM profile_activity WHERE user_id=?', [
        row.user_id,
      ]);
      const rows = await query(
        'SELECT id,action,created_at FROM profile_activity WHERE user_id=? ORDER BY created_at DESC,id DESC LIMIT 10 OFFSET ?',
        [row.user_id, offset],
      );
      res.json({
        page,
        total: Number(count.total),
        activity: rows.filter((item) => activities.includes(item.action)),
      });
    }),
  );
}
module.exports = { statements, ensurePublicProfileSchema, registerPublicProfileRoutes, sanitizeBiography, profileAvatarAccess };
