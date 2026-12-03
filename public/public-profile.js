(() => {
  'use strict';
  const $ = (selector, root = document) => root.querySelector(selector);
  const labels = (t) => ({
    reading_documentation: t('Leyendo documentación', 'Reading documentation'),
    viewing_profile: t('Revisando un perfil', 'Viewing a profile'),
    editing_profile: t('Actualizando su perfil', 'Updating their profile'),
    editing_documentation: t('Editando documentación', 'Editing documentation'),
    managing_settings: t('Gestionando ajustes', 'Managing settings'),
  });
  const supported = ['profile', 'feed', 'activity', 'followers', 'following'];
  const date = (value, state) => {
    const input =
      typeof value === 'number'
        ? new Date(value)
        : new Date(String(value).replace(' ', 'T') + (/Z$|[+-]\d\d:\d\d$/.test(value) ? '' : 'Z'));
    return Number.isNaN(input.getTime())
      ? '—'
      : new Intl.DateTimeFormat(state.lang || 'en', {
          dateStyle: 'medium',
          timeStyle: 'short',
          timeZone: state.config.site.timeZone || 'UTC',
        }).format(input);
  };
  const editorScript = () =>
    window.TxWikiEditor
      ? Promise.resolve()
      : new Promise((resolve, reject) => {
          const script = document.createElement('script');
          script.src = '/wiki-editor.js';
          script.onload = resolve;
          script.onerror = () => reject(Error('The editor could not be loaded.'));
          document.head.append(script);
        });
  async function settings(root, deps) {
    const { api, t, esc, notify, state } = deps;
    const { settings: s } = await api('/api/profile/public');
    const options = [
      ['show_name', t('Nombre completo', 'Full name')],
      ['show_email', t('Correo electrónico', 'Email address')],
      ['show_avatar', t('Avatar', 'Avatar')],
      ['show_role', t('Rol', 'Role')],
      ['show_joined', t('Fecha de registro', 'Registration date')],
      ['show_presence', t('Última actividad', 'Last seen')],
      ['show_followers', t('Seguidores y seguidos', 'Followers and following')],
      ['show_activity', t('Historial de actividad', 'Activity history')],
    ];
    const toggle = (key, title) =>
      `<label class="public-profile-switch"><input type="checkbox" role="switch" name="${key}" ${Number(s[key]) ? 'checked' : ''}><span>${title}</span></label>`;
    root.innerHTML = `<form id="publicProfileSettings"><section class="admin-section profile-publication-section"><div class="section-heading"><div><h2>${t('Perfil público', 'Public profile')}</h2><p>${t('Decide qué información pueden ver otras personas.', 'Choose what other people can see.')}</p></div><a class="secondary-button" href="/user/${state.user.id}" target="_blank" rel="noopener">${t('Ver perfil', 'View profile')}</a></div>${toggle('is_public', t('Hacer público mi perfil', 'Make my profile public'))}<div class="public-profile-options">${options.map(([key, title]) => toggle(key, title)).join('')}</div><label class="field"><span>${t('Quién puede escribir en mi feed', 'Who can post on my feed')}</span><select name="feed_policy" class="settings-input">${[
      ['nobody', t('Nadie (solo yo)', 'Nobody (only me)')],
      ['everyone', t('Todos los usuarios', 'All users')],
      ['following', t('Solo los usuarios que sigo', 'Only users I follow')],
    ]
      .map(
        ([value, title]) =>
          `<option value="${value}" ${s.feed_policy === value ? 'selected' : ''}>${title}</option>`,
      )
      .join(
        '',
      )}</select></label></section><section class="admin-section profile-banner-section"><h2>${t('Banner del perfil', 'Profile banner')}</h2><label class="field"><span>${t('Imagen JPEG, PNG o WebP de hasta 5 MB', 'JPEG, PNG or WebP image up to 5 MB')}</span><input id="profileBannerUpload" type="file" accept="image/jpeg,image/png,image/webp" data-current-src="${esc(s.banner)}"></label><div id="profileBannerPreview">${s.banner ? `<img src="${esc(s.banner)}" alt="${t('Banner del perfil', 'Profile banner')}">` : ''}</div><div class="profile-actions"><button type="button" class="secondary-button" id="uploadProfileBanner">${t('Subir banner', 'Upload banner')}</button><button type="button" class="danger-button" id="deleteProfileBanner" ${s.banner ? '' : 'disabled'}>${t('Eliminar banner', 'Delete banner')}</button></div></section><section class="admin-section profile-biography-section"><h2>${t('Biografía', 'Biography')}</h2><div id="profileBiography" class="profile-biography-editor" aria-label="${t('Biografía', 'Biography')}">${s.biography || ''}</div></section><button type="submit" class="primary-button" id="savePublicProfile" disabled>${t('Guardar cambios', 'Save changes')}</button></form>`;
    const form = $('#publicProfileSettings', root),
      save = $('#savePublicProfile', root);
    const upload = async (file, url) => {
      if (!file) throw Error(t('Selecciona una imagen.', 'Choose an image.'));
      const body = new FormData();
      body.append('image', file);
      return api(url, { method: 'POST', body });
    };
    $('#uploadProfileBanner', root).onclick = async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        const result = await upload($('#profileBannerUpload', root).files[0], '/api/profile/public/banner');
        $('#profileBannerPreview', root).innerHTML =
          `<img src="${esc(result.url)}?v=${Date.now()}" alt="${t('Banner del perfil', 'Profile banner')}">`;
        $('#deleteProfileBanner', root).disabled = false;
        notify({ icon: 'success', title: t('Banner actualizado', 'Banner updated') });
      } catch (error) {
        notify({ icon: 'error', title: error.message });
      } finally {
        button.disabled = false;
      }
    };
    $('#deleteProfileBanner', root).onclick = async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        await api('/api/profile/public/banner', { method: 'DELETE' });
        $('#profileBannerPreview', root).replaceChildren();
        const input = $('#profileBannerUpload', root);
        input.value = '';
        delete input.dataset.currentSrc;
        input._txFileUploadSync?.();
        notify({ icon: 'success', title: t('Banner eliminado', 'Banner deleted') });
      } catch (error) {
        button.disabled = false;
        notify({ icon: 'error', title: error.message });
      }
    };
    await editorScript();
    const editor = await TxWikiEditor.mountSimple($('#profileBiography', root), {
      upload: async (blob) => {
        const result = await upload(blob.blob(), '/api/profile/public/images');
        return result.url;
      },
    });
    save.disabled = false;
    form.onsubmit = async (event) => {
      event.preventDefault();
      save.disabled = true;
      try {
        await editor.uploadImages();
        const body = { biography: editor.getContent(), feed_policy: form.elements.feed_policy.value };
        for (const key of ['is_public', ...options.map(([key]) => key)])
          body[key] = form.elements[key].checked;
        const result = await api('/api/profile/public', { method: 'PUT', body: JSON.stringify(body) });
        editor.setContent(result.biography);
        editor.setDirty(false);
        notify({ icon: 'success', title: t('Cambios guardados', 'Changes saved') });
      } catch (error) {
        notify({ icon: 'error', title: error.message });
      } finally {
        save.disabled = false;
      }
    };
  }
  async function view(info, deps) {
    const { api, t, esc, state, setView, notify, TxDialog } = deps;
    setView('articleWrap');
    document.body.classList.add('public-profile-mode');
    if(!document.getElementById('publicProfileBrand')){
      const brand=document.createElement('a');brand.id='publicProfileBrand';brand.className='public-profile-brand';brand.href='/';
      const logo=String(state.config.site.logo||'');brand.innerHTML=(/^(?:https:\/\/|\/(?!\/))/.test(logo)?`<img src="${esc(logo)}" alt="">`:'')+`<span>${esc(state.config.site.name)}</span>`;
      document.querySelector('.topbar').prepend(brand);
    }
    $('#articleWrap').hidden = true;
    $('#adminPanel').hidden = false;
    $('#toc').hidden = true;
    const root = $('#adminPanel');
    root.tabIndex=-1;$('#skipToContent').href='#adminPanel';
    root.innerHTML = '<div class="skeleton-block public-profile-loading" aria-busy="true"></div>';
    let data;
    try {
      if (info.invalid || !supported.includes(info.section) || !/^\d+$/.test(info.id)) throw Error();
      data = (await api('/api/users/' + encodeURIComponent(info.id))).profile;
      if (info.section === 'activity' && !data.showActivity) throw Error();
      if (['followers', 'following'].includes(info.section) && !data.showFollowers && !data.isOwner)
        throw Error();
    } catch {
      root.innerHTML = `<section class="public-profile-unavailable"><h1>${t('Perfil no disponible', 'Profile unavailable')}</h1><p>${t('Este perfil es privado o no existe.', 'This profile is private or does not exist.')}</p><a href="/">${t('Volver a la wiki', 'Back to wiki')}</a></section>`;
      return;
    }
    const url = '/user/' + data.id,
      activity = labels(t);
    document.title = data.username + ' · ' + state.config.site.name;
    const tabs = [
      ['profile', t('Perfil', 'Profile')],
      ['feed', t('Feed', 'Feed')],
      ...(data.showActivity ? [['activity', t('Actividad', 'Activity')]] : []),
      ...(data.showFollowers || data.isOwner
        ? [
            ['followers', t('Seguidores', 'Followers')],
            ['following', t('Siguiendo', 'Following')],
          ]
        : []),
    ];
    const initials = esc(data.username.slice(0, 2).toUpperCase());
    root.innerHTML = `<article class="public-user-profile"><header class="public-profile-hero">${data.banner ? `<img class="public-profile-banner" src="${esc(data.banner)}" alt="">` : `<div class="public-profile-banner public-profile-banner-empty"><svg class="public-profile-cover-mark" viewBox="0 0 240 240" fill="none" aria-hidden="true" focusable="false"><circle cx="120" cy="120" r="115"/><circle cx="120" cy="120" r="83"/><circle cx="120" cy="120" r="51"/></svg></div>`}<div class="public-profile-identity"><div class="public-profile-avatar">${data.avatar ? `<img src="${esc(data.avatar)}" alt="">` : `<span>${initials}</span>`}</div><div class="public-profile-name"><h1>${esc(data.username)}</h1>${data.role ? `<span class="public-role-badge">${esc(data.role)}</span>` : ''}${data.lastSeen && activity[data.lastActivity] ? `<p>${t('Última vez', 'Last seen')}: ${esc(date(Number(data.lastSeen), state))} · ${activity[data.lastActivity]}</p>` : ''}</div><div class="public-profile-follow">${data.isOwner ? `<a class="secondary-button" href="/profile/public">${t('Editar perfil', 'Edit profile')}</a>` : state.user ? `<button type="button" class="primary-button" id="followUser">${data.isFollowing ? t('Dejar de seguir', 'Unfollow') : t('Seguir', 'Follow')}</button>` : `<a class="primary-button" href="/login?next=${encodeURIComponent(url)}">${t('Seguir', 'Follow')}</a>`}${data.followers !== undefined ? `<a href="${url}/followers">${data.followers} ${t('seguidores', 'followers')}</a>` : ''}</div></div></header><nav class="public-profile-tabs" aria-label="${t('Secciones del perfil', 'Profile sections')}">${tabs.map(([key, title]) => `<a href="${key === 'profile' ? url : url + '/' + key}" ${info.section === key ? 'aria-current="page"' : ''}>${title}</a>`).join('')}</nav><div id="publicProfileSection"></div></article>`;
    for (const img of root.querySelectorAll('.public-profile-avatar img'))
      img.onerror = () => {
        img.parentElement.innerHTML = `<span>${initials}</span>`;
      };
    const follow = $('#followUser', root);
    if (follow)
      follow.onclick = async () => {
        follow.disabled = true;
        try {
          await api(url.replace('/user/', '/api/users/') + '/follow', {
            method: data.isFollowing ? 'DELETE' : 'POST',
            body: '{}',
          });
          await view(info, deps);
        } catch (error) {
          notify({ icon: 'error', title: error.message });
          follow.disabled = false;
        }
      };
    const content = $('#publicProfileSection', root),
      base = '/api/users/' + data.id;
    const pagination = (page, total) => {
      const count = Math.max(1, Math.ceil(total / 10));
      return count > 1
        ? `<nav class="public-profile-pagination" aria-label="${t('Paginación', 'Pagination')}"><a ${page > 1 ? `href="${location.pathname}?page=${page - 1}"` : 'aria-disabled="true"'}>${t('Anterior', 'Previous')}</a><span>${page} / ${count}</span><a ${page < count ? `href="${location.pathname}?page=${page + 1}"` : 'aria-disabled="true"'}>${t('Siguiente', 'Next')}</a></nav>`
        : '';
    };
    const rawPage = new URLSearchParams(location.search).get('page') || '1',
      page = /^[1-9]\d{0,5}$/.test(rawPage) ? Number(rawPage) : 1;
    if (info.section === 'profile') {
      const details = [
        [t('Nombre completo', 'Full name'), data.fullName],
        [t('Correo electrónico', 'Email address'), data.email],
        [t('Fecha de registro', 'Registration date'), data.joinedAt ? date(data.joinedAt, state) : ''],
      ].filter(([, value]) => value);
      content.innerHTML = `<div class="public-profile-columns"><aside class="admin-section public-personal-info"><h2>${t('Información personal', 'Personal information')}</h2>${details.length ? `<dl>${details.map(([title, value]) => `<div><dt>${title}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>` : `<p>${t('Este usuario mantiene su información personal privada.', 'This user keeps their personal information private.')}</p>`}</aside><section class="admin-section"><h2>${t('Biografía', 'Biography')}</h2><div class="public-bio">${data.biography || `<p>${t('Este usuario aún no ha añadido una biografía.', 'This user has not added a biography yet.')}</p>`}</div></section></div>`;
    } else if (info.section === 'feed') {
      const result = await api(base + '/feed?page=' + page);
      const entry = (post, reply = false) =>
        `<article class="public-feed-post${reply ? ' public-feed-reply' : ''}"><div class="public-feed-meta"><a href="/user/${Number(post.author_id)}">${esc(post.username)}</a><time>${esc(date(post.created_at, state))}</time></div><p class="public-feed-body">${esc(post.body)}</p><div class="public-feed-actions">${!reply && data.canPost ? `<button class="secondary-button" data-reply="${esc(post.id)}">${t('Responder', 'Reply')}</button>` : ''}${state.user && (data.isOwner || Number(state.user.id) === Number(post.author_id)) ? `<button class="danger-button" data-delete-post="${esc(post.id)}">${t('Eliminar', 'Delete')}</button>` : ''}</div>${(post.replies || []).map((value) => entry(value, true)).join('')}</article>`;
      content.innerHTML = `<section class="admin-section"><h2>${t('Feed', 'Feed')}</h2>${data.canPost ? `<form id="profileFeedForm"><label class="field" for="feedMessage"><span>${t('Escribe un mensaje', 'Write a message')}</span><textarea class="settings-input" id="feedMessage" maxlength="2000" rows="3" required></textarea></label><button class="primary-button" type="submit">${t('Publicar', 'Post')}</button></form>` : `<p>${state.user ? t('No puedes escribir en este feed.', 'You cannot post on this feed.') : `<a href="/login?next=${encodeURIComponent(url + '/feed')}">${t('Inicia sesión para participar.', 'Sign in to participate.')}</a>`}</p>`}<div class="public-feed-list">${result.posts.map((post) => entry(post)).join('') || `<p>${t('Todavía no hay publicaciones.', 'There are no posts yet.')}</p>`}</div>${pagination(result.page, result.total)}</section>`;
      const form = $('#profileFeedForm', content);
      if (form)
        form.onsubmit = async (event) => {
          event.preventDefault();
          const button = $('button', form);
          button.disabled = true;
          try {
            await api(base + '/feed', {
              method: 'POST',
              body: JSON.stringify({ body: $('#feedMessage', form).value }),
            });
            await view(info, deps);
          } catch (error) {
            notify({ icon: 'error', title: error.message });
            button.disabled = false;
          }
        };
      content.querySelectorAll('[data-reply]').forEach(
        (button) =>
          (button.onclick = async () => {
            const result = await TxDialog.fire({
              title: t('Responder', 'Reply'),
              input: 'textarea',
              inputAttributes: { maxlength: 2000 },
              showCancelButton: true,
              confirmButtonText: t('Publicar', 'Post'),
              cancelButtonText: t('Cancelar', 'Cancel'),
              inputValidator: (value) =>
                !value.trim() ? t('Escribe un mensaje.', 'Write a message.') : undefined,
            });
            if (!result.isConfirmed) return;
            try {
              await api(base + '/feed', {
                method: 'POST',
                body: JSON.stringify({ body: result.value, parentId: button.dataset.reply }),
              });
              await view(info, deps);
            } catch (error) {
              notify({ icon: 'error', title: error.message });
            }
          }),
      );
      content.querySelectorAll('[data-delete-post]').forEach(
        (button) =>
          (button.onclick = async () => {
            const result = await TxDialog.fire({
              title: t('¿Eliminar publicación?', 'Delete post?'),
              showCancelButton: true,
              confirmButtonText: t('Eliminar', 'Delete'),
              cancelButtonText: t('Cancelar', 'Cancel'),
            });
            if (!result.isConfirmed) return;
            try {
              await api(base + '/feed/' + button.dataset.deletePost, { method: 'DELETE' });
              await view(info, deps);
            } catch (error) {
              notify({ icon: 'error', title: error.message });
            }
          }),
      );
    } else if (info.section === 'activity') {
      const result = await api(base + '/activity?page=' + page);
      content.innerHTML = `<section class="admin-section"><h2>${t('Actividad', 'Activity')}</h2><ol class="public-activity-list">${result.activity.map((item) => `<li><span>${activity[item.action] || ''}</span><time>${esc(date(item.created_at, state))}</time></li>`).join('') || `<li>${t('Todavía no hay actividad.', 'There is no activity yet.')}</li>`}</ol>${pagination(result.page, result.total)}</section>`;
    } else {
      const result = await api(base + '/' + info.section + '?page=' + page);
      content.innerHTML = `<section class="admin-section"><h2>${info.section === 'followers' ? t('Seguidores', 'Followers') : t('Siguiendo', 'Following')}</h2><ul class="public-people-list">${result.users.map((user) => `<li>${user.private ? t('Cuenta privada', 'Private account') : `<a href="/user/${Number(user.id)}">${esc(user.username)}</a>`}${data.isOwner&&info.section==='following'&&user.id?`<button type="button" class="secondary-button" data-unfollow="${Number(user.id)}">${t('Dejar de seguir','Unfollow')}</button>`:''}</li>`).join('') || `<li>${t('No hay usuarios para mostrar.', 'There are no users to show.')}</li>`}</ul>${pagination(result.page, result.total)}</section>`;
      content.querySelectorAll('[data-unfollow]').forEach(button=>button.onclick=async()=>{button.disabled=true;try{await api('/api/users/'+button.dataset.unfollow+'/follow',{method:'DELETE'});await view(info,deps);}catch(error){button.disabled=false;notify({icon:'error',title:error.message});}});
    }
  }
  window.TxPublicProfile = { settings, view };
})();
