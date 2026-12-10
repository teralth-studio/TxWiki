(() => {
  const $ = (selector, root = document) => root.querySelector(selector);
  const icons = { google: 'fa-brands fa-google', discord: 'fa-brands fa-discord', github: 'fa-brands fa-github' };
  const passkeysSupported = () => window.isSecureContext && Boolean(window.PublicKeyCredential && navigator.credentials);
  const decodeCredentialBytes = value => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0));
  const encodeCredentialBytes = value => btoa(String.fromCharCode(...new Uint8Array(value))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  async function passkeyRequest(options, registration = false) {
    const publicKey = { ...options, challenge: decodeCredentialBytes(options.challenge) };
    if (registration) {
      publicKey.user = { ...options.user, id: decodeCredentialBytes(options.user.id) };
      publicKey.excludeCredentials = (options.excludeCredentials || []).map(item => ({ ...item, id: decodeCredentialBytes(item.id) }));
    } else publicKey.allowCredentials = (options.allowCredentials || []).map(item => ({ ...item, id: decodeCredentialBytes(item.id) }));
    const credential = await navigator.credentials[registration ? 'create' : 'get']({ publicKey });
    if (!credential) throw new Error('The passkey request was cancelled.');
    const response = { clientDataJSON: encodeCredentialBytes(credential.response.clientDataJSON) };
    if (registration) {
      response.attestationObject = encodeCredentialBytes(credential.response.attestationObject);
      response.transports = credential.response.getTransports?.() || [];
    } else {
      response.authenticatorData = encodeCredentialBytes(credential.response.authenticatorData);
      response.signature = encodeCredentialBytes(credential.response.signature);
      response.userHandle = credential.response.userHandle ? encodeCredentialBytes(credential.response.userHandle) : null;
    }
    return { id: credential.id, rawId: encodeCredentialBytes(credential.rawId), type: credential.type, response, clientExtensionResults: credential.getClientExtensionResults(), authenticatorAttachment: credential.authenticatorAttachment };
  }
  async function passkeySignIn(api, rememberMe, captchaToken = '') {
    if (!passkeysSupported()) throw new Error('Passkeys require a supported browser and HTTPS.');
    const options = await api('/api/auth/passkeys/options', { method: 'POST', body: JSON.stringify({ rememberMe, captchaToken }) });
    const response = await passkeyRequest(options);
    return api('/api/auth/passkeys/verify', { method: 'POST', body: JSON.stringify({ response }) });
  }
  function renderProfileIdentity(avatar, username) {
    const brand = $('.sidebar .admin-brand');
    if (!brand) return;
    const initials = document.createElement('span');
    initials.className = 'admin-brand-initials';
    initials.textContent = String(username || '').slice(0, 2).toUpperCase();
    let mark = initials;
    const avatarPath = typeof avatar === 'string' && avatar.length <= 64 ? avatar : '';
    // codeql[regex_dos] The anchored allowlist has a strict 64-character input limit and no nested quantifiers.
    if (/^\/media\/(?:[A-Za-z0-9_-]{16}|[a-f0-9-]{36})\.(?:png|jpg|gif|webp)$/.test(avatarPath)) { // njsscan-ignore: regex_dos
      mark = document.createElement('img');
      mark.className = 'admin-brand-logo';
      mark.alt = '';
      mark.width = 34;
      mark.height = 34;
      mark.onerror = () => mark.replaceWith(initials);
      mark.src = avatar;
    }
    brand.querySelector('.admin-brand-initials, .admin-brand-logo')?.remove();
    brand.prepend(mark);
    $('strong', brand).textContent = username;
  }
  async function adminConnections(root, { api, t, esc, TxDialog, notify }) {
    const result = await api('/api/admin/connections');
    root.innerHTML = `<section class="admin-section"><div class="section-heading"><div><h2>${t('Lista de conexiones', 'Connection list')}</h2><p>${t('Configura los proveedores disponibles para vincular e iniciar sesión.', 'Configure providers for account linking and sign-in.')}</p></div><button type="button" class="primary-button" id="addConnection">${t('Añadir conexión', 'Add connection')}</button></div><div id="connectionRows">${result.connections.map(item => `<div class="profile-connection-row"><strong><i class="${icons[item.provider] || "fa-solid fa-link"}" aria-hidden="true"></i> ${esc(result.providers.find(provider => provider.provider === item.provider)?.name || item.provider)}</strong><div><button class="secondary-button" data-edit-connection="${esc(item.provider)}">${t('Editar', 'Edit')}</button> <button class="danger-button" data-delete-connection="${esc(item.provider)}">${t('Eliminar', 'Delete')}</button></div></div>`).join('') || `<p>${t('No hay conexiones configuradas.', 'No connections configured.')}</p>`}</div></section>`;
    const edit = async existing => {
      const config = existing?.customConfig;
      if (config && !result.customAllowed) return;
      const available = existing
        ? result.providers.filter(item => item.provider === existing.provider)
        : result.providers.filter(item => !item.provider.startsWith('custom-') && !result.connections.some(connection => connection.provider === item.provider));
      const offerCustom = result.customAllowed && (!existing || Boolean(config));
      if (!available.length && !offerCustom) return notify({ icon: 'info', title: t('Todos los proveedores están configurados.', 'All providers are configured.') });
      const validSlug = /^[a-z0-9][a-z0-9-]{0,12}$/;
      const origin = result.providers[0]?.redirectUri ? new URL(result.providers[0].redirectUri).origin : location.origin;
      const field = (id, name, value, type = 'text', extra = '') =>
        `<label>${esc(name)}<input class="settings-input" id="${id}" type="${type}" value="${esc(value || '')}" ${extra}></label>`;
      const customFields = offerCustom ? `
          ${field('customSlug', 'Slug', existing?.provider.slice(7), 'text', existing ? 'readonly' : 'maxlength="13"')}
          ${field('customName', t('Nombre', 'Name'), config?.name)}
          ${field('customAuthorize', t('URL de autorización', 'Authorization URL'), config?.authorize, 'url')}
          ${field('customToken', t('URL de token', 'Token URL'), config?.token, 'url')}
          ${field('customUser', t('URL de identidad', 'User information URL'), config?.user, 'url')}
          ${field('customScope', t('Ámbitos', 'Scopes'), config?.scope)}
          ${field('customSubject', t('Campo del identificador estable', 'Stable user identifier field'), config?.subjectField || 'sub')}
          ${field('customDisplay', t('Campo del nombre visible', 'Display name field'), config?.displayField || 'name')}
          <label>${t('Autenticación del token', 'Token authentication')}<select class="settings-input" id="customTokenAuth"><option value="client_secret_basic">client_secret_basic</option><option value="client_secret_post" ${config?.tokenAuth === 'client_secret_post' ? 'selected' : ''}>client_secret_post</option></select></label>
      ` : '';
      const response = await TxDialog.fire({
        title: existing ? t('Editar conexión', 'Edit connection') : t('Añadir conexión', 'Add connection'),
        // codeql[node_secret] This is a translated label and an empty password input, not a credential value.
        html: `<div class="profile-dialog-form"><label>${t('Proveedor', 'Provider')}<select id="connectionProvider">${(config ? [] : available).map(item => `<option value="${esc(item.provider)}">${esc(item.name)}</option>`).join('')}${offerCustom ? `<option value="custom">${t('Personalizado (OAuth2)', 'Custom (OAuth2)')}</option>` : ''}</select></label><div id="customConnectionFields" hidden>${customFields}</div><label>Client ID<input id="connectionClient" maxlength="255" value="${esc(existing?.clientId || '')}" autocomplete="off"></label><label>Client Secret<input id="connectionSecret" type="password" maxlength="4096" autocomplete="new-password" placeholder="${existing ? t('Dejar vacío para conservar', 'Leave blank to keep current secret') : ''}"></label><label>Redirect URI<input id="connectionRedirect" readonly></label><p>${t('Registra esta URL exacta en la consola del proveedor. Los secretos guardados nunca se muestran.', 'Register this exact URL in the provider console. Saved secrets are never displayed.')}</p></div>`, // njsscan-ignore: node_secret
        showCancelButton: true, confirmButtonText: t('Guardar cambios', 'Save changes'), cancelButtonText: t('Cancelar', 'Cancel'), focusConfirm: false,
        willOpen: popup => {
          const select = $('#connectionProvider', popup);
          const fields = $('#customConnectionFields', popup);
          const slug = $('#customSlug', popup);
          const redirect = $('#connectionRedirect', popup);
          const update = () => {
            const custom = select.value === 'custom';
            fields.hidden = !custom;
            fields.classList.toggle('profile-dialog-form', custom);
            redirect.value = custom
              ? validSlug.test(slug.value) ? `${origin}/auth/oauth/custom-${slug.value}/callback` : ''
              : available.find(item => item.provider === select.value)?.redirectUri || '';
          };
          select.onchange = () => {
            $('#connectionClient', popup).value = '';
            $('#connectionSecret', popup).value = '';
            update();
          };
          if (slug) slug.oninput = update;
          update();
        },
        preConfirm: async () => {
          const popup = TxDialog.getPopup();
          const value = id => $('#' + id, popup).value;
          let provider = value('connectionProvider');
          const payload = { clientId: value('connectionClient'), clientSecret: value('connectionSecret'), redirectUri: value('connectionRedirect') };
          if (provider === 'custom') {
            const slug = value('customSlug');
            if (!validSlug.test(slug)) {
              TxDialog.showValidationMessage(t('Slug no válido.', 'Invalid slug.'));
              return false;
            }
            provider = 'custom-' + slug;
            if (!existing && result.connections.some(connection => connection.provider === provider)) {
              TxDialog.showValidationMessage(t('Ese slug ya está en uso.', 'That slug is already in use.'));
              return false;
            }
            Object.assign(payload, {
              name: value('customName'), authorize: value('customAuthorize'), token: value('customToken'), user: value('customUser'),
              scope: value('customScope'), subjectField: value('customSubject'), displayField: value('customDisplay'),
              tokenAuth: value('customTokenAuth'), create: !existing,
            });
          }
          try {
            await api(`/api/admin/connections/${encodeURIComponent(provider)}`, { method: 'PUT', body: JSON.stringify(payload) });
            return true;
          } catch (error) { TxDialog.showValidationMessage(esc(error.message)); return false; }
        },
      });
      if (response.isConfirmed) { notify({ icon: 'success', title: t('Conexión guardada', 'Connection saved') }); await adminConnections(root, { api, t, esc, TxDialog, notify }); }
    };
    $('#addConnection', root).onclick = () => edit();
    root.querySelectorAll('[data-edit-connection]').forEach(button => { button.onclick = () => edit(result.connections.find(item => item.provider === button.dataset.editConnection)); });
    root.querySelectorAll('[data-delete-connection]').forEach(button => { button.onclick = async () => {
      const response = await TxDialog.fire({ icon: 'warning', title: t('¿Eliminar conexión?', 'Delete connection?'), text: t('También se eliminarán las vinculaciones de usuarios que dependen de esta conexión.', 'User integrations linked to this connection will also be removed.'), showCancelButton: true, confirmButtonText: t('Eliminar', 'Delete'), cancelButtonText: t('Cancelar', 'Cancel') });
      if (!response.isConfirmed) return;
      try { await api(`/api/admin/connections/${button.dataset.deleteConnection}`, { method: 'DELETE' }); await adminConnections(root, { api, t, esc, TxDialog, notify }); }
      catch (error) { notify({ icon: 'error', title: error.message }); }
    }; });
  }
  window.TxWikiProfile = { adminConnections, passkeySignIn };
})();
