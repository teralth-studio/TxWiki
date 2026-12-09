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
    root.innerHTML = `<section class="admin-section"><div class="section-heading"><div><h2>${t('Lista de conexiones', 'Connection list')}</h2><p>${t('Configura los proveedores disponibles para vincular e iniciar sesión.', 'Configure providers for account linking and sign-in.')}</p></div><button class="primary-button" id="addConnection">${t('Añadir conexión', 'Add connection')}</button></div><div id="connectionRows">${result.connections.map(item => `<div class="profile-connection-row"><strong><i class="${icons[item.provider]}" aria-hidden="true"></i> ${esc(result.providers.find(provider => provider.provider === item.provider)?.name || item.provider)}</strong><div><button class="secondary-button" data-edit-connection="${esc(item.provider)}">${t('Editar', 'Edit')}</button> <button class="danger-button" data-delete-connection="${esc(item.provider)}">${t('Eliminar', 'Delete')}</button></div></div>`).join('') || `<p>${t('No hay conexiones configuradas.', 'No connections configured.')}</p>`}</div></section>`;
    const edit = async existing => {
      const available = existing ? result.providers.filter(item => item.provider === existing.provider) : result.providers.filter(item => !result.connections.some(connection => connection.provider === item.provider));
      if (!available.length) return notify({ icon: 'info', title: t('Todos los proveedores están configurados.', 'All providers are configured.') });
      const response = await TxDialog.fire({
        title: existing ? t('Editar conexión', 'Edit connection') : t('Añadir conexión', 'Add connection'),
        // codeql[node_secret] This is a translated label and an empty password input, not a credential value.
        html: `<div class="profile-dialog-form"><label>${t('Proveedor', 'Provider')}<select id="connectionProvider">${available.map(item => `<option value="${item.provider}">${esc(item.name)}</option>`).join('')}</select></label><label>Client ID<input id="connectionClient" maxlength="255" value="${esc(existing?.clientId || '')}" autocomplete="off"></label><label>Client Secret<input id="connectionSecret" type="password" maxlength="4096" autocomplete="new-password" placeholder="${existing ? t('Dejar vacío para conservar', 'Leave blank to keep current secret') : ''}"></label><label>Redirect URI<input id="connectionRedirect" readonly></label><p>${t('Registra esta URL exacta en la consola del proveedor. Los secretos guardados nunca se muestran.', 'Register this exact URL in the provider console. Saved secrets are never displayed.')}</p></div>`, // njsscan-ignore: node_secret
        showCancelButton: true, confirmButtonText: t('Guardar cambios', 'Save changes'), cancelButtonText: t('Cancelar', 'Cancel'), focusConfirm: false,
        willOpen: () => { const popup = TxDialog.getPopup(); const update = () => { $('#connectionRedirect', popup).value = available.find(item => item.provider === $('#connectionProvider', popup).value).redirectUri; }; $('#connectionProvider', popup).onchange = update; update(); },
        preConfirm: async () => {
          const popup = TxDialog.getPopup(), provider = $('#connectionProvider', popup).value;
          try { await api(`/api/admin/connections/${provider}`, { method: 'PUT', body: JSON.stringify({ clientId: $('#connectionClient', popup).value, clientSecret: $('#connectionSecret', popup).value, redirectUri: $('#connectionRedirect', popup).value }) }); return true; }
          catch (error) { TxDialog.showValidationMessage(esc(error.message)); return false; }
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
