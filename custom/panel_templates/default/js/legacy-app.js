function localAssetUrl(url) {
  const revision = document.documentElement?.dataset?.assetRevision;
  return /^[a-f0-9]{16}$/.test(revision || '') && url.startsWith('/') && !url.startsWith('//')
    ? url.replace(/\.(js|css)$/, `-${revision}.$1`)
    : url;
}
const $ = (selector, root = document) => root.querySelector(selector);
document.addEventListener('click', async (event) => {
  const copy = event.target.closest('.code-copy-button');
  if (copy && !$('#pageEditor')?.contains(copy)) {
    event.preventDefault();
    const code = copy.closest('.code-block')?.querySelector('pre code');
    if (!code) return;
    try {
      await navigator.clipboard.writeText(codeBlockText(code));
      copy.classList.add('copied');
      setTimeout(() => copy.classList.remove('copied'), 2000);
      notify({ icon: 'success', title: t('Contenido copiado exitosamente', 'Content copied successfully') });
    } catch {}
  }
});
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const state = {
  translations: {},
  config: null,
  user: null,
  csrf: '',
  pages: [],
  categories: [],
  page: null,
  homePageSlug: null,
  lang: localStorage.getItem('wiki-language') || 'en',
  space: 'main',
  adminTab: 'pages',
  editPage: null,
  returnTo: '/',
  dirty: false,
};
let loadingDepth = 0,
  browserTitle = 'Teralth Wiki',
  pageRequestSequence = 0,
  searchDebounceTimer = 0,
  searchMatches = [],
  searchSelection = -1;
let prismLoadPromise = null;
function showLoading() {
  if (loadingDepth === 0 && document.title !== 'Loading...') browserTitle = document.title;
  loadingDepth++;
  document.title = 'Loading...';
  const loader = $('#globalLoader');
  if (loader) {
    if (loader.dataset)
      loader.dataset.surface = (typeof location !== 'undefined' && location.pathname.startsWith('/admin')) || document.body?.classList.contains('admin-mode') ? 'admin' : 'wiki';
    loader.hidden = false;
  }
}
function hideLoading() {
  loadingDepth = Math.max(0, loadingDepth - 1);
  const loader = $('#globalLoader');
  if (loadingDepth === 0) {
    if (loader) loader.hidden = true;
    document.title = browserTitle;
  }
}
const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const iconClass = (value) => (/^[a-z0-9-]+$/.test(value || '') ? value : 'fa-file-lines');
const brandImagePath = /^\/media\/(?:[A-Za-z0-9_-]{16,96}|avatar_[1-9]\d{0,14}|site-(?:logo(?:-light|-dark)?|favicon|seo_image)(?:_[a-f0-9]{12})?|(?:category|space)-[a-z0-9][a-z0-9_-]{0,120})\.(?:png|jpg|gif|webp)$/;
const brandIconClass = /^(?:fa-(?:solid|regular|brands)\s+)?fa-[a-z0-9-]+$/;
const documentationIcons = [
  'book', 'book-open', 'file-lines', 'folder', 'folder-open', 'bookmark', 'list', 'house',
  'compass', 'map', 'magnifying-glass', 'lightbulb', 'circle-info', 'circle-question',
  'code', 'terminal', 'gear', 'wrench', 'link', 'shield-halved',
];

function brandFields(prefix, value, fallback = 'fa-solid fa-file-lines', { iconOnly = false } = {}) {
  const mode = !iconOnly && brandImagePath.test(value) ? 'image' : value === 'none' ? 'none' : 'icon';
  const icon = brandIconClass.test(value) ? value : fallback;
  return `<div class="brand-fields" id="${prefix}Fields">
    <label><span class="admin-label">${t('Tipo de marca', 'Brand type')}</span>
      <select class="settings-input" id="${prefix}Mode" required>
        <option value="icon">Font Awesome icon</option>
        ${iconOnly ? '' : `<option value="image" ${mode === 'image' ? 'selected' : ''}>${t('Subir imagen', 'Image upload')}</option>`}
        <option value="none" ${mode === 'none' ? 'selected' : ''}>${t('Ninguna', 'None')}</option>
      </select></label>
    <div class="brand-selector"><label class="admin-label" data-brand-label for="${prefix}Icon"></label>
      <div class="brand-selector-row"><div class="brand-input-wrap">
        <input class="settings-input" id="${prefix}Icon" data-brand-icon maxlength="80" value="${esc(icon)}">
        <button type="button" data-brand-pick aria-label="${t('Elegir ícono', 'Choose icon')}"><i class="fa-solid fa-magnifying-glass"></i></button>
        <input type="file" class="settings-input" id="${prefix}Image" data-brand-file accept="image/png,image/jpeg,image/gif,image/webp" data-path="${mode === 'image' ? esc(value) : ''}" hidden>
        <input class="settings-input" data-brand-disabled aria-label="${t('Desactivado', 'Disabled')}" disabled hidden>
      </div><span class="brand-preview" data-brand-preview aria-hidden="true"></span></div>
      <small role="status" data-brand-status></small><div data-brand-options hidden></div>
    </div></div>`;
}

async function uploadBrandImage(file, { purpose = 'wiki-posts', name = '' } = {}) {
  const body = new FormData();
  body.append('image', file);
  body.append('purpose', purpose);
  body.append('name', name);
  const response = await request('/api/admin/uploads', {
    method: 'POST', credentials: 'same-origin',
    headers: { 'X-Wiki-Space': state.space, 'X-CSRF-Token': state.csrf }, body,
  });
  return (await imageUploadResponse(response)).url;
}

async function settledDialog(settings) {
  return TxDialog.fire({
    ...(settings.preConfirm ? {
      showLoaderOnConfirm: true,
      allowOutsideClick: () => !TxDialog.isLoading(),
      allowEscapeKey: () => !TxDialog.isLoading(),
    } : {}),
    ...(settings.preDeny ? { showLoaderOnDeny: true } : {}),
    ...settings,
  });
}

function openAdminForm(root, { title, fields, confirmText, mount, save, refresh, dispose }) {
  const trigger = document.activeElement;
  const list = [...root.children];
  const editor = document.createElement('section');
  editor.className = 'admin-section admin-inline-editor';
  editor.innerHTML = `<header><h2 tabindex="-1">${esc(title)}</h2></header><form class="navigation-modal">
    ${fields}
    <p class="admin-inline-validation auth-error" role="alert" hidden></p>
    <div class="admin-inline-actions">
      <button type="button" class="secondary-button" data-form-cancel>${t('Cancelar', 'Cancel')}</button>
      <button type="submit" class="primary-button">${esc(confirmText)}</button>
    </div>
  </form>`;
  const form = $('form', editor), message = $('[role="alert"]', form);
  const cancel = $('[data-form-cancel]', form), submit = $('[type="submit"]', form);
  const showValidation = text => {
    message.textContent = text;
    message.hidden = !text;
  };
  const close = () => {
    dispose?.();
    editor.remove();
    list.forEach(section => { section.hidden = false; });
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    else if (root.isConnected) $('[data-add]', root)?.focus({ preventScroll: true });
  };
  list.forEach(section => { section.hidden = true; });
  root.append(editor);
  mount(form, showValidation);
  $('h2', editor).focus();
  cancel.onclick = close;
  form.oninput = () => showValidation('');
  form.onsubmit = async event => {
    event.preventDefault();
    if (submit.disabled) return;
    showValidation('');
    cancel.disabled = submit.disabled = true;
    form.setAttribute('aria-busy', 'true');
    try {
      const result = await save(form, showValidation);
      if (result === false || !editor.isConnected) return;
      try { await refresh(result); }
      catch (error) { if (root.isConnected) showError(root, error); }
      finally { close(); }
    } catch (error) {
      if (editor.isConnected) showValidation(userErrorText(error));
    } finally {
      cancel.disabled = submit.disabled = false;
      form.removeAttribute('aria-busy');
    }
  };
}

function bindBrandFields(root, prefix, { onChange = () => {}, upload = uploadBrandImage, inlinePicker = false } = {}) {
  const fields = $('#' + prefix + 'Fields', root);
  const mode = $('select', fields), icon = $('[data-brand-icon]', fields), file = $('[data-brand-file]', fields);
  const pick = $('[data-brand-pick]', fields), preview = $('[data-brand-preview]', fields);
  const status = $('[data-brand-status]', fields), options = $('[data-brand-options]', fields);
  let uploading = false;
  if (inlinePicker) {
    options.id = prefix + 'IconOptions';
    pick.setAttribute('aria-controls', options.id);
  }
  const showOptions = open => {
    options.hidden = !open;
    if (inlinePicker) pick.setAttribute('aria-expanded', String(open));
  };
  const value = () => mode.value === 'none' ? 'none' : mode.value === 'image' ? file.dataset.path : icon.value.trim();
  const valid = () => mode.value === 'none' || (mode.value === 'image' ? !uploading && brandImagePath.test(value()) : brandIconClass.test(value()));
  const paint = () => {
    const image = mode.value === 'image', none = mode.value === 'none';
    const label = $('[data-brand-label]', fields);
    label.textContent = t('Selector de marca', 'Brand selector') + ': ' + (none ? t('Desactivado', 'Disabled') : mode.selectedOptions[0].text);
    label.htmlFor = image ? file.id : icon.id;
    icon.hidden = image || none; icon.disabled = none; icon.required = !none && !image;
    file.hidden = !image; pick.hidden = image || none;
    $('[data-brand-disabled]', fields).hidden = !none;
    showOptions(false);
    preview.innerHTML = !none && valid() ? pageIconMarkup(value()) : '';
    preview.hidden = !preview.firstChild;
  };
  mode.onchange = () => { paint(); onChange(); };
  icon.oninput = () => { paint(); onChange(); };
  const choose = (name) => { icon.value = 'fa-solid fa-' + name; paint(); onChange(); pick.focus(); };
  pick.onclick = async () => {
    const buttons = documentationIcons.map(name => '<button type="button" data-icon-name="' + name + '"><i class="fa-solid fa-' + name + '"></i><span>' + name + '</span></button>').join('');
    const grid = '<div class="brand-icon-grid">' + buttons + '</div>';
    if (inlinePicker || fields.closest('.tx-dialog')) {
      if (!options.hidden) { showOptions(false); pick.focus(); return; }
      options.innerHTML = grid; showOptions(true);
      options.onclick = event => { const button = event.target.closest('[data-icon-name]'); if (button) choose(button.dataset.iconName); };
      $('button', options).focus();
    } else {
      await settledDialog({
        title: t('Elegir ícono', 'Choose icon'), html: grid, showConfirmButton: false,
        showCancelButton: true, cancelButtonText: t('Cancelar', 'Cancel'),
        willOpen: () => { TxDialog.getHtmlContainer().onclick = event => {
          const button = event.target.closest('[data-icon-name]');
          if (button) { choose(button.dataset.iconName); TxDialog.close(); }
        }; },
      });
    }
  };
  file.onchange = async () => {
    const selected = file.files[0]; if (!selected) return;
    uploading = true; file.disabled = true; status.textContent = t('Subiendo imagen…', 'Uploading image…');
    try {
      const path = await upload(selected, prefix === 'categoryBrand'
        ? { purpose: 'categories', name: state.space + '-' + ($('#newCategoryName', root)?.value || '') }
        : {});
      if (!brandImagePath.test(path)) throw new Error(t('Imagen no válida.', 'Invalid image.'));
      file.dataset.path = path; status.textContent = ''; onChange();
    } catch (error) { status.textContent = userErrorText(error); }
    finally { uploading = false; file.disabled = false; file.value = ''; paint(); }
  };
  paint();
  return { value, valid };
}
const pageIconMarkup = (value, cls = '') =>
  value === 'none' ? '' :
  /^\/media\/(?:[A-Za-z0-9_-]{16,96}|avatar_[1-9]\d{0,14}|site-(?:logo(?:-light|-dark)?|favicon|seo_image)(?:_[a-f0-9]{12})?|(?:category|space)-[a-z0-9][a-z0-9_-]{0,120})\.(png|jpg|gif|webp)$/.test(value || '')
    ? '<img class="page-icon-image ' + cls + '" src="' + esc(value) + '" alt="">'
    : '<i class="' +
      esc(
        /^(?:fa-(?:solid|regular|brands)\s+)?fa-[a-z0-9-]+$/.test(value || '')
          ? value.startsWith('fa-') && /^fa-(?:solid|regular|brands)\s/.test(value)
            ? value
            : 'fa-solid ' + value
          : 'fa-solid fa-file-lines',
      ) +
      ' ' +
      cls +
      '"></i>';
const spaceMarkMarkup = (space) =>
  /^\/media\/(?:[A-Za-z0-9_-]{16,96}|avatar_[1-9]\d{0,14}|site-(?:logo(?:-light|-dark)?|favicon|seo_image)(?:_[a-f0-9]{12})?|(?:category|space)-[a-z0-9][a-z0-9_-]{0,120})\.(png|jpg|gif|webp)$/.test(space?.logo || '')
    ? '<img class="space-logo-image" src="' + esc(space.logo) + '" alt="">'
    : space?.icon === 'none' ? '' : pageIconMarkup(space?.icon || 'fa-book-open');
const t = (es, en) => {
  const english = en ?? es,
    locale = String(state.lang || 'en').toLowerCase(),
    value = String(state.translations?.[english] ?? (locale.startsWith('es') ? es : english));
  return value.replace(/[<>\"]/g, (character) => ({ '<': '&lt;', '>': '&gt;', '"': '&quot;' })[character]);
};
function hasCookieConsent() {
  return document.cookie.split(';').some((cookie) => cookie.trim() === 'teralth_cookie_consent=accepted');
}
function renderCookieNotice() {
  const notice = $('#cookieNotice'),
    text = $('#cookieNoticeText'),
    button = $('#acceptCookies');
  if (!notice || !text || !button) return;
  notice.hidden = hasCookieConsent();
  text.textContent = t(
    'Usamos cookies necesarias para que la wiki funcione y recordar tus preferencias.',
    'We use essential cookies to make the wiki work and remember your preferences.',
  );
  button.textContent = t('Aceptar', 'Accept');
  button.onclick = () => {
    const secure = location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = 'teralth_cookie_consent=accepted; Max-Age=31536000; Path=/; SameSite=Lax' + secure;
    notice.hidden = true;
  };
}
const tr = (key, fallback = '') => String(state.translations?.[key] ?? fallback);
const can = (permission) =>
  Boolean(
    state.user &&
    (permission !== 'smtp.configure' || state.user.isPrimaryAdmin) &&
    (state.user.isPrimaryAdmin ||
      state.user.role === 'administrator' ||
      state.user.permissions?.includes(permission)),
  );
const canAny = (permissions) => permissions.some(can);
const rolePermissionKeys = [
  'account.avatar',
  'account.username',
  'account.full_name',
  'account.email',
  'account.biography',
  'account.connections',
  'account.two_factor',
  'account.passkeys',

  'connections.manage',
  'captcha.configure',
  'admin.view',
  'pages.create_edit',
  'pages.delete',
  'categories.create_edit',
  'categories.delete',
  'settings.identity',
  'site.view_private',
  'settings.support',
  'settings.seo',
  'settings.sidebar_label',
  'languages.create',
  'languages.edit',
  'languages.delete',
  'spaces.create',
  'spaces.edit',
  'spaces.delete',
  'users.registration',
  'users.create',
  'users.edit',
  'users.delete',
  'users.role',
  'users.reset_password',
  'reverse_proxy.configure',
  'roles.manage',
  'backups.import',
  'backups.export',
  'backups.schedule',
  'updates.install',
  'logs.view',
  'themes.manage',
  'header_links.create_edit',
  'header_links.delete',
];
let clientErrorsSent = 0;
const reportClientError = (source, error, context = {}) => {
  try {
    if (clientErrorsSent >= 20 || !state.csrf) return;
  } catch {
    return;
  }
  clientErrorsSent++;
  const text = (value, max) => String(value ?? '').slice(0, max);
  const payload = {
    source: text(source, 60),
    message: text(error?.message ?? error, 500),
    stack: text(error?.stack, 2000),
    status: Number.isInteger(context.status) ? context.status : undefined,
    method: text(context.method, 10),
    path: text(context.path, 200),
    filename: text(context.filename, 200),
    line: Number.isInteger(context.line) ? context.line : undefined,
    column: Number.isInteger(context.column) ? context.column : undefined,
    page: text(location.pathname, 200),
  };
  fetch('/api/client-log', {
    method: 'POST',
    credentials: 'same-origin',
    keepalive: true,
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': state.csrf },
    body: JSON.stringify(payload),
  }).catch(() => {});
};
window.addEventListener('error', (event) => {
  event.preventDefault();
  showCouldNotStart(event.error || event.message, 'window.error', {
    filename: event.filename,
    line: event.lineno,
    column: event.colno,
  });
});
window.addEventListener('unhandledrejection', (event) => {
  event.preventDefault();
  showCouldNotStart(event.reason, 'unhandledrejection');
});
async function getTranslations(lang) {
  const codes = [...new Set(['en', lang, ...(lang.includes('-') ? [lang.split('-')[0]] : [])])];
  const results = await Promise.all(
    codes.map(async (code) => {
      try {
        const response = await fetch('/languages/language_' + encodeURIComponent(code) + '.json', {
          cache: 'no-cache',
        });
        if (response.ok) {
          const data = await response.json();
          if (data && typeof data === 'object' && !Array.isArray(data)) return data;
        }
      } catch {}
      return {};
    }),
  );
  const base = results[0] || {},
    translated = results.slice(1).find((data) => Object.keys(data).length) || {};
  return { ...base, ...translated };
}
async function loadTranslations(lang) {
  state.translations = await getTranslations(lang);
  renderCookieNotice();
}
const pendingButtonLoads = new WeakMap();
function beginButtonLoading(button) {
  if (!button || button.tagName !== 'BUTTON') return () => {};
  // SweetAlert owns its buttons and restores them after asynchronous validation.
  if (button.closest('.tx-dialog')) return () => {};
  let current = pendingButtonLoads.get(button);
  if (current) {
    current.count++;
    return () => endButtonLoading(button, current);
  }
  current = {
    count: 1,
    wasDisabled: button.disabled,
    ariaBusy: button.getAttribute('aria-busy'),
    icon: button.querySelector('i'),
    iconClass: button.querySelector('i')?.className || '',
    inserted: null,
  };
  if (current.wasDisabled) return () => {};
  if (current.icon) current.icon.className = 'fa-solid fa-circle-notch button-loading-spinner';
  else {
    current.inserted = document.createElement('i');
    current.inserted.className = 'fa-solid fa-circle-notch button-loading-spinner';
    current.inserted.setAttribute('aria-hidden', 'true');
    button.prepend(current.inserted);
  }
  button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  pendingButtonLoads.set(button, current);
  return () => endButtonLoading(button, current);
}
function endButtonLoading(button, current) {
  if (pendingButtonLoads.get(button) !== current) return;
  if (--current.count > 0) return;
  if (current.icon?.isConnected) current.icon.className = current.iconClass;
  current.inserted?.remove();
  button.disabled = current.wasDisabled;
  if (current.ariaBusy === null) button.removeAttribute('aria-busy');
  else button.setAttribute('aria-busy', current.ariaBusy);
  pendingButtonLoads.delete(button);
}
const DEFAULT_SUPPORT_COLORS = Object.freeze({
  background: '#171b2b', backgroundEnd: '#15161b',
  buttonBackground: '#813cf0', buttonBackgroundEnd: '#514ee4',
});
function resolvedSupportColors(support = {}) {
  const colors = {};
  for (const [start, end] of [['background', 'backgroundEnd'], ['buttonBackground', 'buttonBackgroundEnd']]) {
    const custom = /^#[\da-f]{6}$/i.test(support[start] || '');
    colors[start] = custom ? support[start] : DEFAULT_SUPPORT_COLORS[start];
    colors[end] = custom ? support[end] || '' : DEFAULT_SUPPORT_COLORS[end];
  }
  return colors;
}
function applySupportBackground(element, textElements, start, end) {
    if (!/^#[\da-f]{6}$/i.test(start || '') || (end && !/^#[\da-f]{6}$/i.test(end))) {
      element.style.removeProperty('background');
      textElements.forEach(item => item.style.removeProperty('color'));
      return;
    }
    element.style.background = end ? `linear-gradient(100deg, ${start}, ${end}) ${start}` : start;
    const luminance = (hex) => {
      const rgb = [1, 3, 5].map(offset => parseInt(hex.slice(offset, offset + 2), 16) / 255)
        .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
      return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
    };
    const levels = [luminance(start), luminance(end || start)];
    const black = Math.min(...levels.map(value => (value + 0.05) / 0.05));
    const white = Math.min(...levels.map(value => 1.05 / (value + 0.05)));
    textElements.forEach(item => { item.style.color = black > white ? '#111111' : '#ffffff'; });
}
function setSupportCardAppearance(card, title, description, button, buttonText, localized, support, translations) {
  const colors = resolvedSupportColors(support);
  title.textContent = localized.title || translations['support.title'] || 'Need Help?';
  description.textContent = localized.description || translations['support.description'] ||
    'Our support team is available 24/7 to help with any questions.';
  buttonText.textContent = localized.button || translations['support.contact'] || 'Contact Support';
  applySupportBackground(card, [card, title, description], colors.background, colors.backgroundEnd);
  applySupportBackground(button, [button, buttonText], colors.buttonBackground, colors.buttonBackgroundEnd);
}
function renderSupportCard() {
  const card = $('#supportCard');
  if (!card) return;
  const support = state.config?.site?.support || {},
    localized = support.translations?.[state.lang] || support.translations?.[state.lang.split('-')[0]] || {};
  card.hidden = support.enabled === false;
  setSupportCardAppearance(card, $('#supportTitle'), $('#supportDescription'), $('#supportLink'), $('#supportLinkText'),
    localized, support, state.translations);
  const raw = String(state.config?.site?.supportUrl || '').trim();
  let target = '';
  try {
    const value = /^[a-z0-9.!#$%&'*+_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(raw) ? 'mailto:' + raw : raw;
    const parsed = new URL(value, location.origin);
    if (['https:', 'http:', 'mailto:'].includes(parsed.protocol) && !raw.startsWith('//'))
      target = raw.startsWith('/') ? parsed.href : value;
  } catch {}
  const link = $('#supportLink');
  link.href = target || '#';
  link.target = target && !target.startsWith('mailto:') ? '_blank' : '_self';
  link.rel = 'noopener noreferrer';
  link.onclick = (event) => {
    if (!target) {
      event.preventDefault();
      notify({
        icon: 'info',
        title: tr('support.title', t('¿Necesitas Ayuda?', 'Need Help?')),
        text: tr(
          'support.notConfigured',
          t(
            'El contacto de soporte todavía no está configurado.',
            'The support contact has not been configured yet.',
          ),
        ),
      });
    }
  };
}
const pathParts = () => {
  try {
    return location.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  } catch {
    return ['__invalid_path__', 'not-found'];
  }
};
const adminTabKeys = ['dashboard', 'pages', 'categories', 'header-links', 'settings', 'support-card', 'wip', 'spaces', 'languages', 'users', 'roles', 'proxy', 'smtp', 'backups', 'captcha', 'logs', 'jobs', 'themes', 'updates', 'connections', 'personalization', 'layout', 'seo', 'sitemap', 'robots', 'analytics', 'statistics'];
function adminUrl(tab = 'dashboard', space = state.space, editor = null) {
  const section = adminTabKeys.includes(tab) ? tab : 'pages';
  const path = section === 'dashboard' ? '/admin' : `/admin/${section}`;
  if (section === 'users') return editor?.action === 'new' ? path + '/new' : path;
  const detail = section === 'pages' && editor ? editor.action === 'new' ? '/new' : `/edit/${encodeURIComponent(editor.id)}` : '';
  if ((space || 'main') === 'main')
    return `${path}${detail}${['pages', 'categories'].includes(section) ? '?space=main' : ''}`;
  return `${path}${detail}?space=${encodeURIComponent(space || 'main')}`;
}
function route() {
  const p = pathParts(),
    spaces = state.config?.spaces || [];
  if (!p.length) return { page: 'home', space: 'main', slug: null };
  if (p[0] === 'profile' && /^[1-9]\d{0,14}$/.test(p[1] || ''))
    return {
      page: 'public-profile',
      space: 'main',
      id: p[1] || '',
      section: p[2] || 'profile',
      invalid: p.length > 3 || !/^[1-9]\d{0,14}$/.test(p[1] || ''),
    };
  if (p[0] === 'profile' || p[0] === 'user')
    return { page: 'home', space: 'main', slug: '__invalid_public_route__' };
  const settingsSections = ['summary', 'notifications', 'connections', 'settings', 'public', 'security'];
  if (p[0] === 'settings' && p.length <= 2 && (!p[1] || settingsSections.includes(p[1])))
    return {
      page: 'profile',
      space: 'main',
      section: settingsSections.includes(p[1]) ? p[1] : 'summary',
    };
  if (p[0] === 'settings')
    return { page: 'home', space: 'main', slug: '__invalid_settings_route__' };
  if (p[0] === 'admin') {
    const requested = new URLSearchParams(location.search).get('space') || 'main',
      match = spaces.find((item) => item.slug.toLowerCase() === requested.toLowerCase());
    if (requested === 'main' && !['pages', 'categories'].includes(p[1])) {
      const currentUrl = new URL(location.href);
      if (currentUrl.searchParams.get('space') === 'main') {
        currentUrl.searchParams.delete('space');
        history.replaceState(history.state, '', `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`);
      }
    }
    const editorAction = ['pages', 'users'].includes(p[1]) && p[2] === 'new' && p.length === 3 ? 'new'
      : p[1] === 'pages' && p[2] === 'edit' && p.length === 4 && /^[1-9]\d{0,14}$/.test(p[3]) ? 'edit' : null;
    return {
      page: 'admin',
      space: match?.slug || 'main',
      slug: null,
      tab: p.length === 1 ? 'dashboard' : adminTabKeys.includes(p[1]) && (p.length === 2 || editorAction) ? p[1] : null,
      editor: editorAction ? { action: editorAction, id: editorAction === 'edit' ? p[3] : null } : null,
      invalid: !match && requested !== 'main',
    };
  }
  if (['login', 'register', 'reset', 'admin', 'verify', 'change-password', 'two-factor-setup', 'two-factor'].includes(p[0]) && p.length === 1) {
    return { page: p[0], space: 'main', slug: null };
  }
  const matchedSpace = spaces.find((item) => item.slug.toLowerCase() === p[0].toLowerCase());
  if (matchedSpace)
    return { page: 'home', space: matchedSpace.slug, slug: p.length > 1 ? p.slice(1).join('/') : null };
  if (p.length > 1) return { page: 'notfound', space: 'main', slug: '__unknown_space_404__' };
  return { page: 'home', space: 'main', slug: p[0] };
}
async function api(path, options = {}) {
  const { trackButton = true, ...requestOptions } = options;
  const button = trackButton ? document.activeElement?.closest?.('button') : null,
    stopLoading = beginButtonLoading(button);
  try {
    const headers = {
      ...(typeof FormData !== 'undefined' && options.body instanceof FormData
        ? {}
        : { 'Content-Type': 'application/json' }),
      'X-Wiki-Space': state.space,
      ...(path === '/api/config' && (location.pathname === '/admin' || location.pathname.startsWith('/admin/'))
        ? { 'X-TxWiki-Admin-View': '1' } : {}),
      ...(state.csrf ? { 'X-CSRF-Token': state.csrf } : {}),
      ...(options.headers || {}),
    };
    const response = await request(path, { credentials: 'same-origin', ...requestOptions, headers });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      const e = new Error(body.error || t('Ocurrió un error.', 'Something went wrong.'));
      if (typeof body.details === 'string') e.details = body.details;
      e.status = response.status;
      if (typeof body.code === 'string') e.code = body.code;
      if (response.status >= 500)
        reportClientError('api.response', e, {
          method: options.method || 'GET',
          path,
          status: response.status,
        });
      e.clientReported = true;
      throw e;
    }
    return body;
  } finally {
    stopLoading();
  }
}
function localizedMessage(message) {
  const translations = {
    'Revisa los datos de la cuenta y los requisitos de contraseña.': 'Check the account details and password requirements.',
    'No puedes asignar este rol.': 'You cannot assign this role.',
    'Solo un administrador puede habilitar la cuenta sin verificar el correo.': 'Only an administrator can enable an account without email verification.',
    'Ese correo o nombre de usuario ya está registrado.': 'That email or username is already registered.',
    'Revisa el contacto de soporte.': 'Check the support contact.',
    'Revisa el bloque de soporte.': 'Check the support card.',
    'Revisa las traducciones del bloque de soporte.': 'Check the support card translations.',
    'Hay demasiadas traducciones de soporte.': 'There are too many support translations.',
    'Revisa los colores de soporte.': 'Check the support colors.',
    'Selecciona el color inicial del degradado.': 'Select the starting color for the gradient.',
    'Revisa los ajustes de SEO.': 'Check the SEO settings.',
    'Revisa la URL canónica.': 'Check the canonical URL.',
    'La URL canónica no puede tener parámetros ni fragmentos.': 'The canonical URL cannot contain a query or fragment.',
    'Revisa la imagen para redes sociales.': 'Check the social media image.',
    'Revisa la descripción SEO.': 'Check the SEO description.',
    'Revisa el título para redes sociales.': 'Check the social media title.',
    'Revisa la descripción para redes sociales.': 'Check the social media description.',
    'Revisa el título de soporte.': 'Check the support title.',
    'Revisa la descripción de soporte.': 'Check the support description.',
    'Revisa el texto del botón.': 'Check the button text.',
    'El código no es válido o ya fue utilizado.': 'The code is invalid or has already been used.',
    'La configuración de 2FA venció. Comienza de nuevo.': '2FA setup expired. Start again.',
    'La sesión de 2FA venció. Inicia sesión de nuevo.': 'The 2FA session expired. Sign in again.',
    '2FA ya está activado.': '2FA is already enabled.',
    '2FA no está activado.': '2FA is not enabled.',
    '2FA ya está activado o la cuenta no está disponible.': '2FA is already enabled or the account is unavailable.',
    'Demasiados intentos. Espera 15 minutos e inténtalo de nuevo.': 'Too many attempts. Wait 15 minutes and try again.',
    'Primero debes verificar tu código 2FA.': 'Verify your 2FA code first.',
    'La contraseña actual no es correcta.': 'The current password is incorrect.',
    'Completa la verificación CAPTCHA e inténtalo de nuevo.':
      'Complete the CAPTCHA verification and try again.',
    'Usa 8 caracteres o más con mayúscula, minúscula, número y símbolo.':
      'Use at least 8 characters with uppercase, lowercase, number, and symbol.',
    'La contraseña temporal venció. Se restauró la anterior; inicia sesión de nuevo.':
      'The temporary password expired. Your previous password was restored; sign in again.',
    'La contraseña temporal venció. Solicita una nueva.':
      'The temporary password expired. Request a new one.',
    'Cambia tu contraseña para continuar.': 'Change your password to continue.',
    'No se pudo iniciar sesión. Comprueba tus datos y que tu correo esté confirmado.':
      'Sign in failed. Check your details and confirm your email address.',
    'Origen no permitido.': 'Request origin not allowed.',
    'Inicia sesión para continuar.': 'Sign in to continue.',
    'No encontramos esa página.': 'We could not find that page.',
    'Completa los nombres de categoría en todos los idiomas.':
      'Enter the category name in every active language.',
    'La categoría principal no pertenece a esta wiki.':
      'Choose a parent category from this documentation space.',
    'El ícono debe ser una clase Font Awesome válida o una imagen que se haya subido al servidor.':
      'Choose a valid Font Awesome icon or upload a category image.',
    'El enlace venció o ya fue utilizado. Solicita otro.':
      'That link expired or was already used. Request another one.',
    'El enlace venció o no es válido.': 'That link expired or is invalid.',
    'La sesión expiró. Actualiza la página e inténtalo de nuevo.':
      'Your session expired. Refresh the page and try again.',
    'El registro estará disponible cuando se configure el servidor SMTP.':
      'Registration will be available after SMTP is configured.',
    'Introduce la contraseña SMTP al cambiar el servidor, puerto, seguridad o usuario.':
      'Enter the SMTP password when changing the server, port, security, or username.',
    'Si los datos son válidos, recibirás un correo para confirmar tu cuenta.':
      'If the details are valid, you will receive an email to confirm your account.',
    'Si el correo y el nombre de usuario coinciden, recibirás un enlace para restablecer tu contraseña.':
      'If the email and username match, you will receive a password reset link.',
    'Completa el título y contenido en todos los idiomas activos.':
      'Add a title and content for every active language.',
    'Completa al menos un título en un idioma activo.': 'Add a title in at least one language.',
    'Agrega contenido en al menos un idioma activo.': 'Add content in at least one language.',
    'Si el correo y el nombre de usuario coinciden, recibirás una contraseña temporal.':
      'If the email and username match, you will receive a temporary password.',
    'La URL debe usar http://, https:// o una ruta local válida.':
      'Use an http:// or https:// URL, or a local path.',
    'Los registros públicos están deshabilitados.': 'Public registration is disabled.',
    'Ingresa una URL de redirección válida.': 'Enter a valid redirect URL.',
    'Selecciona un modo de proxy válido.': 'Select a valid proxy mode.',
    'Selecciona una zona horaria disponible.': 'Select an available time zone.',
    'El número de proxies debe estar entre 1 y 10.': 'The number of proxies must be between 1 and 10.',
    'Revisa las direcciones de proxy.': 'Check the proxy addresses.',
    'Añade entre 1 y 50 IP o subredes concretas; no se permite confiar en cualquier dirección.':
      'Add 1 to 50 specific IP addresses or subnets; trusting any address is not allowed.',
    'Una IP o subred no es válida.': 'An IP address or subnet is invalid.',
    'La dirección upstream no es válida.': 'The upstream address is invalid.',
    'Usa una URL upstream HTTP(S) sin ruta ni credenciales, por ejemplo http://127.0.0.1:3000.':
      'Use an HTTP(S) upstream URL without a path or credentials, for example http://127.0.0.1:3000.',
    'Selecciona una página del espacio actual.': 'Select a page from the current space.',
    'Este idioma no se puede editar.': 'This language cannot be edited.',
    'El archivo de idioma tiene un formato no válido.': 'The language file has an invalid format.',
    'No existe el archivo JSON de este idioma.': 'The JSON file for this language does not exist.',
    'Las traducciones enviadas tienen un formato no válido.':
      'The submitted translations have an invalid format.',
    'Las claves de traducción no coinciden con el archivo de idioma.':
      'The translation keys do not match the language file.',
    'Cada traducción debe ser texto y no superar 12 000 caracteres.':
      'Each translation must be text and cannot exceed 12,000 characters.',
    'Agrega entre 2 y 50 roles.': 'Add between 2 and 50 roles.',
    'Un rol enviado no es válido.': 'A submitted role is invalid.',
    'Los roles base no se pueden quitar.': 'The built-in roles cannot be removed.',
    'Revisa el nombre, color y permisos de cada rol.': 'Check each role name, color, and permissions.',
    'Los nombres de los roles deben ser únicos.': 'Role names must be unique.',
    'No puedes conceder permisos que no tienes.': 'You cannot grant permissions you do not have.',
    'Ese rol predeterminado no se puede modificar.': 'That built-in role cannot be changed.',
    'Reasigna los usuarios de ese rol antes de eliminarlo.':
      'Reassign the users in this role before deleting it.',
    'Every role needs a name.': 'Every role needs a name.',
    'El archivo no puede pesar más de 5 MB.': 'The file must be 5 MB or smaller.',
    'Sube un archivo por vez.': 'Upload one file at a time.',
    'El campo de archivo no es válido. Selecciona la imagen otra vez.':
      'The file field is invalid. Select the image again.',
    'No se pudo procesar el archivo. Comprueba que sea una imagen válida.':
      'The file could not be processed. Check that it is a valid image.',
    'Selecciona un archivo de imagen.': 'Select an image file.',
    'El archivo está dañado o no contiene una imagen compatible. Usa PNG, JPG, GIF o WebP.':
      'The file is damaged or is not a supported image. Use PNG, JPG, GIF, or WebP.',
    'Formato no compatible. Usa una imagen PNG, JPG, GIF o WebP.':
      'Unsupported format. Use a PNG, JPG, GIF, or WebP image.',
    'La imagen supera el máximo de 16 megapíxeles.': 'The image exceeds the 16-megapixel limit.',
    'No se pudo convertir esta imagen. Prueba con otro archivo PNG, JPG, GIF o WebP.':
      'This image could not be converted. Try another PNG, JPG, GIF, or WebP file.',
    'El servidor no tiene espacio disponible para guardar la imagen.':
      'The server does not have enough storage space to save this image.',
    'El servidor no tiene permiso para guardar archivos en la carpeta de imágenes.':
      'The server cannot write files to the image folder.',
    'El servidor no tiene permisos de escritura en la carpeta images del proyecto.':
      'The server cannot write to the project images folder.',
    'El almacenamiento del servidor está lleno; no se pudo guardar la imagen.':
      'The server storage is full and could not save the image.',
    'El servidor devolvió una respuesta no válida al subir la imagen.':
      'The server returned an invalid response while uploading the image.',
    'The server returned an invalid response while uploading the image.':
      'The server returned an invalid response while uploading the image.',
  };
  const locale = String(state.lang || 'en').toLowerCase();
  const imageSizeLimit = message.match(/^El archivo no puede pesar más de (\d+) MB\.$/);
  if (imageSizeLimit) {
    if (locale.startsWith('es')) return message;
    const template = 'The file must be {limit} MB or smaller.';
    const translated = locale.startsWith('en') ? template : state.translations?.[template] || template;
    return translated.replace('{limit}', imageSizeLimit[1]);
  }
  const uploadStatus = message.match(
    /^No se pudo subir la imagen\. Código HTTP: (\d+)\.$|^Image upload failed \(HTTP (\d+)\)\.$/,
  );
  if (uploadStatus) {
    const status = Number(uploadStatus[1] || uploadStatus[2]);
    const es =
      status === 413
        ? 'La carga superó el límite de tamaño del servidor o del proxy (HTTP 413).'
        : status === 415
          ? 'El servidor rechazó el formato de la imagen (HTTP 415). Usa PNG, JPG, GIF o WebP.'
          : status === 401
            ? 'La sesión venció. Inicia sesión de nuevo para subir archivos.'
            : status === 403
              ? 'Tu cuenta no tiene permiso para subir archivos.'
              : status === 429
                ? 'Se alcanzó el límite de cargas. Espera un momento e inténtalo otra vez.'
                : status >= 500
                  ? 'El servidor falló al procesar o guardar la imagen (HTTP ' +
                    status +
                    '). Revisa el registro del servidor.'
                  : 'El servidor rechazó la carga (HTTP ' + status + ').';
    const en =
      status === 413
        ? 'The upload exceeds the server or proxy size limit (HTTP 413).'
        : status === 415
          ? 'The server rejected this image format (HTTP 415). Use PNG, JPG, GIF, or WebP.'
          : status === 401
            ? 'Your session expired. Sign in again to upload files.'
            : status === 403
              ? 'Your account does not have permission to upload files.'
              : status === 429
                ? 'The upload rate limit was reached. Wait a moment and try again.'
                : status >= 500
                  ? 'The server failed to process or save the image (HTTP ' +
                    status +
                    '). Check the server log.'
                  : 'The server rejected the upload (HTTP ' + status + ').';
    return locale.startsWith('es') ? es : en;
  }
  const uploadInternal = message.match(
    /^El servidor no pudo completar la carga de la imagen por un error interno \(([^)]+)\)\. Revisa la consola del servidor\.$/,
  );
  if (uploadInternal)
    return locale.startsWith('es')
      ? message
      : 'The server could not complete the image upload due to an internal error (' +
          uploadInternal[1] +
          '). Check the server console.';
  const uploadIo = message.match(
    /^El servidor tuvo un problema de disco o de recursos al guardar la imagen \(([^)]+)\)\.$/,
  );
  if (uploadIo)
    return locale.startsWith('es')
      ? message
      : 'The server had a disk or resource error while saving the image (' + uploadIo[1] + ').';
  if (locale.startsWith('es')) return message;
  const english =
    translations[message] || 'The request could not be completed. Check the information and try again.';
  return locale.startsWith('en') ? english : state.translations?.[english] || english;
}
function showCouldNotStart(error, source = 'handled', context = {}) {
  if (!(error && typeof error === 'object' && error.clientReported))
    reportClientError(source, error, context);
  if (document.getElementById('fatalBox')) return;
  const rawCode = String(error?.code || (error?.name && error.name !== 'Error' ? error.name : 'CLIENT_ERROR')),
    code = rawCode.toUpperCase().replace(/[^A-Z0-9_]/g, '_').slice(0, 60) || 'CLIENT_ERROR';
  const overlay = document.createElement('div');
  overlay.id = 'fatalBox';
  overlay.className = 'fatal-box';
  overlay.setAttribute('role', 'alertdialog');
  overlay.setAttribute('aria-modal', 'true');
  const card = document.createElement('div');
  card.className = 'fatal-box-card';
  const status = document.createElement('div');
  status.className = 'error-status-code';
  status.textContent = String(Number.isInteger(error?.status) && error.status >= 400 && error.status <= 599 ? error.status : 500);
  const title = document.createElement('h1');
  title.textContent = `[${code}] ${t('Ocurrió un error.', 'An error ocurred')}`;
  const text = document.createElement('p');
  text.textContent = t(
    'Si administras el servidor, revisa la consola.',
    'If you are the server administrator, please check the console',
  );
  const back = document.createElement('a');
  back.href = '/';
  back.className = 'error-back-link';
  back.textContent = t('Volver', 'Go back');
  card.append(status, title, text, back);
  overlay.append(card);
  document.body.append(overlay);
  if (typeof window !== 'undefined' && window.TxWikiErrors) {
    window.TxWikiErrors.mount(overlay, {
      message: `${status.textContent}, ${t('ocurrió un error', 'an error occurred')}.`,
      backLabel: t('Volver', 'Go back'), replayLabel: t('Repetir animación', 'Replay animation'),
    });
  }
}
function isUserError(error) {
  return Boolean(error) && Number.isInteger(error.status) && error.status >= 400 && error.status < 500;
}
function validationError(message) {
  const error = new Error(message);
  error.status = 400;
  error.localized = true;
  return error;
}
function responseError(response, message) {
  const error = new Error(message);
  error.status = response.status;
  return error;
}
async function request(path, options) {
  try {
    return await fetch(path, options);
  } catch (error) {
    if (error?.name !== 'TypeError') throw error;
    throw validationError(
      t('No se pudo conectar. Comprueba tu conexión e inténtalo de nuevo.',
        'Could not connect. Check your connection and try again.'),
    );
  }
}
async function imageUploadResponse(response) {
  let data;
  try {
    data = await response.json();
  } catch (error) {
    if (error.name !== 'SyntaxError') throw error;
  }
  if (!response.ok) {
    const message = typeof data?.error === 'string' && data.error.trim()
      ? data.error
      : `Image upload failed (HTTP ${response.status}).`;
    const error = responseError(response, message);
    if (typeof data?.code === 'string') error.code = data.code;
    throw error;
  }
  if (!data || typeof data.url !== 'string' ||
      !/^\/media\/(?:[A-Za-z0-9_-]{16,96}|avatar_[1-9]\d{0,14}|site-(?:logo(?:-light|-dark)?|favicon|seo_image)(?:_[a-f0-9]{12})?|(?:category|space)-[a-z0-9][a-z0-9_-]{0,120})\.(?:png|webp)$/.test(data.url) ||
      (data.alt !== undefined && typeof data.alt !== 'string')) {
    const error = new Error('Invalid image upload response.');
    error.code = 'IMAGE_UPLOAD_RESPONSE_INVALID';
    throw error;
  }
  return data;
}
function userErrorText(error) {
  const detail = typeof error?.details === 'string' ? error.details.trim() : '';
  const message = error.message || String(error);
  return (error.localized ? message : localizedMessage(message)) + (detail ? ' — ' + detail : '');
}
function showError(target, error) {
  if (!isUserError(error)) {
    showCouldNotStart(error, 'handled', { path: target?.id || target?.className || 'unknown' });
    return;
  }
  notify({ icon: 'error', title: userErrorText(error) });
}
async function confirmUnsaved() {
  if (!state.dirty) return true;
  const result = await settledDialog({
    icon: 'warning',
    title: t('Hay cambios sin guardar', 'Unsaved changes'),
    text: t('¿Quieres continuar y descartar los cambios?', 'Continue and discard these changes?'),
    showCancelButton: true,
    confirmButtonText: t('Descartar cambios', 'Discard changes'),
    cancelButtonText: t('Seguir editando', 'Keep editing'),
    reverseButtons: true,
  });
  if (result.isConfirmed) state.dirty = false;
  return result.isConfirmed;
}
function notify(options) {
  if (!window.TxNotify) throw new Error('The notification system could not load.');
  const message = [options.message || options.titleText || options.title, options.text]
    .map(value => typeof value === 'string' ? value.trim() : '')
    .filter(Boolean)
    .join(' — ');
  return window.TxNotify.show(message, options.icon || 'info');
}
function setNotice(text, kind = 'success') {
  return notify({ icon: kind, title: text });
}
function setAuthLink() {
  const link = $('#accountLink'),
    menu = $('#userMenu');
  if (state.user) {
    link.innerHTML =
      userAvatarMarkup(state.user.avatar, state.user.username);
    link.setAttribute('aria-label', state.user.username);
    link.querySelector('img')?.addEventListener('error', event => { event.target.replaceWith(Object.assign(document.createElement('span'), { className: 'account-initials', textContent: state.user.username.slice(0, 2).toUpperCase() })); }, { once: true });
    link.classList.add('signed-in');
    link.setAttribute('aria-expanded', 'false');
    link.onclick = (e) => {
      e.preventDefault();
      const open = menu.classList.toggle('open');
      link.setAttribute('aria-expanded', String(open));
    };
    menu.innerHTML =
      (can('admin.view')
        ? '<button data-user-action="admin"><i class="fa-solid fa-gear"></i> ' +
          t('Administración', 'Administration') +
          '</button>'
        : '') +
      '<button data-user-action="profile"><i class="fa-solid fa-user-gear"></i> ' +
      t('Ajustes de perfil', 'Profile settings') +
      '</button><hr class="user-menu-divider"><button class="user-menu-logout" data-user-action="logout"><i class="fa-solid fa-arrow-right-from-bracket"></i> ' +
      t('Cerrar sesión', 'Sign out') +
      '</button>';
    menu.classList.add('has-user');
  } else {
    link.innerHTML =
      '<i class="fa-solid fa-arrow-right-to-bracket"></i><span>' + t('Iniciar sesión', 'Sign in') + '</span>';
    link.classList.remove('signed-in');
    link.setAttribute('aria-expanded', 'false');
    link.onclick = () => {
      const current = location.pathname + location.search;
      const next = ['/login', '/register', '/reset'].includes(location.pathname) ? '/' : current;
      location.href = '/login?next=' + encodeURIComponent(next);
    };
    menu.classList.remove('open', 'has-user');
  }
  $$('[data-user-action]', menu).forEach(
    (button) =>
      (button.onclick = () => {
        if (button.dataset.userAction === 'admin') {
          if (state.dirty) return confirmUnsaved().then((confirmed) => confirmed && (location.href = adminUrl()));
          location.href = adminUrl();
          return;
        }
        if (button.dataset.userAction === 'logout') return logout();
        if (state.dirty) return confirmUnsaved().then(confirmed => { if (confirmed) location.href = '/settings'; });
        location.href = '/settings';
      }),
  );
}

async function disableTwoFactor() {
  let internalError;
  const result = await settledDialog({
    icon: 'question',
    title: t('Desactivar 2FA', 'Disable 2FA'),
    text: t('Introduce tu contraseña para confirmar.', 'Enter your password to confirm.'),
    input: 'password',
    inputAttributes: { autocomplete: 'current-password' },
    showCancelButton: true,
    confirmButtonText: t('Desactivar 2FA', 'Disable 2FA'),
    cancelButtonText: t('Cancelar', 'Cancel'),
    preConfirm: async password => {
      if (!password) {
        TxDialog.showValidationMessage(t('Completa todos los campos.', 'Complete all fields.'));
        return false;
      }
      try {
        await api('/api/auth/two-factor/disable', { method: 'POST', body: JSON.stringify({ password }) });
        return true;
      } catch (error) {
        if (!isUserError(error)) { internalError = error; TxDialog.close(); return false; }
        TxDialog.showValidationMessage(userErrorText(error));
        return false;
      }
    },
  });
  if (internalError) return showCouldNotStart(internalError, 'handled', { path: 'twoFactorDisable' });
  if (result.isConfirmed) {
    state.user.twoFactorEnabled = false;
    setAuthLink();
    await notify({ icon: 'success', title: t('2FA desactivado', '2FA disabled') });
  }
}
async function logout() {
  const result = await settledDialog({
    icon: 'question',
    title: t('¿Cerrar sesión?', 'Sign out?'),
    text: state.dirty
      ? t(
          'Tienes cambios sin guardar. Se descartarán al cerrar sesión.',
          'You have unsaved changes. They will be discarded when you sign out.',
        )
      : t('Tu sesión se cerrará en este dispositivo.', 'Your session will end on this device.'),
    showCancelButton: true,
    confirmButtonText: t('Cerrar sesión', 'Sign out'),
    cancelButtonText: t('Cancelar', 'Cancel'),
    reverseButtons: true,
  });
  if (!result.isConfirmed) return;
  state.dirty = false;
  try {
    await api('/api/auth/logout', { method: 'POST', body: '{}' });
    document.dispatchEvent(new Event('wiki:logout'));
    try { for(const key of Object.keys(localStorage))if(key.startsWith('txwiki:draft:'))localStorage.removeItem(key); } catch {}
    state.user = null;
    state.csrf = '';
    state.dirty = false;
    $('#userMenu').classList.remove('open', 'has-user');
    await notify({
      icon: 'success',
      title: t('Sesión cerrada', 'Signed out'),
      timer: 1500,
      showConfirmButton: false,
    });
    await render();
  } catch (error) {
    showError(document, error);
  }
}
function changePassword() {
  location.assign('/settings/security');
}
function passwordChangeNotificationText(notificationQueued) {
  return notificationQueued
    ? ''
    : t(
        'La contraseña se guardó, pero no se pudo enviar el correo.',
        'The password was saved, but the email could not be sent.',
      );
}
const captchaScriptLoads = new Map();
function loadCaptchaScript(src) {
  if (captchaScriptLoads.has(src)) return captchaScriptLoads.get(src);
  const promise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.defer = true;
    script.onload = resolve;
    script.onerror = () => {
      captchaScriptLoads.delete(src);
      reject(
        validationError(
          t(
            'No se pudo cargar el CAPTCHA. Revisa la conexión y la configuración.',
            'Could not load CAPTCHA. Check the connection and configuration.',
          ),
        ),
      );
    };
    document.head.append(script);
  });
  captchaScriptLoads.set(src, promise);
  return promise;
}
function createCaptchaController(form, action) {
  const config = state.config?.captcha;
  if (!config?.enabled) return { token: async () => '', reset: () => {} };
  let widgetId = null,
    tokenValue = '',
    apiObject = null;
  const slot = $('.captcha-slot', form),
    status = $('.captcha-status', form);
  if (!slot)
    return {
      token: async () => {
        throw new Error(t('No se encontró el espacio del CAPTCHA.', 'CAPTCHA container is missing.'));
      },
      reset: () => {},
    };
  const setStatus = (message) => {
    if (status) {
      status.textContent = message || '';
      status.hidden = !message;
    }
  };
  const ready = (async () => {
    try {
      const provider = config.provider,
        variant = config.variant;
      if (provider === 'recaptcha') {
        const src =
          variant === 'v3'
            ? 'https://www.google.com/recaptcha/api.js?render=' + encodeURIComponent(config.siteKey)
            : 'https://www.google.com/recaptcha/api.js?render=explicit';
        await loadCaptchaScript(src);
        apiObject = window.grecaptcha;
        if (!apiObject) throw new Error('CAPTCHA_API_UNAVAILABLE');
        await new Promise((resolve) => apiObject.ready(resolve));
        if (variant !== 'v3')
          widgetId = apiObject.render(slot, {
            sitekey: config.siteKey,
            size: variant === 'v2_invisible' ? 'invisible' : 'normal',
            callback: (value) => {
              tokenValue = value;
              setStatus('');
            },
            'expired-callback': () => {
              tokenValue = '';
              setStatus(
                t('La verificación venció. Inténtalo de nuevo.', 'Verification expired. Please try again.'),
              );
            },
            'error-callback': () =>
              setStatus(t('No se pudo completar la verificación.', 'Verification could not be completed.')),
          });
      } else if (provider === 'hcaptcha') {
        await loadCaptchaScript('https://js.hcaptcha.com/1/api.js?render=explicit');
        apiObject = window.hcaptcha;
        if (!apiObject) throw new Error('CAPTCHA_API_UNAVAILABLE');
        widgetId = apiObject.render(slot, {
          sitekey: config.siteKey,
          size: variant === 'invisible' ? 'invisible' : 'normal',
          callback: (value) => {
            tokenValue = value;
            setStatus('');
          },
          'expired-callback': () => {
            tokenValue = '';
            setStatus(
              t('La verificación venció. Inténtalo de nuevo.', 'Verification expired. Please try again.'),
            );
          },
          'error-callback': () =>
            setStatus(t('No se pudo completar la verificación.', 'Verification could not be completed.')),
        });
      } else if (provider === 'turnstile') {
        await loadCaptchaScript('https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit');
        apiObject = window.turnstile;
        if (!apiObject) throw new Error('CAPTCHA_API_UNAVAILABLE');
        widgetId = apiObject.render(slot, {
          sitekey: config.siteKey,
          action: action,
          theme: document.body.classList.contains('light') ? 'light' : 'dark',
          callback: (value) => {
            tokenValue = value;
            setStatus('');
          },
          'expired-callback': () => {
            tokenValue = '';
            setStatus(
              t('La verificación venció. Inténtalo de nuevo.', 'Verification expired. Please try again.'),
            );
          },
          'error-callback': () =>
            setStatus(t('No se pudo completar la verificación.', 'Verification could not be completed.')),
        });
      } else throw new Error('CAPTCHA_PROVIDER_INVALID');
    } catch (error) {
      setStatus(
        t(
          'No se pudo cargar el CAPTCHA. Revisa la configuración y conexión.',
          'Could not load CAPTCHA. Check configuration and connectivity.',
        ),
      );
      return error;
    }
  })();
  const waitToken = () =>
    new Promise((resolve, reject) => {
      const started = Date.now(),
        poll = () => {
          if (tokenValue) return resolve(tokenValue);
          if (Date.now() - started > 120000)
            return reject(
              validationError(t('Completa la verificación CAPTCHA.', 'Complete the CAPTCHA verification.')),
            );
          setTimeout(poll, 150);
        };
      poll();
    });
  return {
    async token() {
      const loadError = await ready;
      if (loadError) throw loadError;
      setStatus('');
      if (config.provider === 'recaptcha' && config.variant === 'v3') {
        const value = await apiObject.execute(config.siteKey, { action: action });
        if (!value) throw new Error(t('No se pudo validar el CAPTCHA.', 'Could not verify CAPTCHA.'));
        return value;
      }
      if (
        (config.provider === 'recaptcha' && config.variant === 'v2_invisible') ||
        (config.provider === 'hcaptcha' && config.variant === 'invisible')
      ) {
        apiObject.execute(widgetId);
        return waitToken();
      }
      if (!tokenValue)
        throw validationError(t('Completa la verificación CAPTCHA.', 'Complete the CAPTCHA verification.'));
      const value = tokenValue;
      tokenValue = '';
      return value;
    },
    reset() {
      tokenValue = '';
      try {
        if (config.provider === 'recaptcha' && config.variant !== 'v3') apiObject?.reset(widgetId);
        else if (config.provider === 'hcaptcha') apiObject?.reset(widgetId);
        else if (config.provider === 'turnstile') apiObject?.reset(widgetId);
      } catch {}
    },
  };
}

function navUrl(space, slug) {
  return space === 'main'
    ? `/${encodeURIComponent(slug)}`
    : `/${encodeURIComponent(space)}/${encodeURIComponent(slug)}`;
}
function safeLocalReturn(value) {
  try {
    const target = new URL(String(value || '/'), location.origin);
    return target.origin === location.origin && !target.pathname.startsWith('//')
      ? target.pathname + target.search + target.hash
      : '/';
  } catch {
    return '/';
  }
}
function renderSpaces() {
  const spaces = state.config.spaces || [];
  if (!spaces.some(s => s.slug === state.space)) state.space = spaces[0]?.slug || 'main';
  const current = spaces.find(s => s.slug === state.space) || spaces[0];
  if (!current) return;
  $('#spaceCurrentName').textContent = navigationTitle(current);
  const mark = $('.space-symbol');
  mark.innerHTML = spaceMarkMarkup(current);
  mark.hidden = !mark.innerHTML;
  const menu = $('#spaceDropdownMenu');
  menu.setAttribute('aria-label', t('Espacios', 'Spaces'));
  menu.innerHTML = spaces.map(space =>
    `<button type="button" role="option" aria-selected="${space.slug === state.space}" class="space-option ${space.slug === state.space ? 'selected' : ''}" data-space="${esc(space.slug)}">${spaceMarkMarkup(space)}<span class="space-option-copy">${esc(navigationTitle(space))}</span></button>`
  ).join('');
  $$('.space-option', menu).forEach(button => {
    button.onclick = async () => {
      if (!(await confirmUnsaved())) return;
      state.space = button.dataset.space;
      $('#spaceDropdownButton').setAttribute('aria-expanded', 'false');
      $('#spacePicker').classList.remove('open');
      menu.classList.remove('open');
      history.pushState({}, '', state.space === 'main' ? '/' : '/' + encodeURIComponent(state.space));
      await loadWiki();
    };
  });
}
function renderLanguageMenu() {
  const box = $('#languageMenu');
  const trigger = $('#languageButton');
  const languages = state.config.languages || ['en', 'es'];
  const selectedLanguage = languages.includes(state.lang) ? state.lang : languages[0] || 'en';
  const currentName = settingsLanguageName(selectedLanguage);
  trigger.querySelector('.language-current-flag').replaceChildren();
  trigger.querySelector('.language-current-name').textContent = currentName;
  trigger.setAttribute('aria-label', `${t('Cambiar idioma', 'Change language')}: ${currentName}`);
  box.innerHTML = languages
    .map((code) => {
      const label = settingsLanguageName(code);
      const selected = selectedLanguage === code;
      return `<button class="language-option${selected ? ' active' : ''}" data-lang="${esc(code)}" role="menuitemradio" aria-checked="${selected}"><span>${esc(label)}</span>${selected ? '<i class="fa-solid fa-check" aria-hidden="true"></i>' : ''}</button>`;
    })
    .join('');
  $$('button', box).forEach(
    (b) =>
      (b.onclick = async () => {
        if (!(await confirmUnsaved())) return;
        state.lang = b.dataset.lang;
        localStorage.setItem('wiki-language', state.lang);
        await loadTranslations(state.lang);
        box.classList.remove('open');
        trigger.setAttribute('aria-expanded', 'false');
        render();
      }),
  );
}
function closeLanguageMenu() {
  $('#languageMenu').classList.remove('open');
  $('#languageButton').setAttribute('aria-expanded', 'false');
}
function foldSearch(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase();
}
function filterNav(value = '') {
  const nav = $('#navTree');
  if (!nav) return;
  const term = foldSearch(value.trim());
  nav.classList.toggle('search-active', Boolean(term));
  $$('.nav-link', nav).forEach((link) => {
    const haystack = foldSearch(link.textContent + ' ' + link.dataset.slug);
    link.hidden = Boolean(term) && !haystack.includes(term);
  });
  const groups = $$('.nav-group[data-category]', nav).reverse();
  for (const group of groups) {
    const children = group.querySelector(':scope > .nav-subgroups'),
      direct = children
        ? [...children.children].filter((child) => child.matches?.('.nav-link'))
        : [],
      directVisible = direct.some((link) => !link.hidden),
      nested = children
        ? [...children.children].filter((child) => child.classList.contains('nav-group'))
        : [],
      nestedVisible = nested.some((child) => !child.hidden);
    group.hidden = Boolean(term) && !directVisible && !nestedVisible;
  }
  const defaultEmpty = nav.querySelector('.empty-state:not(#navSearchEmpty)');
  if (defaultEmpty) defaultEmpty.hidden = Boolean(term);
  let empty = $('#navSearchEmpty', nav);
  const matching = $$('.nav-link', nav).some((link) => !link.hidden);
  if (term && !matching) {
    if (!empty) {
      empty = document.createElement('div');
      empty.id = 'navSearchEmpty';
      empty.className = 'empty-state';
      nav.append(empty);
    }
    empty.textContent = t('No hay resultados.', 'No results.');
    empty.hidden = false;
  } else if (empty) empty.remove();
}
async function renderSearchSuggestions(value = '') {
  const box = $('#searchSuggestions'), input = $('#searchInput'), sequence = ++searchRequest;
  if (!$('#searchDialog')?.open) return;
  searchMatches = []; searchSelection = -1;
  input.removeAttribute('aria-activedescendant'); input.setAttribute('aria-expanded', 'false');
  box.innerHTML = '<div class="search-result-skeleton" aria-hidden="true"><span class="skeleton-block"></span><span class="skeleton-block"></span><span class="skeleton-block"></span></div>';
  box.hidden = false; box.setAttribute('aria-busy', 'true');
  try {
    const result = await api('/api/search?q=' + encodeURIComponent(value.trim()) + '&tag=' + encodeURIComponent(searchTag) + '&lang=' + encodeURIComponent(state.lang));
    if (sequence !== searchRequest || !$('#searchDialog').open) return;
    $('#searchFilters').innerHTML = (result.tags || []).map(tag => '<button type="button" class="search-tag' + (tag === searchTag ? ' selected' : '') + '" aria-pressed="' + (tag === searchTag) + '" data-search-tag="' + esc(tag) + '">' + esc(tag) + '</button>').join('');
    searchMatches = (value.trim() || searchTag ? result.results || [] : []).map(item => ({ page: { slug: item.slug }, label: item.title }));
    searchSelection = -1;
    box.innerHTML = !value.trim() && !searchTag ? '<p class="search-empty">' + t('Escribe para buscar.', 'Start typing to search.') + '</p>' : (result.results || []).map((item,index) => '<a href="' + esc(navUrl(state.space,item.slug)) + '" class="search-suggestion" id="search-option-' + index + '" role="option" aria-selected="false" data-index="' + index + '" data-slug="' + esc(item.slug) + '"><strong>' + esc(item.title) + '</strong><p>' + esc(item.excerpt || '') + '</p><small>/' + esc(item.slug) + '</small></a>').join('') || '<p class="search-empty">' + t('No hay resultados.', 'No results.') + '</p>';
    input.setAttribute('aria-expanded', String(Boolean(searchMatches.length)));
    return true;
  } catch(error) {
    if (sequence === searchRequest) box.textContent = t('No se pudo buscar. Inténtalo de nuevo.', 'Search could not load. Try again.');
  } finally { if (sequence === searchRequest) box.removeAttribute('aria-busy'); }
}

async function navigateToPage(slug) {
  if (!(await confirmUnsaved())) return;
  $('#searchDialog')?.close();
  history.pushState({}, '', navUrl(state.space, slug));
  $('#searchSuggestions').hidden = true;
  $('#searchInput').setAttribute('aria-expanded', 'false');
  $('#searchInput').removeAttribute('aria-activedescendant');
  closeMobileNav();
  showLoading();
  try {
    await loadPage(slug);
  } catch (error) {
    showError(document, error);
  } finally {
    hideLoading();
  }
}
function renderNav() {
  const nav = $('#navTree'),
    cats = state.categories,
    pages = state.pages,
    pagesByCategory = new Map(),
    childrenByParent = new Map();
  if (nav) nav.setAttribute('aria-label', t('Secciones', 'Sections'));
  for (const page of pages) {
    if (!page.category_id) continue;
    const key = String(page.category_id),
      list = pagesByCategory.get(key) || [];
    list.push(page);
    pagesByCategory.set(key, list);
  }
  for (const category of cats) {
    const key = String(category.parent_id || ''),
      list = childrenByParent.get(key) || [];
    list.push(category);
    childrenByParent.set(key, list);
  }
  const renderCategory = (category, depth = 1) => {
    const label =
        category.names[state.lang] ||
        category.names[state.lang.split('-')[0]] ||
        Object.values(category.names)[0] ||
        'Section',
      kids = pagesByCategory.get(String(category.id)) || [],
      children = childrenByParent.get(String(category.id)) || [],
      opened = Boolean(category.is_open),
      categoryId = String(category.id).replace(/[^A-Za-z0-9_-]/g, '-'),
      headingId = 'nav-category-heading-' + categoryId,
      contentId = 'nav-category-content-' + categoryId,
      itemData = esc(JSON.stringify({ value: label, isDir: true })),
      descendants = kids.map((page) => navItem(page, depth + 1)).join('') +
        children.map((child) => renderCategory(child, depth + 1)).join('');
    return (
      '<div class="accordion-item nav-group nested-' +
      depth +
      (opened ? ' active' : ' collapsed') +
      '" data-category="' +
      esc(category.id) +
      '" data-tree-view-item="' +
      itemData +
      '"><div class="accordion-heading"><button id="' +
      headingId +
      '" type="button" class="nav-group-title accordion-toggle btn btn-sm btn-text" aria-controls="' +
      contentId +
      '" aria-expanded="' +
      (opened ? 'true' : 'false') +
      '" aria-label="' +
      esc(label) +
      ' — ' +
      t('Expandir o contraer', 'Expand or collapse') +
      '"><span class="category-toggle" aria-hidden="true"><span class="icon-[tabler--plus] category-toggle-icon size-4 shrink-0"></span></span>' +
      pageIconMarkup(category.icon, 'nav-category-icon') +
      '<span class="nav-category-label">' +
      esc(label) +
      '</span></button></div><div id="' +
      contentId +
      '" class="accordion-content nav-subgroups tree-view-space' +
      (opened ? '' : ' hidden') +
      '" role="group" aria-labelledby="' +
      headingId +
      '">' +
      descendants +
      '</div></div>'
    );
  };
  const loose = pages.filter((page) => !page.category_id);
  let html = loose.map((page) => navItem(page, 1)).join('') + (childrenByParent.get('') || []).map((category) => renderCategory(category)).join('');
  if (!html)
    html =
      '<div class="empty-state">' +
      t('Todavía no hay páginas.', 'No pages yet.') +
      (can('pages.create_edit')
        ? '<br><a href="/admin/pages?space=' + encodeURIComponent(state.space) + '">' + t('Crear una página', 'Create a page') + '</a>'
        : '') +
      '</div>';
  nav.innerHTML = html;
  const toggleCategory = (group) => {
    const toggle = $('.nav-group-title', group);
    if (!toggle) return;
    const expanded = group.classList.contains('collapsed');
    group.classList.toggle('collapsed', !expanded);
    group.classList.toggle('active', expanded);
    $('.nav-subgroups', group).classList.toggle('hidden', !expanded);
    toggle.setAttribute('aria-expanded', String(expanded));
  };
  nav.onclick = async (event) => {
    const heading = event.target.closest('.nav-group-title');
    if (heading) {
      toggleCategory(heading.closest('.nav-group'));
      return;
    }
    const link = event.target.closest('.nav-link');
    if (link) {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      await navigateToPage(link.dataset.slug);
    }
  };
  filterNav($('#searchInput')?.value || '');
  renderSearchSuggestions($('#searchInput')?.value || '');
}
function navItem(p, depth = 1) {
  const label =
    p.titles[state.lang] || p.titles[state.lang.split('-')[0]] || Object.values(p.titles)[0] || p.slug;
  const itemData = esc(JSON.stringify({ value: p.slug, isDir: false }));
  return (
    '<a href="' +
    esc(navUrl(state.space, p.slug)) +
    '" class="nav-link nested-' +
    depth +
    ' tree-view-selected:bg-base-300/40" draggable="false" data-tree-view-item="' +
    itemData +
    '" data-id="' +
    p.id +
    '" data-slug="' +
    esc(p.slug) +
    '">' +
    pageIconMarkup(p.icon) +
    '<span>' +
    esc(label) +
    '</span></a>'
  );
}
function buildTocTree(heads, prefix) {
  const roots = [],
    stack = [];
  window.TxWikiBlockSchema?.assignHeadingIds(heads);
  heads.forEach((heading, index) => {
    const level = Number(heading.tagName.slice(1)),
      item = { heading, index, level, id: window.TxWikiBlockSchema ? heading.id : prefix + '-' + index, children: [] };
    heading.id = item.id;
    while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
    const parent = stack[stack.length - 1];
    (parent ? parent.children : roots).push(item);
    stack.push(item);
  });
  const render = (items) =>
    items
      .map((item) => {
        const labelNode = item.heading.cloneNode?.(true) || item.heading;
        labelNode.querySelectorAll?.('[data-wiki-ui]').forEach(node=>node.remove());
        const label = String(labelNode.textContent || t('Sin título', 'Untitled section')).trim(),
          hasChildren = item.children.length > 0;
        return (
          '<div class="toc-tree-item toc-level-' +
          item.level +
          '"><div class="toc-tree-row">' +
          '<a href="#' +
          esc(item.id) +
          '" data-toc-index="' +
          item.index +
          '">' +
          esc(label) +
          '</a></div>' +
          (hasChildren ? '<div class="toc-tree-children">' + render(item.children) + '</div>' : '') +
          '</div>'
        );
      })
      .join('');
  return render(roots);
}
const hiddenHeadingIds = new WeakMap();
function syncHiddenHeadingIds(root,active) {
  if(!root)return;
  root.querySelectorAll('h1,h2,h3,h4,h5,h6').forEach(heading=>{
    if(!active&&heading.id){hiddenHeadingIds.set(heading,heading.id);heading.removeAttribute('id');}
    else if(active&&!heading.id&&hiddenHeadingIds.has(heading))heading.id=hiddenHeadingIds.get(heading);
  });
}
let tocActiveCleanup = null;
function watchTocHeadings(heads, toc, scrollTarget = window) {
  tocActiveCleanup?.();
  if (!heads.length) return;
  let frame = 0, previousActiveIndex = -1;
  const update = () => {
    frame = 0;
    const threshold =
      scrollTarget === window
        ? window.innerHeight * 0.3
        : scrollTarget.getBoundingClientRect().top + Math.min(120, scrollTarget.clientHeight * 0.28);
    let activeIndex = -1;
    for (let i = 0; i < heads.length; i++) {
      if (i === 0 && heads[i].tagName === 'H1') continue;
      if (!heads[i].getClientRects().length) continue;
      if (heads[i].getBoundingClientRect().top <= threshold) activeIndex = i;
      else break;
    }
    const links = $$('a[data-toc-index]', toc);
    links.forEach((link) => {
      const active = Number(link.dataset.tocIndex) === activeIndex;
      link.classList.toggle('active', active);
      if (active) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    });
    if (activeIndex !== previousActiveIndex) {
      previousActiveIndex = activeIndex;
      const panel = toc.closest('.toc-inner');
      const active = links.find(link => Number(link.dataset.tocIndex) === activeIndex);
      if (panel && active && ['auto', 'scroll'].includes(getComputedStyle(panel).overflowY)) {
        const box = panel.getBoundingClientRect(), link = active.getBoundingClientRect();
        if (link.top < box.top) panel.scrollTop -= box.top - link.top + 8;
        else if (link.bottom > box.bottom) panel.scrollTop += link.bottom - box.bottom + 8;
      }
    }
  };
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(update);
  };
  // The article column may scroll independently inside the reading layout.
  // Capture phase observes scrolls from nested scrollers as well.
  scrollTarget.addEventListener('scroll', schedule, { passive: true, capture: true });
  if (scrollTarget !== window) window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule, { passive: true });
  tocActiveCleanup = () => {
    scrollTarget.removeEventListener('scroll', schedule, true);
    if (scrollTarget !== window) window.removeEventListener('scroll', schedule);
    window.removeEventListener('resize', schedule);
    if (frame) cancelAnimationFrame(frame);
  };
  update();
}
function renderToc() {
  syncHiddenHeadingIds($('#editContent'),false);
  syncHiddenHeadingIds($('#article'),true);
  const toc = $('#pageEditorOutlineLinks') || $('#tocLinks'),
    title = $('#tocTitle');
  if (title) title.textContent = t('Secciones', 'Sections');
  const heads = $$('#article h1,#article h2,#article h3,#article h4,#article h5,#article h6');
  toc.innerHTML = buildTocTree(heads, 'section');
  renderArticleTags();
  toc.hidden = heads.length === 0;
  if (title) title.closest('h2').hidden = heads.length === 0;
  $$('a[data-toc-index]', toc).forEach((link) => {
    link.addEventListener('click', event => {
      event.preventDefault();
      const heading = heads[Number(link.dataset.tocIndex)];
      let parent = heading?.parentElement;
      while (parent && parent !== $('#article')) {
        if (parent.matches('details')) parent.open = true;
        parent = parent.parentElement;
      }
      if (heading) {
        history.replaceState(history.state, '', location.pathname + location.search + '#' + heading.id);
        heading.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
      }
    });
  });
  watchTocHeadings(heads, toc, $('#readingLayout') || window);
  const legacyAnchor=location.hash.match(/^#section-(\d+)$/);
  if(legacyAnchor&&heads[Number(legacyAnchor[1])]){
    const heading=heads[Number(legacyAnchor[1])];
    for(let parent=heading.parentElement;parent&&parent!==$('#article');parent=parent.parentElement)if(parent.tagName==='DETAILS')parent.open=true;
    requestAnimationFrame(()=>heading.scrollIntoView({block:'start'}));
  }
  $('#toc').hidden = heads.length === 0 && $('#lastEdited')?.hidden !== false && $('#articleTags')?.hidden !== false;
}
function renderEditorToc(content) {
  syncHiddenHeadingIds($('#article'),false);
  syncHiddenHeadingIds(content,true);
  const lastEdited = $('#lastEdited');
  if (lastEdited) lastEdited.hidden = true;
  const toc = $('#pageEditorOutlineLinks') || $('#tocLinks'),
    title = $('#tocTitle');
  toc.hidden = false;
  if (title) title.closest('h2').hidden = false;
  if (title) title.textContent = t('Secciones', 'Sections');
  toc.setAttribute('data-empty-label', t('Añade encabezados para crear el índice.', 'Add headings to create an outline.'));
  const heads = $('#editPageType')?.value === 'redirect' ? [] : $$('h1,h2,h3,h4,h5,h6', content);
  toc.innerHTML = buildTocTree(heads, 'edit-section');
  $$('a[data-toc-index]', toc).forEach(
    (link) =>
      (link.onclick = (event) => {
        event.preventDefault();
        heads[Number(link.dataset.tocIndex)]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }),
  );
  watchTocHeadings(heads, toc, content);
  $('#toc').hidden = document.body.classList.contains('admin-mode');
}
function renderLastEdited() {
  const panel = $('#lastEdited'),
    page = state.page;
  if (!panel) return;
  if (!page?.updated_at) {
    panel.hidden = true;
    return;
  }
  const date = new Date(page.updated_at);
  if (Number.isNaN(date.getTime())) {
    panel.hidden = true;
    return;
  }
  const formatted = new Intl.DateTimeFormat(
    String(state.lang || 'en')
      .toLowerCase()
      .startsWith('es')
      ? 'es'
      : 'en-US',
    { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: state.config?.site?.timeZone || 'America/Guayaquil' },
  ).format(date);
  const authorId=Number(page.updated_by),linkedAuthor=Number.isSafeInteger(authorId)&&authorId>0;
  const authorMarkup=`${userAvatarMarkup(page.updated_by_avatar, page.updated_by_name || t('Sistema', 'System'))}<strong>${esc(page.updated_by_name || t('Sistema', 'System'))}</strong>`;
  panel.innerHTML = `<span class="last-edited-label"><i class="fa-regular fa-clock" aria-hidden="true"></i> ${t('Última edición por', 'Last edited by')}</span>${linkedAuthor?`<a class="editor-chip" href="/profile/${authorId}">${authorMarkup}</a>`:`<span class="editor-chip">${authorMarkup}</span>`}<time datetime="${date.toISOString()}">${esc(formatted)}</time>`;
  panel.querySelector('img')?.addEventListener('error', event => event.target.remove(), { once: true });
  panel.hidden = false;
}
function pageEditorUrl(page, isNew = !page) {
  const url=new URL(adminUrl('pages',state.space,isNew || !page?.id ? {action:'new'} : {action:'edit',id:page.id}),location.origin);
  const tab=new URLSearchParams(location.search).get('tab');if(location.pathname===url.pathname&&tab==='view')url.searchParams.set('tab',tab);
  return url.pathname+url.search;
}
function publicPageMarkup(html){const box=document.createElement('div');box.innerHTML=editorHtmlFromMarkup(html);box.querySelectorAll('[data-internal]').forEach(node=>node.remove());box.querySelectorAll('[data-spoiler]').forEach(node=>node.hidden=true);return box.innerHTML;}
function renderPageNavigation(){
  $('#pagePreviousNext')?.remove();if(!state.page)return;
  const visible=(state.pages||[]).filter(page=>page.publication_status!=='draft'&&page.page_type!=='redirect');
  const order=[...new Set($$('#navTree [data-slug]').map(node=>node.dataset.slug))];
  visible.sort((a,b)=>{const ai=order.indexOf(a.slug),bi=order.indexOf(b.slug);return(ai<0?Number.MAX_SAFE_INTEGER:ai)-(bi<0?Number.MAX_SAFE_INTEGER:bi);});
  const index=visible.findIndex(page=>page.slug===state.page.slug);if(index<0)return;
  const nav=document.createElement('nav');nav.id='pagePreviousNext';nav.className='wiki-page-navigation';nav.setAttribute('aria-label',t('Navegación entre páginas','Page navigation'));
  for(const [page,direction,label]of [[visible[index-1],'previous',t('Anterior','Previous')],[visible[index+1],'next',t('Siguiente','Next')]]){const slot=document.createElement('div');slot.className='wiki-page-navigation-'+direction;if(page){const link=document.createElement('a'),caption=document.createElement('small'),name=document.createElement('strong'),title=document.createElement('span'),arrow=document.createElement('span');link.className='external-link-card';link.href=navUrl(state.space,page.slug);link.rel=direction==='previous'?'prev':'next';caption.textContent=label;name.className='wiki-page-navigation-title';title.className='wiki-page-navigation-text';title.textContent=page.titles?.[state.lang]||Object.values(page.titles||{})[0]||page.slug;arrow.className='wiki-page-navigation-arrow';arrow.setAttribute('aria-hidden','true');arrow.textContent=direction==='previous'?'←':'→';if(direction==='previous')name.append(arrow,title);else name.append(title,arrow);link.append(caption,name);link.addEventListener('click',event=>{if(event.button||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;event.preventDefault();navigateToPage(page.slug);});slot.append(link);}nav.append(slot);}
  if(nav.querySelector('a'))$('#reactions').after(nav);
}
function renderPage(initialReactions = [], initialMine = '') {
  const title = state.page?.titles?.[state.lang] || '';
  const article = $('#article');
  const previousEditor=$('#pageEditor',$('#articleWrap'));
  if(previousEditor){window.tinymce?.get('editContent')?.remove();previousEditor.remove();}
  document.body.classList.remove('wiki-editing');article.hidden=false;
  updateBrowserTitle(
    title || state.page?.titles?.[state.lang.split('-')[0]] ||
      Object.values(state.page?.titles || {})[0] || state.page?.slug || t('Página', 'Page'),
  );
  article.classList.remove('article-enter');
  const pageContent = state.page?.content || {};
  article.innerHTML = publicPageMarkup(pageContent[state.lang] || (Number(state.page?.is_wip) ? pageContent[state.lang.split('-')[0]] || Object.values(pageContent).find(Boolean) : '') || '');
  article.querySelectorAll('[data-wiki-folded]').forEach(node=>{node.hidden=false;node.removeAttribute('data-wiki-folded');});
  article.querySelectorAll('[data-wiki-fold-control]').forEach(node=>node.remove());
  requestAnimationFrame(() => article.classList.add('article-enter'));
  $$('.wiki-spoiler', $('#article')).forEach((spoiler) => {
    const icon = spoiler.querySelector(':scope > summary .spoiler-icon');
    const update = () => {
      if (icon) icon.className = 'spoiler-icon fa-solid ' + (spoiler.open ? 'fa-eye' : 'fa-eye-slash');
    };
    spoiler.addEventListener('toggle', update);
    update();
  });
  $$('.code-block', $('#article')).forEach(highlightCodeBlock);
  window.TxWikiBlocks?.enhance(article,{t,space:state.space,pageHref:page=>navUrl(state.space,page.slug),highlight:ensurePrismLoaded,codeBlock:window.TxWikiEditorConfig?.codeBlock});
  renderLastEdited();
  $$('.nav-link').forEach((a) => {
    const active = a.dataset.slug === state.page?.slug;
    a.classList.toggle('active', active);
    a.classList.toggle('selected', active);
    if (active) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  const activeSpace = state.config.spaces.find((space) => space.slug === state.space);
  $('#breadcrumbs').innerHTML =
    `<span>${esc(activeSpace?.name || state.config.site.name)}</span><i class="fa-solid fa-chevron-right"></i><span>${esc(title)}</span>`;
  $('#lastUpdated')?.remove();
  renderToc();
  $('#reactions').hidden = !state.page || Boolean(Number(state.page.is_wip));
  renderPageNavigation();
  let currentCounts = initialReactions,
    currentMood = initialMine || '';
  paintReactions(currentCounts, currentMood);
  $$('.reaction-buttons button').forEach(
    (button) =>
      (button.onclick = async () => {
        if (!state.page) return;
        const priorCounts = currentCounts,
          priorMood = currentMood,
          nextMood = currentMood === button.dataset.mood ? '' : button.dataset.mood,
          map = Object.fromEntries(currentCounts.map((item) => [item.mood, Number(item.count)]));
        if (priorMood) map[priorMood] = Math.max(0, (map[priorMood] || 0) - 1);
        if (nextMood) map[nextMood] = (map[nextMood] || 0) + 1;
        currentCounts = Object.entries(map)
          .filter(([, count]) => count > 0)
          .map(([mood, count]) => ({ mood, count }));
        currentMood = nextMood;
        paintReactions(currentCounts, currentMood);
        $$('.reaction-buttons button').forEach((item) => (item.disabled = true));
        try {
          const result = await api(`/api/pages/${state.page.id}/reactions`, {
            method: 'POST',
            body: JSON.stringify({ mood: button.dataset.mood }),
          });
          currentCounts = result.reactions;
          currentMood = result.myReaction || '';
          paintReactions(currentCounts, currentMood);
          setNotice(t('Reacción enviada.', 'Reaction submitted.'));
        } catch (error) {
          currentCounts = priorCounts;
          currentMood = priorMood;
          paintReactions(currentCounts, currentMood);
          if (isUserError(error)) setNotice(userErrorText(error), 'error');
          else showCouldNotStart(error, 'reaction');
        } finally {
          $$('.reaction-buttons button').forEach((item) => (item.disabled = false));
        }
      }),
  );
}
function paintReactions(counts = [], selected = '') {
  const map = Object.fromEntries(counts.map((x) => [x.mood, Number(x.count)]));
  $$('.reaction-buttons button').forEach((b) => {
    const count = map[b.dataset.mood] || 0;
    const moodLabel = {
      happy: t('Sí, fue útil', 'Yes, helpful'),
      neutral: t('Más o menos útil', 'Somewhat helpful'),
      sad: t('No fue útil', 'Not helpful'),
    }[b.dataset.mood];
    b.classList.toggle('selected', b.dataset.mood === selected);
    $('span', b).textContent = count;
    b.setAttribute('aria-label', `${moodLabel} (${count})`);
    b.setAttribute('aria-pressed', String(b.dataset.mood === selected));
  });
}
function renderExternalRedirect(target) {
  $('#article').innerHTML =
    `<div class="not-found-page external-redirect-notice"><i class="fa-solid fa-arrow-up-right-from-square" aria-hidden="true"></i><h1>${t('Enlace externo', 'External link')}</h1><p>${t('Esta página abre un sitio externo. Comprueba la dirección antes de continuar:', 'This page opens an external site. Check the address before continuing:')} <strong>${esc(target.host)}</strong></p><a class="secondary-button" href="${esc(target.href)}" rel="noopener noreferrer">${t('Continuar a', 'Continue to')} ${esc(target.hostname)}</a></div>`;
  $('#reactions').hidden = true;
  $('#toc').hidden = true;
}
function showFullPageError() {
  const error = $('#article .not-found-page:not(.external-redirect-notice)');
  if (!error) return;
  const message = `${$('.not-found-code', error)?.textContent || '400'}, ${$('h1', error)?.textContent?.toLowerCase() || 'error'}.`,
    home = $('a', error)?.getAttribute('href') || '/';
  document.getElementById('pageErrorScreen')?.remove();
  error.id = 'pageErrorScreen';
  error.setAttribute('role', 'main');
  error.setAttribute('tabindex', '-1');
  document.body.append(error);
  document.body.classList.add('page-error-mode');
  window.TxWikiErrors?.mount(error, { message, home, backLabel: t('Volver', 'Go back'), replayLabel: t('Repetir animación', 'Replay animation') });
  error.focus({ preventScroll: true });
}
async function loadPage(slug, prefetched = null, prefetchedReactions = null, prefetchedMine = '') {
  const sequence = ++pageRequestSequence,
    page = slug
      ? state.pages.find((item) => item.slug === slug)
      : state.pages.find((item) => item.slug === state.homePageSlug) || state.pages[0];
  if (!page) {
    state.page = null;
    updateBrowserTitle(t('Página no encontrada', 'Page not found'));
    const activeSpace = state.config.spaces.find((space) => space.slug === state.space);
    $('#article').innerHTML =
      `<div class="not-found-page"><span class="not-found-code">404</span><h1>${t('Página no encontrada', 'Page not found')}</h1><p>${t('No existe una página con esa ruta en este espacio.', 'There is no page at this route in this space.')}</p><a class="secondary-button" href="${state.space === 'main' ? '/' : '/' + encodeURIComponent(state.space)}"><i class="fa-solid fa-arrow-left"></i> ${t('Volver a', 'Back to')} ${esc(activeSpace?.name || t('la documentación', 'documentation'))}</a></div>`;
    $('#breadcrumbs').innerHTML =
      `<span>${esc(activeSpace?.name || state.config.site.name)}</span><i class="fa-solid fa-chevron-right"></i><span>404</span>`;
    $('#reactions').hidden = true;
    $('#toc').hidden = true;
    showFullPageError();
    return;
  }
  if (page.page_type === 'redirect' && page.redirect_url) {
    let target;
    try {
      target = new URL(page.redirect_url, location.origin);
    } catch {
      target = null;
    }
    if (target && ['http:', 'https:'].includes(target.protocol) && target.origin === location.origin) {
      location.assign(target.href);
      return;
    }
    state.page = { ...page, content: {} };
    renderPage([], '');
    if (!target || !['http:', 'https:'].includes(target.protocol)) {
      $('#article').innerHTML =
        `<div class="not-found-page"><h1>${t('Enlace no disponible', 'Link unavailable')}</h1><p>${t('El destino de esta página no es válido.', 'This page has an invalid destination.')}</p></div>`;
      $('#reactions').hidden = true;
      $('#toc').hidden = true;
      showFullPageError();
      return;
    }
    renderExternalRedirect(target);
    return;
  }
  let detail = prefetched,
    reactions = prefetchedReactions || [],
    mine = prefetchedMine;
  if (!detail) {
    const result = await api('/api/pages/' + encodeURIComponent(page.slug));
    detail = result.page;
    reactions = result.reactions || [];
    mine = result.myReaction || '';
  }
  if (sequence !== pageRequestSequence) return;
  if (!detail) {
    state.page = null;
    return loadPage('__missing_page__');
  }
  state.page = detail;
  renderPage(reactions, mine || '');
  for (const image of $$('img', $('#article'))) {
    image.loading = 'lazy';
    image.decoding = 'async';
  }
  for (const frame of $$('iframe', $('#article'))) frame.loading = 'lazy';
}
async function loadWiki() {
  showLoading();
  try {
    state.space = route().space;
    renderSpaces();
    const target = route().slug,
      endpoint = (route().page === 'admin' ? '/api/admin/pages' : '/api/pages') + (target ? '?slug=' + encodeURIComponent(target) : ''),
      result = await api(endpoint);
    state.pages = result.pages;
    state.categories = result.categories;
    state.homePageSlug = result.homePageSlug || null;
    renderNav();
    if (route().page !== 'admin') await loadPage(target, result.page, result.reactions, result.myReaction);
  } finally {
    hideLoading();
  }
}
const actionNames = {
    'pages.created': ['Se creó la página', 'Created page'],
    'page.markdown.imported': ['Importó un archivo Markdown', 'Imported a Markdown file'],
    'page.created': ['Se creó la página', 'Created page'],
    'pages.updated': ['Se actualizó la página', 'Updated page'],
    'pages.deleted': ['Se eliminó la página', 'Deleted page'],
    'categories.created': ['Se creó la categoría', 'Created category'],
    'categories.updated': ['Se actualizó la categoría', 'Updated category'],
    'categories.deleted': ['Se eliminó la categoría', 'Deleted category'],
    'spaces.created': ['Se creó el espacio', 'Created documentation space'],
    'spaces.updated': ['Se actualizó el espacio', 'Updated documentation space'],
    'spaces.deleted': ['Se eliminó el espacio', 'Deleted documentation space'],
    'space.logo.updated': ['Se actualizó el logotipo del espacio', 'Updated documentation space logo'],
    'site.settings.updated': ['Se actualizaron los ajustes generales', 'Updated general settings'],
    'registration.updated': ['Se actualizaron los ajustes de registro', 'Updated registration settings'],
    'languages.updated': ['Se actualizaron los idiomas', 'Updated languages'],
    'roles.updated': ['Se actualizaron los roles', 'Updated roles'],
    'user.created': ['Creó un usuario', 'Created a user'],
    'user.updated': ['Se actualizó el usuario', 'Updated user'],
    'user.role.updated': ['Se cambió el rol del usuario', 'Changed user role'],
    'user.password.reset': ['Se solicitó un restablecimiento de contraseña', 'Requested a password reset'],
    'user.deleted': ['Se eliminó el usuario', 'Deleted user'],
    'smtp.message.updated': ['Editó un mensaje de correo', 'Edited an email message'],
    'job.retried': ['Reintentó un trabajo', 'Retried a job'],
    'smtp.updated': ['Se actualizó la configuración SMTP', 'Updated SMTP settings'],
    'smtp.tested': ['Envió correo de prueba de SMTP', 'Sent an SMTP test email'],
    'captcha.enabled': ['Activó la verificación CAPTCHA mediante', 'Enabled CAPTCHA verification with'],
    'captcha.disabled': ['Desactivó la verificación CAPTCHA', 'Disabled CAPTCHA verification'],
    'captcha.updated': ['Se actualizó la configuración CAPTCHA', 'Updated CAPTCHA settings'],
    'proxy.updated': ['Se actualizó la configuración del proxy inverso', 'Updated reverse proxy settings'],
    'backup.imported': ['Se importó una copia de seguridad', 'Imported a backup'],
    'backup.created': ['Creó una copia de seguridad', 'Created a backup'],
    'backup.schedule.updated': ['Se actualizó la programación de copias', 'Updated backup schedule'],
    'backup.updated': ['Se actualizaron los ajustes de copias de seguridad', 'Updated backup settings'],
    'theme.backup.created': ['Creó una copia de seguridad antes de instalar un tema', 'Created a backup before installing a theme'],
    'theme.installed': ['Instaló un tema', 'Installed a theme'],
    'theme.activated': ['Activó un tema', 'Activated a theme'],
    'theme.settings.updated': ['Actualizó los ajustes de un tema', 'Updated theme settings'],
    'theme.deleted': ['Eliminó un tema', 'Deleted a theme'],
    'update.installed': ['Se instaló una actualización', 'Installed an update'],
    'home.updated': ['Se cambió la página de inicio', 'Changed the home page'],
    'navigation.updated': ['Se reordenó la navegación', 'Reordered navigation'],
    'header-links.updated': ['Se actualizaron los enlaces del encabezado', 'Updated header links'],
    'media.uploaded': ['Se subió un archivo', 'Uploaded a file'],
    'admin.change': ['Se realizó un cambio administrativo', 'Completed an administrative change'],
  };
  actionNames['connection.updated'] = ['Configuró una conexión OAuth', 'Configured an OAuth connection'];
  actionNames['connection.deleted'] = ['Eliminó una conexión OAuth', 'Deleted an OAuth connection'];
function logActionTitle(key) {
  const labels = key === 'account.register' ? ['Registró una cuenta', 'Registered an account'] : actionNames[key] || actionNames['admin.change'];
  return t(labels[0], labels[1]);
}
function dashboardNumber(value) {
  return (Number(value) || 0).toLocaleString(state.lang);
}
function dashboardDate(value, zone) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? '—' : new Intl.DateTimeFormat(state.lang, {
    dateStyle: 'medium', timeStyle: 'short', timeZone: zone || 'UTC',
  }).format(date);
}
function dashboardLink(label, href, icon) {
  return `<a class="secondary-button" href="${href}"><i class="fa-solid fa-${icon}" aria-hidden="true"></i> ${esc(label)} <span aria-hidden="true">→</span></a>`;
}
function dashboardChart(rows, axes, bars = false) {
  if (!rows?.length) return `<p>${t('No hay datos para este período.', 'No data for this period.')}</p>`;
  const scale = Math.max(1, ...rows.flatMap(row => axes.map(([key]) => Number(row[key]) || 0)));
  const x = i => 18 + (i + 0.5) * 580 / rows.length;
  const y = value => 148 - 130 * (Number(value) || 0) / scale;
  const graph = axes.map(([key, label, style]) => {
    const line = bars ? '' : `<polyline class="${style}" points="${rows.map((row, i) => x(i) + ',' + y(row[key])).join(' ')}"/>`;
    return line + rows.map((row, i) => {
      const title = `<title>${esc(row.day + ' · ' + label + ': ' + dashboardNumber(row[key]))}</title>`;
      return bars ? `<rect class="${style}" tabindex="0" x="${x(i) - 110 / rows.length}" y="${y(row[key])}" width="${220 / rows.length}" height="${Math.max(1, 148 - y(row[key]))}">${title}</rect>` :
        `<circle class="${style}" tabindex="0" cx="${x(i)}" cy="${y(row[key])}" r="3.5">${title}</circle>`;
    }).join('');
  }).join('');
  return `<svg class="tx-stat-chart" viewBox="0 0 616 160" role="img" aria-label="${esc(axes.map(([, label]) => label).join(', '))}">
      <path d="M18 148H598" class="tx-stat-axis"/>${graph}</svg>
    <div class="dashboard-chart-dates"><span>${esc(rows[0].day)}</span><span>${esc(rows.at(-1).day)}</span></div>
    <div class="tx-stat-legend">${axes.map(([, label, style]) => `<span class="${style}">${esc(label)}</span>`).join('')}</div>`;
}
function dashboardRankList(title, rows, label, field = 'total', suffix = '') {
  const max = Math.max(1, ...rows.map(row => Number(row[field]) || 0));
  const list = values => values.map(row => `<li><span>${esc(label(row))}</span><strong>${dashboardNumber(row[field])}${suffix}</strong><progress max="${max}" value="${Number(row[field]) || 0}"></progress></li>`).join('');
  return `<section class="admin-section"><h2>${title}</h2>${rows.length ?
    `<ol class="tx-stat-ranked">${list(rows.slice(0, 5))}</ol>${rows.length > 5 ? `<details><summary>${t('Ver más', 'View more')}</summary><ol start="6" class="tx-stat-ranked">${list(rows.slice(5))}</ol></details>` : ''}` :
    `<p>${t('Aún no hay datos.', 'No data yet.')}</p>`}</section>`;
}

async function dashboardTab(root, check = false) {
  root.setAttribute('aria-busy', 'true');
  let data;
  try { data = await api('/api/admin/dashboard' + (check ? '?check=1' : '')); }
  catch (failure) {
    if (check) throw failure;
    if (root.isConnected) {
      root.innerHTML = `<section class="admin-section"><p role="alert">${esc(userErrorText(failure))}</p>
        <button type="button" class="secondary-button" data-overview-retry>${t('Reintentar', 'Try again')}</button></section>`;
      $('[data-overview-retry]', root).onclick = event => {
        event.currentTarget.disabled = true;
        void dashboardTab(root);
      };
    }
    return;
  }
  finally { root.removeAttribute('aria-busy'); }
  if (!root.isConnected) return;
  const colors = ['blue', 'blue', 'blue', 'green', 'gray', 'red'];
  const counts = data.totals || {}, reactions = data.reactions || {};
  const metrics = [
    [t('Visitantes únicos', 'Unique visitors'), counts.visitors], [t('Usuarios registrados', 'Registered users'), counts.users],
    [t('Total de páginas', 'Total pages'), counts.pages], [t('Positivas', 'Positive'), reactions.happy],
    [t('Neutras', 'Neutral'), reactions.neutral], [t('Negativas', 'Negative'), reactions.sad],
  ];
  const max = Math.max(1, ...metrics.map(([, value]) => Number(value) || 0));
  const displayMetric = value => value === null ? '—' : dashboardNumber(value);
  const visibility = {
    public: t('Público', 'Public'), password: t('Protegido con contraseña', 'Password Protected'),
    account: t('Requiere registro', 'Registration Required'), private: t('Privado', 'Private'),
    unknown: t('Desconocida', 'Unknown'),
  };
  const statuses = {
    operational: t('Operativo', 'Operational'), degraded: t('Degradado', 'Degraded'), offline: t('Fuera de servicio', 'Offline'),
    notConfigured: t('Sin configurar', 'Not Configured'), unknown: t('Desconocido', 'Unknown'),
  };
  const services = [
    ['database', t('Base de datos', 'Database')], ['storage', t('Almacenamiento', 'Storage')], ['smtp', 'SMTP', '/admin/smtp', can('smtp.configure')],
    ['reverseProxy', t('Proxy inverso', 'Reverse Proxy'), '/admin/proxy', can('reverse_proxy.configure')],
    ['jobs', t('Tareas en segundo plano', 'Background Jobs'), '/admin/jobs', can('logs.view')],
    ['backups', t('Copias de seguridad', 'Backups'), '/admin/backups', canAny(['backups.schedule', 'backups.export', 'backups.import'])],
  ];
  const quick = [
    [t('Actualizaciones', 'Updates'), '/admin/updates', 'cloud-arrow-up', can('updates.install')],
    [t('Estructura del sitio', 'Site Structure'), '/admin/spaces', 'layer-group', canAny(['spaces.create', 'spaces.edit', 'spaces.delete'])],
    [t('Miembros', 'Members'), '/admin/users', 'users', canAny(['users.registration', 'users.create', 'users.edit', 'users.role'])],
    [t('Estadísticas', 'Statistics'), '/admin/statistics', 'chart-line', can('admin.view')],
  ];
  const updatesTitle = t('Actualizaciones del software', 'Software Updates');
  const support = safeOverviewUrl(state.config.site.supportUrl);
  root.innerHTML = `<div class="tx-overview-heading"><h2>${esc(state.config.site.name)}</h2>${dashboardLink(t('Ver sitio', 'View Site'), '/', 'arrow-up-right-from-square')}</div>
    <div class="tx-overview-grid tx-overview-summary">
      <section class="admin-section"><h2>${t('Estadísticas generales', 'General Statistics')}</h2>
        <p>${t('Visitantes de los últimos 30 días. Las otras cifras son acumuladas.', 'Visitors over the last 30 days. Other metrics are cumulative.')}</p>
        <div class="tx-overview-bars">${metrics.map(([label, value], index) =>
          `<div><span>${esc(label)}</span><strong>${displayMetric(value)}</strong><div class="tx-overview-bar-track"><div tabindex="0" class="${colors[index]}" style="height:${value === null ? 0 : Math.max(1, (Number(value) || 0) / max * 100)}%" title="${esc(label + ': ' + displayMetric(value))}"></div></div></div>`).join('')}</div>
      </section>
      <section class="admin-section"><h2>${t('Información del sitio', 'Site Information')}</h2>
      <dl class="tx-overview-info">
      <dt>${t('Visibilidad', 'Visibility')}</dt><dd>${visibility[data.visibility] || visibility.public}</dd>
      <dt>${t('URL del sitio', 'Site URL')}</dt><dd>${esc(safeOverviewUrl(data.url) || location.origin)}</dd>
      <dt>${t('Fecha de creación', 'Creation Date')}</dt><dd>${esc(dashboardDate(data.createdAt, data.timeZone))}</dd>
      <dt>${t('Versión actual', 'Current Version')}</dt><dd>${esc(data.version || '—')}</dd></dl></section></div>
    <section class="admin-section"><h2>${t('Enlaces rápidos', 'Quick Links')}</h2>
      <div class="tx-overview-grid">${quick.filter(([, , , allowed]) => allowed).map(([label, href, icon]) => dashboardLink(label, href, icon)).join('')}</div></section>
    <div class="tx-overview-grid">
      <section class="admin-section"><h2>${t('Estado del sistema', 'System Health')}</h2>
      <ul class="tx-overview-health">${services.map(([key, label, href, allowed]) => {
        const status = data.health?.[key] || 'unknown';
        return `<li>${allowed ? `<a href="${href}">${label}</a>` : `<span>${label}</span>`}<span class="tx-health-status" data-status="${esc(status)}">${statuses[status] || statuses.unknown}</span></li>`;
      }).join('')}</ul><p>${t('Última comprobación', 'Last checked')} · ${esc(dashboardDate(data.checkedAt, data.timeZone))}</p>
      <button type="button" class="secondary-button" data-overview-check>${t('Actualizar estados', 'Refresh status')}</button></section>
      <section class="admin-section"><h2>${t('Actividad reciente', 'Recent Activity')}</h2>
      ${data.recent?.length ? `<ul class="tx-overview-health">${data.recent.map(row => `<li><span><strong>${esc(logActionTitle(row.actionKey))}</strong><br>${esc(row.username || '—')}</span><time>${esc(dashboardDate(row.occurredAt, data.timeZone))}</time></li>`).join('')}</ul>`
        : `<p>${t('No hay actividad disponible.', 'No activity available.')}</p>`}
      ${can('logs.view') ? dashboardLink(t('Ver toda la actividad', 'View all activity'), '/admin/logs', 'clipboard-list') : ''}</section></div>
    <section class="admin-section" data-overview-attention hidden><h2>${t('Requiere atención', 'Attention Required')}</h2><ul class="tx-overview-health"></ul></section>
    <div class="tx-overview-grid">
      <section class="admin-section dashboard-support-panel"><h2><i class="fa-solid fa-headset" aria-hidden="true"></i> ${t('Soporte', 'Support')}</h2>
      <p>${t('Visita el canal de soporte configurado para esta wiki.', 'Visit the support channel configured for this wiki.')}</p>
      ${support ? `<a class="secondary-button" href="${esc(support)}" target="_blank" rel="noopener noreferrer">${t('Obtener soporte', 'Get Support')}</a>` :
        `<button class="secondary-button" disabled>${t('Obtener soporte', 'Get Support')}</button>`}</section>
      <section class="admin-section"><h2>${updatesTitle}</h2><div id="dashboardUpdateStatus" role="status"></div></section></div>`;
  const attention = $('[data-overview-attention]', root);
  const warn = (title, description, href, severity) => {
    attention.hidden = false;
    $('ul', attention).insertAdjacentHTML('beforeend', `<li><span><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> <strong>${esc(title)}</strong><br>${esc(description)}</span>
      ${href ? `<a class="secondary-button" href="${href}">${severity}</a>` : `<span>${severity}</span>`}</li>`);
  };
  const warning = t('Advertencia', 'Warning'), error = t('Error', 'Error'), alerts = data.attention || {};
  if (alerts.errors) warn(t('Tareas fallidas', 'Failed jobs'), t('Hay tareas con errores en las últimas 24 horas.', 'Some jobs failed in the last 24 hours.'), can('logs.view') ? '/admin/jobs' : '', error);
  if (alerts.backupErrors) warn(t('Copias fallidas', 'Failed backups'), t('La copia de seguridad requiere revisión.', 'Backup jobs require attention.'), can('backups.schedule') ? '/admin/backups' : '', error);
  if (alerts.backupsDisabled || alerts.backupMissing) warn(t('Copias automáticas', 'Automatic backups'), t('No se ha confirmado ninguna copia programada.', 'No scheduled backup has been confirmed.'), can('backups.schedule') ? '/admin/backups' : '', warning);
  if (alerts.storage) warn(t('Almacenamiento', 'Storage'), t('El directorio de archivos no admite escritura.', 'The uploads directory is not writable.'), '', error);
  if (alerts.smtp) warn('SMTP', t('No se pudo conectar con el servidor de correo.', 'Could not connect to the mail server.'), can('smtp.configure') ? '/admin/smtp' : '', error);
  if (alerts.insecure) warn('HTTPS', t('Esta conexión no está protegida por HTTPS.', 'This connection is not protected by HTTPS.'), can('reverse_proxy.configure') ? '/admin/proxy' : '', warning);
  const refresh = $('[data-overview-check]', root);
  refresh.onclick = async () => {
    refresh.disabled = true;
    refresh.textContent = t('Comprobando…', 'Checking…');
    try { await dashboardTab(root, true); }
    catch (failure) {
      notify({ icon: 'error', title: userErrorText(failure) });
      refresh.disabled = false;
      refresh.textContent = t('Actualizar estados', 'Refresh status');
    }
  };
  const updateStatus = $('#dashboardUpdateStatus', root);
  const updateButton = (label, enabled) => enabled ? dashboardLink(label, '/admin/updates', 'cloud-arrow-up') : `<button type="button" class="secondary-button" disabled>${label}</button>`;
  updateStatus.textContent = data.updatePermission ? t('Comprobando…', 'Checking…') : t('Estado de actualización no disponible para este rol.', 'Update status is unavailable for this role.');
  if (data.updatePermission) {
    try {
      const update = await api('/api/admin/updates/latest');
      updateStatus.innerHTML = update.available
        ? `<p><strong>${t('Actualización disponible', 'Update available')} · ${esc(update.latestVersion)}</strong></p>${updateButton(t('Ver actualización', 'View Update'), true)}`
        : `<p><strong>${t('Al día', 'Up to date')}</strong></p><p>${t('Usas la última versión de TxWiki.', 'You are running the latest version of TxWiki.')}</p>${updateButton(t('Sin actualizaciones disponibles', 'No updates available'), false)}`;
      if (update.available) warn(t('Actualización disponible', 'Update available'), String(update.latestVersion || ''), '/admin/updates', warning);
    } catch {
      updateStatus.innerHTML = `<p>${t('No se pudieron comprobar las actualizaciones.', 'Unable to check for updates')}</p>${updateButton(t('Ver actualización', 'View Update'), false)}`;
    }
  }
}
function safeOverviewUrl(raw) {
  try {
    const url = new URL(raw);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}
async function statisticsTab(root) {
  const labels = [
    [7, t('Últimos 7 días', 'Last 7 days')], [30, t('Últimos 30 días', 'Last 30 days')],
    [90, t('Últimos 3 meses', 'Last 3 months')], [180, t('Últimos 6 meses', 'Last 6 months')], [365, t('Último año', 'Last year')],
  ];
  root.innerHTML = `<label class="tx-report-period"><span class="admin-label">${t('Período', 'Period')}</span>
    <select class="settings-input">${labels.map(([value, label]) => `<option value="${value}" ${value === 30 ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
    <div data-statistics-report></div>`;
  const period = $('select', root), report = $('[data-statistics-report]', root);
  let current = 0;
  const dateMetric = (label, value) => `<dl class="tx-stat-metric"><dt>${label}</dt><dd>${value}</dd></dl>`;
  const card = (title, content) => `<section class="admin-section"><h2>${title}</h2>${content}</section>`;
  const pageTitle = item => item.titles?.[state.lang] || item.titles?.[state.lang.split('-')[0]] ||
    item.titles?.en || Object.values(item.titles || {}).find(Boolean) || item.title;
  const load = async () => {
    const turn = ++current;
    report.innerHTML = `<p role="status">${t('Cargando estadísticas…', 'Loading statistics…')}</p>`;
    let data;
    try { data = await api('/api/admin/statistics?days=' + encodeURIComponent(period.value)); }
    catch (error) { if (turn === current && root.isConnected) showError(report, error); return; }
    if (turn !== current || !root.isConnected) return;
    const { totals, history, moods } = data;
    const reactionTypes = [[t('Positivas', 'Positive'), 'happy', 'green'], [t('Neutras', 'Neutral'), 'neutral', 'gray'], [t('Negativas', 'Negative'), 'sad', 'red']];
    const reactionTotal = reactionTypes.reduce((sum, [, key]) => sum + (Number(moods[key]) || 0), 0);
    const percentage = key => reactionTotal ? 100 * (Number(moods[key]) || 0) / reactionTotal : 0;
    const positiveEnd = percentage('happy'), neutralEnd = positiveEnd + percentage('neutral');
    const donut = reactionTotal ? `conic-gradient(var(--stat-green) 0 ${positiveEnd}%, var(--stat-gray) ${positiveEnd}% ${neutralEnd}%, var(--stat-red) ${neutralEnd}% 100%)` : 'var(--line)';
    const workspaceColumns = [['name', t('Espacio', 'Workspace')], ['pages', t('Total de páginas', 'Total Pages')],
      ['published', t('Publicadas', 'Published Pages')], ['views', t('Vistas', 'Views')]];
    report.innerHTML = `
      <div class="tx-stat-summary">${[
        [t('Visitantes únicos', 'Unique Visitors'), totals.visitors], [t('Usuarios registrados', 'Registered Users'), totals.users],
        [t('Páginas publicadas', 'Published Pages'), totals.published], [t('Total de reacciones', 'Total Reactions'), totals.reactions],
      ].map(([label, value]) => dateMetric(label, dashboardNumber(value))).join('')}</div>
      <div class="tx-overview-grid">
        ${card(t('Visitantes', 'Visitors'), `<div class="tx-overview-grid">${dateMetric(t('Vistas', 'Page Views'), dashboardNumber(totals.views))}
        ${dateMetric(t('Crecimiento de visitantes', 'Visitor Growth'), totals.growth == null ? '—' : (totals.growth > 0 ? '+' : '') + totals.growth + '%')}</div>` +
        dashboardChart(history, [['visitors', t('Visitantes únicos', 'Unique visitors'), 'blue'], ['views', t('Vistas', 'Page views'), 'green']]))}
        ${card(t('Usuarios', 'Users'), `<div class="tx-overview-grid">${dateMetric(t('Nuevos registros', 'New Registrations'), dashboardNumber(totals.newUsers))}
        ${dateMetric(t('Usuarios activos', 'Active Users'), dashboardNumber(totals.activeUsers))}</div>` +
        dashboardChart(history, [['users', t('Crecimiento de usuarios', 'User Growth'), 'blue']]))}
      </div>
      <section class="tx-stat-section" aria-labelledby="statContentHeading">
      <h2 id="statContentHeading" class="tx-stat-section-title">${t('Contenido', 'Content')}</h2>
      <div class="tx-overview-grid">
        ${card(t('Crecimiento del contenido', 'Content Growth'), dateMetric(t('Total de páginas', 'Total pages'), dashboardNumber(totals.pages)) +
          dashboardChart(history, [['publications', t('Publicaciones', 'Publications'), 'blue']], true))}
        ${dashboardRankList(t('Páginas más vistas', 'Most Viewed Pages'), data.pages, pageTitle)}
      </div>
      ${card(t('Rendimiento por espacio', 'Workspace Performance'), `<div class="audit-log-table-wrap"><table class="audit-log-table"><thead><tr>
        ${workspaceColumns.map(([key, label]) => `<th scope="col"><button type="button" class="secondary-button" data-sort="${key}">${label} ↕</button></th>`).join('')}
      </tr></thead><tbody data-workspaces></tbody></table></div>`)}
      </section>
      <section class="tx-stat-section" aria-labelledby="statReactionsHeading">
      <h2 id="statReactionsHeading" class="tx-stat-section-title">${t('Reacciones', 'Reactions')}</h2>
      <div class="tx-overview-grid">
        ${card(t('Resumen de reacciones', 'Reactions Overview'), `<div class="tx-stat-donut" style="background:${donut}" aria-label="${t('Total', 'Total')} ${dashboardNumber(reactionTotal)}">
          <strong>${dashboardNumber(reactionTotal)}</strong></div>
          <ul class="tx-overview-health">${reactionTypes.map(([label, key, style]) => `<li><span class="tx-stat-key ${style}">${label}</span>
          <span>${dashboardNumber(moods[key])} · ${Math.round(percentage(key))}%</span></li>`).join('')}</ul>`)}
        <div class="tx-stat-stack">${dashboardRankList(t('Páginas mejor valoradas', 'Top Rated Pages'), data.best, pageTitle, 'rate', '%')}
          ${dashboardRankList(t('Páginas peor valoradas', 'Lowest Rated Pages'), data.worst, pageTitle, 'rate', '%')}</div>
      </div>
      </section>
      <section class="tx-stat-section" aria-labelledby="statSearchHeading">
      <h2 id="statSearchHeading" class="tx-stat-section-title">${t('Analítica de búsquedas', 'Search Analytics')}</h2>
      ${card(t('Búsquedas totales', 'Total Searches'), `<strong class="tx-stat-total">${dashboardNumber(totals.searches)}</strong>`)}
      <div class="tx-overview-grid">
        ${dashboardRankList(t('Búsquedas populares', 'Popular Searches'), data.searches, row => row.term)}
        ${dashboardRankList(t('Búsquedas sin resultados', 'Searches Without Results'), data.emptySearches || [], row => row.term, 'empty')}
      </div>
      </section>`;
    let sorted = 'name', ascending = true;
    const showWorkspaces = () => {
      $$('[data-sort]', report).forEach(button => button.closest('th').removeAttribute('aria-sort'));
      $('[data-sort="' + sorted + '"]', report).closest('th').setAttribute('aria-sort', ascending ? 'ascending' : 'descending');
      const rows = [...data.workspaces].sort((a, b) => (ascending ? 1 : -1) * (sorted === 'name' ?
        a.name.localeCompare(b.name, state.lang) : Number(a[sorted]) - Number(b[sorted])));
      $('[data-workspaces]', report).innerHTML = rows.map(row => `<tr><th scope="row">${esc(row.name)}</th><td>${dashboardNumber(row.pages)}</td>
        <td>${dashboardNumber(row.published)}</td><td>${dashboardNumber(row.views)}</td></tr>`).join('');
    };
    $$('[data-sort]', report).forEach(button => { button.onclick = () => {
      ascending = sorted === button.dataset.sort ? !ascending : button.dataset.sort === 'name';
      sorted = button.dataset.sort; showWorkspaces();
    }; });
    showWorkspaces();
  };
  period.onchange = load;
  await load();
}
function renderHeaderLinks() {
  const nav = $('#headerLinks');
  nav.setAttribute('aria-label', t('Enlaces del encabezado', 'Header links'));
  nav.replaceChildren();
  for (const link of state.config?.headerLinks || []) {
    const title =
      link.titles?.[state.lang] ||
      link.titles?.[state.lang.split('-')[0]] ||
      Object.values(link.titles || {}).find(Boolean) ||
      link.url;
    const anchor = document.createElement('a');
    anchor.href = link.url;
    anchor.textContent = title;
    if (link.icon && link.icon !== 'none') anchor.insertAdjacentHTML('afterbegin', pageIconMarkup(link.icon));
    if (link.external) {
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
    }
    nav.append(anchor);
  }
  nav.hidden = !nav.childElementCount;
}
function setView(view) {
  if(view!=='adminPanel'){
    const adminEditor=$('#adminPanel #pageEditor');
    if(adminEditor){window.tinymce?.get('editContent')?.remove();adminEditor.closest('.admin-page-editor-layout')?.remove();}
  }
  if(view!=='articleWrap')window.TxWikiBlocks?.dispose($('#article'));
  document.body.classList.remove('profile-mode', 'public-profile-mode', 'wiki-editing');
  window.TxWikiErrors?.unmount(document.getElementById('pageErrorScreen'));
  document.getElementById('pageErrorScreen')?.remove();
  document.body.classList.remove('page-error-mode');
  for (const id of ['articleWrap', 'adminPanel'])
    $('#' + id).hidden = id !== view;
  document.body.classList.toggle('wiki-mode', view === 'articleWrap');
  if (view !== 'articleWrap') $('#sidebar').inert = false;
  if (view === 'articleWrap') {
    const nav = $('.topbar');
    for (const id of ['openSidebar', 'themeToggle']) {
      const control = $('#' + id);
      if (control && !nav.contains(control)) nav.append(control);
    }
    const language = $('#languageButton')?.closest('.language-control');
    if (language && !nav.contains(language)) $('.top-actions', nav).prepend(language);
    $('#adminSidebarProfile')?.remove();
    renderPublicSidebar();
  }
  document.body.classList.toggle('admin-mode', view === 'adminPanel');
  $('#skipToContent').hidden = view !== 'articleWrap';
  const themedPublicView = view === 'articleWrap';
  document.body.classList.toggle('theme-mode', themedPublicView);
  syncWikiTheme(themedPublicView);
  document.body.classList.remove('editor-mode');
  $('#adminNavigation').hidden = view !== 'adminPanel';
  const adminContext = $('#adminTopbarContext'), breadcrumbs = $('#breadcrumbs');
  adminContext.hidden = view !== 'adminPanel';
  if (view === 'adminPanel') adminContext.append(breadcrumbs);
  else $('.topbar').insertBefore(breadcrumbs, $('#headerLinks'));
  const wikiLink = $('#adminViewWiki');
  if (wikiLink) {
    const wikiUrl = state.space === 'main' ? '/' : `/${encodeURIComponent(state.space)}`;
    wikiLink.href = wikiUrl;
    $('span', wikiLink).textContent = t('Ver wiki', 'View Wiki');
  }
  syncBrowserThemeColor();
  $('#toc').hidden = view !== 'articleWrap';
  $('#notice').hidden = true;
  syncPublicColumns();
}
function syncPublicColumns() {
  const shell = $('#app'), toc = $('#toc'), reading = $('#readingLayout');
  if (!shell || !toc || !reading) return;
  const independent = document.body.classList.contains('wiki-mode') && matchMedia('(min-width: 941px)').matches;
  shell.classList.toggle('public-columns', independent);
  for (const pane of [reading, $('#sidebar'), $('.toc-inner', toc)]) if (pane) pane.tabIndex = 0;
  if (independent && toc.parentElement !== shell) shell.append(toc);
  else if (!independent && toc.parentElement !== reading) reading.insertBefore(toc, $('.site-footer', reading));
}

function bindTransientScrollbars(root = document) {
  const timers = new WeakMap();
  const reveal = event => {
    const target = event.target === root ? root.scrollingElement : event.target;
    if (!target?.classList) return;
    target.classList.add('scroll-active');
    clearTimeout(timers.get(target));
    timers.set(target, setTimeout(() => {
      target.classList.remove('scroll-active');
      timers.delete(target);
    }, 1000));
  };
  root.addEventListener('scroll', reveal, { capture: true, passive: true });
}
bindTransientScrollbars();
function syncBrowserThemeColor() {
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = document.body.classList.contains('light') ? '#ffffff' : '#090909';
}
function syncWikiTheme(enabled) {
  const linkId = 'activeWikiTheme';
  let link = document.getElementById(linkId);
  for (let index = document.body.style.length - 1; index >= 0; index--) {
    const key = document.body.style.item(index);
    if (key.startsWith('--theme-setting-')) document.body.style.removeProperty(key);
  }
  if (!enabled) {
    link?.remove();
    return;
  }
  const theme = state.config?.theme;
  if (!theme || !/^\/theme-assets\/[a-z0-9][a-z0-9_-]{0,47}\/theme\.css$/.test(theme.stylesheet || '')) {
    link?.remove();
    return;
  }
  if (!link) {
    link = document.createElement('link');
    link.id = linkId;
    link.rel = 'stylesheet';
    document.head.append(link);
  }
  link.href = `${theme.stylesheet}?v=${encodeURIComponent(String(theme.version || '1'))}`;
  applyWikiThemeVariables(document.body, theme);
}
function applyWikiThemeVariables(target, theme) {
  const cssText = (value) => `"${String(value).replace(/[\\"\0-\x1f\x7f]/g, (character) =>
    character === '\\' ? '\\\\' : character === '"' ? '\\"' : `\\${character.charCodeAt(0).toString(16)} `)}"`;
  for (const [key, value] of Object.entries(theme.values || {})) {
    if (!/^[a-z][a-z0-9-]{0,47}$/.test(key)) continue;
    const type = theme.settingTypes?.[key];
    let safeValue = null;
    if (typeof value === 'boolean') safeValue = value ? '1' : '0';
    else if (typeof value === 'number' && Number.isFinite(value)) safeValue = String(value);
    else if (typeof value === 'string' && value.length <= 4000 && !value.includes('\0'))
      safeValue = ['text', 'large-text'].includes(type) ? cssText(value) : /^[\p{L}\p{N}_\s#.,%+-]*$/u.test(value) ? value : null;
    else if (Array.isArray(value) && value.length <= 100 && value.every((part) => typeof part === 'string' && part.length <= 120 && /^[\p{L}\p{N}_\s#.,%+-]+$/u.test(part)))
      safeValue = value.join(', ');
    if (safeValue !== null) target.style.setProperty(`--theme-setting-${key}`, safeValue);
  }
}


async function loadUsers() {
  const result = await api('/api/admin/users');
  return result.users;
}
let adminUpdatesLoadPromise = null;
function loadAdminUpdatesModule() {
  if (typeof window.TeralthAdminUpdates?.render === 'function')
    return Promise.resolve(window.TeralthAdminUpdates);
  if (!adminUpdatesLoadPromise) {
    adminUpdatesLoadPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = localAssetUrl('/admin-updates.js');
      script.async = true;
      script.onload = () => {
        if (typeof window.TeralthAdminUpdates?.render === 'function') resolve(window.TeralthAdminUpdates);
        else reject(new Error('The update administration module did not initialize.'));
      };
      script.onerror = () => reject(new Error('The update administration module could not be loaded.'));
      document.head.append(script);
    }).catch((error) => {
      adminUpdatesLoadPromise = null;
      throw error;
    });
  }
  return adminUpdatesLoadPromise;
}
let profileModulePromise;
function loadProfileModule() {
  if (!profileModulePromise) profileModulePromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = localAssetUrl('/account-auth.js');
    script.onload = () => window.TxWikiProfile ? resolve(window.TxWikiProfile) : reject(new Error('Profile module did not initialize.'));
    script.onerror = () => { profileModulePromise = null; reject(new Error('Profile module could not be loaded.')); };
    document.head.append(script);
  });
  return profileModulePromise;
}
function profileDependencies() {
  const dialogs = {
    fire: settings => settledDialog(settings),
    getPopup: () => window.TxDialog.getPopup(),
    showValidationMessage: message => window.TxDialog.showValidationMessage(message),
  };
  return { api, t, esc, TxDialog: dialogs, notify, state, setView, setAuthLink, createCaptchaController, closeMobileNav };
}
function adminBrandMarkup() {
  const site = state.config.site, name = site.name || 'TxWiki';
  const logoUrl = site.appearance?.[document.body.classList.contains('light') ? 'logoLight' : 'logoDark'] ?? site.logo;
  const logo = logoUrl ? `<img src="${esc(logoUrl)}" alt="" class="admin-brand-logo">`
    : `<span class="admin-brand-initials" aria-hidden="true">${esc(name.slice(0, 1).toUpperCase())}</span>`;
  return logo + `<strong>${esc(name)}</strong>`;
}
function renderAdminSidebar(navigation, panel) {
  const user = state.user;
  const brand = $('.brand-row');
  brand.classList.add('admin-brand-row');
  brand.innerHTML = `<a href="/admin" class="admin-brand">${adminBrandMarkup()}</a>
    <a href="/" class="icon-button" aria-label="${t('Ver wiki', 'View Wiki')}" title="${t('Ver wiki', 'View Wiki')}"><i class="fa-solid fa-arrow-up-right-from-square" aria-hidden="true"></i></a>
    <button class="icon-button mobile-close" id="closeSidebar" aria-label="${t('Cerrar menú', 'Close menu')}"><i class="fa-solid fa-xmark"></i></button>`;
  $('#closeSidebar').onclick = closeMobileNav;
  let profile = $('#adminSidebarProfile');
  if (!profile) {
    profile = document.createElement('div');
    profile.id = 'adminSidebarProfile';
    navigation.insertAdjacentElement('afterend', profile);
  }
  const language = $('#languageButton')?.closest('.language-control');
  const role = user.roleName || (user.role === 'administrator' ? t('Administrador', 'Administrator') : user.role);
  const identity = /^[0-9]+$/.test(user.username) ? '@' + user.username : user.username;
  profile.innerHTML = `<details><summary><span class="admin-profile-avatar">${userAvatarMarkup(user.avatar, user.username)}</span>
      <span class="admin-profile-identity"><strong title="${esc(user.username)}">${esc(user.username)}</strong><small title="${esc(role || '')}">${esc(role || '')}</small></span>
      <i class="fa-solid fa-chevron-up admin-profile-chevron" aria-hidden="true"></i></summary>
    <div class="admin-profile-actions">
      <a href="/settings"><i class="fa-solid fa-sliders" aria-hidden="true"></i>${t('Ajustes', 'Settings')}</a>
      <a href="/admin"><i class="fa-solid fa-shield-halved" aria-hidden="true"></i>${t('Administración', 'Administration')}</a>
      <a href="/profile/${encodeURIComponent(identity)}"><i class="fa-regular fa-user" aria-hidden="true"></i>${t('Ver perfil', 'View Profile')}</a>
      <button type="button" data-sidebar-logout><i class="fa-solid fa-arrow-right-from-bracket" aria-hidden="true"></i>${t('Cerrar sesión', 'Logout')}</button>
    </div></details>`;
  const accountMenu = $('details', profile);
  accountMenu.onkeydown = event => {
    if (event.key !== 'Escape' || !accountMenu.open) return;
    event.stopPropagation();
    if ($('#languageMenu').classList.contains('open')) {
      closeLanguageMenu();
      $('#languageButton').focus();
      return;
    }
    accountMenu.open = false;
    $('summary', accountMenu).focus();
  };
  const logoutButton = $('[data-sidebar-logout]', profile);
  logoutButton.onclick = logout;
  if (language) logoutButton.before(language);
  const mobile = $('#openSidebar');
  const heading = $('.admin-heading', panel);
  if (mobile) {
    mobile.classList.add('admin-mobile-trigger');
    heading.prepend(mobile);
  }
  const theme = $('#themeToggle');
  if (theme) heading.append(theme);
}
async function adminView(tab = 'dashboard', { replaceUrl = false, editor = null } = {}) {
  window.tinymce?.get('navigationContent')?.remove();
  showLoading();
  const tabDefs = [
      ['connections', t('Integraciones', 'Integrations'), ['connections.manage']],
      ['dashboard', t('Resumen', 'Overview'), ['admin.view']],
      ['pages', t('Páginas', 'Pages'), ['pages.create_edit', 'pages.delete']],
      ['categories', t('Categorías', 'Categories'), ['categories.create_edit', 'categories.delete']],
    ['header-links', t('Navegación', 'Navigation'), ['header_links.create_edit', 'header_links.delete']],
      [
        'settings',
        t('General', 'General'),
        ['settings.identity'],
      ],
      ['support-card', t('Bloque de soporte', 'Support Card'), ['settings.support']],
      ['wip', t('Página de mantenimiento', 'Maintenance page'), ['settings.identity']],
      ['spaces', t('Espacios del sitio', 'Site Spaces'), ['spaces.create', 'spaces.edit', 'spaces.delete']],
      ['languages', t('Idiomas', 'Languages'), ['languages.create', 'languages.edit', 'languages.delete']],
      [
        'users',
        t('Usuarios', 'Users'),
        ['users.registration', 'users.create', 'users.edit', 'users.delete', 'users.role', 'users.reset_password'],
      ],
      ['roles', t('Roles', 'Roles'), ['roles.manage']],
      ['proxy', t('Proxy inverso', 'Reverse Proxy'), ['reverse_proxy.configure']],
      ['smtp', t('Correo (SMTP)', 'Mail (SMTP)'), ['smtp.configure']],
      [
        'backups',
        t('Copias de seguridad', 'Backups'),
        ['backups.import', 'backups.export', 'backups.schedule'],
      ],
      ['captcha', t('Captcha', 'Captcha'), ['captcha.configure']],
      ['logs', t('Registros', 'Logs'), ['logs.view']],
      ['jobs', t('Trabajos', 'Jobs'), ['logs.view']],
      ['themes', t('Temas', 'Themes'), ['themes.manage']],
      ['updates', t('Actualizaciones', 'Updates'), ['updates.install']],
      ['personalization', t('Personalización', 'Personalization'), ['settings.identity']],
      ['layout', t('Diseño', 'Layout'), ['settings.sidebar_label', 'header_links.create_edit', 'header_links.delete', 'settings.support']],
      ['seo', 'SEO', ['settings.seo']],
      ['sitemap', 'Sitemap', ['settings.seo']],
      ['robots', 'Robots', ['settings.seo']],
      ['analytics', 'Google Analytics', ['settings.seo']],
      ['statistics', t('Estadísticas', 'Page Statistics'), ['admin.view']],
    ],
    visible = tabDefs.filter(([, label, permissions]) => canAny(permissions));
  if (!visible.some(([key]) => key === tab)) {
    tab = visible[0]?.[0] || 'pages';
    editor = null;
  }
  let targetUrl = adminUrl(tab, state.space, editor);
  const editorTab=new URLSearchParams(location.search).get('tab');if(tab==='pages'&&editor&&['view','settings'].includes(editorTab))targetUrl+='&tab='+editorTab;
  if (location.pathname + location.search !== targetUrl) {
    if (replaceUrl) history.replaceState({}, '', targetUrl);
    else history.pushState({}, '', targetUrl);
  }
  setView('adminPanel');
  updateBrowserTitle(t('Admin', 'Admin'));
  state.adminTab = tab;
  const activeSpace = state.config.spaces.find((space) => space.slug === state.space),
    tabLabels = Object.fromEntries(tabDefs.map(([key, label]) => [key, label]));
  $('#breadcrumbs').innerHTML =
    `<span>${t('Administración', 'Administration')}</span><i class="fa-solid fa-chevron-right"></i>${['pages', 'categories'].includes(tab) ? `<span>${esc(activeSpace?.name || state.config.site.name)}</span><i class="fa-solid fa-chevron-right"></i>` : ''}<span>${tabLabels[tab] || tabLabels.pages}</span>`;
  const panel = $('#adminPanel');
  const previousHeader = $('.topbar');
  for (const id of ['openSidebar', 'themeToggle']) {
    const control = $('#' + id);
    if (control && panel.contains(control)) previousHeader.append(control);
  }
  panel.innerHTML = `<div class="admin-heading"><div><span class="admin-eyebrow">${t('Administración', 'Administration')}</span><h1>${esc(tabLabels[tab] || tabLabels.pages)}</h1></div></div><div class="admin-message auth-error" hidden></div><div id="adminContent"></div>`;
  const icons = {
    dashboard: 'gauge', pages: 'file-lines', categories: 'folder-tree', 'header-links': 'link', settings: 'sliders', 'support-card': 'headset', wip: 'screwdriver-wrench', spaces: 'layer-group', languages: 'language',
    users: 'users', roles: 'user-shield', proxy: 'network-wired', smtp: 'envelope', connections: 'plug',
    backups: 'database', captcha: 'shield-halved', logs: 'clipboard-list', jobs: 'gears', themes: 'palette', updates: 'cloud-arrow-up',
    personalization: 'paintbrush', layout: 'table-columns', seo: 'magnifying-glass', sitemap: 'sitemap', robots: 'robot',
    analytics: 'chart-simple', statistics: 'chart-line',
  };
  const navigation = $('#adminNavigation');
  navigation.setAttribute('aria-label', t('Administración', 'Administration'));
  const groupsInitialized = Boolean(navigation.childElementCount);
  const openGroups = new Set($$('details[open]', navigation).map(group => group.dataset.group));
  const groupIcons = { appearance: 'palette', settings: 'sliders', system: 'server', analytics: 'chart-pie' };
  const groups = [
    ['', '', ['dashboard', 'spaces']],
    ['appearance', t('Apariencia', 'Appearance'), ['themes', 'personalization', 'layout', 'wip']],
    ['settings', t('Ajustes', 'Settings'), ['settings', 'users', 'roles', 'languages', 'captcha', 'smtp', 'connections']],
    ['system', t('Sistema', 'System'), ['logs', 'jobs', 'proxy', 'backups', 'updates']],
    ['analytics', 'Analytics', ['analytics', 'seo', 'sitemap', 'robots', 'statistics']],
    ['', t('Contenido', 'Content'), ['pages', 'categories']],
  ];
  navigation.innerHTML = groups.map(([group, title, keys]) => {
    const items = keys.flatMap(key => visible.filter(item => item[0] === key));
    if (!items.length) return '';
    const links = items.map(([key, label]) =>
      `<button type="button" data-tab="${key}" class="admin-nav-item${tab === key ? ' active' : ''}"${tab === key ? ' aria-current="page"' : ''}><i class="fa-solid fa-${icons[key]}" aria-hidden="true"></i><span>${esc(label)}</span></button>`).join('');
    if (!group) return `<section class="admin-nav-group">${title ? `<h2>${esc(title)}</h2>` : ''}${links}</section>`;
    return `<details class="admin-nav-group" data-group="${group}"${!groupsInitialized || keys.includes(tab) || openGroups.has(group) ? ' open' : ''}>
      <summary class="admin-nav-item admin-nav-disclosure"><i class="fa-solid fa-${groupIcons[group]}" aria-hidden="true"></i><span>${esc(title)}</span></summary>
      ${links}</details>`;
  }).join('');
  renderAdminSidebar(navigation, panel);
  $$('[data-tab]', navigation).forEach(
    (button) =>
      (button.onclick = async () => {
        if (!(await confirmUnsaved())) return;
        closeMobileNav();
        await adminView(button.dataset.tab);
      }),
  );
  const content = $('#adminContent');
  if (['dashboard', 'statistics', 'settings', 'personalization', 'layout', 'seo', 'sitemap', 'robots', 'analytics', 'users'].includes(tab) && !editor)
    content.dataset.updatePanel = tab;
  try {
    if (tab === 'connections') await (await loadProfileModule()).adminConnections(content, profileDependencies());
    if (tab === 'dashboard') await dashboardTab(content);
    if (['settings', 'seo'].includes(tab)) await settingsTab(content, tab);
    if (tab === 'personalization') personalizationTab(content);
    if (tab === 'layout') layoutTab(content);
    if (['analytics', 'sitemap', 'robots'].includes(tab)) discoveryTab(content, tab);
    if (tab === 'statistics') await statisticsTab(content);
    if (tab === 'support-card') supportCardTab(content);
    if (tab === 'wip') await wipTab(content);
    if (tab === 'spaces') await spacesTab(content);
    if (tab === 'languages') await languagesTab(content);
    if (tab === 'users') {
      if (editor?.action === 'new') {
        if (!can('users.create')) throw Object.assign(new Error('Access denied.'), { status: 403 });
        await createUserTab(content);
      } else await usersTab(content);
    }
    if (tab === 'roles') await rolesTab(content);
    if (tab === 'proxy') await reverseProxyTab(content);
    if (tab === 'smtp') await smtpTab(content);
    if (tab === 'captcha') await captchaTab(content);
    if (tab === 'backups') await backupsTab(content);
    if (tab === 'logs') await logsTab(content);
    if (tab === 'jobs') await jobsTab(content);
    if (tab === 'themes') await themesTab(content);
    if (tab === 'updates') {
      const updatesModule = await loadAdminUpdatesModule();
      await updatesModule.render(content, {
        api,
        t,
        esc,
        showError,
        csrf: state.csrf,
        timeZone: state.config.site.timeZone,
        navigate: (nextTab) => adminView(nextTab),
        startSeparateUpdate: (update) => updatesModule.openProgressPage({ ...update, t }),
        canManageBackups: canAny(['backups.import', 'backups.export', 'backups.schedule']),
      });
    }
    if (tab === 'pages' || tab === 'categories') {
      const result = await api(tab === 'pages' ? '/api/admin/pages' : '/api/admin/categories');
      if (!content.isConnected) return;
      state.pages = result.pages || [];
      state.categories = result.categories || [];
      state.homePageSlug = result.homePageSlug || null;
    }
    if (tab === 'pages') await pagesTab(content);
    if (tab === 'pages' && editor) {
      if (!can('pages.create_edit')) throw Object.assign(new Error('Access denied.'), { status: 403 });
      const page = editor.action === 'edit' ? state.pages.find(page => String(page.id) === editor.id) : null;
      if (editor.action === 'edit' && !page) throw Object.assign(new Error('Page not found.'), { status: 404 });
      await openEditor(content, page, { replaceUrl: true });
    }
    if (tab === 'categories') await categoriesTab(content);
    if (tab === 'header-links') {
      const back = document.createElement('a');
      back.href = '/admin/layout';
      back.className = 'secondary-button';
      back.textContent = t('Volver', 'Back');
      $('.admin-heading', panel).prepend(back);
      await headerLinksTab(content);
    }
  } catch (error) {
    showError(panel, error);
  } finally {
    hideLoading();
  }
}
async function themesTab(root) {
  const htmlT = (spanish, english) => esc(t(spanish, english));
  const load = async () => {
    const result = await api('/api/admin/themes');
    const heading = `<section class="theme-admin-intro"><div class="theme-admin-heading"><div><span class="theme-admin-kicker">${htmlT('Apariencia de la wiki', 'WIKI APPEARANCE')}</span><h2>${htmlT('Temas de wiki', 'Wiki themes')}</h2><p>${htmlT('Personaliza la apariencia de la wiki sin modificar su contenido ni sus funciones.', 'Customize the wiki appearance without changing its content or features.')}</p></div><div class="theme-admin-heading-actions"><span class="theme-count-badge"><i class="fa-solid fa-layer-group"></i> ${htmlT('Temas instalados', 'Themes installed')}: ${result.themes.length}</span><a class="secondary-button" href="/api/admin/themes/source.zip"><i class="fa-solid fa-file-arrow-down"></i> ${htmlT('Descargar plantilla HTML/CSS', 'Download HTML/CSS template')}</a><button class="primary-button" type="button" data-install-theme><i class="fa-solid fa-file-arrow-up"></i> ${htmlT('Instalar tema', 'Install theme')}</button></div></div></section>`;
    const cards = result.themes.map((theme) => {
      const active = theme.slug === result.active;
      const preview = theme.previewUrl
        ? `<img class="theme-preview-image" src="${esc(theme.previewUrl)}" alt="${esc(t('Vista previa de', 'Preview of') + ' ' + theme.name)}" loading="lazy">`
        : `<div class="theme-preview-placeholder"><i class="fa-solid fa-palette" aria-hidden="true"></i><span>${esc(theme.name)}</span></div>`;
      let support = '';
      if (theme.support) {
        const href = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(theme.support) ? `mailto:${theme.support}` : theme.support;
        support = `<a class="secondary-button theme-support-link" href="${esc(href)}" target="_blank" rel="noopener noreferrer"><i class="fa-solid fa-arrow-up-right-from-square"></i> ${htmlT('Soporte', 'Support')}</a>`;
      }
      return `<article class="theme-card" data-theme-card="${esc(theme.slug)}"><div class="theme-preview">${preview}<span class="theme-preview-shade"></span>${active ? `<span class="theme-active-label"><i class="fa-solid fa-check"></i> ${htmlT('Activo', 'Active')}</span>` : ''}</div><div class="theme-card-body"><div class="theme-card-title"><h3>${esc(theme.name)}</h3><span class="theme-version-badge">v${esc(theme.version)}</span></div><p class="theme-author"><i class="fa-solid fa-user-pen"></i> ${htmlT('Autor', 'By')} ${esc(theme.author)}</p><div class="theme-card-actions">${active ? `<button type="button" class="secondary-button theme-active-button" disabled><i class="fa-solid fa-check"></i> ${htmlT('Tema activo', 'Active theme')}</button>` : `<button type="button" class="success-button" data-activate-theme="${esc(theme.slug)}"><i class="fa-solid fa-arrow-down"></i> ${htmlT('Activar', 'Activate')}</button>`}${support}${theme.slug === 'default' ? '' : `<button type="button" class="secondary-button theme-edit-button" data-edit-theme="${esc(theme.slug)}" aria-label="${esc(t('Ajustar tema', 'Theme settings'))}" title="${esc(t('Ajustar tema', 'Theme settings'))}"><i class="fa-solid fa-gear"></i></button>`}<button type="button" class="danger-button theme-delete-button" data-delete-theme="${esc(theme.slug)}" ${theme.slug === 'default' || active ? 'disabled title="' + esc(t(theme.slug === 'default' ? 'El tema Default no se puede eliminar.' : 'Activa otro tema antes de eliminar este.', theme.slug === 'default' ? 'The Default theme cannot be deleted.' : 'Activate another theme before deleting this one.')) + '"' : ''} aria-label="${esc(t('Eliminar tema', 'Delete theme'))}"><i class="fa-solid fa-trash"></i></button></div></div></article>`;
    }).join('');
    root.innerHTML = heading + `<div class="theme-grid">${cards}</div>`;
    root.querySelectorAll('.theme-preview-image').forEach((image) => image.addEventListener('error', () => {
      const placeholder = document.createElement('div');
      placeholder.className = 'theme-preview-placeholder';
      placeholder.innerHTML = '<i class="fa-solid fa-palette" aria-hidden="true"></i><span></span>';
      placeholder.querySelector('span').textContent = image.alt.replace(/^.*?\s/, '');
      image.replaceWith(placeholder);
    }, { once: true }));
  };
  try { await load(); } catch (error) { showError($('#adminPanel'), error); return; }

  const settingField = (setting, value) => {
    const label = `<label class="theme-setting-field"><span>${esc(setting.name)}</span>`;
    const attrs = `data-theme-setting="${esc(setting.key)}" data-theme-type="${esc(setting.type)}"`;
    let input;
    if (setting.type === 'color') input = `<input type="color" ${attrs} value="${esc(value)}">`;
    else if (setting.type === 'number') input = `<input type="number" ${attrs} required value="${esc(value)}">`;
    else if (setting.type === 'large-text') input = `<textarea class="settings-input" ${attrs} rows="4" maxlength="4000">${esc(value)}</textarea>`;
    else if (setting.type === 'switch') input = `<span class="theme-switch-control"><input type="checkbox" role="switch" ${attrs} ${value ? 'checked' : ''}><span>${value ? t('Activado', 'Enabled') : t('Desactivado', 'Disabled')}</span></span>`;
    else if (setting.type === 'dropdown' || setting.type === 'multiple-dropdown') {
      const selected = Array.isArray(value) ? value : [value];
      input = `<select class="settings-input" ${attrs} ${setting.type === 'multiple-dropdown' ? 'multiple size="4"' : ''}>${setting.options.map((option) => `<option value="${esc(option)}" ${selected.includes(option) ? 'selected' : ''}>${esc(option)}</option>`).join('')}</select>`;
    } else input = `<input class="settings-input" type="text" ${attrs} maxlength="240" value="${esc(value)}">`;
    return label + input + '</label>';
  };

  root.onclick = async (event) => {
    try {
    const activate = event.target.closest('[data-activate-theme]');
    if (activate) {
      try {
        const response = await api('/api/admin/themes/active', { method: 'PUT', body: JSON.stringify({ slug: activate.dataset.activateTheme }) });
        state.config.theme = response.theme;
        syncWikiTheme(false);
        notify({ icon: 'success', title: t('Tema activado', 'Theme activated') });
        await load();
      } catch (error) { notify({ icon: 'error', title: t('No se pudo activar el tema', 'Could not activate theme'), text: error.message }); }
      return;
    }
    const edit = event.target.closest('[data-edit-theme]');
    if (edit) {
      let theme;
      try { theme = (await api('/api/admin/themes')).themes.find((item) => item.slug === edit.dataset.editTheme); }
      catch (error) { showError($('#adminPanel'), error); return; }
      if (!theme) return;
      const result = await settledDialog({
        title: `${t('Ajustes del tema', 'Theme settings')}: ${esc(theme.name)}`,
        html: `<div class="theme-settings-form">${theme.settings.map((setting) => settingField(setting, theme.values?.[setting.key] ?? setting.default)).join('') || `<p class="theme-settings-empty">${htmlT('Este tema no tiene opciones configurables.', 'This theme has no configurable settings.')}</p>`}</div>`,
        width: 'min(760px, calc(100vw - 28px))',
        showCancelButton: true,
        confirmButtonText: t('Guardar ajustes', 'Save settings'),
        cancelButtonText: t('Cancelar', 'Cancel'),
        focusConfirm: false,
        preConfirm: async () => {
          if ([...TxDialog.getPopup().querySelectorAll('[data-theme-setting]')].some((field) =>
            field.dataset.themeType === 'number' && !field.value.trim())) {
            TxDialog.showValidationMessage(t('Completa todos los ajustes numéricos.', 'Complete all number settings.'));
            return false;
          }
          const values = {};
          TxDialog.getPopup().querySelectorAll('[data-theme-setting]').forEach((field) => {
            values[field.dataset.themeSetting] = field.dataset.themeType === 'switch'
              ? field.checked
              : field.dataset.themeType === 'multiple-dropdown'
                ? [...field.selectedOptions].map((option) => option.value)
                : field.dataset.themeType === 'number' ? Number(field.value) : field.value;
          });
          try { return await api(`/api/admin/themes/${encodeURIComponent(theme.slug)}/settings`, { method: 'PUT', body: JSON.stringify({ values }) }); }
          catch (error) { TxDialog.showValidationMessage(esc(error.message)); return false; }
        },
      });
      if (result.isConfirmed) {
        notify({ icon: 'success', title: t('Ajustes guardados', 'Theme settings saved') });
        if (result.value.active) state.config.theme.values = result.value.values;
        await load();
      }
      return;
    }
    const remove = event.target.closest('[data-delete-theme]');
    if (remove) {
      const slug = remove.dataset.deleteTheme;
      const confirmed = await settledDialog({ icon: 'warning', title: t('¿Eliminar tema?', 'Delete theme?'), text: t('Se eliminarán permanentemente los archivos de este tema.', 'This theme files will be permanently deleted.'), showCancelButton: true, confirmButtonText: t('Eliminar', 'Delete'), cancelButtonText: t('Cancelar', 'Cancel'), confirmButtonColor: '#c94747' });
      if (!confirmed.isConfirmed) return;
      try { await api(`/api/admin/themes/${encodeURIComponent(slug)}`, { method: 'DELETE' }); notify({ icon: 'success', title: t('Tema eliminado', 'Theme deleted') }); await load(); }
      catch (error) { notify({ icon: 'error', title: t('No se pudo eliminar', 'Could not delete'), text: error.message }); }
      return;
    }
    if (event.target.closest('[data-install-theme]')) {
      const installResult = await settledDialog({
        title: t('Instalar tema', 'Install theme'),
        html: `<p class="theme-install-copy">${htmlT('Sube un ZIP con settings.json y theme.css en la raíz. Puede incluir preview.png y recursos en assets/. Crea una copia de seguridad antes de instalar.', 'Upload a ZIP with settings.json and theme.css at its root. It may include preview.png and assets/ resources. Create a backup before installing.')}</p><label class="theme-upload-field"><span>${htmlT('Archivo ZIP del tema', 'Theme ZIP file')}</span><input type="file" id="themeZipFile" accept=".zip,application/zip" data-max-size="26214400"></label><div class="theme-backup-row"><span><i class="fa-solid fa-shield-halved"></i> ${htmlT('Protege los datos actuales antes de instalar.', 'Protect the current data before installing.')}</span></div><p id="themeBackupStatus" class="theme-backup-status" aria-live="polite" hidden></p>`,
        width: 'min(620px, calc(100vw - 28px))',
        showCancelButton: true,
        showDenyButton: true,
        denyButtonText: t('Copia de seguridad', 'Create backup'),
        denyButtonColor: '#687383',
        confirmButtonText: t('Instalar tema', 'Install theme'),
        cancelButtonText: t('Cancelar', 'Cancel'),
        confirmButtonColor: '#33956b',
        reverseButtons: true,
        focusConfirm: false,
        preDeny: async () => {
          const status = TxDialog.getPopup().querySelector('#themeBackupStatus');
          try {
            const response = await api('/api/admin/themes/backup', { method: 'POST', body: '{}' });
            status.textContent = `${t('Copia creada', 'Backup created')}: ${response.name}`;
            status.classList.add('success');
            status.hidden = false;
            return false;
          } catch (error) {
            status.textContent = error.message;
            status.classList.remove('success');
            status.hidden = false;
            return false;
          }
        },
        preConfirm: async () => {
          const file = TxDialog.getPopup().querySelector('#themeZipFile').files[0];
          if (!file) { TxDialog.showValidationMessage(t('Selecciona el archivo ZIP del tema.', 'Choose a theme ZIP file.')); return false; }
          if (!/\.zip$/i.test(file.name) || file.size > 25 * 1024 * 1024) { TxDialog.showValidationMessage(t('El ZIP debe ser válido y no superar 25 MB.', 'The ZIP must be valid and no larger than 25 MB.')); return false; }
          const form = new FormData();
          form.append('theme', file, 'theme.zip');
          try { return await api('/api/admin/themes/install', { method: 'POST', body: form }); }
          catch (error) { TxDialog.showValidationMessage(esc(error.message)); return false; }
        },
      });
      if (installResult.isConfirmed) {
        notify({ icon: 'success', title: t('Tema instalado', 'Theme installed') });
        await load();
      }
    }
    } catch (error) { showError($('#adminPanel'), error); }
  };
}
function settingsGroup(title, ...elements) {
  const section = document.createElement('section');
  section.className = 'settings-group';
  const heading = document.createElement('h3');
  heading.textContent = title;
  section.append(heading, ...elements);
  return section;
}
function settingsLanguageName(code) {
    const item = (state.config.languageCatalog || []).find((entry) => entry.code === code);
    if (item?.name) return item.name;
    try {
      return new Intl.DisplayNames([code], { type: 'language' }).of(code) || code;
    } catch {
      return code;
    }
}
function supportCardTab(root) {
  const config = state.config,
    storedSupport = config.site.support || {},
    supportDraft = structuredClone(storedSupport.translations || {});
  const supportSection = document.createElement('section');
  supportSection.className = 'admin-section support-settings';
  supportSection.innerHTML = `
    <h2>${t('Bloque de soporte', 'Support card')}</h2>
    <p>${t('Personaliza el contenido por idioma y los colores del bloque.', 'Customize the content for each language and the card colors.')}</p>
    <label class="admin-switch-row"><input type="checkbox" role="switch" id="supportCardEnabled" ${storedSupport.enabled === false ? '' : 'checked'} ${can('settings.support') ? '' : 'disabled'}> ${t('Mostrar bloque de soporte', 'Show support card')}</label>
    <div class="support-editor">
      <div class="support-editor-fields">
        <section class="support-editor-group settings-group">
          <h3>${t('Contenido', 'Content')}</h3>
          <div class="support-fields">
            <label class="support-field-wide"><span class="admin-label">${t('Idioma', 'Language')}</span><select class="settings-input" id="supportLanguage">${config.languages.map(code => `<option value="${esc(code)}">${esc(settingsLanguageName(code))}</option>`).join('')}</select></label>
            <label class="support-field-wide"><span class="admin-label">${t('Título', 'Title')}</span><input class="settings-input" id="supportTitleInput" maxlength="120"></label>
            <label class="support-field-wide"><span class="admin-label">${t('Descripción', 'Description')}</span><textarea class="settings-input" id="supportDescriptionInput" maxlength="500" rows="3"></textarea></label>
          </div>
        </section>
        <section class="support-editor-group settings-group">
          <h3>${t('Botón de contacto', 'Contact button')}</h3>
          <div class="support-fields" id="supportContactFields">
            <label><span class="admin-label">${t('Texto del botón', 'Button text')}</span><input class="settings-input" id="supportButtonInput" maxlength="80"></label>
          </div>
        </section>
        <section class="support-editor-group settings-group">
          <h3>${t('Apariencia', 'Appearance')}</h3>
          <p>${t('Usa colores hexadecimales; deja los campos vacíos para usar los colores predeterminados.', 'Use hex colors; leave fields empty for the default colors.')}</p>
          <div class="support-fields support-colors">
            <label><span class="admin-label">${t('Fondo del bloque', 'Card background')}</span><span class="support-color-input"><input class="settings-input" id="supportBackground" placeholder="${DEFAULT_SUPPORT_COLORS.background}" maxlength="7" value="${esc(storedSupport.background || '')}"></span></label>
            <label><span class="admin-label">${t('Segundo color del bloque (opcional)', 'Card gradient end (optional)')}</span><span class="support-color-input"><input class="settings-input" id="supportBackgroundEnd" placeholder="${DEFAULT_SUPPORT_COLORS.backgroundEnd}" maxlength="7" value="${esc(storedSupport.backgroundEnd || '')}"></span></label>
            <label><span class="admin-label">${t('Fondo del botón', 'Button background')}</span><span class="support-color-input"><input class="settings-input" id="supportButtonBackground" placeholder="${DEFAULT_SUPPORT_COLORS.buttonBackground}" maxlength="7" value="${esc(storedSupport.buttonBackground || '')}"></span></label>
            <label><span class="admin-label">${t('Segundo color del botón (opcional)', 'Button gradient end (optional)')}</span><span class="support-color-input"><input class="settings-input" id="supportButtonBackgroundEnd" placeholder="${DEFAULT_SUPPORT_COLORS.buttonBackgroundEnd}" maxlength="7" value="${esc(storedSupport.buttonBackgroundEnd || '')}"></span></label>
          </div>
        </section>
      </div>
      <aside class="support-preview" aria-label="${t('Vista previa', 'Preview')}">
        <div class="support-preview-heading"><h3>${t('Vista previa', 'Preview')}</h3><span>${t('En tiempo real', 'Live')}</span></div>
        <div class="support-preview-canvas" id="supportPreviewCanvas" data-disabled-label="${t('El bloque está oculto en la documentación.', 'The card is hidden on the documentation site.')}">
          <div class="support-card" id="supportPreviewCard">
            <div class="support-card-heading"><span class="support-status-dot"></span><strong id="supportPreviewTitle"></strong></div>
            <p id="supportPreviewDescription"></p>
            <span class="support-card-link" id="supportPreviewButton"><span id="supportPreviewButtonText"></span></span>
          </div>
        </div>
      </aside>
    </div>`;
  $('#supportContactFields', supportSection).insertAdjacentHTML('beforeend', `<label><span class="admin-label">${t('Contacto de soporte', 'Support contact URL or email')}</span><input class="settings-input" id="supportUrl" maxlength="500" placeholder="https://... o mailto:ayuda@..." value="${esc(config.site.supportUrl || '')}"></label>`);
  root.append(supportSection);
  for (const [id, fallback] of [
    ['supportBackground', DEFAULT_SUPPORT_COLORS.background], ['supportBackgroundEnd', DEFAULT_SUPPORT_COLORS.backgroundEnd],
    ['supportButtonBackground', DEFAULT_SUPPORT_COLORS.buttonBackground], ['supportButtonBackgroundEnd', DEFAULT_SUPPORT_COLORS.buttonBackgroundEnd],
  ]) {
    const field = $('#' + id, root),
      picker = document.createElement('input');
    picker.type = 'color';
    picker.value = /^#[\da-f]{6}$/i.test(field.value) ? field.value : fallback;
    picker.setAttribute('aria-label', field.closest('label').querySelector('.admin-label').textContent);
    picker.addEventListener('input', () => { field.value = picker.value; });
    field.addEventListener('input', () => { picker.value = /^#[\da-f]{6}$/i.test(field.value) ? field.value : fallback; });
    field.after(picker);
  }
  const supportLanguage = $('#supportLanguage', root);
  const readSupport = () => ({
    title: $('#supportTitleInput', root).value,
    description: $('#supportDescriptionInput', root).value,
    button: $('#supportButtonInput', root).value,
  });
  const fillSupport = (code) => {
    const item = supportDraft[code] || {};
    $('#supportTitleInput', root).value = item.title || '';
    $('#supportDescriptionInput', root).value = item.description || '';
    $('#supportButtonInput', root).value = item.button || '';
    supportLanguage.dataset.current = code;
  };
  let previewTranslations = state.translations, previewRequest = 0;
  const updateSupportPreview = () => {
    const preview = $('#supportPreviewCard', root);
    preview.hidden = !$('#supportCardEnabled', root).checked;
    $('.support-editor', supportSection).hidden = preview.hidden;
    $('#supportPreviewCanvas', root).dataset.disabled = String(preview.hidden);
    const support = {
      background: $('#supportBackground', root).value.trim(),
      backgroundEnd: $('#supportBackgroundEnd', root).value.trim(),
      buttonBackground: $('#supportButtonBackground', root).value.trim(),
      buttonBackgroundEnd: $('#supportButtonBackgroundEnd', root).value.trim(),
    };
    setSupportCardAppearance($('#supportPreviewCard', root), $('#supportPreviewTitle', root),
      $('#supportPreviewDescription', root), $('#supportPreviewButton', root), $('#supportPreviewButtonText', root),
      readSupport(), support, previewTranslations);
  };
  const updatePreviewLanguage = async (code) => {
    const request = ++previewRequest;
    const translations = code === state.lang ? state.translations : await getTranslations(code);
    if (request !== previewRequest) return;
    previewTranslations = translations;
    updateSupportPreview();
  };
  supportSection.addEventListener('input', updateSupportPreview);
  $('#supportCardEnabled', root).addEventListener('change', updateSupportPreview);
  supportLanguage.onchange = () => {
    supportDraft[supportLanguage.dataset.current] = readSupport();
    fillSupport(supportLanguage.value);
    void updatePreviewLanguage(supportLanguage.value);
    updateSupportPreview();
  };
  fillSupport(config.languages.includes(state.lang) ? state.lang : config.languages[0]);
  supportLanguage.value = supportLanguage.dataset.current;
  updateSupportPreview();
  if (state.lang !== supportLanguage.value) void updatePreviewLanguage(supportLanguage.value);
  addSettingsSaveButton(root, supportSection);
  bindSettingsSave(root, () => ({
    supportUrl: $('#supportUrl', root).value,
    support: {
      enabled: $('#supportCardEnabled', root).checked,
      translations: { ...supportDraft, [supportLanguage.value]: readSupport() },
      background: $('#supportBackground', root).value.trim(),
      backgroundEnd: $('#supportBackgroundEnd', root).value.trim(),
      buttonBackground: $('#supportButtonBackground', root).value.trim(),
      buttonBackgroundEnd: $('#supportButtonBackgroundEnd', root).value.trim(),
    },
  }));
}
function addSettingsSaveButton(root, section = $$(':scope > .admin-section', root).at(-1) || root) {
  const button = `<button type="button" class="primary-button" id="saveSettings"><i class="fa-solid fa-floppy-disk" aria-hidden="true"></i> ${t('Guardar cambios', 'Save changes')}</button>`;
  section.insertAdjacentHTML('beforeend', `<div class="admin-update-actions">${button}</div>`);
}
function bindSettingsSave(root, values) {
  $('#saveSettings', root).onclick = async () => {
    try {
      await api('/api/admin/settings', { method: 'PUT', body: JSON.stringify(values()) });
      state.dirty = false;
      state.config = await api('/api/config');
      renderSpaces();
      renderLanguageMenu();
      updateBrand();
      renderSupportCard();
      await notify({
        icon: 'success',
        title: t('Configuración guardada', 'Settings saved'),
        confirmButtonText: t('Entendido', 'Got it'),
      });
    } catch (error) {
      showError(root, error);
    }
  };
}
async function wipTab(root) {
  const config = state.config;
  const draft = structuredClone(config.site.wipContent || {});
  root.innerHTML = '<section class="admin-section" id="wipContentSettings"><h2>' + t('Contenido de páginas WIP', 'WIP page content') + '</h2><p>' + t('Este contenido reemplaza los artículos que están en mantenimiento.', 'This content replaces articles marked as work in progress.') + '</p><label><span class="admin-label">' + t('Idioma', 'Language') + '</span><select id="wipLanguage" class="settings-input">' + config.languages.map(code => '<option value="' + esc(code) + '">' + esc(settingsLanguageName(code)) + '</option>').join('') + '</select></label><div class="editor-content article" id="wipContentEditor"></div></section>';
  const language = $('#wipLanguage', root), content = $('#wipContentEditor', root);
  language.value = config.languages.includes(state.lang) ? state.lang : config.languages[0];
  let locale = language.value;
  content.innerHTML = editorHtmlFromMarkup(draft[locale] || '');
  language.disabled = true;
  const instance = await mountWikiEditor(content, () => { state.dirty = true; });
  language.disabled = false;
  const value = () => editorMarkupFromHtml(editorContentHtml(content));
  language.onchange = () => { draft[locale] = value(); locale = language.value; instance.setContent(editorHtmlFromMarkup(draft[locale] || '')); };
  addSettingsSaveButton(root);
  bindSettingsSave(root, () => ({ wipContent: { ...draft, [locale]: value() } }));
}
function settingsTab(root, tab) {
  const config = state.config;
  if (tab === 'seo') {
    const seo = config.site.seo || {};
    const seoSection = document.createElement('section');
    seoSection.className = 'admin-section';
    seoSection.id = 'browserIdentitySettings';
    root.append(seoSection);
    seoSection.innerHTML = `<h2>SEO</h2><p>${t('Configura cómo aparece el sitio en buscadores y redes sociales.', 'Configure how the site appears in search engines and social media.')}</p><div class="settings-row"><label><span class="admin-label">${t('Descripción del sitio', 'Site description')}</span><input class="settings-input" id="seoDescription" maxlength="320" value="${esc(seo.description || '')}"></label><label><span class="admin-label">${t('Título para redes sociales', 'Social media title')}</span><input class="settings-input" id="seoSocialTitle" maxlength="120" value="${esc(seo.socialTitle || '')}"></label><label><span class="admin-label">${t('Descripción para redes sociales', 'Social media description')}</span><input class="settings-input" id="seoSocialDescription" maxlength="320" value="${esc(seo.socialDescription || '')}"></label><label><span class="admin-label">${t('Imagen para redes sociales (URL o imagen subida)', 'Social media image (URL or uploaded image)')}</span><input class="settings-input" id="seoSocialImage" maxlength="2048" value="${esc(seo.socialImage || '')}"><input type="file" id="seoImageFile" accept="image/png,image/jpeg,image/gif,image/webp"></label><label><span class="admin-label">${t('URL canónica base', 'Canonical base URL')}</span><input class="settings-input" id="seoCanonical" type="url" maxlength="2048" value="${esc(seo.canonicalBase || '')}"></label></div><label class="seo-indexing"><input id="seoIndexable" type="checkbox" role="switch" ${seo.indexable === false ? '' : 'checked'}> ${t('Permitir indexación por buscadores', 'Allow search engine indexing')}</label>`;
    const seoSearchFields = document.createElement('div'),
      seoSocialFields = document.createElement('div');
    seoSearchFields.className = 'settings-group-grid';
    seoSocialFields.className = 'settings-group-grid';
    seoSearchFields.append($('#seoDescription', root).closest('label'), $('#seoCanonical', root).closest('label'));
    seoSocialFields.append($('#seoSocialTitle', root).closest('label'), $('#seoSocialDescription', root).closest('label'),
      $('#seoSocialImage', root).closest('label'));
    $('.settings-row', seoSection).remove();
    const seoIndexing = $('.seo-indexing', seoSection);
    seoSection.append(
      settingsGroup(t('Buscadores', 'Search engines'), seoSearchFields, seoIndexing),
      settingsGroup(t('Redes sociales', 'Social media'), seoSocialFields),
    );
    $('#seoImageFile', root).onchange = async (event) => {
      const file = event.target.files?.[0];
      if (!file) return;
      event.target.disabled = true;
      try {
        const body = new FormData();
        body.append('image', file);
        body.append('alt', 'Social media image');
        body.append('purpose', 'seo_image');
        const response = await request('/api/admin/uploads', {
          method: 'POST', credentials: 'same-origin',
          headers: { 'X-Wiki-Space': state.space, 'X-CSRF-Token': state.csrf }, body,
        });
        $('#seoSocialImage', root).value = (await imageUploadResponse(response)).url;
        setNotice(t('Imagen subida. Guarda los cambios para aplicarla.', 'Image uploaded. Save changes to apply it.'));
      } catch (error) {
        showError($('#adminPanel'), error);
      } finally {
        event.target.disabled = false;
        event.target.value = '';
      }
    };

    addSettingsSaveButton(root);
    bindSettingsSave(root, () => ({ seo: {
      description: $('#seoDescription', root).value, indexable: $('#seoIndexable', root).checked,
      socialTitle: $('#seoSocialTitle', root).value, socialDescription: $('#seoSocialDescription', root).value,
      socialImage: $('#seoSocialImage', root).value, canonicalBase: $('#seoCanonical', root).value,
    } }));
    return;
  }
  const zones = new Set(['UTC', config.site.timeZone, ...Intl.supportedValuesOf('timeZone')].filter(Boolean));
  root.innerHTML = `<section class="admin-section"><h2>${t('Zona horaria', 'Time zone')}</h2>
    <p>${t('Zona predeterminada para fechas y tareas programadas.', 'Default time zone for dates and scheduled tasks.')}</p>
    <label><span class="admin-label">${t('Zona horaria', 'Time zone')}</span>
    <select id="siteTimeZone" class="settings-input">${[...zones].sort().map(zone => `<option ${zone === config.site.timeZone ? 'selected' : ''}>${esc(zone)}</option>`).join('')}</select></label></section>`;
  addSettingsSaveButton(root);
  bindSettingsSave(root, () => ({ timeZone: $('#siteTimeZone', root).value }));
  const privacy = document.createElement('section');
  privacy.className = 'admin-section';
  privacy.innerHTML = `<h2>${t('Privacidad del sitio', 'Site privacy')}</h2><label><span class="admin-label">${t('Visibilidad', 'Visibility')}</span><select class="settings-input" data-visibility disabled><option value="public">${t('Público', 'Public')}</option><option value="password">${t('Requiere contraseña', 'Password protected')}</option><option value="account">${t('Requiere cuenta', 'Registration required')}</option><option value="private">${t('Privado', 'Private')}</option></select></label><label data-site-password hidden><span class="admin-label">${t('Ingresar contraseña', 'Enter site password')}</span><input type="password" autocomplete="new-password" maxlength="72" class="settings-input"></label><button type="button" class="primary-button" data-save-privacy disabled>${t('Guardar privacidad', 'Save privacy')}</button>`;
  root.append(privacy);
  const visibility = $('[data-visibility]', privacy);
  const passwordField = $('[data-site-password]', privacy);
  const password = $('input', passwordField);
  const save = $('[data-save-privacy]', privacy);
  const syncVisibility = () => {
    passwordField.hidden = visibility.value !== 'password';
    if (passwordField.hidden) password.value = '';
  };
  visibility.onchange = syncVisibility;
  save.onclick = async () => {
    save.disabled = true;
    try {
      await api('/api/admin/site-access', {
        method: 'PUT', body: JSON.stringify({ mode: visibility.value, password: password.value }),
      });
      password.value = '';
      notify({ icon: 'success', title: t('Privacidad guardada', 'Privacy saved') });
    } catch (error) {
      showError(root, error);
    } finally { save.disabled = false; }
  };
  void api('/api/admin/site-access').then(({ mode }) => {
    if (!visibility.querySelector('option[value="' + CSS.escape(String(mode)) + '"]')) return;
    visibility.value = mode;
    visibility.disabled = false;
    save.disabled = false;
    syncVisibility();
  }).catch(error => showError(root, error));
}

function checked(value) { return value ? 'checked' : ''; }

function personalizationTab(root) {
  const site = state.config.site, appearance = site.appearance || {};
  const options = (choices, current) => choices.map(([value, label]) =>
    `<option value="${value}" ${value === current ? 'selected' : ''}>${esc(label)}</option>`).join('');
  const fonts = [['system', 'IBM Plex Sans'], ['serif', 'Georgia'], ['monospace', 'IBM Plex Mono']];
  const defaultTheme = appearance.defaultTheme || (document.body.classList.contains('light') ? 'light' : 'dark');
  const imageField = (key, label, value) => `<label><span class="admin-label">${esc(label)}</span>
    <input type="hidden" id="appearance-image-${key}" data-image-result="${key}" value="${esc(value || '')}">
    <input type="file" id="${key === 'favicon' ? 'faviconFile' : key === 'logo-light' ? 'siteLogoFile' : 'siteLogoDarkFile'}" data-image-purpose="${key}" data-current-src="${esc(value || '')}" data-clear-target="appearance-image-${key}" data-clear-value="${key === 'favicon' ? '/assets/favicon.svg' : ''}" accept="image/png,image/jpeg,image/gif,image/webp" aria-label="${esc(label)}">
    <span data-image-status="${key}" class="admin-image-path">${esc(value || '')}</span></label>`;
  root.innerHTML = `<section class="admin-section"><h2>${t('Básicos', 'Basics')}</h2>
    <label><span class="admin-label">${t('Nombre del sitio', 'Site name')}</span><input id="siteName" class="settings-input" maxlength="120" required value="${esc(site.name)}"></label>
    <div class="settings-group-grid">${imageField('logo-light', t('Logotipo para tema claro', 'Light theme logo'), appearance.logoLight ?? site.logo)}
    ${imageField('logo-dark', t('Logotipo para tema oscuro', 'Dark theme logo'), appearance.logoDark ?? site.logo)}</div>
    ${imageField('favicon', t('Favicon del sitio', 'Site favicon'), site.favicon || '/assets/favicon.svg')}</section>
    <section class="admin-section"><h2>${t('Colores y visualización', 'Colors and display')}</h2>
    <div class="settings-group-grid">
    <label><span class="admin-label">${t('Color primario', 'Primary color')}</span><input id="primaryColor" type="color" value="${esc(appearance.primary || (defaultTheme === 'light' ? '#00666b' : '#6cd1d1'))}"></label>
    <label><span class="admin-label">${t('Color secundario', 'Secondary color')}</span><input id="secondaryColor" type="color" value="${esc(appearance.secondary || (defaultTheme === 'light' ? '#ededed' : '#202020'))}"></label>
    <label><span class="admin-label">${t('Tema predeterminado', 'Default theme')}</span><select id="defaultTheme" class="settings-input">${options([['light', t('Claro', 'Light')], ['dark', t('Oscuro', 'Dark')]], defaultTheme)}</select></label></div></section>
    <section class="admin-section"><h2>${t('Fuentes de texto', 'Fonts')}</h2><div class="settings-group-grid">
    <label><span class="admin-label">${t('Fuente general', 'Body font')}</span><select id="bodyFont" class="settings-input">${options(fonts, appearance.font || 'system')}</select></label>
    <label><span class="admin-label">${t('Fuente de código', 'Code font')}</span><select id="codeFont" class="settings-input">${options(fonts, appearance.codeFont || 'monospace')}</select></label>
    </div></section>`;
  const result = key => $('[data-image-result="' + key + '"]', root);
  const status = key => $('[data-image-status="' + key + '"]', root);
  $$('[data-image-purpose]', root).forEach(input => {
    input.addEventListener('tx-file-upload-clear', () => { status(input.dataset.imagePurpose).textContent = result(input.dataset.imagePurpose).value; });
    input.onchange = async () => {
      const file = input.files?.[0], key = input.dataset.imagePurpose;
      if (!file) return;
      input.disabled = true;
      try {
        const body = new FormData();
        body.append('image', file);
        body.append('purpose', key);
        const response = await request('/api/admin/uploads', { method: 'POST', credentials: 'same-origin', headers: { 'X-CSRF-Token': state.csrf, 'X-Wiki-Space': state.space }, body });
        status(key).textContent = input.dataset.currentSrc = result(key).value = (await imageUploadResponse(response)).url;
      } catch (error) { showError(root, error); }
      finally { input.value = ''; input.disabled = false; input._txFileUploadSync?.(); }
    };
  });
  const customColors = { primary: appearance.primary || '', secondary: appearance.secondary || '' };
  $('#primaryColor', root).oninput = event => { customColors.primary = event.target.value; };
  $('#secondaryColor', root).oninput = event => { customColors.secondary = event.target.value; };
  addSettingsSaveButton(root);
  $('#saveSettings', root).insertAdjacentHTML('beforebegin', `<button type="button" class="secondary-button" data-personalization-cancel>${t('Cancelar', 'Cancel')}</button>`);
  $('[data-personalization-cancel]', root).onclick = () => personalizationTab(root);
  bindSettingsSave(root, () => ({
    name: $('#siteName', root).value, favicon: result('favicon').value,
    appearance: { logoLight: result('logo-light').value, logoDark: result('logo-dark').value,
      defaultTheme: $('#defaultTheme', root).value, ...customColors, font: $('#bodyFont', root).value, codeFont: $('#codeFont', root).value },
  }));
}

const socialNetworks = ['Discord', 'GitHub', 'YouTube', 'Facebook', 'Instagram', 'X', 'LinkedIn', 'Mastodon', 'Bluesky', 'Reddit', 'Twitch', 'Telegram', 'TikTok', 'Threads', 'RSS'];
function layoutTab(root) {
  const site = state.config.site, layout = site.layout || {}, announcement = layout.announcement || {};
  const canNavigate = canAny(['header_links.create_edit', 'header_links.delete']);
  const canLayout = can('settings.sidebar_label');
  const values = { links: structuredClone(layout.links || []), social: structuredClone(layout.social || []) };
  root.innerHTML = `${canNavigate ? `<section class="admin-section admin-section-inline"><div><h2>${t('Navegación', 'Navigation')}</h2>
  <p>${t('Organiza los enlaces y páginas de navegación.', 'Manage navigation links and pages.')}</p></div>
  <div class="admin-update-toolbar"><span class="wiki-badge">${state.config.headerLinks?.length || 0}/${Number(state.config.headerLinkLimit) || 5}</span><a class="secondary-button" href="/admin/header-links">${t('Configurar', 'Configure')} <i class="fa-solid fa-arrow-right" aria-hidden="true"></i></a></div></section>` : ''}
  ${can('settings.support') ? `<section class="admin-section admin-section-inline"><h2>${t('Bloque de soporte', 'Support Card')}</h2><div class="admin-update-toolbar"><a class="secondary-button" href="/admin/support-card">${t('Configurar bloque de soporte', 'Configure support card')} <i class="fa-solid fa-arrow-right" aria-hidden="true"></i></a></div></section>` : ''}
  ${canLayout ? `<section class="admin-section"><h2>${t('Anuncios', 'Announcements')}</h2>
    <label class="admin-switch-row"><input id="announcementEnabled" type="checkbox" role="switch" ${checked(announcement.enabled)}> ${t('Mostrar anuncio', 'Show announcement')}</label>
    <div data-announcement-fields class="settings-group-grid">
      <label><span class="admin-label">${t('Mensaje', 'Message')}</span><input id="announcementMessage" class="settings-input" maxlength="400" value="${esc(announcement.message || '')}"></label>
      <label><span class="admin-label">${t('Enlace', 'Link')}</span><input id="announcementUrl" class="settings-input" type="url" value="${esc(announcement.url || '')}"></label>
      <label><span class="admin-label">${t('Texto del enlace', 'Link text')}</span><input id="announcementLabel" class="settings-input" maxlength="80" value="${esc(announcement.label || '')}"></label>
      <label><span class="admin-label">${t('Tipo', 'Style')}</span><select id="announcementStyle" class="settings-input">
      ${[['info', t('Información', 'Info')], ['warning', t('Advertencia', 'Warning')], ['success', t('Éxito', 'Success')], ['error', 'Error']].map(([key,label]) => `<option value="${key}" ${announcement.style === key ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
    </div></section>
    <section class="admin-section"><h2>${t('Paginación', 'Pagination')}</h2><label class="admin-switch-row"><input id="layoutPagination" type="checkbox" role="switch" ${checked(layout.pagination !== false)}> ${t('Mostrar página anterior y siguiente', 'Show previous and next page')}</label></section>
    <section class="admin-section"><h2>${t('Reacciones', 'Reactions')}</h2><label class="admin-switch-row"><input id="layoutReactions" type="checkbox" role="switch" ${checked(layout.reactions !== false)}> ${t('Mostrar reacciones', 'Show reactions')}</label></section>
    <section class="admin-section" id="sidebarLabelSettings"><h2>${t('Pie de página', 'Footer')}</h2>
      <label><span class="admin-label">${t('Contenido del pie de página', 'Footer content')}</span><input class="settings-input" id="sidebarLabelInput" maxlength="80" value="${esc(site.sidebarLabel || '')}"></label>
      <h3>${t('Enlaces útiles', 'Useful links')}</h3><div data-layout-list="links"></div>
      <button type="button" class="secondary-button" data-layout-add="links">${t('Añadir enlace', 'Add link')}</button></section>
    <section class="admin-section"><h2>${t('Redes sociales', 'Social media')}</h2><div data-layout-list="social"></div>
      <button type="button" class="secondary-button" data-layout-add="social">${t('Añadir red social', 'Add social network')}</button></section>` : ''}`;
  if (!canLayout) return;
  const announcementEnabled = $('#announcementEnabled', root);
  const sync = () => { $('[data-announcement-fields]', root).hidden = !announcementEnabled.checked; };
  announcementEnabled.onchange = sync;
  sync();
  for (const [key, limit] of [['links', 3], ['social', socialNetworks.length]]) {
    const list = $('[data-layout-list="' + key + '"]', root), add = $('[data-layout-add="' + key + '"]', root);
    const render = () => {
      list.replaceChildren();
      values[key].forEach((row, index) => {
        const block = document.createElement('div');
        block.className = 'admin-layout-row';
        const urlLabel = t('URL', 'URL');
        block.innerHTML = `<label><span class="admin-label">${urlLabel}</span><input class="settings-input" type="url" data-layout-url value="${esc(row.url)}"></label>`;
        $('[data-layout-url]', block).oninput = event => { row.url = event.target.value; };
        if (key === 'links') {
          for (const code of state.config.languages) {
            const label = document.createElement('label');
            label.innerHTML = `<span class="admin-label">${esc(settingsLanguageName(code))}</span><input class="settings-input" maxlength="80" data-footer-locale="${esc(code)}" value="${esc(row.titles[code] || '')}">`;
            $('input', label).oninput = event => { row.titles[code] = event.target.value; };
            block.append(label);
          }
        } else {
          const label = document.createElement('label');
          label.innerHTML = `<span class="admin-label">${t('Red', 'Network')}</span><select class="settings-input">${socialNetworks.map(network => `<option ${network === row.network ? 'selected' : ''}>${network}</option>`).join('')}</select>`;
          $('select', label).onchange = event => { row.network = event.target.value; };
          block.append(label);
        }
        const actions = document.createElement('div');
        actions.className = 'admin-update-toolbar admin-layout-actions';
        const action = (label, handler, disabled = false) => {
          const button = document.createElement('button');
          button.type = 'button'; button.className = 'secondary-button'; button.textContent = label; button.disabled = disabled;
          button.onclick = () => { handler(); render(); };
          actions.append(button);
        };
        if (key === 'links') {
          for (const [offset, label] of [[-1, t('Subir', 'Move up')], [1, t('Bajar', 'Move down')]]) {
            const next = index + offset;
            action(label, () => { [values[key][index], values[key][next]] = [values[key][next], values[key][index]]; }, next < 0 || next >= values[key].length);
          }
        }
        action(t('Quitar', 'Remove'), () => values[key].splice(index, 1));
        block.append(actions);
        list.append(block);
      });
      add.disabled = values[key].length >= limit;
    };
    add.onclick = () => {
      values[key].push(key === 'links' ? { url: '', titles: {} } :
        { url: '', network: socialNetworks.find(network => !values.social.some(row => row.network === network)) || socialNetworks[0] });
      render();
    };
    render();
  }
  addSettingsSaveButton(root);
  bindSettingsSave(root, () => ({
    sidebarLabel: $('#sidebarLabelInput', root).value,
    layout: { ...values, pagination: $('#layoutPagination', root).checked, reactions: $('#layoutReactions', root).checked,
      announcement: { enabled: announcementEnabled.checked, message: $('#announcementMessage', root).value,
        url: $('#announcementUrl', root).value, label: $('#announcementLabel', root).value, style: $('#announcementStyle', root).value } },
  }));
}

function discoveryTab(root, tab) {
  const site = state.config.site;
  if (tab === 'sitemap') {
    root.innerHTML = `<section class="admin-section"><h2>Sitemap XML</h2><p>${t('Incluye espacios y páginas publicadas que pueden indexarse. Al desactivar la indexación o restringir el sitio, el sitemap deja de estar disponible.', 'Includes indexable spaces and published pages. Restricting the site or disabling indexing makes the sitemap unavailable.')}</p>
    <div class="admin-update-toolbar"><a class="secondary-button" href="/sitemap.xml" target="_blank" rel="noopener">sitemap.xml <i class="fa-solid fa-arrow-up-right-from-square" aria-hidden="true"></i></a>
    <a class="secondary-button" href="/admin/seo">SEO</a></div></section>`;
    return;
  }
  if (tab === 'robots') {
    root.innerHTML = `<section class="admin-section"><h2>robots.txt</h2><p>${t('Controla el rastreo. Deja el campo vacío para usar las reglas automáticas.', 'Controls crawling. Leave blank to use the generated rules.')}</p>
    <label><span class="admin-label">robots.txt</span><textarea class="settings-input" id="robotsContent" rows="12" maxlength="24000">${esc(site.robots || '')}</textarea></label>
    <a class="secondary-button" href="/robots.txt" target="_blank" rel="noopener">robots.txt ↗</a></section>`;
    addSettingsSaveButton(root);
    bindSettingsSave(root, () => ({ robots: $('#robotsContent', root).value }));
    return;
  }
  const analytics = site.analytics || {};
  root.innerHTML = `<section class="admin-section"><h2>Google Analytics 4</h2>
    <label class="admin-switch-row"><input id="analyticsEnabled" type="checkbox" role="switch" ${checked(analytics.enabled)}> ${t('Habilitar Google Analytics', 'Enable Google Analytics')}</label>
    <label><span class="admin-label">${t('ID de medición', 'Measurement ID')}</span><input id="analyticsId" class="settings-input" maxlength="32" placeholder="G-XXXXXXXXXX" value="${esc(analytics.measurementId || '')}"></label>
    <p>${t('Usa el ID del flujo de datos web de GA4. La medición requiere aceptar las cookies.', 'Use the GA4 web data stream ID. Measurement requires cookie consent.')}</p></section>`;
  addSettingsSaveButton(root);
  bindSettingsSave(root, () => ({ analytics: { enabled: $('#analyticsEnabled', root).checked, measurementId: $('#analyticsId', root).value } }));
}
function navigationTitle(item) {
  const titles = item.titles || {};
  return titles[state.lang] || titles[state.lang.split('-')[0]] || Object.values(titles).find(Boolean) || item.name || item.url;
}

function navigationLanguageName(code) {
  const entry = state.config.languageCatalog?.find(language => language.code === code);
  return entry?.name || new Intl.DisplayNames([code], { type: 'language' }).of(code);
}

async function navigationImageUpload(file) {
  const body = new FormData();
  body.append('image', file);
  const response = await request('/api/admin/uploads', {
    method: 'POST', credentials: 'same-origin',
    headers: { 'X-Wiki-Space': state.space, 'X-CSRF-Token': state.csrf }, body,
  });
  return (await imageUploadResponse(response)).url;
}

function editNavigationItem(isSpace, item, save, { root, refresh }) {
  const languages = state.config.languages;
  const titles = Object.fromEntries(Object.entries(item?.titles || {}).filter(([code]) => languages.includes(code)));
  if (isSpace && item?.name && !Object.keys(titles).length) titles[languages[0]] = item.name;
  const focusLanguage = titles[state.lang] ? state.lang : Object.keys(titles)[0] || (languages.includes(state.lang) ? state.lang : languages[0]);
  const routeLabel = isSpace ? t('Slug', 'Slug') : t('URL de redirección', 'Redirect URL');
  const routeField = `<label><span class="admin-label">${routeLabel}</span><input class="settings-input" id="navigationRoute" maxlength="${isSpace ? 100 : 2048}" required value="${esc(isSpace ? item?.slug || '' : item?.url || '')}" ${isSpace ? 'pattern="[A-Za-z0-9\\-]+"' : ''} ${isSpace && item?.slug === 'main' ? 'readonly' : ''}></label>`;
  const brand = brandFields('navigationBrand', item?.logo || item?.icon || 'none', 'none', { iconOnly: !isSpace });
  const title = isSpace
    ? (item ? t('Editar espacio', 'Edit space') : t('Añadir espacio', 'Add space'))
    : (item ? t('Editar enlace', 'Edit header link') : t('Añadir enlace', 'Add header link'));
  const contents = Object.fromEntries(Object.entries(item?.content || {}).filter(([code]) => languages.includes(code)));
  let form, controller, navigationEditor, editorReady, closed = false;
  const typeField = isSpace ? '' : `<label><span class="admin-label">${t('Tipo de página', 'Page type')}</span><select id="navigationType" class="settings-input"><option value="redirect">${t('Redirección', 'Redirect')}</option><option value="page" ${item?.type === 'page' ? 'selected' : ''}>${t('Página con contenido', 'Content page')}</option></select></label>`;
  const contentField = isSpace ? '' : `<section id="navigationContentPane" hidden><div id="navigationContent" aria-label="${esc(t('Contenido de la página', 'Page content'))}"></div></section>`;
  const fields = `<div class="navigation-field-pair"><label><span class="admin-label">${t('División de idioma','Language division')}</span><select id="navigationLanguage" class="settings-input">${languages.map(code => `<option value="${esc(code)}" ${code === focusLanguage ? 'selected' : ''}>${esc(navigationLanguageName(code))}</option>`).join('')}</select></label><label><span class="admin-label">${isSpace ? t('Título del espacio','Space title') : t('Título','Title')}</span><input class="settings-input" id="navigationTitle" maxlength="${isSpace ? 120 : 80}" value="${esc(titles[focusLanguage] || '')}"></label></div>${isSpace ? routeField + brand : brand + routeField}`;
  function mount(editorForm, showValidation) {
    form = editorForm;
    const language = $('#navigationLanguage', form), input = $('#navigationTitle', form), route = $('#navigationRoute', form);
    let activeLanguage = language.value;
    input.oninput = () => { titles[language.value] = input.value; };
    language.onchange = () => {
      input.value = titles[language.value] || '';
      if (navigationEditor) {
        contents[activeLanguage] = navigationEditor.getContent();
        navigationEditor.setContent(editorHtmlFromMarkup(contents[language.value] || ''));
      }
      activeLanguage = language.value;
    };
    if (!isSpace) {
      form.insertAdjacentHTML('afterbegin', typeField);
      $('.admin-inline-validation', form).insertAdjacentHTML('beforebegin', contentField);
      const type = $('#navigationType', form), pane = $('#navigationContentPane', form), content = $('#navigationContent', form);
      const syncType = () => {
        const page = type.value === 'page';
        route.closest('label').hidden = page;
        route.disabled = page;
        pane.hidden = !page;
        if (!page || editorReady) return;
        pane.inert = true;
        pane.setAttribute('aria-busy', 'true');
        language.disabled = true;
        content.innerHTML = editorHtmlFromMarkup(contents[activeLanguage] || '');
        editorReady = mountWikiEditor(content, () => {}, { navigation: true }).then(instance => {
          if (closed || !form.isConnected) return instance.remove();
          navigationEditor = instance;
        }).catch(error => {
          editorReady = null;
          if (!closed && form.isConnected) showValidation(userErrorText(error));
        }).finally(() => {
          if (closed || !form.isConnected) return;
          language.disabled = false;
          pane.inert = !navigationEditor;
          pane.setAttribute('aria-busy', 'false');
        });
      };
      type.onchange = syncType;
      syncType();
    }
    if (isSpace) route.oninput = () => { route.value = route.value.replace(/ /g, '-'); };
    controller = bindBrandFields(form, 'navigationBrand', { inlinePicker: !isSpace, upload: file => uploadBrandImage(file, {
      purpose: isSpace ? 'docs-spaces' : 'wiki-posts', name: $('#navigationRoute', form).value,
    }) });
  }
  async function submit(showValidation) {
    const translated = Object.fromEntries(Object.entries(titles).map(([code, value]) => [code,value.trim()]).filter(([, value]) => value));
    if (!Object.keys(translated).length) {
      showValidation(t('Añade un título en al menos un idioma.', 'Enter a title in at least one language.'));
      return false;
    }
    if (!form.reportValidity()) return false;
    if (!controller.valid()) {
      showValidation(t('Selecciona un ícono válido o sube una imagen.', 'Select a valid icon or upload an image.'));
      return false;
    }
    const value = controller.value(), route = $('#navigationRoute', form).value.trim();
    if (!isSpace && $('#navigationType', form).value === 'page') {
      await editorReady;
      if (!navigationEditor) return false;
      contents[$('#navigationLanguage', form).value] = editorContentHtml($('#navigationContent', form));
      return await save({ titles: translated, type: 'page', content: contents, icon: value });
    }
    const local = !isSpace && /^https?:\/\//i.test(route) ? new URL(route) : null;
    const internal = local?.origin === location.origin && !local.username && !local.password;
    return await save(isSpace
      ? { titles: translated, slug: route, icon: value.startsWith('/media/') ? 'none' : value, logo: value.startsWith('/media/') ? value : '' }
      : { titles: translated, url: internal ? local.pathname + local.search + local.hash : route, external: Boolean(local && !internal), icon: value });
  }
  return openAdminForm(root, {
    title, fields, confirmText: t('Guardar', 'Save'), mount,
    save: (_, showValidation) => submit(showValidation), refresh,
    dispose: () => { closed = true; navigationEditor?.remove(); },
  });
}

async function navigationList(root, isSpace) {
  const endpoint = isSpace ? '/api/admin/spaces' : '/api/admin/header-links';
  const idKey = isSpace ? 'slug' : 'id';
  const create = can(isSpace ? 'spaces.create' : 'header_links.create_edit');
  const edit = can(isSpace ? 'spaces.edit' : 'header_links.create_edit');
  const remove = can(isSpace ? 'spaces.delete' : 'header_links.delete');
  let items = isSpace ? state.config.spaces : (await api(endpoint)).links;
  const heading = isSpace ? t('Espacios','Spaces') : t('Navegación','Navigation');
  const description = isSpace ? t('Cada espacio tiene su propia ruta, navegación y marca.', 'Each space has its own route, navigation, and brand.') : t('Añade hasta cinco enlaces internos o externos al encabezado.', 'Add up to five internal or external links to the header.');
  const addLabel = isSpace ? t('Añadir espacio','Add space') : t('Añadir enlace','Add link');
  root.innerHTML = `<section class="admin-section navigation-admin"><div class="section-heading"><div><h2>${heading}</h2><p>${description}</p></div><div class="navigation-actions"><span class="header-link-count" data-count></span>${create ? `<button type="button" class="primary-button" data-add><i class="fa-solid fa-plus"></i> ${addLabel}</button>` : ''}</div></div><div class="navigation-rows" id="${isSpace ? 'spaceRows' : 'headerLinkRows'}"></div></section>`;
  const rows = $('.navigation-rows', root), add = $('[data-add]',root);
  function draw() {
    $('[data-count]', root).textContent = isSpace ? items.length : `${items.length}/5`;
    if (add) add.disabled = items.length >= (isSpace ? 100 : 5);
    rows.innerHTML = items.map(item => {
      const id = item[idKey], title = navigationTitle(item);
      const mark = isSpace ? spaceMarkMarkup(item) : (item.icon ? pageIconMarkup(item.icon) : '');
      return `<div class="navigation-row" data-id="${esc(id)}">${edit ? `<button class="navigation-drag" type="button" draggable="true" aria-label="${t('Reordenar','Reorder')} ${esc(title)}" title="${t('Arrastra o usa las flechas arriba y abajo','Drag or use the up and down arrows')}"><i class="fa-solid fa-grip-vertical"></i></button>` : ''}${mark}<div class="navigation-row-copy"><strong>${esc(title)}</strong><small>${esc(isSpace ? (id === 'main' ? '/' : '/' + id) : item.url)}</small></div>${edit ? `<button type="button" class="secondary-button" data-edit aria-label="${t('Editar','Edit')} ${esc(title)}"><i class="fa-solid fa-pen"></i></button>` : ''}${remove ? `<button type="button" class="danger-button" data-delete aria-label="${t('Eliminar','Delete')} ${esc(title)}" ${isSpace && id === 'main' ? 'disabled' : ''}><i class="fa-solid fa-trash"></i></button>` : ''}</div>`;
    }).join('') || `<p>${t('Todavía no hay enlaces.', 'There are no links yet.')}</p>`;
  }
  async function refresh(result) {
    if (isSpace) {
      state.config = await api('/api/config');
      items = state.config.spaces;
      renderSpaces();
    } else {
      state.config.headerLinks = items = result.links;
      renderHeaderLinks();
    }
    draw();
  }
  const open = item => {
    let savedPayload;
    const saveItem = payload => {
      savedPayload = payload;
      return api(item ? endpoint + '/' + encodeURIComponent(item[idKey]) : endpoint, {
        method: item ? 'PUT' : 'POST', body: JSON.stringify(payload),
      });
    };
    const refreshAfterSave = async result => {
      if (isSpace && item?.slug === state.space) state.space = savedPayload.slug;
      await refresh(result);
    };
    editNavigationItem(isSpace, item, saveItem, { root, refresh: refreshAfterSave });
  };
  if (add) add.onclick = () => open();
  rows.onclick = async event => {
    const row = event.target.closest('[data-id]');
    if (!row) return;
    const item = items.find(entry => entry[idKey] === row.dataset.id);
    if (event.target.closest('[data-edit]')) return open(item);
    if (!event.target.closest('[data-delete]')) return;
    const answer = await settledDialog({
      icon: 'warning', title: isSpace ? t('¿Eliminar el espacio y sus páginas?', 'Delete this space and its pages?') : t('¿Eliminar este enlace?', 'Delete this link?'),
      text: navigationTitle(item), showCancelButton: true, reverseButtons: true,
      cancelButtonText: t('Cancelar','Cancel'), confirmButtonText: t('Eliminar','Delete'),
      showLoaderOnConfirm: true,
      allowOutsideClick: () => !TxDialog.isLoading(), allowEscapeKey: () => !TxDialog.isLoading(),
      preConfirm: async () => {
        try { return await api(endpoint + '/' + encodeURIComponent(item[idKey]), { method: 'DELETE' }); }
        catch (error) { TxDialog.showValidationMessage(esc(userErrorText(error))); return false; }
      },
    });
    if (!answer.isConfirmed) return;
    try { await refresh(answer.value); }
    catch (error) { showError(root, error); }
  };
  let dragged = null, saving = false;
  async function move(ids) {
    if (saving || ids.every((id,index) => id === items[index][idKey])) return;
    saving = true;
    try { await refresh(await api(endpoint + '/order', { method: 'PATCH', body: JSON.stringify({ ids }) })); }
    catch (error) { showError(root, error); }
    finally { saving = false; }
  }
  rows.ondragstart = event => {
    if (!event.target.closest('.navigation-drag')) return event.preventDefault();
    dragged = event.target.closest('[data-id]').dataset.id;
    event.dataTransfer.setData('text/plain', dragged);
    event.dataTransfer.effectAllowed = 'move';
  };
  rows.ondragend = () => { dragged = null; };
  rows.ondragover = event => { if (dragged) event.preventDefault(); };
  rows.ondrop = event => {
    const row = event.target.closest('[data-id]');
    if (!dragged || !row || row.dataset.id === dragged) return;
    event.preventDefault();
    const ids = items.map(item => item[idKey]).filter(id => id !== dragged);
    const box = row.getBoundingClientRect();
    ids.splice(ids.indexOf(row.dataset.id) + Number(event.clientY >= box.top + box.height / 2), 0, dragged);
    move(ids);
  };
  rows.onkeydown = async event => {
    if (!event.target.closest('.navigation-drag') || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    const id = event.target.closest('[data-id]').dataset.id, ids = items.map(item => item[idKey]);
    const index = ids.indexOf(id), target = index + (event.key === 'ArrowUp' ? -1 : 1);
    if (target < 0 || target >= ids.length) return;
    ids.splice(target, 0, ids.splice(index, 1)[0]);
    await move(ids);
    rows.querySelector(`[data-id="${CSS.escape(id)}"] .navigation-drag`)?.focus();
  };
  draw();
}

function spacesTab(root) {
  return navigationList(root, true);
}

function languageRow(item, isNew) {
  const code = String(item.code || ''),
    primary = code.toLowerCase() === 'en',
    canEdit = can('languages.edit'),
    canDelete = can('languages.delete');
  return (
    '<div class="language-admin-row" data-original-code="' +
    esc(isNew ? '' : code) +
    '"><label><span class="admin-label">' +
    t('Código', 'Code') +
    '</span><input class="settings-input" data-language-code maxlength="24" placeholder="NS" value="' +
    esc(code) +
    '" ' +
    (primary ? 'readonly' : '') +
    '></label><label><span class="admin-label">' +
    t('Nombre completo', 'Full name') +
    '</span><input class="settings-input" data-language-name maxlength="80" placeholder="Español" value="' +
    esc(item.name || '') +
    '"></label><div class="language-enabled-wrap"><label class="language-switch"><input type="checkbox" role="switch" data-language-enabled ' +
    (item.enabled ? 'checked ' : '') +
    (primary || (!canEdit && !(isNew && can('languages.create'))) ? 'disabled' : '') +
    '><span class="admin-label">' + t('Activo', 'Enabled') + '</span></label><label><input type="radio" name="wiki-fallback-language" data-language-fallback ' +
    ((item.fallback ?? (code === 'en' && !state.config.languageCatalog?.some(language => language.fallback))) ? 'checked ' : '') +
    (canEdit ? '' : 'disabled') +
    '> ' + t('Idioma de respaldo', 'Fallback language') + '</label></div><div class="language-actions"><button type="button" class="icon-button edit-language" data-code="' +
    esc(code) +
    '" title="' +
    (primary
      ? t('Idioma principal protegido', 'Primary language is protected')
      : t('Editar traducciones', 'Edit translations')) +
    '" ' +
    (primary || isNew || !canEdit ? 'disabled' : '') +
    '><i class="fa-solid ' +
    (primary ? 'fa-lock' : 'fa-pen') +
    '"></i></button>' +
    (primary || !canDelete
      ? '<span class="language-required-mark" title="' +
        t('Idioma principal obligatorio', 'Primary language cannot be removed') +
        '"><i class="fa-solid fa-lock"></i></span>'
      : '<button type="button" class="icon-button remove-language" title="' +
        t('Quitar idioma', 'Remove language') +
        '"><i class="fa-solid fa-trash"></i></button>') +
    '</div></div>'
  );
}
async function languagesTab(root) {
  const config = state.config;
  root.innerHTML = `<section class="admin-section languages-admin-section"><h2>${t('Idiomas', 'Languages')}</h2><p>${t('Administra los idiomas disponibles y edita sus traducciones de interfaz. El inglés siempre está disponible.', 'Manage available languages and edit their interface translations. English is always available.')}</p><div id="languageRows">${(config.languageCatalog || []).map((item) => languageRow(item, false)).join('')}</div><div class="language-admin-actions"><button class="secondary-button" id="addLanguage"><i class="fa-solid fa-plus"></i> ${t('Añadir idioma', 'Add language')}</button><button class="primary-button" id="saveLanguages"><i class="fa-solid fa-floppy-disk"></i> ${t('Guardar idiomas', 'Save languages')}</button></div></section>`;
  $('#addLanguage', root).hidden = !can('languages.create');
  $('#saveLanguages', root).hidden = !canAny(['languages.create', 'languages.edit', 'languages.delete']);
  if (!can('languages.edit'))
    $$('.language-admin-row', root).forEach((row) => {
      if (row.dataset.originalCode) {
        $('[data-language-code]', row).disabled = true;
        $('[data-language-name]', row).disabled = true;
      }
    });
  $('#addLanguage', root).onclick = () =>
    $('#languageRows', root).insertAdjacentHTML(
      'beforeend',
      languageRow({ code: '', name: '', enabled: false }, true),
    );
  $('#languageRows', root).onclick = async (event) => {
    const remove = event.target.closest('.remove-language');
    if (remove) {
      remove.closest('.language-admin-row').remove();
      return;
    }
    const edit = event.target.closest('.edit-language');
    if (edit && !edit.disabled) await editLanguageTranslations(edit.dataset.code);
  };
  $('#saveLanguages', root).onclick = async () => {
    try {
      const languages = $$('.language-admin-row', root).map((row) => ({
        code: $('[data-language-code]', row).value.trim(),
        name: $('[data-language-name]', row).value.trim(),
        enabled: $('[data-language-enabled]', row).checked,
        previousCode: row.dataset.originalCode || '',
        ...(can('languages.edit') ? { fallback: $('[data-language-fallback]', row).checked } : {}),
      }));
      if (languages.some((item) => !item.code || !item.name))
        throw validationError(
          t(
            'Completa el código y el nombre de cada idioma.',
            'Enter a code and full name for every language.',
          ),
        );
      await api('/api/admin/languages', { method: 'PUT', body: JSON.stringify({ languages }) });
      state.config = await api('/api/config');
      if (!state.config.languages.includes(state.lang)) {
        state.lang = state.config.languages.includes('en') ? 'en' : 'es';
        localStorage.setItem('wiki-language', state.lang);
        await loadTranslations(state.lang);
      }
      renderLanguageMenu();
      updateBrand();
      await adminView('languages');
      await notify({
        icon: 'success',
        title: t('Idiomas guardados.', 'Languages saved.'),
        confirmButtonText: t('Entendido', 'Got it'),
      });
    } catch (error) {
      showError($('#adminPanel'), error);
    }
  };
}
async function editLanguageTranslations(code) {
  try {
    const result = await api('/api/admin/languages/' + encodeURIComponent(code) + '/translations');
    const entries = Object.entries(result.translations);
    const html =
      '<div class="language-translation-editor">' +
      entries
        .map(
          ([key, value], index) =>
            '<label class="language-translation-field"><span>' +
            esc(key) +
            '</span><textarea data-translation-index="' +
            index +
            '" rows="' +
            (value.length > 140 ? 4 : 2) +
            '" maxlength="12000">' +
            esc(value) +
            '</textarea></label>',
        )
        .join('') +
      '</div>';
    const choice = await settledDialog({
      title: t('Editar traducciones', 'Edit translations') + ' · ' + esc(code),
      html,
      width: 'min(1000px, calc(100vw - 32px))',
      showCancelButton: true,
      buttonsStyling: false,
      customClass: {
        popup: 'wiki-dialog-popup language-editor-popup',
        title: 'wiki-dialog-title',
        htmlContainer: 'wiki-dialog-body language-editor-body',
        confirmButton: 'primary-button',
        cancelButton: 'secondary-button',
      },
      confirmButtonText: t('Guardar traducciones', 'Save translations'),
      cancelButtonText: t('Cancelar', 'Cancel'),
      preConfirm: () => {
        const translations = {};
        $$('[data-translation-index]', TxDialog.getHtmlContainer()).forEach(
          (input) => (translations[entries[Number(input.dataset.translationIndex)][0]] = input.value),
        );
        return translations;
      },
    });
    if (!choice.isConfirmed) return;
    await api('/api/admin/languages/' + encodeURIComponent(code) + '/translations', {
      method: 'PUT',
      body: JSON.stringify({ translations: choice.value }),
    });
    if (code.toLowerCase() === String(state.lang).toLowerCase()) await loadTranslations(state.lang);
    await notify({
      icon: 'success',
      title: t('Traducciones guardadas', 'Translations saved'),
      text: t('El archivo JSON del idioma se actualizó.', 'The language JSON file was updated.'),
      confirmButtonText: t('Entendido', 'Got it'),
    });
    if (code.toLowerCase() === String(state.lang).toLowerCase()) await adminView('languages');
  } catch (error) {
    showError($('#adminPanel'), error);
  }
}
function spaceLogoStatusMarkup(url) {
  const value = String(url || '');
  if (!/^\/media\/(?:[A-Za-z0-9_-]{16,96}|avatar_[1-9]\d{0,14}|site-(?:logo(?:-light|-dark)?|favicon|seo_image)(?:_[a-f0-9]{12})?|(?:category|space)-[a-z0-9][a-z0-9_-]{0,120})\.(png|jpg|gif|webp)$/.test(value))
    return (
      '<small class="space-logo-status">' +
      esc(t('Icono si no hay imagen', 'Icon used when no image')) +
      '</small>'
    );
  return (
    '<small class="space-logo-status"><img class="space-logo-preview" src="' +
    esc(value) +
    '" alt=""><a href="' +
    esc(value) +
    '" target="_blank" rel="noopener noreferrer">' +
    esc(value) +
    '</a></small>'
  );
}
function setSpaceLogoStatus(row, url) {
  const status = $('.space-logo-status', row);
  if (!status) return;
  const replacement = document.createElement('small');
  replacement.className = 'space-logo-status';
  if (/^\/media\/(?:[A-Za-z0-9_-]{16,96}|avatar_[1-9]\d{0,14}|site-(?:logo(?:-light|-dark)?|favicon|seo_image)(?:_[a-f0-9]{12})?|(?:category|space)-[a-z0-9][a-z0-9_-]{0,120})\.(png|jpg|gif|webp)$/.test(url || '')) {
    const image = document.createElement('img');
    image.className = 'space-logo-preview';
    image.src = url;
    image.alt = '';
    const link = document.createElement('a');
    link.href = url;
    link.textContent = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    replacement.append(image, link);
  } else replacement.textContent = url || t('Icono si no hay imagen', 'Icon used when no image');
  status.replaceWith(replacement);
}
function spaceRow(sp) {
  const imageMode = Boolean(sp.logo);
  return `<div class="space-admin-row" draggable="true"><button type="button" class="drag-handle space-drag-handle" draggable="true" aria-label="${t('Arrastrar espacio', 'Drag space')}" title="${t('Arrastrar para ordenar', 'Drag to reorder')}"><i class="fa-solid fa-grip-vertical"></i></button><label><span class="sr-only">URL</span><input class="settings-input" data-field="slug" placeholder="slug (ThJumpPads)" value="${esc(sp.slug)}"></label><label><span class="sr-only">${t('Nombre', 'Name')}</span><input class="settings-input" data-field="name" placeholder="${t('Nombre', 'Name')}" value="${esc(sp.name)}"></label><label><span class="admin-label">${t('Tipo de marca', 'Brand type')}</span><select class="settings-input" data-space-mode><option value="icon" ${imageMode ? '' : 'selected'}>${t('Insertar un ícono', 'Insert an icon')}</option><option value="image" ${imageMode ? 'selected' : ''}>${t('Subir una imagen', 'Upload an image')}</option></select></label><label class="space-icon-field" ${imageMode ? 'hidden' : ''}><span class="admin-label">${t('Ícono Font Awesome', 'Font Awesome icon')}</span><input class="settings-input" data-field="icon" placeholder="fa-solid fa-book-open" value="${esc(sp.icon || 'fa-solid fa-book-open')}"></label><label class="space-logo-upload" ${imageMode ? '' : 'hidden'}><span class="sr-only">${t('Logotipo del espacio', 'Space logo')}</span><input class="space-logo-hidden" data-field="logo" type="hidden" value="${esc(sp.logo || '')}" ${imageMode ? '' : 'disabled'}><input class="space-logo-file" type="file" accept="image/png,image/jpeg,image/gif,image/webp" aria-label="${t('Subir logotipo del espacio', 'Upload space logo')}" ${imageMode ? '' : 'disabled'}>${spaceLogoStatusMarkup(sp.logo)}</label><button class="icon-button remove-space" type="button" title="${t('Quitar', 'Remove')}"><i class="fa-solid fa-trash"></i></button></div>`;
}
function registeredUserRow(user, roles) {
  const primary = Boolean(user.isPrimaryAdmin),
    role = roles.find((item) => item.roleKey === user.role),
    verified = Boolean(user.verified_at);
  return `<div class="user-row"><div class="user-identity"><div class="user-avatar-cell">${userAvatarMarkup(user.avatar,user.username)}</div><div class="user-heading"><strong>${esc(user.username)}</strong><span class="role-badge" style="--role-color:${esc(role?.color || '#64748b')}">${esc(role?.name || user.role)}</span></div><div class="sidebar-version">${esc(user.email)}</div></div><span class="user-verification-badge ${verified ? 'is-verified' : 'is-pending'}">${verified ? t('Verificado', 'Verified') : t('Pendiente', 'Pending')}</span>${can('users.role') ? `<select class="settings-input role-select" data-id="${user.id}" ${primary || !verified ? 'disabled' : ''}>${roles.map((item) => `<option value="${esc(item.roleKey)}" ${item.roleKey === user.role ? 'selected' : ''}>${esc(item.name)}</option>`).join('')}</select>` : ''}${can('users.reset_password') ? `<button type="button" class="secondary-button reset-user-password" data-id="${user.id}" title="${t('Restablecer contraseña', 'Reset password')}" ${primary ? 'disabled' : ''}><i class="fa-solid fa-key"></i></button>` : ''}${can('users.delete') ? `<button type="button" class="danger-button delete-user" data-id="${user.id}" title="${t('Eliminar cuenta', 'Delete account')}" ${primary ? 'disabled' : ''}><i class="fa-solid fa-trash"></i></button>` : ''}</div>`;
}
async function createUserTab(root) {
  const { roles, canEnableUser } = await api('/api/admin/users/creation-options');
  if (!root.isConnected) return;
  $('#adminPanel h1').textContent = t('Agregar usuario', 'Add user');
  root.innerHTML = `<form id="createUserForm" class="create-user-form" method="post">
    <section class="admin-section" aria-labelledby="createUserIdentity">
      <h2 id="createUserIdentity">${t('Datos de la cuenta', 'Account details')}</h2>
      <div class="proxy-fields">
        <label><span class="admin-label">${t('Nombre de usuario', 'Username')}</span><input class="settings-input" name="username" autocomplete="off" minlength="2" maxlength="60" required></label>
        <label><span class="admin-label">${t('Nombre completo (opcional)', 'Full name (optional)')}</span><input class="settings-input" name="fullName" autocomplete="off" maxlength="120"></label>
        <label><span class="admin-label">${t('Correo electrónico', 'Email address')}</span><input class="settings-input" type="email" name="email" autocomplete="off" maxlength="254" required></label>
      </div>
    </section>
    <section class="admin-section" aria-labelledby="createUserCredentials">
      <h2 id="createUserCredentials">${t('Contraseña', 'Password')}</h2>
      <label class="admin-label" for="createUserPassword">${t('Contraseña inicial', 'Initial password')}</label>
      <div class="create-user-password">
        <input class="settings-input" id="createUserPassword" name="password" type="password" autocomplete="new-password" aria-describedby="createUserPasswordHelp" minlength="8" maxlength="72" required>
        <button type="button" class="secondary-button" id="generateUserPassword">${t('Generar contraseña', 'Generate password')}</button>
      </div>
      <p id="createUserPasswordHelp">${t('Usa al menos 8 caracteres e incluye mayúsculas, minúsculas, un número y un símbolo.', 'Use at least 8 characters, including uppercase and lowercase letters, a number, and a symbol.')}</p>
      <label class="category-open-default"><input name="mustChangePassword" type="checkbox" role="switch" checked> ${t('Exigir cambio de contraseña al iniciar sesión', 'Require password change at sign-in')}</label>
    </section>
    <section class="admin-section" aria-labelledby="createUserRole">
      <h2 id="createUserRole">${t('Rol', 'Role')}</h2>
      <label><span class="admin-label">${t('Selecciona un rol', 'Select a role')}</span>
        <select class="settings-input" name="roleKey" required>
          <option value="" selected disabled>${t('Selecciona un rol', 'Select a role')}</option>
          ${roles.map(role => `<option value="${esc(role.roleKey)}">${esc(role.name)}</option>`).join('')}
        </select>
      </label>
      <label class="category-open-default"><input name="enableUser" type="checkbox" role="switch" aria-describedby="createUserActivationHelp" ${canEnableUser ? '' : 'disabled'}> ${t('Usuario habilitado', 'User enabled')}</label>
      <p id="createUserActivationHelp">${t('Requiere verificación por correo (SMTP).', 'Requires email verification (SMTP).')}</p>
    </section>
    <div class="create-user-actions">
      <button type="button" class="secondary-button" id="cancelCreateUser">${t('Cancelar', 'Cancel')}</button>
      <button type="submit" class="primary-button" ${roles.length ? '' : 'disabled'}>${t('Crear usuario', 'Create user')}</button>
    </div>
  </form>`;
  const form = $('#createUserForm', root);
  const password = form.elements.password;
  const activation = form.elements.enableUser;
  activation.onchange = () => {
    $('#createUserActivationHelp', form).textContent = activation.checked
      ? t('Puede iniciar sesión sin verificar el correo.', 'Can sign in without email verification.')
      : t('Requiere verificación por correo (SMTP).', 'Requires email verification (SMTP).');
  };
  const submit = $('button[type="submit"]', form);
  const cancel = $('#cancelCreateUser', form);
  $('#generateUserPassword', form).onclick = () => {
    const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnopqrstuvwxyz', '23456789', '!@#$%&*'];
    const random = crypto.getRandomValues(new Uint32Array(24));
    password.value = Array.from(random, (value, index) => {
      const chars = sets[index % sets.length];
      return chars[Math.floor(value * chars.length / 2 ** 32)];
    }).join('');
    password.type = 'text';
    password.focus();
    password.select();
  };
  cancel.onclick = () => adminView('users');
  form.onsubmit = async event => {
    event.preventDefault();
    if (submit.disabled) return;
    const fields = form.elements;
    submit.disabled = true;
    cancel.disabled = true;
    try {
      const created = await api('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          username: fields.username.value,
          fullName: fields.fullName.value,
          email: fields.email.value,
          password: password.value,
          mustChangePassword: fields.mustChangePassword.checked,
          enableUser: activation.checked,
          roleKey: fields.roleKey.value,
        }),
      });
      if (!root.isConnected) return;
      state.userPage = 1;
      await adminView('users', { replaceUrl: true });
      notify({
        icon: 'success',
        title: created.enabled
          ? t('Usuario creado y habilitado', 'User created and enabled')
          : t('Usuario creado. Deberá verificar su correo al iniciar sesión.', 'User created. Email verification is required at sign-in.'),
      });
    } catch (error) {
      if (root.isConnected) showError(root, error);
    } finally {
      submit.disabled = false;
      cancel.disabled = false;
    }
  };
}

async function usersTab(root) {
  const enabled = Boolean(state.config.registrationEnabled),
    validation = state.config.registrationValidation,
    canList = canAny(['users.create', 'users.edit', 'users.delete', 'users.reset_password', 'users.role']);
  let users = [],
    roles = [];
  if (canList) {
    const result = await api('/api/admin/users');
    users = result.users;
    roles = result.roles;
  }
  const registrationSection = can('users.registration')
    ? `<section class="admin-section"><h2>${t('Registro de usuarios', 'User registration')}</h2><p>${t('Permite que las personas creen una cuenta desde la página de registro.', 'Allow people to create an account from the registration page.')}</p><label class="category-open-default"><input id="registrationEnabled" type="checkbox" role="switch" ${enabled ? 'checked' : ''}> ${t('Permitir registros públicos', 'Allow public registration')}</label><label class="category-open-default"><input id="requireRegistrationValidation" type="checkbox" role="switch" ${validation?.required ? 'checked' : ''} ${validation?.smtpAvailable ? '' : 'disabled'}> ${t('Requerir validación de cuenta', 'Require account validation')}</label><button class="primary-button" id="saveRegistration">${t('Guardar configuración', 'Save setting')}</button></section>`
    : '';
  const userRows = canList
    ? `<section class="admin-section"><div class="section-heading"><div><h2>${t('Usuarios registrados', 'Registered users')}</h2><p>${t('Administra roles y cuentas de usuarios.', 'Manage user roles and accounts.')}</p></div>${can('users.create') ? `<button type="button" class="primary-button" id="addRegisteredUser"><i class="fa-solid fa-plus" aria-hidden="true"></i> ${t('Agregar usuario', 'Add user')}</button>` : ''}</div>${
        users.length
          ? users.map((user) => registeredUserRow(user, roles)).join('')
          : '<div class="empty-state">' + t('No hay usuarios.', 'No users yet.') + '</div>'
      }<nav class="user-pagination" aria-label="${t('Páginas de usuarios', 'User pages')}"></nav></section>`
    : '';
  root.innerHTML = registrationSection + userRows;
  if (can('users.create'))
    $('#addRegisteredUser', root).onclick = () => adminView('users', { editor: { action: 'new' } });
  if (canList && users.length) {
    const rows = $$('.user-row', root), pager = $('.user-pagination', root),
      total = Math.ceil(rows.length / 15);
    let current = Math.min(Math.max(1, state.userPage || 1), total);
    const renderPager = () => {
      state.userPage = current;
      rows.forEach((row, index) => { row.hidden = Math.floor(index / 15) !== current - 1; });
      TxPagination.render(pager, current, total, 'data-user-page', {
        previous: t('Anterior', 'Previous'),
        next: t('Siguiente', 'Next'),
        page: t('Página', 'Page'),
      });
    };
    pager.onclick = (event) => {
      const button = event.target.closest('[data-user-page]');
      if (!button || button.disabled) return;
      current = Number(button.dataset.userPage);
      renderPager();
    };
    renderPager();
  }
  if (can('users.registration'))
    $('#saveRegistration', root).onclick = async () => {
      try {
        const result = await api('/api/admin/settings/registration', {
          method: 'PUT',
          body: JSON.stringify({ enabled: $('#registrationEnabled', root).checked, requireValidation: $('#requireRegistrationValidation', root).checked }),
        });
        state.config.registrationEnabled = result.registrationEnabled;
        if (validation) validation.required = $('#requireRegistrationValidation', root).checked;
        await notify({
          icon: 'success',
          title: t('Configuración guardada', 'Settings saved'),
          confirmButtonText: t('Entendido', 'Got it'),
        });
      } catch (error) {
        showError($('#adminPanel'), error);
      }
    };
  $$('.role-select', root).forEach(
    (select) =>
      (select.onchange = async () => {
        const selectedRole = select.value,
          isSelf = Number(select.dataset.id) === Number(state.user.id);
        try {
          const updated = await api(`/api/admin/users/${select.dataset.id}/role`, {
            method: 'PATCH',
            body: JSON.stringify({ roleKey: selectedRole }),
          });
          if (isSelf) {
            state.user = updated.user;
            state.csrf = updated.csrfToken;
            setAuthLink();
          }
          await notify({
            icon: 'success',
            title: t('Rol actualizado', 'Role updated'),
            confirmButtonText: t('Entendido', 'Got it'),
          });
          if (
            isSelf &&
            !canAny([
              'pages.create_edit',
              'pages.delete',
              'categories.create_edit',
              'categories.delete',
              'settings.identity',
              'settings.support',
              'settings.seo',
              'settings.sidebar_label',
              'languages.create',
              'languages.edit',
              'languages.delete',
              'spaces.create',
              'spaces.edit',
              'spaces.delete',
              'users.registration',
              'users.create',
              'users.edit',
              'users.delete',
              'users.role',
              'users.reset_password',
              'reverse_proxy.configure',
              'smtp.configure',
              'roles.manage',
              'backups.import',
              'backups.export',
              'backups.schedule',
              'captcha.configure',
              'updates.install',
              'logs.view',
              'header_links.create_edit',
              'header_links.delete',
            ])
          )
            location.assign('/');
          else await adminView('users');
        } catch (error) {
          showError($('#adminPanel'), error);
        }
      }),
  );
  $$('.delete-user', root).forEach(
    (button) =>
      (button.onclick = async () => {
        const user = users.find((item) => String(item.id) === button.dataset.id),
          choice = await settledDialog({
            icon: 'warning',
            title: t('¿Eliminar esta cuenta permanentemente?', 'Permanently delete this account?'),
            text: t(
              'Se eliminarán la cuenta y sus sesiones. Esta acción no se puede deshacer.',
              'The account and its sessions will be deleted. This action cannot be undone.',
            ),
            showCancelButton: true,
            confirmButtonText: t('Eliminar cuenta', 'Delete account'),
            cancelButtonText: t('Cancelar', 'Cancel'),
            reverseButtons: true,
          });
        if (!choice.isConfirmed) return;
        try {
          await api(`/api/admin/users/${button.dataset.id}`, { method: 'DELETE' });
          await notify({
            icon: 'success',
            title: t('Cuenta eliminada', 'Account deleted'),
            text: user?.username || '',
            confirmButtonText: t('Entendido', 'Got it'),
          });
          if (Number(button.dataset.id) === Number(state.user.id)) {
            state.user = null;
            state.csrf = '';
            location.assign('/');
          } else await adminView('users');
        } catch (error) {
          showError($('#adminPanel'), error);
        }
      }),
  );
  $$('.reset-user-password', root).forEach(
    (button) =>
      (button.onclick = async () => {
        const user = users.find((item) => String(item.id) === button.dataset.id),
          choice = await settledDialog({
            icon: 'warning',
            title: t('¿Enviar contraseña temporal?', 'Send a temporary password?'),
            text:
              t(
                'Se enviará una contraseña temporal al correo de esta cuenta y será válida durante una hora.',
                'A temporary password will be sent to this account email and will be valid for one hour.',
              ) +
              ' ' +
              esc(user?.email || ''),
            showCancelButton: true,
            confirmButtonText: t('Enviar contraseña', 'Send password'),
            cancelButtonText: t('Cancelar', 'Cancel'),
            reverseButtons: true,
          });
        if (!choice.isConfirmed) return;
        try {
          await api(`/api/admin/users/${button.dataset.id}/reset-password`, { method: 'POST', body: '{}' });
          await notify({
            icon: 'success',
            title: t('Correo de restablecimiento en cola', 'Reset email queued'),
            text: t(
              'Se enviará la contraseña temporal al usuario; deberá cambiarla al iniciar sesión.',
              'The temporary password email is queued; the user must change it after signing in.',
            ),
            confirmButtonText: t('Entendido', 'Got it'),
          });
        } catch (error) {
          showError($('#adminPanel'), error);
        }
      }),
  );
}
async function logsTab(root) {
  root.innerHTML = `<section class="admin-section audit-log-section"><div class="audit-log-heading"><div><h2>${t('Registro de actividad', 'Activity log')}</h2><p>${t('Consulta los cambios administrativos registrados. Se muestran 10 eventos por página.', 'Review recorded administrative changes. Each page shows 10 events.')}</p></div><div class="audit-log-search"><label class="sr-only" for="auditLogSearch">${t('Buscar por usuario o acción', 'Search by user or action')}</label><input class="settings-input" id="auditLogSearch" type="search" maxlength="100" placeholder="${t('Ingrese una búsqueda', 'Enter a search')}"><button class="primary-button" id="auditLogSearchButton" type="button" aria-label="${t('Buscar registros', 'Search logs')}"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i></button></div></div><div class="audit-log-count" id="auditLogCount" aria-live="polite"></div><div class="audit-log-table-wrap"><table class="audit-log-table"><thead><tr><th scope="col">${t('N.º de registro', 'Log #')}</th><th scope="col">${t('Fecha y hora', 'Date and time')}</th><th scope="col">${t('Usuario', 'User')}</th><th scope="col">${t('Acción realizada', 'Action')}</th></tr></thead><tbody id="auditLogRows"></tbody></table></div><nav class="audit-log-pagination" id="auditLogPagination" aria-label="${t('Páginas de registros', 'Log pages')}"></nav></section>`;
  const searchInput = $('#auditLogSearch', root),
    rows = $('#auditLogRows', root),
    pager = $('#auditLogPagination', root),
    count = $('#auditLogCount', root);
  let currentPage = 1,
    totalPages = 1,
    searchTerm = '';
  const formatAction = (log) => {
    const label = actionNames[log.actionKey] || actionNames['admin.change'];
    if (log.actionKey === 'captcha.enabled')
      return `${t(label[0], label[1])} ${esc(log.detail)}.`;
    const detail = log.detail ? `: “${esc(log.detail)}”` : '';
    return `${t(label[0], label[1])}${detail}.`;
  };
  const renderPager = () => {
    TxPagination.render(pager, currentPage, totalPages, 'data-log-page', {
      previous: t('Anterior', 'Previous'),
      next: t('Siguiente', 'Next'),
      page: t('Página', 'Page'),
    });
  };
  const load = async (page = currentPage) => {
    const result = await api(`/api/admin/logs?page=${page}&search=${encodeURIComponent(searchTerm)}`);
    currentPage = result.page;
    totalPages = Math.max(1, Number(result.totalPages) || 1);
    count.textContent = t(`${result.total} registros`, `${result.total} records`);
    rows.innerHTML = result.logs.length
      ? result.logs.map((log) => {
          const date = new Date(log.occurredAt),
            formattedDate = Number.isNaN(date.getTime())
              ? t('Fecha no disponible', 'Date unavailable')
              : new Intl.DateTimeFormat(state.lang, { dateStyle: 'medium', timeStyle: 'short', timeZone: state.config.site.timeZone }).format(date);
          return `<tr><td>${Number(log.id)}</td><td><time datetime="${esc(log.occurredAt)}">${esc(formattedDate)}</time></td><td>${esc(log.username)}</td><td>${formatAction(log)}</td></tr>`;
        }).join('')
      : `<tr><td class="audit-log-empty" colspan="4">${t('No hay registros para mostrar.', 'No log entries to display.')}</td></tr>`;
    renderPager();
  };
  $('#auditLogSearchButton', root).onclick = async () => {
    searchTerm = searchInput.value.trim();
    try { await load(1); } catch (error) { showError($('#adminPanel'), error); }
  };
  searchInput.addEventListener('keydown', event => {
    if (event.key === 'Enter') event.preventDefault();
  });
  pager.onclick = async (event) => {
    const button = event.target.closest('[data-log-page]');
    if (!button || button.disabled) return;
    try { await load(Number(button.dataset.logPage)); } catch (error) { showError($('#adminPanel'), error); }
  };
  try { await load(1); } catch (error) { showError($('#adminPanel'), error); }
}
async function jobsTab(root) {
  root.innerHTML = `<section class="admin-section audit-log-section jobs-section"><div class="audit-log-heading"><div><h2>${t('Trabajos del servidor', 'Server jobs')}</h2><p>${t('Consulta los trabajos de la cola del servidor y su estado. Se muestran 10 trabajos por página.', 'Review server queue jobs and their status. Each page shows 10 jobs.')}</p></div><div class="audit-log-search"><label class="sr-only" for="jobsSearch">${t('Buscar por ID, estado, categoría o acción', 'Search by ID, status, category, or action')}</label><input class="settings-input" id="jobsSearch" type="search" maxlength="100" placeholder="${t('Buscar trabajos', 'Search jobs')}"><button class="primary-button" id="jobsSearchButton" type="button" aria-label="${t('Buscar trabajos', 'Search jobs')}"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i></button></div></div><div class="audit-log-count" id="jobsCount" aria-live="polite"></div><div class="audit-log-table-wrap"><table class="audit-log-table jobs-table"><thead><tr><th scope="col">ID</th><th scope="col">${t('Fecha y hora', 'Date and time')}</th><th scope="col">${t('Estado', 'Status')}</th><th scope="col">${t('Categoría', 'Category')}</th><th scope="col">${t('Acción', 'Action')}</th><th scope="col">${t('Intentos', 'Attempts')}</th><th scope="col">${t('Acciones', 'Actions')}</th></tr></thead><tbody id="jobsRows"></tbody></table></div><nav class="audit-log-pagination" id="jobsPagination" aria-label="${t('Páginas de trabajos', 'Job pages')}"></nav></section>`;
  const searchInput = $('#jobsSearch', root),
    rows = $('#jobsRows', root),
    pager = $('#jobsPagination', root),
    count = $('#jobsCount', root);
  let currentPage = 1,
    totalPages = 1,
    searchTerm = '';
  const renderPager = () => {
    TxPagination.render(pager, currentPage, totalPages, 'data-job-page', {
      previous: t('Anterior', 'Previous'),
      next: t('Siguiente', 'Next'),
      page: t('Página', 'Page'),
    });
  };
  const statusName = (status) => ({
    success: t('Success', 'Success'), queued: t('Queued', 'Queued'), error: t('Error', 'Error'), running: t('Running', 'Running'),
  })[status] || t('Desconocido', 'Unknown');
  const formatCategory = (category) => category === 'Backups' ? t('Copias de seguridad', 'Backups') : category;
  const formatAction = (action) => ({
    'Send email': t('Enviar correo', 'Send email'),
    'Create scheduled backup': t('Crear copia de seguridad programada', 'Create scheduled backup'),
    'Create manual backup': t('Crear copia de seguridad manual', 'Create manual backup'),
    'Create backup': t('Crear copia de seguridad', 'Create backup'),
    'Execute system task': t('Ejecutar tarea del sistema', 'Execute system task'),
  })[action] || t('Ejecutar trabajo del servidor', 'Run server job');
  let shownJobs = [];
  const load = async (page = currentPage) => {
    const result = await api(`/api/admin/jobs?page=${page}&search=${encodeURIComponent(searchTerm)}`);
    currentPage = result.page;
    totalPages = Math.max(1, Number(result.totalPages) || 1);
    count.textContent = t(`${result.total} trabajos`, `${result.total} jobs`);
    shownJobs = result.jobs;
    rows.innerHTML = result.jobs.length
      ? result.jobs.map((job) => {
          const date = new Date(job.createdAt),
            formattedDate = Number.isNaN(date.getTime())
              ? t('Fecha no disponible', 'Date unavailable')
              : new Intl.DateTimeFormat(state.lang === 'es' ? 'es-EC' : 'en-US', {
                  dateStyle: 'medium', timeStyle: 'short', timeZone: result.timeZone || 'America/Guayaquil',
                }).format(date),
            id = Number(job.id),
            details = t('Detalles', 'Details'),
            retry = t('Reintentar', 'Retry'),
            mayRetry = job.status === 'error' && job.retryable &&
              can(job.category === 'SMTP' ? 'smtp.configure' : 'backups.schedule'),
            retryButton = mayRetry ? `<button type="button" class="jobs-view-error" data-job-retry="${id}" aria-label="${retry}" title="${retry}"><i class="fa-solid fa-rotate-right" aria-hidden="true"></i></button>` : '',
            detailButton = `<button type="button" class="jobs-view-error" data-job-details="${id}" aria-label="${details}" title="${details}"><i class="fa-solid fa-eye" aria-hidden="true"></i></button>`;
          return `<tr><td>${id}</td><td><time datetime="${esc(job.createdAt)}">${esc(formattedDate)}</time></td><td><span class="job-status-badge job-status-${esc(job.status)}">${esc(statusName(job.status))}</span></td><td>${esc(formatCategory(job.category))}</td><td>${esc(formatAction(job.action))}</td><td>${Number(job.attempts) || 0}</td><td>${retryButton}${detailButton}</td></tr>`;
        }).join('')
      : `<tr><td class="audit-log-empty" colspan="7">${t('No hay trabajos para mostrar.', 'No jobs to display.')}</td></tr>`;
    renderPager();
  };
  const showJobDetails = job => TxDialog.fire({
    title: t('Detalles del trabajo', 'Job details'),
    html: `<dl><dt>ID</dt><dd>${Number(job.id)}</dd><dt>${t('Estado', 'Status')}</dt><dd>${esc(statusName(job.status))}</dd><dt>${t('Intentos', 'Attempts')}</dt><dd>${Number(job.attempts) || 0}</dd><dt>${t('Acción', 'Action')}</dt><dd>${esc(formatAction(job.action))}</dd>${job.status === 'error' ? `<dt>${t('Código de error', 'Error code')}</dt><dd><code>${esc(/^[A-Z][A-Z0-9_]{1,99}$/.test(job.errorCode) ? job.errorCode : 'JOB_FAILED')}</code></dd>` : ''}</dl>`,
    confirmButtonText: t('Cerrar', 'Close'),
  });
  $('#jobsSearchButton', root).onclick = async () => {
    searchTerm = searchInput.value.trim();
    try { await load(1); } catch (error) { showError($('#adminPanel'), error); }
  };
  searchInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') event.preventDefault();
  });
  pager.onclick = async (event) => {
    const button = event.target.closest('[data-job-page]');
    if (!button || button.disabled) return;
    try { await load(Number(button.dataset.jobPage)); } catch (error) { showError($('#adminPanel'), error); }
  };
  rows.onclick = async event => {
    const button = event.target.closest('[data-job-details], [data-job-retry]');
    if (!button || button.disabled) return;
    const job = shownJobs.find(item => Number(item.id) === Number(button.dataset.jobDetails || button.dataset.jobRetry));
    if (!job) return;
    if (button.dataset.jobDetails) return showJobDetails(job);
    button.disabled = true;
    try {
      await api('/api/admin/jobs/' + Number(job.id) + '/retry', { method: 'POST' });
      await load();
    } catch (error) {
      showError(root, error);
      button.disabled = false;
    }
  };
  try { await load(1); } catch (error) { showError($('#adminPanel'), error); }
}

const ROLE_PERMISSION_GROUPS = [
  ['account', 'Cuenta', 'Account', [
    ['account.avatar', 'Subir foto de perfil', 'Upload profile picture'],
    ['account.username', 'Cambiar nombre de usuario', 'Change username'],
    ['account.full_name', 'Cambiar nombre completo', 'Change full name'],
    ['account.email', 'Cambiar correo electrónico', 'Change email address'],
  ]],
  ['public_profile', 'Perfil público', 'Public profile', [
    ['account.biography', 'Cambiar biografía', 'Change biography'],
  ]],
  ['account_connections', 'Conexiones', 'Connections', [
    ['account.connections', 'Conectar cuentas de terceros', 'Connect third-party accounts'],
  ]],
  ['account_security', 'Seguridad', 'Security', [
    ['account.two_factor', 'Habilitar la verificación en dos pasos', 'Enable two-factor authentication'],
    ['account.passkeys', 'Agregar llaves de acceso', 'Add passkeys'],
  ]],

  [
    'pages',
    'Sección de páginas wiki',
    'Wiki page section',
    [
      ['pages.create_edit', 'Crear y editar páginas', 'Create and edit pages'],
      ['pages.delete', 'Eliminar páginas', 'Delete pages'],
    ],
  ],
  [
    'categories',
    'Sección de categorías',
    'Categories section',
    [
      ['categories.create_edit', 'Crear y editar categorías', 'Create and edit categories'],
      ['categories.delete', 'Eliminar categorías', 'Delete categories'],
    ],
  ],
  [
    'header-links',
    'Enlaces del encabezado',
    'Header Links',
    [
      ['header_links.create_edit', 'Crear y editar enlaces del encabezado', 'Create and edit header links'],
      ['header_links.delete', 'Eliminar enlaces del encabezado', 'Delete header links'],
    ],
  ],
  [
    'settings',
    'Ajustes generales',
    'General settings',
    [
      ['settings.identity', 'Cambiar nombre, logotipo y favicon', 'Change site name, logo, and favicon'],
      ['settings.support', 'Cambiar el bloque de soporte', 'Change support card'],
      ['settings.seo', 'Cambiar ajustes de SEO', 'Change SEO settings'],
      ['settings.sidebar_label', 'Cambiar contenido del pie de página', 'Change footer content'],
      ['spaces.create', 'Crear espacios de documentación', 'Create documentation spaces'],
      ['spaces.edit', 'Editar espacios de documentación', 'Edit documentation spaces'],
      ['spaces.delete', 'Eliminar espacios de documentación', 'Delete documentation spaces'],
    ],
  ],
  [
    'languages',
    'Idiomas',
    'Languages',
    [
      ['languages.create', 'Crear idiomas', 'Create languages'],
      ['languages.edit', 'Editar idiomas', 'Edit languages'],
      ['languages.delete', 'Eliminar idiomas', 'Delete languages'],
    ],
  ],
  [
    'users',
    'Usuarios',
    'Users',
    [
      ['users.create', 'Crear usuarios', 'Create users'],
      ['users.registration', 'Cambiar el registro de usuarios', 'Change user registration'],
      ['users.edit', 'Ver usuarios registrados', 'View registered users'],
      ['users.delete', 'Eliminar cuentas', 'Delete accounts'],
      ['users.role', 'Cambiar roles de usuario', 'Change user roles'],
      ['users.reset_password', 'Restablecer contraseñas', 'Reset passwords'],
    ],
  ],
  [
    'proxy',
    'Proxy inverso',
    'Reverse Proxy',
    [['reverse_proxy.configure', 'Configurar Reverse Proxy', 'Configure Reverse Proxy']],
  ],
  [
    'roles',
    'Roles',
    'Roles',
    [['roles.manage', 'Crear, editar y eliminar roles', 'Create, edit, and delete roles'], ['connections.manage', 'Configurar conexiones OAuth', 'Configure OAuth connections']],
  ],
  [
    'captcha',
    'Protección de Captcha',
    'Captcha protection',
    [['captcha.configure', 'Configurar Captcha', 'Configure Captcha']],
  ],
  [
    'backups',
    'Copias de seguridad',
    'Backups',
    [
      ['backups.import', 'Importar backup', 'Import backups'],
      ['backups.export', 'Exportar backups', 'Export backups'],
      ['backups.schedule', 'Editar CRON y retención', 'Edit backup schedule and retention'],
    ],
  ],
  [
    'updates',
    'Actualizaciones',
    'Updates',
    [['updates.install', 'Instalar paquetes de actualización', 'Install update packages']],
  ],
  [
    'logs',
    'Registros',
    'Logs',
    [['logs.view', 'Ver registros de actividad', 'View activity logs']],
  ],
  [
    'themes',
    'Temas',
    'Themes',
    [['themes.manage', 'Instalar y administrar temas', 'Install and manage themes']],
  ],
];
function headerLinksTab(root) {
  return navigationList(root, false);
}
function roleEditorRow(role, expanded = false) {
  const permissions = Array.isArray(role.permissions) ? role.permissions.filter((permission) => rolePermissionKeys.includes(permission)) : [],
    system = Boolean(role.isSystem),
    baseUser = role.roleKey === 'user',
    rowId = esc(role.roleKey || ''),
    name = esc(role.name || t('Nuevo rol', 'New role')),
    color = /^#[0-9a-fA-F]{6}$/.test(role.color || '') ? role.color : '#64748b';
  const descriptions = {
    pages: t(
      'Permisos para crear, editar y quitar páginas.',
      'Permissions to create, edit, and remove pages.',
    ),
    categories: t(
      'Controla la estructura de navegación de la wiki.',
      'Controls the wiki navigation structure.',
    ),
    settings: t(
      'Identidad, soporte, SEO, pie de página y espacios.',
      'Identity, support, SEO, footer, and documentation spaces.',
    ),
    languages: t('Administración de idiomas y traducciones.', 'Manage languages and translations.'),
    users: t(
      'Registro, cuentas, roles y recuperación de contraseña.',
      'Registration, accounts, roles, and password recovery.',
    ),
    proxy: t(
      'Cabeceras confiables y configuración de proxy inverso.',
      'Trusted headers and reverse proxy configuration.',
    ),
    smtp: t('Acceso a la configuración del servidor de correo.', 'Access to mail server settings.'),
    roles: t('Administración de roles y permisos.', 'Role and permission administration.'),
    backups: t(
      'Importación, exportación y programación de copias.',
      'Backup import, export, and scheduling.',
    ),
    captcha: t('Configuración de Captcha y sus claves.', 'Configure Captcha and its keys.'),
    updates: t(
      'Instala paquetes de actualización firmados.',
      'Install signed update packages.',
    ),
    logs: t('Consulta el historial de cambios administrativos.', 'Review administrative change history.'),
    themes: t('Instala, activa, configura y elimina temas de la wiki.', 'Install, activate, configure, and remove wiki themes.'),
  };
  return `<article class="role-editor-card" data-role-key="${rowId}" data-system="${system}"><div class="role-line"><div class="role-line-identity"><span class="role-badge role-line-badge" style="--role-color:${esc(color)}">${name}</span>${system ? `<span class="role-system-lock"><i class="fa-solid fa-lock"></i> ${t('Rol del sistema', 'System role')}</span>` : ''}</div><div class="role-line-actions"><button type="button" class="secondary-button edit-role" aria-expanded="${expanded}"><i class="fa-solid fa-pen"></i> ${t('Editar', 'Edit')}</button>${system ? '' : `<button type="button" class="danger-button remove-role"><i class="fa-solid fa-trash"></i></button>`}</div></div><div class="role-edit-panel" ${expanded ? '' : 'hidden'}><div class="role-editor-fields"><label><span class="admin-label">${t('Nombre del rol', 'Role name')}</span><input class="settings-input" data-role-name maxlength="80" value="${esc(role.name || '')}"></label><label><span class="admin-label">${t('Color del badge', 'Badge color')}</span><input type="color" data-role-color value="${esc(color)}"></label><span class="role-badge role-preview" style="--role-color:${esc(color)}">${name}</span></div>${baseUser ? '' : `<label class="role-permission-all"><input type="checkbox" role="switch" data-permission-all ${permissions.length === rolePermissionKeys.length ? 'checked' : ''} ${system ? 'disabled' : ''}><strong>${t('Todos los permisos', 'All permissions')}</strong></label><label class="role-permission-admin-view"><input type="checkbox" role="switch" data-permission="site.view_private" ${permissions.includes('site.view_private') ? 'checked' : ''} ${system ? 'disabled' : ''}><strong>${t('Ignorar privatización', 'Bypass site privacy')}</strong></label><label class="role-permission-admin-view"><input type="checkbox" role="switch" data-permission="admin.view" ${permissions.includes('admin.view') ? 'checked' : ''} ${system ? 'disabled' : ''}><span><strong>${t('Ver panel de administrador', 'View administrator panel')}</strong><small>${t('Mostrar el engranaje y permitir el acceso al panel.', 'Show the gear and allow access to the admin panel.')}</small></span></label>`}<div class="role-permissions">${ROLE_PERMISSION_GROUPS.filter(group => !baseUser || group[3].every(([permission]) => permission.startsWith('account.'))).map(
    ([key, es, en, items]) => {
      const checked = items.every(([permission]) => permissions.includes(permission));
      return `<fieldset class="role-permission-group"><legend><label><input type="checkbox" role="switch" data-permission-group="${key}" ${checked ? 'checked' : ''} ${system && !baseUser ? 'disabled' : ''}> ${t(es, en)}</label></legend><p class="role-permission-description">${descriptions[key] || ''}</p>${items.map(([permission, labelEn, labelEs]) => `<label class="role-permission-item"><input type="checkbox" role="switch" data-permission="${permission}" ${permissions.includes(permission) ? 'checked' : ''} ${system && !baseUser ? 'disabled' : ''}><span>${t(labelEn, labelEs)}</span></label>`).join('')}</fieldset>`;
    },
  ).join('')}</div></div></article>`;
}
async function rolesTab(root) {
  const result = await api('/api/admin/roles');
  const roles = result.roles;
  root.innerHTML = `<section class="admin-section roles-intro"><h2>${t('Roles y permisos', 'Roles and permissions')}</h2><p>${t('Cada rol ocupa una fila. Edita sus permisos por secciones y configura el color de su badge. Administrator conserva todos los permisos.', 'Roles appear in a compact list. Edit permissions by section and set the badge color. Administrator keeps every permission.')}</p><p>${t('SMTP solo está disponible para la cuenta administradora principal y no puede concederse mediante roles.', 'SMTP is available only to the primary administrator and cannot be granted through roles.')}</p><div id="roleRows" class="role-list">${roles.map((role) => roleEditorRow(role)).join('')}</div><div class="role-actions"><button type="button" class="secondary-button" id="addRole"><i class="fa-solid fa-plus"></i> ${t('Añadir rol', 'Add role')}</button><button type="button" class="primary-button" id="saveRoles"><i class="fa-solid fa-floppy-disk"></i> ${t('Guardar roles', 'Save roles')}</button></div></section>`;
  const rows = $('#roleRows', root);
  $('#addRole', root).onclick = () => {
    const wrapper = document.createElement('div');
    wrapper.innerHTML = roleEditorRow(
      { roleKey: '', name: '', color: '#64748b', permissions: [], isSystem: false },
      true,
    );
    const card = wrapper.firstElementChild;
    rows.append(card);
    $('[data-role-name]', card).focus();
  };
  rows.onclick = async (event) => {
    const edit = event.target.closest('.edit-role');
    if (edit) {
      const panel = $('.role-edit-panel', edit.closest('.role-editor-card'));
      panel.hidden = !panel.hidden;
      edit.setAttribute('aria-expanded', String(!panel.hidden));
      return;
    }
    const remove = event.target.closest('.remove-role');
    if (!remove) return;
    const choice = await settledDialog({
      icon: 'warning',
      title: t('¿Quitar este rol?', 'Remove this role?'),
      text: t(
        'El cambio se aplicará al guardar los roles.',
        'This change will take effect when you save the roles.',
      ),
      showCancelButton: true,
      confirmButtonText: t('Eliminar', 'Delete'),
      cancelButtonText: t('Cancelar', 'Cancel'),
      reverseButtons: true,
    });
    if (choice.isConfirmed) remove.closest('.role-editor-card').remove();
  };
  rows.addEventListener('change', (event) => {
    const card = event.target.closest('.role-editor-card');
    if (!card || card.dataset.roleKey === 'administrator') return;
    if (event.target.matches('[data-permission-all]')) {
      $$('[data-permission]', card).forEach((input) => (input.checked = event.target.checked));
      ROLE_PERMISSION_GROUPS.forEach((group) => {
        const groupInput = $(`[data-permission-group="${group[0]}"]`, card);
        if (groupInput) groupInput.checked = event.target.checked;
      });
    }
    if (event.target.matches('[data-permission-group]')) {
      const group = ROLE_PERMISSION_GROUPS.find((item) => item[0] === event.target.dataset.permissionGroup);
      if (group)
        group[3].forEach(([permission]) => {
          const input = $(`[data-permission="${permission}"]`, card);
          if (input) input.checked = event.target.checked;
        });
      const all = $('[data-permission-all]', card);
      if (all) all.checked = $$('[data-permission]', card).every((input) => input.checked);
    }
    if (event.target.matches('[data-permission]')) {
      const group = ROLE_PERMISSION_GROUPS.find((item) =>
        item[3].some((permission) => permission[0] === event.target.dataset.permission),
      );
      if (group) {
        const checks = group[3].map(([permission]) => $(`[data-permission="${permission}"]`, card));
        const groupInput = $(`[data-permission-group="${group[0]}"]`, card);
        if (groupInput) groupInput.checked = checks.every((input) => input.checked);
      }
      const all = $('[data-permission-all]', card);
      if (all) all.checked = $$('[data-permission]', card).every((input) => input.checked);
    }
  });
  rows.addEventListener('input', (event) => {
    const card = event.target.closest('.role-editor-card');
    if (!card) return;
    if (event.target.matches('[data-role-name]')) {
      const value = event.target.value || t('Nuevo rol', 'New role');
      $('.role-line-badge', card).textContent = value;
      $('.role-preview', card).textContent = value;
    }
    if (event.target.matches('[data-role-color]')) {
      const value = event.target.value;
      $('.role-line-badge', card).style.setProperty('--role-color', value);
      $('.role-preview', card).style.setProperty('--role-color', value);
    }
  });
  $('#saveRoles', root).onclick = async () => {
    try {
      const payload = [...$$('.role-editor-card', rows)].map((card) => ({
        roleKey: card.dataset.roleKey,
        name: $('[data-role-name]', card).value.trim(),
        color: $('[data-role-color]', card).value,
        permissions: [
          ...$$('[data-permission]:checked', card).map((input) => input.dataset.permission),
          ...(roles.find((role) => role.roleKey === card.dataset.roleKey)?.permissions?.includes('smtp.configure')
            ? ['smtp.configure'] : []),
        ],
        isSystem: card.dataset.system === 'true',
      }));
      if (payload.some((role) => !role.name))
        throw validationError(t('Cada rol debe tener un nombre.', 'Every role needs a name.'));
      await api('/api/admin/roles', { method: 'PUT', body: JSON.stringify({ roles: payload }) });
      await notify({
        icon: 'success',
        title: t('Roles guardados', 'Roles saved'),
        confirmButtonText: t('Entendido', 'Got it'),
      });
      await adminView('roles');
    } catch (error) {
      showError($('#adminPanel'), error);
    }
  };
}
async function captchaTab(root) {
  const result = await api('/api/admin/captcha'),
    cfg = result.captcha;
  const variants = {
    hcaptcha: [
      ['checkbox', t('Casilla de verificación', 'Checkbox')],
      ['invisible', t('Invisible', 'Invisible')],
    ],
    recaptcha: [
      ['v2_checkbox', 'reCAPTCHA v2: casilla', 'reCAPTCHA v2: checkbox'],
      ['v2_invisible', 'reCAPTCHA v2: invisible', 'reCAPTCHA v2: invisible'],
      ['v3', 'reCAPTCHA v3', 'reCAPTCHA v3'],
    ],
    turnstile: [['managed', t('Administrado por Cloudflare', 'Cloudflare managed')]],
  };
  const providerOptions = [
    ['hcaptcha', 'hCaptcha'],
    ['recaptcha', 'Google reCAPTCHA'],
    ['turnstile', 'Cloudflare Turnstile'],
  ]
    .map(
      ([value, label]) =>
        '<option value="' +
        value +
        '" ' +
        (cfg.provider === value ? 'selected' : '') +
        '>' +
        label +
        '</option>',
    )
    .join('');
  root.innerHTML =
    '<section class="admin-section captcha-settings"><h2>Captcha</h2><p>' +
    t(
      'Protege el inicio de sesión, registro y formularios de contraseña con verificación en el servidor.',
      'Protect sign-in, registration, and password forms with server-side verification.',
    ) +
    '</p><label class="admin-switch-row"><input id="captchaEnabled" type="checkbox" role="switch" ' +
    (cfg.enabled ? 'checked' : '') +
    '> ' +
    t('Habilitar Captcha', 'Enable Captcha') +
    '</label><div class="captcha-config-grid"><label><span class="admin-label">' +
    t('Proveedor', 'Provider') +
    '</span><select class="settings-input" id="captchaProvider">' +
    providerOptions +
    '</select></label><label><span class="admin-label">' +
    t('Versión o tipo', 'Version or type') +
    '</span><select class="settings-input" id="captchaVariant"></select></label><label><span class="admin-label">' +
    t('Clave del sitio', 'Site key') +
    '</span><input class="settings-input" id="captchaSiteKey" autocomplete="off" maxlength="512" value="' +
    esc(cfg.siteKey || '') +
    '"></label><label><span class="admin-label">' +
    t('Clave secreta', 'Secret key') +
    '</span><input class="settings-input" id="captchaSecret" type="password" autocomplete="new-password" maxlength="2048" placeholder="' +
    (cfg.secretConfigured
      ? t('Guardada; déjala vacía para conservarla', 'Saved; leave blank to keep it')
      : t('Pega la clave secreta', 'Enter the secret key')) +
    '"></label><label id="captchaScoreWrap"><span class="admin-label">' +
    t('Puntuación mínima de reCAPTCHA v3', 'reCAPTCHA v3 minimum score') +
    '</span><input class="settings-input" id="captchaScore" type="number" min="0.1" max="0.9" step="0.1" value="' +
    Number(cfg.minScore || 0.5) +
    '"></label><label class="captcha-clear-secret"><input id="captchaClearSecret" type="checkbox" role="switch"> ' +
    t('Eliminar la clave secreta guardada', 'Clear saved secret key') +
    '</label></div><div class="captcha-save-actions"><button class="primary-button" id="saveCaptcha">' +
    t('Guardar configuración', 'Save configuration') +
    '</button></div></section>';
  const captchaGrid = $('.captcha-config-grid', root),
    captchaProviderFields = document.createElement('div'),
    captchaKeyFields = document.createElement('div');
  captchaProviderFields.className = captchaKeyFields.className = 'captcha-config-grid';
  captchaProviderFields.append($('#captchaProvider', root).closest('label'), $('#captchaVariant', root).closest('label'),
    $('#captchaScoreWrap', root));
  captchaKeyFields.append($('#captchaSiteKey', root).closest('label'), $('#captchaSecret', root).closest('label'),
    $('.captcha-clear-secret', root));
  const providerGroup = settingsGroup(t('Proveedor y tipo', 'Provider and type'), captchaProviderFields),
    keyGroup = settingsGroup(t('Claves', 'Keys'), captchaKeyFields),
    enabled = $('#captchaEnabled', root);
  captchaGrid.replaceWith(providerGroup, keyGroup);
  const refreshVisibility = () => {
    providerGroup.hidden = keyGroup.hidden = !enabled.checked;
  };
  enabled.onchange = refreshVisibility;
  refreshVisibility();
  const provider = $('#captchaProvider', root),
    variant = $('#captchaVariant', root),
    scoreWrap = $('#captchaScoreWrap', root);
  const refreshVariants = () => {
    const items = variants[provider.value] || [];
    variant.innerHTML = items
      .map(
        (item) =>
          '<option value="' +
          item[0] +
          '">' +
          (item[1] && item[2] ? t(item[1], item[2]) : item[1]) +
          '</option>',
      )
      .join('');
    if (items.some((item) => item[0] === cfg.variant)) variant.value = cfg.variant;
    scoreWrap.hidden = provider.value !== 'recaptcha' || variant.value !== 'v3';
  };
  provider.onchange = refreshVariants;
  variant.onchange = () => (scoreWrap.hidden = provider.value !== 'recaptcha' || variant.value !== 'v3');
  refreshVariants();
  $('#saveCaptcha', root).onclick = async () => {
    const button = $('#saveCaptcha', root),
      stop = beginButtonLoading(button);
    try {
      const saved = await api('/api/admin/captcha', {
        method: 'PUT',
        body: JSON.stringify({
          enabled: $('#captchaEnabled', root).checked,
          provider: provider.value,
          variant: variant.value,
          siteKey: $('#captchaSiteKey', root).value.trim(),
          secret: $('#captchaSecret', root).value,
          clearSecret: $('#captchaClearSecret', root).checked,
          minScore: Number($('#captchaScore', root).value),
        }),
      });
      state.config.captcha = saved.captcha;
      await notify({
        icon: 'success',
        title: t('Configuración guardada', 'Settings saved'),
        timer: 1200,
        showConfirmButton: false,
      });
    } catch (error) {
      showError(root, error);
    } finally {
      stop();
    }
  };
}
async function smtpTab(root) {
  const response = await api('/api/admin/smtp'),
    smtp = response.smtp;
  root.innerHTML = `<section class="admin-section smtp-settings"><h2>${t('Configuración del correo SMTP', 'SMTP email settings')}</h2><p>${t('Completa los datos del servidor y envía un correo de prueba. Los cambios solo se guardarán después de confirmar que el mensaje llegó.', 'Enter the mail server details and send a test email. Settings can only be saved after the message is confirmed sent.')}</p><div class="smtp-fields"><label><span class="admin-label">SMTP Host</span><input class="settings-input" id="smtpHost" maxlength="255" required value="${esc(smtp.host)}" placeholder="smtp.example.com"></label><label><span class="admin-label">${t('Puerto', 'Port')}</span><input class="settings-input" id="smtpPort" type="number" min="1" max="65535" value="${Number(smtp.port) || 587}" required></label><label><span class="admin-label">${t('Usuario SMTP', 'SMTP username')}</span><input class="settings-input" id="smtpUser" maxlength="255" autocomplete="off" value="${esc(smtp.user)}"></label><label><span class="admin-label">${t('Correo remitente', 'Sender email')}</span><input class="settings-input" id="smtpFrom" maxlength="254" type="text" required value="${esc(smtp.from)}" placeholder="Teralth Wiki <wiki@example.com>"></label></div><label class="smtp-secure-toggle admin-switch-row"><input id="smtpSecure" role="switch" type="checkbox" ${smtp.secure ? 'checked' : ''}> ${t('Conexión TLS segura', 'Secure TLS connection')}</label><div class="smtp-password-row"><span>${smtp.passwordConfigured ? t('La contraseña SMTP está guardada.', 'SMTP password is saved.') : t('No hay una contraseña SMTP guardada.', 'No SMTP password is saved.')}</span><button type="button" class="secondary-button" id="toggleSmtpPassword">${t('Cambiar contraseña SMTP', 'Change SMTP password')}</button></div><div class="field smtp-password-field" id="smtpPasswordWrap" hidden><label for="smtpPassword">${t('Nueva contraseña SMTP', 'New SMTP password')}</label><input class="settings-input" id="smtpPassword" type="password" autocomplete="new-password" maxlength="1024"></div><div class="smtp-test-email-control"><button type="button" class="secondary-button" id="toggleTestEmail"><i class="fa-solid fa-envelope"></i> ${t('Ingresar correo de prueba', 'Enter test email')}</button><div class="field" id="smtpTestEmailWrap" hidden><label for="smtpTestEmail">${t('Correo de prueba (obligatorio)', 'Test email (required)')}</label><input class="settings-input" id="smtpTestEmail" type="email" required autocomplete="email" value="" placeholder="you@example.com"></div></div><div class="smtp-actions"><button type="button" class="secondary-button" id="testSmtp"><i class="fa-solid fa-paper-plane"></i> ${t('Enviar correo de prueba', 'Send test email')}</button><button type="button" class="primary-button" id="saveSmtp" disabled><i class="fa-solid fa-floppy-disk"></i> ${t('Guardar configuración SMTP', 'Save SMTP settings')}</button></div><div class="form-message auth-error" id="smtpError" hidden></div></section>`;
  const smtpSection = $('.smtp-settings', root),
    smtpFields = $('.smtp-fields', root),
    smtpSecurity = settingsGroup(t('Seguridad y credenciales', 'Security and credentials'),
      $('.smtp-secure-toggle', root), $('.smtp-password-row', root), $('#smtpPasswordWrap', root)),
    smtpTest = settingsGroup(t('Verificación', 'Verification'),
      $('.smtp-test-email-control', root), $('.smtp-actions', root), $('#smtpError', root));
  const smtpServer = settingsGroup(t('Servidor de correo', 'Mail server'));
  smtpFields.replaceWith(smtpServer);
  smtpServer.append(smtpFields);
  smtpSection.append(smtpSecurity, smtpTest);
  smtpServer.insertAdjacentHTML('beforebegin', `<label class="admin-switch-row"><input id="smtpEnabled" type="checkbox" role="switch" ${smtp.enabled !== false && smtp.host ? 'checked' : ''}> ${t('Activar SMTP', 'Enable SMTP')}</label>`);
  const enabled = $('#smtpEnabled', root), save = $('#saveSmtp', root);
  const saveActions = document.createElement('div');
  saveActions.className = 'smtp-save-actions';
  saveActions.append(save);
  smtpSection.append(saveActions);
  let proof = '';
  const getValues = () => ({
    host: $('#smtpHost', root).value.trim(),
    port: Number($('#smtpPort', root).value),
    secure: $('#smtpSecure', root).checked,
    user: $('#smtpUser', root).value.trim(),
    password: $('#smtpPassword', root).value,
    from: $('#smtpFrom', root).value.trim(),
    testEmail: $('#smtpTestEmail', root).value.trim(),
  });
  const invalidate = () => {
    proof = '';
    save.disabled = enabled.checked;
    for (const group of [smtpServer, smtpSecurity, smtpTest]) group.hidden = !enabled.checked;
  };
  invalidate();
  $('#toggleSmtpPassword', root).onclick = () => {
    $('#smtpPasswordWrap', root).hidden = !$('#smtpPasswordWrap', root).hidden;
  };
  $('#toggleTestEmail', root).onclick = () => {
    $('#smtpTestEmailWrap', root).hidden = !$('#smtpTestEmailWrap', root).hidden;
    if (!$('#smtpTestEmailWrap', root).hidden) $('#smtpTestEmail', root).focus();
  };
  $$('input', root).forEach((input) => input.addEventListener('input', invalidate));
  $$('input[type=checkbox]', root).forEach((input) => input.addEventListener('change', invalidate));
  $('#testSmtp', root).onclick = async () => {
    try {
      invalidate();
      if (!$('#smtpTestEmail', root).value.trim()) {
        $('#smtpTestEmailWrap', root).hidden = false;
        $('#smtpTestEmail', root).focus();
        throw validationError(
          t('Ingresa el correo de prueba antes de continuar.', 'Enter the test email before continuing.'),
        );
      }
      const tested = await api('/api/admin/smtp/test', { method: 'POST', body: JSON.stringify(getValues()) });
      proof = tested.proof;
      $('#saveSmtp', root).disabled = false;
      await notify({
        icon: 'success',
        title: t('Correo de prueba enviado', 'Test email sent'),
        text: t(
          'Se confirmó el envío con el servidor SMTP. Ya puedes guardar la configuración.',
          'The SMTP server accepted the test email. You can now save these settings.',
        ),
        confirmButtonText: t('Entendido', 'Got it'),
      });
    } catch (error) {
      showError($('#adminPanel'), error);
    }
  };
  $('#saveSmtp', root).onclick = async () => {
    try {
      if (enabled.checked && !proof) throw validationError(t('Primero envía el correo de prueba.', 'Send the test email first.'));
      const saved = await api('/api/admin/smtp', { method: 'PUT', body: JSON.stringify(enabled.checked ? { ...getValues(), proof } : { enabled: false }) });
      const validation = state.config.registrationValidation;
      if (validation) {
        validation.smtpAvailable = enabled.checked && saved.smtp?.configured === true;
        if (!validation.smtpAvailable) validation.required = false;
      }
      proof = '';
      await notify({
        icon: 'success',
        title: t('SMTP guardado', 'SMTP settings saved'),
        confirmButtonText: t('Entendido', 'Got it'),
      });
      await adminView('smtp');
    } catch (error) {
      showError($('#adminPanel'), error);
    }
  };
  await smtpMessageList(root).catch(error => {
    const message = document.createElement('p');
    message.className = 'auth-error';
    message.setAttribute('role', 'alert');
    message.textContent = userErrorText(error);
    root.append(message);
  });
}

async function smtpMessageList(root) {
  const endpoint = '/api/admin/smtp/messages';
  const { messages } = await api(endpoint);
  const panel = document.createElement('section');
  panel.className = 'admin-section';
  panel.innerHTML = `<h2>${t('Mensajes de correo', 'Email messages')}</h2><div class="navigation-rows">${messages.map(message =>
    `<div class="navigation-row"><div class="navigation-row-copy"><strong>${esc(message.subject)}</strong></div><button type="button" class="secondary-button" data-email-message="${esc(message.id)}">${t('Editar', 'Edit')}</button></div>`
  ).join('')}</div>`;
  root.append(panel);
  panel.onclick = async event => {
    const button = event.target.closest('[data-email-message]');
    if (!button || button.disabled) return;
    button.disabled = true;
    const url = endpoint + '/' + encodeURIComponent(button.dataset.emailMessage);
    try {
      const message = await api(url);
      if (!panel.isConnected) return;
      openAdminForm(root, {
        title: t('Editar mensaje de correo', 'Edit email message'),
        confirmText: t('Guardar cambios', 'Save changes'),
        fields: `<label><span class="admin-label">${t('Asunto del correo', 'Email subject')}</span><input class="settings-input" name="subject" maxlength="200" required value="${esc(message.subject)}"></label>
          <details><summary>${t('Variables que se pueden usar en el mensaje', 'Variables available in this message')}</summary><dl>${message.variables.map(({ name, description, descriptionEs, bodyOnly }) => `<dt><code>{{${esc(name)}}}</code></dt><dd>${esc(t(descriptionEs || description, description))}${bodyOnly ? ` (${t('solo en el cuerpo', 'body only')})` : ''}</dd>`).join('')}</dl></details>
          <label><span class="admin-label">${t('Cuerpo del correo (HTML)', 'Email body (HTML)')}</span><textarea class="settings-input" name="html" rows="16" maxlength="65536" spellcheck="false" required>${esc(message.html)}</textarea></label>`,
        mount: () => {},
        save: async form => {
          const payload = Object.fromEntries(new FormData(form));
          await api(url, { method: 'PUT', body: JSON.stringify(payload) });
          return payload.subject.trim();
        },
        refresh: subject => { button.closest('.navigation-row').querySelector('strong').textContent = subject; },
      });
    } catch (error) { if (panel.isConnected) setNotice(userErrorText(error), 'error'); }
    finally { button.disabled = false; }
  };
}

async function reverseProxyTab(root) {
  const { config } = await api('/api/admin/reverse-proxy');
  const host = /^[A-Za-z0-9.-]+$/.test(location.hostname) ? location.hostname : '_';
  const upstream = String(config.upstream || 'http://127.0.0.1:3000').replace(/\/$/, '');
  root.innerHTML = `<section class="admin-section proxy-intro"><h2>${t('Proxy inverso', 'Reverse Proxy')}</h2><p>${t('Configura qué proxy puede reenviar cabeceras a Express y genera ejemplos para tu servidor web.', 'Configure which proxy may forward headers to Express and generate examples for your web server.')}</p><div class="proxy-security-note"><i class="fa-solid fa-shield-halved"></i><span>${t('El proxy debe reemplazar las cabeceras X-Forwarded-* y el puerto interno de Node no debe quedar abierto a Internet. Esta pantalla no modifica Nginx, Apache ni Cloudflare; copia el bloque y aplícalo en ese servicio.', 'Your proxy must overwrite X-Forwarded-* headers and Node’s internal port must not be exposed to the Internet. This screen cannot edit Nginx, Apache, or Cloudflare; copy and apply the configuration on that service.')}</span></div></section><section class="admin-section proxy-settings"><h2>${t('Confianza del proxy', 'Proxy trust')}</h2><div class="proxy-fields"><label><span class="admin-label">${t('Modo de confianza', 'Trust mode')}</span><select class="settings-input" id="proxyMode"><option value="hops" ${config.mode === 'hops' ? 'selected' : ''}>${t('Número de saltos', 'Number of hops')}</option><option value="addresses" ${config.mode === 'addresses' ? 'selected' : ''}>${t('IP o subredes de confianza', 'Trusted IPs or subnets')}</option><option value="disabled" ${config.mode === 'disabled' ? 'selected' : ''}>${t('Sin proxy', 'No proxy')}</option></select></label><label id="proxyHopsWrap"><span class="admin-label">${t('Proxies entre internet y wiki', 'Proxies between the internet and the wiki')}</span><input class="settings-input" type="number" min="1" max="10" id="proxyHops" value="${Number(config.hops) || 1}"></label><label id="proxyAddressesWrap"><span class="admin-label">${t('IPs/subredes confiables (separadas por coma)', 'Trusted IPs/subnets (comma separated)')}</span><input class="settings-input" id="proxyAddresses" maxlength="2000" placeholder="127.0.0.1, 10.0.0.0/8" value="${esc(config.addresses || '')}"></label><label><span class="admin-label">${t('Dirección del servidor Node (upstream)', 'Node server address (upstream)')}</span><input class="settings-input" id="proxyUpstream" maxlength="300" value="${esc(upstream)}" placeholder="http://127.0.0.1:3000"></label></div><div class="proxy-actions"><button class="primary-button" id="saveProxy"><i class="fa-solid fa-floppy-disk"></i> ${t('Guardar configuración', 'Save configuration')}</button><button class="secondary-button" id="checkProxy"><i class="fa-solid fa-vial"></i> ${t('Comprobar cabeceras actuales', 'Check current headers')}</button></div><p class="proxy-help">${t('Usa “Número de saltos” solo si todas las rutas de acceso tienen la misma cantidad de proxies. Si no, especifica las IP/subredes exactas del proxy que se conecta directamente a Node.', 'Use “Number of hops” only when every access path has the same number of proxies. Otherwise, enter the exact IP/subnets of the proxy that connects directly to Node.')}</p></section><section class="admin-section proxy-snippets"><div class="section-heading"><div><h2>${t('Configuración para el proxy', 'Proxy configuration')}</h2><p>${t('Dominio actual:', 'Current domain:')} <code>${esc(location.hostname)}</code></p></div></div><div class="proxy-snippet-block"><div class="proxy-snippet-heading"><strong>Nginx</strong><button class="secondary-button" data-copy-snippet="nginxProxySnippet"><i class="fa-regular fa-copy"></i> ${t('Copiar', 'Copy')}</button></div><pre><code id="nginxProxySnippet"></code></pre></div><div class="proxy-snippet-block"><div class="proxy-snippet-heading"><strong>Apache HTTP Server</strong><button class="secondary-button" data-copy-snippet="apacheProxySnippet"><i class="fa-regular fa-copy"></i> ${t('Copiar', 'Copy')}</button></div><pre><code id="apacheProxySnippet"></code></pre></div><div class="proxy-cloudflare-note"><strong>Cloudflare</strong><p>${t('Si Cloudflare está delante de Nginx, activa Full (strict), permite en el firewall solo los rangos de Cloudflare y configura Nginx real_ip con CF-Connecting-IP usando únicamente esos rangos confiables. Mantén actualizados sus rangos.', 'If Cloudflare sits in front of Nginx, use Full (strict), allow only Cloudflare ranges through the firewall, and configure Nginx real_ip with CF-Connecting-IP using only those trusted ranges. Keep the ranges updated.')}</p></div></section>`;
  const refresh = () => {
    const proxyUpstream = String($('#proxyUpstream', root).value || 'http://127.0.0.1:3000')
      .trim()
      .replace(/\/$/, '');
    const nginx = `server {\n    listen 443 ssl;\n    server_name ${host};\n    # Configure ssl_certificate and ssl_certificate_key for this hostname.\n\n    location / {\n        proxy_pass ${proxyUpstream};\n        proxy_http_version 1.1;\n        proxy_set_header Host $host;\n        proxy_set_header X-Real-IP $remote_addr;\n        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n        proxy_set_header X-Forwarded-Host $host;\n        proxy_set_header X-Forwarded-Proto $scheme;\n        proxy_set_header X-Forwarded-Port $server_port;\n    }\n}`;
    const apache = `# Enable mod_proxy, mod_proxy_http, mod_headers, and mod_ssl.\n<VirtualHost *:443>\n    ServerName ${host}\n    SSLEngine on\n    # Configure SSLCertificateFile and SSLCertificateKeyFile.\n\n    ProxyRequests Off\n    ProxyPreserveHost On\n    RequestHeader set X-Forwarded-Proto "https"\n    RequestHeader set X-Forwarded-Port "443"\n    ProxyPass "/" "${proxyUpstream}/"\n    ProxyPassReverse "/" "${proxyUpstream}/"\n</VirtualHost>`;
    $('#nginxProxySnippet', root).textContent = nginx;
    $('#apacheProxySnippet', root).textContent = apache;
    const mode = $('#proxyMode', root).value;
    $('#proxyHopsWrap', root).hidden = mode !== 'hops';
    $('#proxyAddressesWrap', root).hidden = mode !== 'addresses';
  };
  $('#proxyMode', root).onchange = refresh;
  $('#proxyUpstream', root).oninput = refresh;
  refresh();
  $('#saveProxy', root).onclick = async () => {
    try {
      const result = await api('/api/admin/reverse-proxy', {
        method: 'PUT',
        body: JSON.stringify({
          mode: $('#proxyMode', root).value,
          hops: Number($('#proxyHops', root).value),
          addresses: $('#proxyAddresses', root).value,
          upstream: $('#proxyUpstream', root).value,
        }),
      });
      setNotice(t('Configuración del proxy guardada.', 'Proxy configuration saved.'));
    } catch (error) {
      showError($('#adminPanel'), error);
    }
  };
  $('#checkProxy', root).onclick = async () => {
    try {
      const status = await api('/api/admin/reverse-proxy/status');
      await settledDialog({
        title: t('Cabeceras recibidas por Express', 'Headers seen by Express'),
        html: '<pre class="proxy-status-output">' + esc(JSON.stringify(status, null, 2)) + '</pre>',
        confirmButtonText: t('Entendido', 'Got it'),
        buttonsStyling: false,
        customClass: { popup: 'wiki-dialog-popup', title: 'wiki-dialog-title', confirmButton: 'primary-button' },
      });
    } catch (error) {
      showError($('#adminPanel'), error);
    }
  };
  $$('[data-copy-snippet]', root).forEach(button => {
    const icon = document.createElement('i');
    icon.className = 'fa-solid fa-copy';
    icon.setAttribute('aria-hidden', 'true');
    button.setAttribute('aria-label', button.textContent.trim());
    button.replaceChildren(icon);
    let timer;
    button.onclick = async () => {
        try {
          await navigator.clipboard.writeText($('#' + button.dataset.copySnippet, root).textContent);
          setNotice(t('Contenido copiado exitosamente', 'Content copied successfully'));
          icon.className = 'fa-solid fa-check';
          clearTimeout(timer);
          timer = setTimeout(() => { icon.className = 'fa-solid fa-copy'; }, 2000);
        } catch {
          setNotice(t('No se pudo copiar la configuración.', 'Could not copy the configuration.'), 'error');
        }
    };
  });
}

async function changeAdminSpace(nextSpace, tab, root) {
  state.space = nextSpace;
  renderSpaces();
  await adminView(tab, { replaceUrl: true });
}
async function pagesTab(root) {
  const spaces = state.config.spaces || [],
    options = spaces
      .map(
        (space) =>
          `<option value="${esc(space.slug)}" ${space.slug === state.space ? 'selected' : ''}>${esc(navigationTitle(space))} (${space.slug === 'main' ? '/' : '/' + space.slug})</option>`,
      )
      .join('');
  root.innerHTML = `<section class="admin-section workspace-selector-section"><div><h2>${t('Espacio de trabajo', 'Working space')}</h2><p>${t('Elige el espacio donde se crearán y editarán las páginas.', 'Choose the space where pages will be created and edited.')}</p></div><label class="workspace-select-label"><span class="admin-label">${t('Espacio de documentación', 'Documentation space')}</span><select class="settings-input" id="pagesSpaceSelect">${options}</select></label></section><section class="admin-section page-management-section"><div class="section-heading"><div><h2>${t('Páginas', 'Pages')}</h2><p>${t('Crea páginas de contenido o redirecciones dentro del espacio seleccionado. Arrastra el control de seis puntos para reordenar o cambiar de categoría.', 'Create content pages or redirects in the selected space. Drag the six-dot handle to reorder or change categories.')}</p></div><button class="primary-button" id="newPage"><i class="fa-solid fa-plus"></i> ${t('Crear una página', 'Create page')}</button></div><div id="pageRows" class="page-category-groups"></div></section>`;
  renderPageRows(root);
  $('#newPage', root).hidden = !can('pages.create_edit');
  if (can('pages.create_edit')) $('#newPage', root).onclick = () => openEditor(root, null);
  $('#pagesSpaceSelect', root).onchange = async (event) => {
    if (!(await confirmUnsaved())) {
      event.target.value = state.space;
      return;
    }
    await changeAdminSpace(event.target.value, 'pages', root);
  };
}

function renderPageRows(root) {
  const rows = $('#pageRows', root),
    canOrder = can('pages.create_edit'),
    canHome = can('pages.create_edit'),
    canEdit = can('pages.create_edit'),
    canDelete = can('pages.delete'),
    pagesByCategory = new Map(),
    childrenByParent = new Map();
  for (const page of state.pages) {
    const key = page.category_id ? String(page.category_id) : '';
    const list = pagesByCategory.get(key) || [];
    list.push(page);
    pagesByCategory.set(key, list);
  }
  for (const category of state.categories) {
    const key = String(category.parent_id || ''),
      list = childrenByParent.get(key) || [];
    list.push(category);
    childrenByParent.set(key, list);
  }
  const renderPage = (page) => {
    const title =
      page.titles[state.lang] ||
      page.titles[state.lang.split('-')[0]] ||
      Object.values(page.titles)[0] ||
      page.slug;
    return `<div class="page-row" draggable="false" data-page-id="${Number(page.id)}" data-slug="${esc(page.slug)}"><button type="button" class="drag-handle page-row-drag-handle" draggable="${canOrder ? 'true' : 'false'}" aria-label="${t('Arrastrar página', 'Drag page')}" title="${t('Arrastrar para ordenar o cambiar categoría', 'Drag to reorder or change category')}" ${canOrder ? '' : 'hidden'}><i class="fa-solid fa-grip-vertical"></i></button><div class="page-row-main"><div class="page-row-title">${pageIconMarkup(page.icon)}<strong>${esc(title)}</strong>${page.publication_status === 'draft' ? `<span class="badge badge-subtle theme-warning draft-badge">${t('Borrador', 'Draft')}</span>` : ''}${Number(page.is_wip) ? '<span class="badge badge-outline theme-warning wip-badge">WIP</span>' : ''}</div></div>${canHome ? `<button type="button" class="home-page-button ${state.homePageSlug === page.slug ? 'active' : ''}" data-slug="${esc(page.slug)}" title="${state.homePageSlug === page.slug ? t('Página de inicio', 'Home page') : t('Establecer como página de inicio', 'Set as home page')}" aria-label="${t('Establecer como página de inicio', 'Set as home page')}"><i class="fa-solid fa-house"></i></button>` : ''}${canEdit ? `<button class="secondary-button edit-page" data-slug="${esc(page.slug)}"><i class="fa-solid fa-pen"></i> ${t('Editar', 'Edit')}</button>` : ''}${canDelete ? `<button class="danger-button delete-page" data-slug="${esc(page.slug)}" aria-label="${t('Eliminar página', 'Delete page')}"><i class="fa-solid fa-trash"></i></button>` : ''}</div>`;
  };
  const renderPageList = (categoryId, list) =>
    `<div class="page-list" data-drop-category="${categoryId === null ? '' : Number(categoryId)}">${list.length ? list.map(renderPage).join('') : `<div class="empty-drop-hint">${canOrder ? t('Arrastra páginas aquí', 'Drop pages here') : t('Sin páginas', 'No pages')}</div>`}</div>`;
  const renderCategory = (category) => {
    const id = Number(category.id),
      kids = childrenByParent.get(String(id)) || [],
      directPages = pagesByCategory.get(String(id)) || [],
      label =
        category.names[state.lang] ||
        category.names[state.lang.split('-')[0]] ||
        Object.values(category.names)[0] ||
        t('Categoría', 'Category');
    return `<section class="page-category-group" data-category-id="${id}"><div class="page-category-heading">${pageIconMarkup(category.icon)}<strong>${esc(label)}</strong><span class="page-category-count">${directPages.length}</span></div>${renderPageList(id, directPages)}${kids.length ? `<div class="page-category-children">${kids.map(renderCategory).join('')}</div>` : ''}</section>`;
  };
  const roots = childrenByParent.get('') || [],
    loose = pagesByCategory.get('') || [];
  rows.innerHTML = `<section class="page-general-section"><div class="page-general-heading"><i class="fa-solid fa-layer-group"></i><strong>${t('General', 'General')}</strong><span class="page-category-count">${loose.length}</span></div>${renderPageList(null, loose)}</section>${roots.map(renderCategory).join('')}`;
  let dragged = null,
    dropSaving = false;
  const listForTarget = (target) => {
    const list = target.closest('.page-list');
    if (list) return list;
    const heading = target.closest('.page-category-heading,.page-general-heading');
    return heading ? heading.parentElement.querySelector(':scope > .page-list') : null;
  };
  rows.addEventListener('dragstart', (event) => {
    const pageRow = event.target.closest('.page-row'),
      handle = event.target.closest('.page-row-drag-handle');
    if (!pageRow || !handle || !canOrder || state.dirty) {
      event.preventDefault();
      if (state.dirty)
        setNotice(
          t(
            'Guarda o descarta la edición actual antes de reordenar.',
            'Save or discard the current edit before reordering.',
          ),
          'error',
        );
      return;
    }
    dragged = pageRow;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', pageRow.dataset.pageId);
    requestAnimationFrame(() => pageRow.classList.add('dragging'));
  });
  rows.addEventListener('dragover', (event) => {
    if (!dragged || dropSaving) return;
    const list = listForTarget(event.target);
    if (!list) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    $$('.page-list.drop-active', rows).forEach((item) => item.classList.remove('drop-active'));
    list.classList.add('drop-active');
    const target = event.target.closest('.page-row');
    if (target && target !== dragged && target.parentElement === list) {
      const rect = target.getBoundingClientRect();
      list.insertBefore(dragged, event.clientY < rect.top + rect.height / 2 ? target : target.nextSibling);
    } else if (!target) list.append(dragged);
  });
  rows.addEventListener('drop', async (event) => {
    if (!dragged || dropSaving) return;
    const list = listForTarget(event.target);
    if (!list) return;
    event.preventDefault();
    const items = $$('.page-list', rows).flatMap((pageList) =>
      $$(':scope > .page-row', pageList).map((row) => ({
        id: Number(row.dataset.pageId),
        categoryId: pageList.dataset.dropCategory ? Number(pageList.dataset.dropCategory) : null,
      })),
    );
    if (items.length !== state.pages.length) {
      renderPageRows(root);
      return;
    }
    dropSaving = true;
    $$('.page-list.drop-active', rows).forEach((item) => item.classList.remove('drop-active'));
    try {
      await api('/api/admin/navigation/order', { method: 'PUT', body: JSON.stringify({ items }) });
      await loadWiki();
      renderPageRows(root);
      setNotice(t('Orden y categoría de páginas guardados.', 'Page order and category saved.'));
    } catch (error) {
      showError($('#adminPanel'), error);
      renderPageRows(root);
    } finally {
      dropSaving = false;
    }
  });
  rows.addEventListener('dragend', () => {
    $$('.page-row.dragging', rows).forEach((row) => row.classList.remove('dragging'));
    $$('.page-list.drop-active', rows).forEach((list) => list.classList.remove('drop-active'));
    dragged = null;
  });
  $$('.home-page-button', rows).forEach(
    (button) =>
      (button.onclick = async () => {
        if (state.homePageSlug === button.dataset.slug) return;
        try {
          const result = await api('/api/admin/home-page', {
            method: 'PUT',
            body: JSON.stringify({ pageSlug: button.dataset.slug }),
          });
          state.homePageSlug = result.homePageSlug;
          renderPageRows(root);
          setNotice(t('Página de inicio actualizada.', 'Home page updated.'));
        } catch (error) {
          showError($('#adminPanel'), error);
        }
      }),
  );
  $$('.edit-page', rows).forEach(
    (button) =>
      (button.onclick = () =>
        openEditor(
          root,
          state.pages.find((page) => page.slug === button.dataset.slug),
        )),
  );
  $$('.delete-page', rows).forEach(
    (button) =>
      (button.onclick = async () => {
        if (state.homePageSlug === button.dataset.slug) {
          return notify({ icon: 'error', title: t('No puedes eliminar la página de inicio del espacio.', 'The space home page cannot be deleted.') });
        }
        const choice = await settledDialog({
          icon: 'warning',
          title: t('¿Eliminar esta página?', 'Delete this page?'),
          text: t(
            'Esta acción eliminará el contenido de forma permanente.',
            'This permanently removes the page content.',
          ),
          showCancelButton: true,
          confirmButtonText: t('Eliminar', 'Delete'),
          cancelButtonText: t('Cancelar', 'Cancel'),
          reverseButtons: true,
        });
        if (!choice.isConfirmed) return;
        try {
          await api(`/api/admin/pages/${button.dataset.slug}`, { method: 'DELETE' });
          await loadWiki();
          renderPageRows(root);
        } catch (error) {
          showError($('#adminPanel'), error);
        }
      }),
  );
}
async function createWikiPreviewFrame(content, {showInternalNotes=false}={}) {
      const title = $('#editTitle')?.value || t('Vista previa', 'Preview');
      const redirect = $('#editPageType')?.value === 'redirect';
      const frame = document.createElement('div');
      frame.setAttribute('role','region');frame.setAttribute('aria-label',title);
      frame.className = 'editor-preview-frame';
      const shadow = frame.attachShadow({mode:'open'});
      const markup = redirect ? '<p>' + esc($('#redirectUrl')?.value) + '</p>' : editorHtmlFromMarkup(editorContentHtml(content));
      const result = await api('/api/admin/pages/preview', { method: 'POST', trackButton: false, body: JSON.stringify({ html: markup, showInternalNotes }) });
      if (typeof result?.html !== 'string') throw new Error('Invalid page preview.');
      if (!content.isConnected) throw new Error('The editor was closed.');
      const tags = redirect ? '' : (state.editPage?.tags||[]).map(tag => '<span class="search-tag">' + esc(tag) + '</span>').join(' ');
      const light = document.body.classList.contains('light'), theme = state.config?.theme;
      const styleHost = document.createElement('body');
      applyWikiThemeVariables(styleHost, theme || {});
      const themeLink = /^\/theme-assets\/[a-z0-9][a-z0-9_-]{0,47}\/theme\.css$/.test(theme?.stylesheet || '')
        ? `<link rel="stylesheet" href="${esc(theme.stylesheet + '?v=' + encodeURIComponent(String(theme.version || '1')))}">` : '';
      const assetOrigin = esc(location.origin);
      const previewDocument = `<!doctype html><html class="wiki-preview-root" lang="${esc($('#editLanguage')?.value||$('#wipLanguage')?.value||state.lang)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'none'; img-src 'self' data: https:; style-src ${assetOrigin} 'unsafe-inline'; font-src ${assetOrigin}; base-uri 'none'; form-action 'none'"><style>html,body{margin:0;background:${light ? '#ffffff' : '#09090b'};color:${light ? '#18181b' : '#fafafa'}}</style><link rel="stylesheet" href="${esc(localAssetUrl('/vendor/fontawesome/css/all.min.css'))}"><link rel="stylesheet" href="${esc(localAssetUrl('/styles.css'))}"><link rel="stylesheet" href="${esc(localAssetUrl('/wiki-blocks.css'))}">${themeLink}</head><body class="wiki-mode wiki-preview ${light ? 'light' : ''}" style="${esc(styleHost.getAttribute('style') || '')}"><div id="app" class="shell"><div class="reading-layout"><main class="main-column"><section id="articleWrap" class="article-wrap"><article id="article" class="article"><h1>${esc(title)}</h1>${result.html}</article><div class="article-tag-list">${tags}</div></section></main></div></div></body></html>`;
      const parsed = new DOMParser().parseFromString(previewDocument,'text/html');
      for(const node of parsed.head.querySelectorAll('link[rel="stylesheet"],style'))shadow.append(document.importNode(node,true));
      shadow.append(document.importNode(parsed.body,true));
      frame.wikiReady=()=>{
        const article=shadow.querySelector('#article');
        if(article){article.querySelectorAll('.code-block').forEach(highlightCodeBlock);frame.wikiCleanup=window.TxWikiBlocks?.enhance(article,{t,highlight:ensurePrismLoaded,codeBlock:window.TxWikiEditorConfig?.codeBlock,pageUrl:location.href});}
      };
      return frame;
}
let wikiEditorModule;
async function mountWikiEditor(content, onChange, { navigation = false } = {}) {
  if (!wikiEditorModule) wikiEditorModule = (async () => {
    for (const url of (window.TxWikiEditorConfig?['/wiki-editor.js']:['/wiki-editor-config.js','/wiki-editor.js'])) await new Promise((resolve, reject) => {
      const script = document.createElement('script'); script.src = localAssetUrl(url); script.onload = resolve; script.onerror = () => reject(new Error('The editor could not be loaded.')); document.head.append(script);
    });
  })().catch(error => { wikiEditorModule = null; throw error; });
  await wikiEditorModule;
  const editorInfo = await api('/api/admin/editor/capabilities');
  return window.TxWikiEditor.mount(content, {
    t, esc, onChange, translations: state.translations, assetUrl:localAssetUrl, livePreview: content.id === 'editContent', preview:navigation ? undefined : options=>createWikiPreviewFrame(content,options),
    api, capabilities:editorInfo.capabilities, iframePolicy:editorInfo.iframe,diagramPolicy:editorInfo.diagram,endpoints:editorInfo.endpoints, getHtml:()=>editorContentHtml(content),
    uploadAttachment:async file=>{const body=new FormData();body.append('file',file);const response=await request('/api/admin/editor/attachments',{method:'POST',credentials:'same-origin',headers:{'X-Wiki-Space':state.space,'X-CSRF-Token':state.csrf},body});const result=await response.json();if(!response.ok)throw Error(result.error||'Upload failed.');return result;},
    storageKey: 'wiki-toolbar:' + String(state.user?.id || state.user?.username || '') + ':' + state.space,
    upload: async blobInfo => {
      const body = new FormData(); body.append('image', blobInfo.blob(), blobInfo.filename()); body.append('alt', '');
      const response = await request('/api/admin/uploads', { method: 'POST', credentials: 'same-origin', headers: { 'X-Wiki-Space': state.space, 'X-CSRF-Token': state.csrf }, body });
      return (await imageUploadResponse(response)).url;
    },
  });
}
async function openEditor(root, page, { replaceUrl = false } = {}) {
  if (!can('pages.create_edit')) return;
  if (!document.body.classList.contains('admin-mode')) return;
  if (page?.slug) {
    const workspace = state.space;
    showLoading();
    try {
      const result = await api('/api/admin/pages/' + encodeURIComponent(page.slug));
      if (workspace !== state.space) return;
      page = { ...page, ...result.page };
    } catch (error) {
      showError($('#adminPanel'), error);
      return;
    } finally {
      hideLoading();
    }
  }
  window.tinymce?.get('editContent')?.remove();
  root.innerHTML='<div class="admin-page-editor-layout admin-page-editor-live"><section id="pageEditor" class="page-editor-section"></section></div>';
  const editor = $('#pageEditor', root);
  const editorUrl = pageEditorUrl(page);
  if (location.pathname + location.search !== editorUrl) history[replaceUrl ? 'replaceState' : 'pushState']({}, '', editorUrl);
  state.editorUrl = editorUrl;
  editor.hidden = false;
  document.body.classList.add('wiki-editing');
  closeMobileNav();
  state.editPage = page;
  const langs = state.config.languages;
  let currentSlug = page?.slug || '';
  const isRedirect = page?.page_type === 'redirect';
  const languageName = (lang) => state.config.languageCatalog?.find(item => item.code === lang)?.name || new Intl.DisplayNames([lang], { type: 'language' }).of(lang);
  editor.innerHTML = `
    <div class="editor-page-header"><h2 id="editorHeading"></h2></div>
    <div id="pageEditorForm" class="editor-page-form" role="tabpanel" aria-labelledby="page-tab-edit" tabindex="0">
    <section class="editor-page-settings" id="pageEditorSettingsPanel" aria-labelledby="pageSettingsHeading">
      <div class="editor-page-settings-heading"><h3 id="pageSettingsHeading">${t('Ajustes de página', 'Page settings')}</h3><p>${t('Configura los detalles y opciones de publicación antes de editar el contenido.', 'Set page details and publication options before editing the content.')}</p></div>
      <div class="editor-field-grid">
      <label><span class="admin-label">${t('Idioma', 'Language division')}</span><select class="settings-input" id="editLanguage">${langs.map(lang => `<option value="${esc(lang)}" ${lang === state.lang ? 'selected' : ''}>${esc(languageName(lang))}</option>`).join('')}</select></label>
      <label><span class="admin-label">${t('Título de la página', 'Page title')}</span><input class="settings-input" id="editTitle" maxlength="150" required></label>
      ${brandFields('editIcon', page?.icon)}
      <label><span class="admin-label">${t('Tipo de página', 'Page type')}</span><select class="settings-input" id="editPageType" required>
        <option value="content">${t('Página de contenido', 'Content page')}</option>
        <option value="redirect" ${isRedirect ? 'selected' : ''}>${t('URL de redirección', 'Redirect URL')}</option></select></label>
      <label><span class="admin-label">${t('Categoría', 'Category')}</span><select class="settings-input" id="editCategory">
        <option value="" ${!page?.category_id ? 'selected' : ''}>${t('General', 'General')}</option>
        ${state.categories.map(c => `<option value="${Number(c.id)}" ${Number(page?.category_id) === Number(c.id) ? 'selected' : ''}>${esc(c.names[state.lang] || Object.values(c.names)[0])}</option>`).join('')}</select></label>
      </div>
      <div id="redirectPageFields" ${isRedirect ? '' : 'hidden'}><label><span class="admin-label">${t('URL de redirección', 'Redirect URL')}</span><input class="settings-input" id="redirectUrl" maxlength="2048" placeholder="https://example.com/docs" value="${esc(page?.redirect_url || '')}" required></label></div>
      <div id="contentPageFields" ${isRedirect ? 'hidden' : ''}>
      <div class="page-publication-options"><label for="editTags" class="admin-label">Tags</label>
        <div class="editor-tag-input"><input id="editTags" class="settings-input" maxlength="50"><button type="button" id="addPageTag" class="secondary-button">${t('Añadir', 'Add')}</button></div>
        <div id="editTagChips"></div>
        <label class="wip-control"><input type="checkbox" role="switch" id="editWip" ${Number(page?.is_wip) ? 'checked' : ''}> ${t('WIP (muestra un aviso de mantenimiento)', 'WIP (shows a maintenance notice)')}</label></div>
      </div>
    </section>
    <section class="editor-page-content" aria-labelledby="pageContentHeading" ${isRedirect ? 'hidden' : ''}>
      <div class="editor-page-content-heading"><h3 id="pageContentHeading">${t('Contenido de la página', 'Page content')}</h3><p>${t('Usa la barra de herramientas para dar formato al contenido.', 'Use the toolbar to format your content.')}</p></div>
      <div id="editContent" class="editor-content article" aria-label="${t('Contenido de la página', 'Page content')}"></div>
    </section>
    </div>
    <div class="form-message auth-error" hidden></div><div class="editor-page-actions">
      <button class="secondary-button" id="cancelEditor">${t('Cancelar', 'Cancel')}</button>
      <button class="secondary-button" id="saveDraft" disabled>${t('Guardar como borrador', 'Save as Draft')}</button>
      <button class="primary-button" id="savePage" disabled>${t('Guardar y publicar', 'Save and Publish')}</button></div>`;
  const brand = bindBrandFields(editor, 'editIcon', { onChange: () => { state.dirty = true; } });
  let draftTags = Array.isArray(page?.tags) ? [...page.tags] : [], savingPage = false;
  const paintTags = () => {
    renderArticleTags($('#editPageType', editor).value === 'redirect' ? [] : draftTags, true);
    $('#editTagChips', editor).innerHTML = draftTags.map((tag,index) => '<span class="tag-chip">' + esc(tag) + '<button type="button" data-remove-tag="' + index + '" aria-label="' + esc(t('Quitar tag', 'Remove tag') + ': ' + tag) + '">×</button></span>').join(''); };
  $('#editTagChips', editor).onclick = event => { const remove = event.target.closest('[data-remove-tag]'); if (remove) { draftTags.splice(Number(remove.dataset.removeTag),1); paintTags(); state.dirty = true; } };
  const addTag = () => { const input = $('#editTags', editor), value = input.value.trim().replace(/\s+/g,' '); if (!value) return; if (draftTags.length >= 20 || value.length > 50 || /[<>\x00-\x1f]/.test(value)) { showError(editor, validationError(t('Usa hasta 20 tags de 1–50 caracteres, sin HTML.', 'Use up to 20 tags of 1–50 characters, without HTML.'))); return; } if (!draftTags.some(tag => tag.toLowerCase() === value.toLowerCase())) draftTags.push(value); input.value = ''; paintTags(); state.dirty = true; };
  $('#editTags', editor).onkeydown = event => { if (event.key === 'Enter') { event.preventDefault(); addTag(); } };
  $('#editTags', editor).onblur = addTag;
  $('#editWip', editor).onchange = () => { state.dirty = true; };
  paintTags();
  $('#addPageTag', editor).onclick = addTag;
  if (page) {
    const historyButton = document.createElement('button');
    historyButton.type = 'button';
    historyButton.className = 'secondary-button';
    historyButton.textContent = t('Historial', 'History');
    $('.editor-page-header', editor).append(historyButton);
    historyButton.onclick = async () => {
      try {
        const historySpace = state.space;
        if (state.dirty) {
          const discard = await settledDialog({
            icon: 'warning',
            title: t('Hay cambios sin guardar', 'Unsaved changes'),
            text: t('Restaurar una revisión descartará los cambios actuales.', 'Restoring a revision will discard your current changes.'),
            showCancelButton: true,
            confirmButtonText: t('Continuar', 'Continue'),
            cancelButtonText: t('Cancelar', 'Cancel'),
          });
          if (!discard.isConfirmed) return;
        }
        const revisions = await api(
          `/api/admin/pages/${encodeURIComponent(currentSlug)}/revisions`,
          { headers: { 'X-Wiki-Space': historySpace } },
        );
        if (state.space !== historySpace)
          throw new Error(t('El espacio de trabajo cambió durante la consulta.', 'The workspace changed while loading history.'));
        if (!revisions.revisions.length) {
          await settledDialog({
            icon: 'info',
            text: t('Esta página aún no tiene revisiones anteriores.', 'This page has no previous revisions yet.'),
          });
          return;
        }
        const choice = await settledDialog({
          title: t('Historial de revisiones', 'Revision history'),
          input: 'select',
          inputPlaceholder: t('Selecciona una revisión', 'Select a revision'),
          inputOptions: Object.fromEntries(
            revisions.revisions.map((revision) => [
              revision.id,
              `${new Date(revision.revision_at).toLocaleString(state.lang, { timeZone: state.config.site.timeZone })} — ${revision.revision_by_name || t('Usuario eliminado', 'Deleted user')}`,
            ]),
          ),
          showCancelButton: true,
          confirmButtonText: t('Restaurar', 'Restore'),
          cancelButtonText: t('Cancelar', 'Cancel'),
        });
        if (!choice.isConfirmed || !choice.value) return;
        const confirmation = await settledDialog({
          icon: 'warning',
          title: t('¿Restaurar esta revisión?', 'Restore this revision?'),
          text: t('El estado actual se conservará en el historial.', 'The current page will be preserved in the history.'),
          showCancelButton: true,
          confirmButtonText: t('Restaurar', 'Restore'),
          cancelButtonText: t('Cancelar', 'Cancel'),
        });
        if (!confirmation.isConfirmed) return;
        const saveSpace = historySpace;
        await api(
          `/api/admin/pages/${encodeURIComponent(currentSlug)}/revisions/${encodeURIComponent(choice.value)}/restore`,
          { method: 'PUT', headers: { 'X-Wiki-Space': saveSpace } },
        );
        state.dirty = false;
        const refreshed = await api(`/api/admin/pages/${encodeURIComponent(currentSlug)}`, {
          headers: { 'X-Wiki-Space': saveSpace },
        });
        if (state.space !== saveSpace)
          throw new Error(t('El espacio de trabajo cambió durante la restauración.', 'The workspace changed while restoring.'));
        await openEditor(root, { ...page, ...refreshed.page });
      } catch (error) {
        showError(editor, error);
      }
    };
  }
  const updateEditorHeading = (title) => {
    const action = page ? t('Editar página', 'Edit page') : t('Crear nueva página', 'Create new page');
    $('#editorHeading', editor).textContent = title ? action + ': ' + title : action;
  };
  const content = $('#editContent', editor),
    language = $('#editLanguage', editor),
    draftTitles = { ...(page?.titles || {}) },
    draftContent = { ...(page?.content || {}) };
  let instance;
  const fill = (lang) => {
    $('#editTitle').value = draftTitles[lang] || '';
    const html = editorHtmlFromMarkup(draftContent[lang] || '');
    if (instance) instance.setContent(html); else content.innerHTML = html;
    updateEditorHeading(draftTitles[lang]); language.dataset.current = lang;
  };
  fill(language.value);
  const editorControls=[...editor.querySelectorAll('input,select,textarea,button')].map(control=>[control,control.disabled]);
  editorControls.forEach(([control])=>control.disabled=true);
  instance = await mountWikiEditor(content, () => {
    draftContent[language.value] = editorContentHtml(content); state.dirty = true; renderEditorToc(content);
  });
  editorControls.forEach(([control,disabled])=>{if(control.isConnected)control.disabled=disabled;});
  renderEditorToc(content);
  language.onchange = () => {
    const previous = language.dataset.current;
    draftTitles[previous] = $('#editTitle').value;
    draftContent[previous] = editorContentHtml(content);
    fill(language.value); renderEditorToc(content);
  };
  $('#editTitle').oninput = () => {
    draftTitles[language.value] = $('#editTitle').value;
    updateEditorHeading($('#editTitle').value);
    state.dirty = true;
    instance?.wikiRefreshPreview?.();
  };
  $('#editPageType').onchange = () => {
    const redirect = $('#editPageType').value === 'redirect';
    $('#redirectPageFields').hidden = !redirect;
    $('#contentPageFields').hidden = redirect;
    $('.editor-page-content', editor).hidden = redirect;
    content.hidden = redirect;
    instance?.wikiRefreshPreview?.();
    paintTags();
    renderEditorToc(content);
    state.dirty = true;
  };
  $('#redirectUrl').oninput = () => { state.dirty = true; };
  $('#editCategory').onchange = () => (state.dirty = true);
  $('#saveDraft').onclick = event => $('#savePage').onclick(event);
  $('#savePage').onclick = async (event) => {
    event.preventDefault();
    if (savingPage) return;
    savingPage = true;
    const isDraft = event.currentTarget.id === 'saveDraft';
    const saveButton = event.currentTarget,
      finishLoading = beginButtonLoading(saveButton);
    try {
      await new Promise((resolve) => requestAnimationFrame(() => resolve()));
      instance?.wikiCheckA11y?.({silent:true,links:true}).catch(()=>{});
      draftTitles[language.value] = $('#editTitle').value.trim();
      draftContent[language.value] = editorContentHtml(content);
      const titles = Object.fromEntries(
          Object.entries(draftTitles)
            .map(([lang, value]) => [lang, String(value || '').trim()])
            .filter(([, value]) => value),
        ),
        contents = Object.fromEntries(
          Object.entries(draftContent)
            .map(([lang, value]) => [lang, String(value || '')])
            .filter(([, value]) => value.trim()),
        );
      const pageType = $('#editPageType').value;
      if (!brand.valid()) throw validationError(t('Selecciona una marca válida.', 'Select a valid brand.'));
      if (!Object.keys(titles).length)
        throw validationError(
          t('Agrega un título en al menos un idioma.', 'Add a title in at least one language.'),
        );
      if (!isDraft && pageType === 'content' && !Object.keys(contents).length)
        throw validationError(
          t('Agrega contenido en al menos un idioma.', 'Add content in at least one language.'),
        );
      if (pageType === 'redirect' && !$('#redirectUrl').value.trim())
        throw validationError(t('Ingresa la URL de destino.', 'Enter the destination URL.'));
      const slug = currentSlug || slugFrom(titles[state.lang] || Object.values(titles)[0]);
      const saveSpace = state.space,
        saved = await api(`/api/admin/pages/${encodeURIComponent(slug)}`, {
          method: 'PUT',
          headers: { 'X-Wiki-Space': saveSpace },
          body: JSON.stringify({
            titles,
            content: pageType === 'content' ? contents : {},
            icon: brand.value(),
            pageType,
            publicationStatus: isDraft ? 'draft' : 'published',
            isWip: pageType === 'content' && $('#editWip').checked,
            tags: pageType === 'content' ? draftTags : [],
            redirectUrl: pageType === 'redirect' ? $('#redirectUrl').value.trim() : null,
            categoryId: $('#editCategory').value || null,
          }),
        });
      if (!saved.ok || saved.slug !== slug || saved.space !== saveSpace)
        throw new Error(
          t(
            'El servidor no confirmó el guardado de la página en el espacio seleccionado.',
            'The server did not confirm saving this page in the selected space.',
          ),
        );
      state.dirty = false;
      currentSlug = slug;
      document.dispatchEvent(new CustomEvent('wiki:page-saved'));
      const persisted=saved.page?.id ? saved.page : page?.id ? page : (await api('/api/admin/pages/'+encodeURIComponent(slug))).page;
      state.page = { ...page, ...persisted, ...saved.page, slug, page_type: pageType, tags: draftTags };
      state.editPage = state.page;
      history.replaceState({}, '', pageEditorUrl(state.page, false));
      state.editorUrl = location.pathname + location.search;
      setNotice(t('Página guardada.', 'Page saved.'));
    } catch (error) {
      showError(editor, error);
    } finally {
      finishLoading();
      savingPage = false;
    }
  };
  $('#cancelEditor').onclick = async () => {
    if (!(await confirmUnsaved())) return;
    state.dirty = false;
    await adminView('pages');
  };
  instance.wikiRefreshPreview?.();
  for (const id of ['saveDraft', 'savePage']) $('#' + id, editor).disabled = false;

}
async function backupsTab(root) {
  const result = await api('/api/admin/backups'),
    permissions = result.permissions || {},
    formatDate = (value, timeZone = result.timeZone || 'America/Guayaquil') =>
      new Intl.DateTimeFormat(state.lang === 'es' ? 'es-EC' : 'en-US', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone,
      }).format(new Date(value));
  let currentPage = 1;
  const rows = () => {
    const list = result.backups || [],
      pages = Math.max(1, Math.ceil(list.length / 5)),
      visible = list.slice((currentPage - 1) * 5, currentPage * 5);
    return visible.length
      ? visible
          .map(
            (item) =>
              '<div class="backup-row"><div class="backup-row-info"><strong>' +
              esc(formatDate(item.createdAt)) +
              '</strong><small>' +
              esc(item.name + '.zip') +
              '</small></div>' +
              (permissions.export
                ? '<a class="secondary-button" href="/api/admin/backups/' +
                  encodeURIComponent(item.name) +
                  '/export" download="' +
                  esc(item.name) +
                  '.zip" title="' +
                  t('Exportar backup', 'Export backup') +
                  '"><i class="fa-solid fa-arrow-down"></i> ' +
                  t('Exportar', 'Export') +
                  '</a>'
                : '') +
              '</div>',
          )
          .join('')
      : '<p class="empty-state">' +
          t('Todavía no hay copias de seguridad.', 'No backups have been created yet.') +
          '</p>';
  };
  root.innerHTML =
    '<section class="admin-section backup-schedule-section"><div><h2>' +
    t('Programación y retención', 'Schedule and retention') +
    '</h2><p>' +
    t(
      'El horario de ejecución usa la zona horaria elegida. La retención elimina las copias más antiguas.',
      'Scheduled runs use the selected time zone. Retention deletes the oldest backups.',
    ) +
    '</p></div><div class="backup-settings-grid">' +
    (permissions.schedule
      ? '<label><span class="admin-label">' +
        t('Máximo de backups', 'Maximum backups') +
        ' <strong id="backupRetentionValue">' +
        esc(result.retention) +
        '</strong></span><input id="backupRetention" type="range" min="0" max="30" step="1" value="' +
        esc(result.retention) +
        '"><small>' +
        t('Selecciona 0 para desactivar la creación de copias.', 'Select 0 to disable backup creation.') +
        '</small></label><label><span class="admin-label">CRON</span><input class="settings-input" id="backupCron" maxlength="100" value="' +
        esc(result.cron) +
        '" placeholder="0 2 * * *"><small>' +
        t('Siguiente ejecución: ', 'Next run: ') +
        esc(result.nextRunAt ? formatDate(result.nextRunAt) : t('Desactivada', 'Disabled')) +
        '</small></label>'
      : '<p>' +
        t(
          'No tienes permiso para cambiar programación y retención.',
          'You cannot edit the schedule or retention.',
        ) +
        '</p>') +
    '</div><details class="cron-cheatsheet"><summary>' +
    t('CRON cheatsheet', 'CRON cheatsheet') +
    '</summary><p>' +
    t(
      'Formato: minuto hora día-del-mes mes día-de-semana. Se aceptan *, pasos */n, rangos y listas con comas.',
      'Format: minute hour day-of-month month day-of-week. Supports *, */n steps, ranges, and comma-separated lists.',
    ) +
    '</p><ul><li><code>0 2 * * *</code> — ' +
    t('Todos los días a las 02:00', 'Every day at 02:00') +
    '</li><li><code>30 4 * * 1</code> — ' +
    t('Cada lunes a las 04:30', 'Every Monday at 04:30') +
    '</li><li><code>0 */6 * * *</code> — ' +
    t('Cada 6 horas', 'Every 6 hours') +
    '</li><li><code>0 2 1 * *</code> — ' +
    t('El primer día de cada mes a las 02:00', 'At 02:00 on the first day of every month') +
    '</li></ul><small>' +
    t(
      'El horario usa cinco campos estándar; el día de semana usa 0–7 (domingo 0 o 7).',
      'The schedule uses five standard fields; weekday uses 0–7 (Sunday is 0 or 7).',
    ) +
    '</small></details>' +
    (permissions.schedule
      ? '<button class="primary-button" id="saveBackupSchedule"><i class="fa-solid fa-floppy-disk"></i> ' +
        t('Guardar programación', 'Save schedule') +
        '</button>'
      : '') +
    '</section><section class="admin-section backup-list-section"><div class="section-heading"><div><h2>' +
    t('Copias recientes', 'Recent backups') +
    '</h2><p>' +
    t(
      'La más reciente aparece primero. Se muestran hasta cinco por página.',
      'Newest first. Up to five backups are shown per page.',
    ) +
    '</p></div><div class="backup-heading-actions"><span class="category-count backup-count">' +
    (result.backups || []).length +
    ' / ' +
    esc(result.retention) +
    '</span>' +
    (permissions.export && result.retention !== 0
      ? '<button class="primary-button" type="button" id="createBackup"><i class="fa-solid fa-plus"></i> ' +
        t('CREAR BACKUP', 'CREATE BACKUP') +
        '</button>'
      : '') +
    '</div></div><div id="backupRows">' +
    rows() +
    '</div><div class="backup-pagination" id="backupPagination"></div></section><section class="admin-section backup-import-section"><div><h2>' +
    t('Importar backup', 'Import backup') +
    '</h2><p>' +
    t(
      'Sube un ZIP exportado por esta wiki. Se restaurarán los datos y las imágenes. El servidor y su configuración local no se reemplazan.',
      'Upload a ZIP exported by this wiki. Data and images are restored. Server code and local configuration are not replaced.',
    ) +
    '</p></div>' +
    (permissions.import
      ? '<form id="backupImportForm"><label class="backup-file-input"><i class="fa-solid fa-file-zipper"></i><span>' +
        t('Seleccionar backup ZIP', 'Select backup ZIP') +
        '</span><input id="backupFile" type="file" accept=".zip,application/zip" data-max-size="262144000" required></label><button class="danger-button" type="submit" id="importBackup"><i class="fa-solid fa-arrow-up"></i> ' +
        t('Importar backup', 'Import backup') +
        '</button></form>'
      : '<p>' + t('No tienes permiso para importar backups.', 'You cannot import backups.') + '</p>') +
    '</section>';
  const renderPagination = () => {
    const list = result.backups || [],
      pages = Math.max(1, Math.ceil(list.length / 5)),
      pager = $('#backupPagination', root);
    if (!pager) return;
    if (pages > 1)
      TxPagination.render(pager, currentPage, pages, 'data-backup-page', {
        previous: t('Anterior', 'Previous'),
        next: t('Siguiente', 'Next'),
        page: t('Página', 'Page'),
      });
    else pager.replaceChildren();
    pager.onclick = (event) => {
      const target = event.target.closest('[data-backup-page]')?.dataset.backupPage;
      if (!target) return;
      currentPage = Number(target);
      $('#backupRows', root).innerHTML = rows();
      renderPagination();
    };
  };
  renderPagination();
  const createBackupButton = $('#createBackup', root),
    backupNamesBeforeCreate = new Set((result.backups || []).map((item) => item.name)),
    waitForBackup = async (showSuccess) => {
      if (!createBackupButton) return null;
      createBackupButton.disabled = true;
      createBackupButton.setAttribute('aria-busy', 'true');
      createBackupButton.innerHTML =
        '<i class="fa-solid fa-circle-notch fa-spin" aria-hidden="true"></i> ' +
        t('Creando backup…', 'Creating backup…');
      try {
        for (let attempt = 0; attempt < 900 && createBackupButton.isConnected; attempt++) {
          await new Promise((resolve) => setTimeout(resolve, 2000));
          const latest = await api('/api/admin/backups'),
            created = (latest.backups || []).find((item) => !backupNamesBeforeCreate.has(item.name));
          if (created) {
            await adminView('backups');
            if (showSuccess)
              await notify({
                icon: 'success',
                title: t('Backup creado', 'Backup created'),
                text: formatDate(created.createdAt),
              });
            return created;
          }
          if (!latest.creating) {
            if (showSuccess) throw new Error(t('No se pudo completar el backup.', 'The backup could not be completed.'));
            await adminView('backups');
            return null;
          }
        }
        if (showSuccess) throw new Error(t('El backup sigue en proceso. Recarga la página para consultar su estado.', 'The backup is still running. Reload the page to check its status.'));
      } catch (error) {
        if (showSuccess) showError(root, error);
      } finally {
        if (createBackupButton.isConnected) {
          createBackupButton.disabled = false;
          createBackupButton.removeAttribute('aria-busy');
          createBackupButton.innerHTML =
            '<i class="fa-solid fa-plus" aria-hidden="true"></i> ' + t('CREAR BACKUP', 'CREATE BACKUP');
        }
      }
      return null;
    };
  if (result.creating) void waitForBackup(false);
  createBackupButton?.addEventListener('click', async () => {
    try {
      await api('/api/admin/backups/create', { method: 'POST', body: '{}' });
      await waitForBackup(true);
    } catch (error) {
      showError(root, error);
    }
  });
  $('#backupRetention', root)?.addEventListener(
    'input',
    (event) => ($('#backupRetentionValue', root).textContent = event.target.value),
  );
  $('#saveBackupSchedule', root)?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const saved = await api('/api/admin/backups/schedule', {
        method: 'PUT',
        body: JSON.stringify({
          cron: $('#backupCron', root).value.trim(),
          retention: Number($('#backupRetention', root).value),
        }),
      });
      await notify({
        icon: 'success',
        title: t('Programación guardada', 'Schedule saved'),
        text: saved.nextRunAt ? t('Próxima ejecución: ', 'Next run: ') + formatDate(saved.nextRunAt, saved.timeZone) : t('Copias desactivadas.', 'Backup creation disabled.'),
      });
      await adminView('backups');
    } catch (error) {
      showError(root, error);
    } finally {
      button.disabled = false;
    }
  });
  $('#backupImportForm', root)?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const file = $('#backupFile', root).files[0];
    if (!file) return;
    const confirmation = await settledDialog({
      icon: 'warning',
      title: t('¿Importar y restaurar este backup?', 'Import and restore this backup?'),
      text: t(
        'Los datos actuales de la wiki serán reemplazados y se cerrará la sesión al terminar.',
        'Current wiki data will be replaced and your session will end after import.',
      ),
      showCancelButton: true,
      confirmButtonText: t('Restaurar backup', 'Restore backup'),
      cancelButtonText: t('Cancelar', 'Cancel'),
      reverseButtons: true,
    });
    if (!confirmation.isConfirmed) return;
    const button = $('#importBackup', root);
    button.disabled = true;
    button.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> ' + t('Importando…', 'Importing…');
    try {
      const body = new FormData();
      body.append('backup', file);
      const response = await request('/api/admin/backups/import', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'X-CSRF-Token': state.csrf },
          body,
        }),
        data = await response
          .json()
          .catch(() => ({ error: t('Respuesta inválida del servidor.', 'Invalid server response.') }));
      if (!response.ok)
        throw responseError(response, data.error || t('No se pudo importar el backup.', 'Backup import failed.'));
      await notify({
        icon: 'success',
        title: t('Backup restaurado', 'Backup restored'),
        text: t(
          'Se restauraron los datos y las imágenes. Vuelve a iniciar sesión.',
          'Data and images were restored. Sign in again.',
        ),
      });
      location.assign('/login');
    } catch (error) {
      showError(root, error);
    } finally {
      button.disabled = false;
      button.innerHTML = '<i class="fa-solid fa-arrow-up"></i> ' + t('Importar backup', 'Import backup');
    }
  });
}
function slugFrom(value) {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 150);
}
const codeLanguages = [
  ['yaml', 'YAML'],
  ['json', 'JSON'],
  ['properties', 'Java Properties'],
  ['toml', 'TOML'],
  ['ini', 'INI / Config'],
  ['env', 'Environment Variables'],
  ['xml', 'XML'],
  ['html', 'HTML'],
  ['css', 'CSS'],
  ['scss', 'SCSS'],
  ['less', 'LESS'],
  ['javascript', 'JavaScript'],
  ['typescript', 'TypeScript'],
  ['php', 'PHP'],
  ['python', 'Python'],
  ['bash', 'Bash / Shell Script'],
  ['batch', 'Windows Batch'],
  ['lua', 'Lua'],
  ['java', 'Java'],
  ['c', 'C'],
  ['cpp', 'C++'],
  ['csharp', 'C#'],
  ['go', 'Go'],
  ['rust', 'Rust'],
  ['ruby', 'Ruby'],
  ['perl', 'Perl'],
  ['sql', 'SQL'],
  ['text', 'Texto Plano'],
  ['markdown', 'Markdown'],
  ['dockerfile', 'Dockerfile'],
  ['git', 'Git'],
  ['log', 'Log'],
];
function highlightCodeBlock(block) {
  const code = block?.querySelector('pre code');
  if (!code) return;
  const language = block.querySelector('.code-format-label')?.dataset.language || 'text',
    source = codeBlockText(code),
    prism = window.Prism,
    grammar = language === 'env' ? 'bash' : language;
  code.textContent = source;
  if (language === 'text' || source.length > 200000) return;
  if (!prism) {
    ensurePrismLoaded()
      .then(() => highlightCodeBlock(block))
      .catch((error) => console.error('[Teralth Wiki] Code syntax highlighter unavailable:', error));
    return;
  }
  if (!prism.languages[grammar]) {
    console.error('[Teralth Wiki] Code syntax highlighter unavailable for language:', language);
    return;
  }
  code.innerHTML = prism.highlight(source, prism.languages[grammar], grammar);
}
function ensurePrismLoaded() {
  if (window.Prism) return Promise.resolve(window.Prism);
  if (!prismLoadPromise) {
    prismLoadPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = localAssetUrl('/vendor/prism/prism.js');
      script.async = true;
      script.onload = () => window.Prism ? resolve(window.Prism) : reject(new Error('Prism did not initialize.'));
      script.onerror = () => reject(new Error('Prism could not be loaded.'));
      document.head.append(script);
    }).catch((error) => {
      prismLoadPromise = null;
      throw error;
    });
  }
  return prismLoadPromise;
}
function codeBlockText(code) {
  const read = (node) => {
    if (node.nodeType === Node.TEXT_NODE) return node.nodeValue || '';
    if (node.nodeType !== Node.ELEMENT_NODE) return '';
    if (node.tagName === 'BR') return '\n';
    const children = [...node.childNodes];
    if (/^(DIV|P)$/.test(node.tagName) && children.length === 1 && children[0].nodeName === 'BR') return '';
    let text = '', previousBlock = false;
    children.forEach((child, index) => {
      const isBlock = child.nodeType === Node.ELEMENT_NODE && /^(DIV|P)$/.test(child.tagName);
      if (index && (isBlock || (previousBlock && child.nodeName !== 'BR'))) text += '\n';
      text += read(child);
      previousBlock = isBlock;
    });
    return text;
  };
  return read(code);
}
function stripEditorTableUi(root) {
  root.querySelectorAll('.editor-table-controls,.table-edge-plus,.table-edit-tools').forEach(node => node.remove());
  root.querySelectorAll('.editor-table-wrapper').forEach(wrapper => {
    const table = wrapper.querySelector('table');
    if (table) wrapper.replaceWith(table);
    else wrapper.remove();
  });
}
function normalizeHintContents(root) {
  const prefixes = {
    info: /^(?:info|informaci[oó]n)\s*:/i,
    success: /^(?:success|[eé]xito)\s*:/i,
    warning: /^(?:warning|advertencia)\s*:/i,
    error: /^(?:error)\s*:/i,
  };
  root.querySelectorAll('.hint').forEach((hint) => {
    const kind = Object.keys(prefixes).find((name) => hint.classList.contains(name)),
      body = hint.querySelector('.hint-body'),
      next = hint.nextElementSibling;
    if (!kind || !body || body.textContent.trim() || body.querySelector('img,table,iframe') || !next?.matches('p')) return;
    if (!prefixes[kind].test(next.textContent.trim())) return;
    body.replaceChildren(...next.childNodes);
    next.remove();
  });
}
function normalizeEditorMediaBoundaries(root) {
  const widgets = [...root.querySelectorAll('.editor-image-component,.editor-image-resize,.video-embed')]
    .filter((widget) => !(widget.matches('.editor-image-resize') && widget.closest('.editor-image-component')));
  widgets.forEach((widget) => {
    const parent = widget.parentElement;
    if (!parent || !root.contains(parent)) return;
    if (parent.matches('p')) {
      const before = parent.cloneNode(false), after = parent.cloneNode(false);
      let destination = before;
      [...parent.childNodes].forEach((child) => {
        if (child === widget) destination = after;
        else destination.append(child);
      });
      const hasContent = (paragraph) => [...paragraph.childNodes].some((child) =>
        child.nodeType === Node.TEXT_NODE ? Boolean(child.nodeValue.trim()) : !child.matches?.('br'));
      const replacement = document.createDocumentFragment();
      if (hasContent(before)) replacement.append(before);
      replacement.append(widget);
      if (hasContent(after)) replacement.append(after);
      parent.replaceWith(replacement);
    }
    const host = widget.parentElement;
    if (!host) return;
    if (!widget.previousElementSibling?.matches('p')) {
      const paragraph = document.createElement('p');
      paragraph.append(document.createElement('br'));
      widget.before(paragraph);
    }
    if (!widget.nextElementSibling?.matches('p')) {
      const paragraph = document.createElement('p');
      paragraph.append(document.createElement('br'));
      widget.after(paragraph);
    }
  });
}
function leaveInlineFormattingAtCaret(root) {
  const selection = getSelection();
  if (!selection?.rangeCount || !selection.isCollapsed) return;
  for (let pass = 0; pass < 8; pass++) {
    const range = selection.getRangeAt(0),
      node =
        range.startContainer?.nodeType === Node.ELEMENT_NODE
          ? range.startContainer
          : range.startContainer?.parentElement,
      wrapper = node?.closest?.('b,strong,i,em,u,s,del,span[style]');
    if (!wrapper || !root.contains(wrapper)) break;
    const trailingRange = document.createRange();
    trailingRange.selectNodeContents(wrapper);
    try {
      trailingRange.setStart(range.startContainer, range.startOffset);
    } catch {
      break;
    }
    const trailing = trailingRange.extractContents();
    if (trailing.childNodes.length) {
      const clone = wrapper.cloneNode(false);
      clone.append(trailing);
      wrapper.after(clone);
    }
    const next = document.createRange();
    next.setStartAfter(wrapper);
    next.collapse(true);
    selection.removeAllRanges();
    selection.addRange(next);
  }
}
function editorContentHtml(content) {
  const instance=window.tinymce?.get(content.id),clone=document.createElement('div');
  // TinyMCE reconstructs media from its inert editor placeholders here.
  clone.innerHTML=instance?.initialized?instance.getContent():content.innerHTML;
  clone.querySelectorAll('[data-wiki-folded]').forEach(node=>{node.removeAttribute('hidden');node.removeAttribute('data-wiki-folded');});
  clone.querySelectorAll('[data-mce-bogus="all"],[data-wiki-ui],[data-wiki-fold-control]').forEach(node => node.remove());
  clone.querySelectorAll('.scroll-active').forEach(node => node.classList.remove('scroll-active'));
  stripEditorTableUi(clone);
  clone.querySelectorAll('*').forEach(node => { for (const attribute of [...node.attributes]) if (attribute.name.startsWith('data-mce-')) node.removeAttribute(attribute.name); });
  clone.querySelectorAll('.editor-code-delete,.editor-spoiler-delete').forEach((node) => node.remove());
  clone.querySelectorAll('details[data-open]').forEach(node=>{if(node.dataset.open==='true')node.setAttribute('open','');else node.removeAttribute('open');});
  clone.querySelectorAll('.wiki-spoiler:not([data-open])').forEach(node=>node.removeAttribute('open'));
  clone.querySelectorAll('.code-block pre code').forEach((code) => {
    code.textContent = codeBlockText(code);
  });
  clone.querySelectorAll('.table-edit-tools').forEach((node) => node.remove());
  clone.querySelectorAll('.editor-image-resize-handle').forEach((node) => node.remove());
  clone.querySelectorAll('.editor-image-resize').forEach((wrapper) => {
    while (wrapper.firstChild) wrapper.before(wrapper.firstChild);
    wrapper.remove();
  });
  clone.querySelectorAll('.editor-image-component').forEach((wrapper) => {
    while (wrapper.firstChild) wrapper.before(wrapper.firstChild);
    wrapper.remove();
  });
  clone.querySelectorAll('.editor-media-selected').forEach((node) => node.classList.remove('editor-media-selected'));
  clone.querySelectorAll('.editor-video-component,.editor-media-component').forEach((node) => {
    node.classList.remove('editor-video-component', 'editor-media-component');
  });
  clone.querySelectorAll('[contenteditable],[data-editor-media-caret]').forEach((node) => {
    node.removeAttribute('contenteditable');
    node.removeAttribute('data-editor-media-caret');
  });
  const walker = document.createTreeWalker(clone, NodeFilter.SHOW_TEXT),
    nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  nodes.forEach((node) => {
    if (node.parentElement.closest('code,pre,.code-block')) return;
    const text = node.nodeValue,
      pattern = /(?<!`)`([^`\r\n]+)`(?!`)/g;
    let match,
      last = 0,
      fragment;
    while ((match = pattern.exec(text))) {
      if (!fragment) fragment = document.createDocumentFragment();
      fragment.append(document.createTextNode(text.slice(last, match.index)));
      const code = document.createElement('code');
      code.textContent = match[1];
      fragment.append(code);
      last = pattern.lastIndex;
    }
    if (fragment) {
      fragment.append(document.createTextNode(text.slice(last)));
      node.replaceWith(fragment);
    }
  });
  return clone.innerHTML;
}
function editorMarkupFromHtml(html) {
  const box = document.createElement('div');
  box.innerHTML = html;
  box.querySelectorAll('.scroll-active').forEach(node => node.classList.remove('scroll-active'));
  stripEditorTableUi(box);
  const serialize = (node) => {
    if (node.nodeType === Node.TEXT_NODE) return node.nodeValue || '';
    if (node.nodeType !== Node.ELEMENT_NODE) return '';
    if (node.matches('.wiki-spoiler')) {
      const label = node.querySelector(':scope > summary > .spoiler-title'),
        body = node.querySelector(':scope > .spoiler-body');
      return '<details class="wiki-spoiler"><summary><i class="spoiler-icon fa-solid fa-eye-slash"></i><span class="spoiler-title">' +
        esc(label?.textContent || '') + '</span></summary><div class="spoiler-body">' +
        (body ? [...body.childNodes].map(serialize).join('') : '') + '</div></details>';
    }
    const tag = node.tagName.toLowerCase();
    if (node.classList.contains('editor-indent'))
      return '[indent]' + [...node.childNodes].map(serialize).join('') + '[/indent]';
    if (tag === 'div' && node.classList.contains('editor-image-component'))
      return [...node.childNodes]
        .filter((child) => !child.matches?.('.editor-image-resize-handle'))
        .map(serialize)
        .join('');
    if (tag === 'div' && node.classList.contains('editor-video-component')) {
      const classes = [...node.classList].filter((name) => name === 'video-embed' || /^editor-align-(left|center|right|justify)$/.test(name));
      const width = /^(?:1[2-9]\d|[2-9]\d{2}|1\d{3})px$/.test(node.style.width) ? ` style="width:${node.style.width}"` : '';
      return `<div class="${classes.join(' ')}"${width}>${[...node.childNodes].filter((child) => !child.matches?.('.editor-image-resize-handle')).map(serialize).join('')}</div>`;
    }
    if ((tag === 'span' || tag === 'div') && node.classList.contains('editor-image-resize'))
      return [...node.childNodes]
        .filter((child) => !child.matches?.('.editor-image-resize-handle'))
        .map(serialize)
        .join('');
    if(node.matches?.('[data-callout],.wiki-code-group,.wiki-api,.wiki-card-grid,details[data-open]')) return node.outerHTML;
    if (tag === 'div' && node.classList.contains('code-block')) {
      const language = node.querySelector('.code-format-label')?.dataset.language || 'text',
        code = node.querySelector('pre code') ? codeBlockText(node.querySelector('pre code')) : '';
      return '[code type="' + language + '"]' + code + '[/code]';
    }
    if (tag === 'div' && node.classList.contains('hint')) {
      const kind =
          ['info', 'success', 'warning', 'error'].find((value) => node.classList.contains(value)) || 'info',
        body = node.querySelector('.hint-body')?.innerHTML || '';
      return '[' + kind + ']' + body + '[/' + kind + ']';
    }
    if (tag === 'a' && node.classList.contains('external-link-card')) {
      const title = node.querySelector('strong')?.textContent || '',
        description = node.querySelector('small')?.textContent || '',
        url = node.getAttribute('href') || '',
        target = node.target === '_blank' ? 'blank' : 'same',
        attr = (value) => encodeURIComponent(String(value));
      return (
        '[external-link-v2 title="' +
        attr(title) +
        '" description="' +
        attr(description) +
        '" url="' +
        attr(url) +
        '" target="' +
        target +
        '"][/external-link-v2]'
      );
    }
    if (tag === 'table') {
      const rows = [...node.rows].map((row) =>
        [...row.cells].map((cell) =>
          // codeql[js/incomplete-sanitization] This emits editor markup that is re-parsed through editorHtmlFromMarkup's allowlist before rendering.
          [...cell.childNodes]
            .map(serialize)
            .join('')
            .replace(/\|/g, '\\|')
            .replace(/[\r\n]/g, ' '),
        ),
      );
      if (!rows.length) return '';
      const separator = '| ' + rows[0].map(() => '----').join(' | ') + ' |';
      return (
        '\n| ' +
        rows[0].join(' | ') +
        ' |\n' +
        separator +
        '\n' +
        rows
          .slice(1)
          .map((row) => '| ' + row.join(' | ') + ' |')
          .join('\n') +
        '\n'
      );
    }
    const content = [...node.childNodes].map(serialize).join('');
    if (tag === 'p' && node.style.textAlign)
      return '[align="' + node.style.textAlign + '"]' + content + '[/align]';
    if (/^h[1-6]$/.test(tag) || tag === 'p') return '[' + tag + ']' + content + '[/' + tag + ']';
    if (tag === 'span') {
      const rawStyle = node.getAttribute('style') || '',
        color = rawStyle.match(/(?:^|;)\s*color\s*:\s*(#[0-9a-f]{3,8}|inherit)/i)?.[1],
        background = rawStyle.match(/(?:^|;)\s*background-color\s*:\s*(#[0-9a-f]{3,8}|transparent)/i)?.[1],
        font = rawStyle
          .match(/(?:^|;)\s*font-family\s*:\s*([^;]+)/i)?.[1]
          ?.trim()
          .replaceAll('\"', '');
      if (color) return '[color=\"' + color + '\"]' + content + '[/color]';
      if (background) return '[mark=\"' + background + '\"]' + content + '[/mark]';
      if (font) return '[font=\"' + font + '\"]' + content + '[/font]';
    }
    if (tag === 'p' && node.style.textAlign)
      return '[align=\"' + node.style.textAlign + '\"]' + content + '[/align]';
    if (['b', 'strong'].includes(tag)) return '[b]' + content + '[/b]';
    if (['i', 'em'].includes(tag)) return '[i]' + content + '[/i]';
    if (tag === 'u') return '[u]' + content + '[/u]';
    if (tag === 's' || tag === 'del') return '[s]' + content + '[/s]';
    if (tag === 'br') return '<br>';
    if (tag === 'img') {
      const escapeAttr = (value) =>
          String(value || '')
            .replaceAll('&', '&amp;')
            .replaceAll('"', '&quot;')
            .replaceAll('<', '&lt;')
            .replaceAll('>', '&gt;'),
        attrs = ['src', 'alt', 'title', 'height', 'loading']
          .filter((name) => node.hasAttribute(name))
          .map((name) => ' ' + name + '="' + escapeAttr(node.getAttribute(name)) + '"'),
        width =
          node.dataset.userResized === 'true'
            ? Number(node.getAttribute('width')) || Math.round(node.getBoundingClientRect().width)
            : Number(node.getAttribute('width'));
      if (Number.isFinite(width) && width >= 16 && width <= 10000) attrs.push(' width="' + width + '"');
      return '<img' + attrs.join('') + '>';
    }
    const attrs = [...node.attributes]
      .filter((attr) =>
        [
          'class',
          'href',
          'target',
          'rel',
          'src',
          'alt',
          'title',
          'width',
          'height',
          'loading',
          'allowfullscreen',
          'type',
          'checked',
          'disabled',
          'data-language',
          'style',
          'loading',
        ].includes(attr.name),
      )
      .map(
        (attr) =>
          ' ' + attr.name + '="' + attr.value.replaceAll('&', '&amp;').replaceAll('"', '&quot;') + '"',
      )
      .join('');
    return '<' + tag + attrs + '>' + content + '</' + tag + '>';
  };
  return [...box.childNodes].map(serialize).join('');
}
function replaceNestedInlineMarkup(source) {
  const pattern = /\[(b|i|u|s)\]((?:(?!\[(?:b|i|u|s)\]).)*?)\[\/\1\]/gi;
  let value = String(source || '');
  for (let pass = 0; pass < 64; pass++) {
    const replaced = value.replace(pattern, (_, tag, body) => {
      const element = { b: 'strong', i: 'em', u: 'u', s: 'del' }[tag.toLowerCase()];
      return '<' + element + '>' + body + '</' + element + '>';
    });
    if (replaced === value) break;
    value = replaced;
  }
  return value;
}
function editorHtmlFromMarkup(source) {
  const codeBlocks = [];
  const decodeLegacyAttribute = (value) =>
    value.replace(/&(?:amp|lt|gt|quot|#39);/gi, (entity) => ({
      '&amp;': '&',
      '&lt;': '<',
      '&gt;': '>',
      '&quot;': '"',
      '&#39;': "'",
    })[entity.toLowerCase()] || entity);
  const renderExternalLink = (rawTitle, rawDescription, rawUrl, target, encoded = false) => {
    let title = rawTitle, description = rawDescription, href = rawUrl;
    if (encoded) {
      try {
        title = decodeURIComponent(title);
        description = decodeURIComponent(description);
        href = decodeURIComponent(href);
      } catch {
        return '';
      }
    } else {
      title = decodeLegacyAttribute(title);
      description = decodeLegacyAttribute(description);
      href = decodeLegacyAttribute(href);
    }
    let safeHref = '';
    try {
      const url = new URL(href, location.origin);
      if (['http:', 'https:', 'mailto:'].includes(url.protocol)&&(!window.TxWikiBlockSchema||TxWikiBlockSchema.safeHref(href))) safeHref = url.href;
    } catch {}
    return (
      '<a class="external-link-card"' +
      (safeHref ? ' href="' + esc(safeHref) + '"' : '') +
      ' ' +
      (target === 'blank' ? 'target="_blank" rel="noopener noreferrer"' : '') +
      '><i class="fa-solid fa-arrow-up-right-from-square"></i><span><strong>' +
      esc(title) +
      '</strong>' +
      (description ? '<small>' + esc(description) + '</small>' : '') +
      '</span></a>'
    );
  };
  let expanded = String(source)
    .replace(/\[code\s+type="([a-z0-9_-]{1,24})"\]([\s\S]*?)\[\/code\]/gi, (_, rawLanguage, rawCode) => {
      const language = codeLanguages.some(([id]) => id === rawLanguage.toLowerCase())
          ? rawLanguage.toLowerCase()
          : 'text',
        label = codeLanguages.find(([id]) => id === language)?.[1] || 'Texto Plano',
        escapeCode = (value) =>
          value.replace(
            /[&<>"']/g,
            (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char],
          ),
        token = 'WIKICODEBLOCK' + codeBlocks.length + 'TOKEN';
      codeBlocks.push(
        '<div class="code-block"><div class="code-block-heading"><span class="code-format-label" data-language="' +
          language +
          '">' +
          label +
          '</span><span class="code-copy-button" title="Copy code"><i class="fa-regular fa-copy"></i></span></div><pre><code class="language-' +
          language +
          '">' +
          escapeCode(rawCode) +
          '</code></pre></div>',
      );
      return token;
    })
    .replace(
      /\[external-link-v2 title="([^"]*)" description="([^"]*)" url="([^"]*)" target="(blank|same)"\]\[\/external-link-v2\]/gi,
      (_, title, description, url, target) => renderExternalLink(title, description, url, target, true),
    )
    .replace(
      /\[external-link title="([^"]*)" description="([^"]*)" url="([^"]*)" target="(blank|same)"\]\[\/external-link\]/gi,
      (_, title, description, url, target) => renderExternalLink(title, description, url, target),
    )
    .replace(
      /\[(info|success|warning|error)\]([\s\S]*?)\[\/\1\]/gi,
      (_, kind, body) =>
        '<div class="hint ' +
        kind.toLowerCase() +
        '"><i class="fa-solid ' +
        {
          info: 'fa-circle-info',
          success: 'fa-circle-check',
          warning: 'fa-triangle-exclamation',
          error: 'fa-circle-exclamation',
        }[kind.toLowerCase()] +
        ' hint-icon"></i><div class="hint-body">' +
        body +
        '</div></div>',
    )
    .replace(/\[indent\]([\s\S]*?)\[\/indent\]/gi, '<div class="editor-indent">$1</div>')
    .replace(
      /\[(color|mark|font)=\"(#[0-9a-f]{3,8}|inherit|transparent|Arial|Courier New|Georgia|Lucida Sans Unicode|Tahoma|Times New Roman|Trebuchet MS|Verdana)\"]([\s\S]*?)\[\/\1\]/gi,
      (_, kind, value, body) =>
        kind.toLowerCase() === 'font'
          ? '<span style=\"font-family:' + value + '\">' + body + '</span>'
          : '<span style=\"' +
            (kind.toLowerCase() === 'color' ? 'color' : 'background-color') +
            ':' +
            value +
            '\">' +
            body +
            '</span>',
    )
    .replace(
      /\[align=\"(left|center|right|justify)\"]([\s\S]*?)\[\/align\]/gi,
      (_, align, body) => '<p style=\"text-align:' + align + '\">' + body + '</p>',
    )
    .replace(
      /\[(p|h[1-6])\]([\s\S]*?)\[\/\1\]/gi,
      (_, tag, body) => '<' + tag.toLowerCase() + '>' + body + '</' + tag.toLowerCase() + '>',
    )

    .replace(
      /\[link=(https?:\/\/[^\]\s]+)\]([\s\S]*?)\[\/link\]/gi,
      '<a href="$1" target="_blank" rel="noopener noreferrer">$2</a>',
    )
    .replace(/(?:^|\n)((?:\|[^\n]*\|\n?){2,})(?=\n|$)/g, (_, block) => {
      const rows = block
        .trim()
        .split(/\r?\n/)
        .map((line) =>
          line
            .trim()
            .replace(/^\||\|$/g, '')
            .split(/(?<!\\)\|/)
            .map((cell) => cell.replace(/\\\|/g, '|').trim()),
        );
      if (rows.length < 2) return block;
      const hasSeparator = rows[1].every((cell) => /^:?-{2,}:?$/.test(cell));
      const header = rows[0],
        body = hasSeparator ? rows.slice(2) : rows.slice(1);
      return (
        '<table><thead><tr>' +
        header.map((cell) => '<th>' + cell + '</th>').join('') +
        '</tr></thead><tbody>' +
        body
          .map((row) => '<tr>' + header.map((_, i) => '<td>' + (row[i] || '') + '</td>').join('') + '</tr>')
          .join('') +
        '</tbody></table>'
      );
    });
  expanded = replaceNestedInlineMarkup(expanded);
  // codeql[js/xss-through-dom] The inert document is copied through copySafe's element, attribute, and URL allowlists below.
  const parsed = new DOMParser().parseFromString('<body>' + expanded + '</body>', 'text/html'),
    allowed = new Set([
      'a',
      'address',
      'article',
      'aside',
      'b',
      'blockquote',
      'br',
      'caption',
      'code',
      'del',
      'details',
      'div',
      'em',
      'figcaption',
      'figure',
      'h1',
      'h2',
      'h3',
      'h4',
      'h5',
      'h6',
      'hr',
      'i',
      'img',
      'iframe',
      'li',
      'ol',
      'p',
      'pre',
      's',
      'section',
      'span',
      'strong',
      'sub',
      'summary',
      'sup',
      'table',
      'tbody',
      'td',
      'th',
      'thead',
      'tr',
      'u',
      'ul',
      'input',
      'time',
      'kbd',
    ]);
  const canonicalStyleColor = value => {
    const rgb = value.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*(0|1|0?\.\d+))?\s*\)$/);
    if (!rgb) return value;
    const channels = rgb.slice(1,4).map(Number), alpha = rgb[4] === undefined ? 1 : Number(rgb[4]);
    if (channels.some(channel => channel > 255) || alpha < 0 || alpha > 1) return value;
    return '#' + [...channels,...(alpha < 1 ? [Math.round(alpha * 255)] : [])].map(channel => channel.toString(16).padStart(2,'0')).join('');
  };
  const copySafe = (node) => {
    if (node.nodeType === Node.TEXT_NODE) return document.createTextNode(node.nodeValue || '');
    if (node.nodeType !== Node.ELEMENT_NODE) return document.createDocumentFragment();
    const tag = node.tagName.toLowerCase();
    if ((tag === 'span' || tag === 'div') && node.classList.contains('editor-image-resize')) {
      const fragment = document.createDocumentFragment();
      [...node.childNodes]
        .filter((child) => !child.matches?.('.editor-image-resize-handle'))
        .forEach((child) => fragment.append(copySafe(child)));
      return fragment;
    }
    if (!allowed.has(tag)) {
      const fragment = document.createDocumentFragment();
      [...node.childNodes].forEach((child) => fragment.append(copySafe(child)));
      return fragment;
    }
    const out = document.createElement(tag), safeStyles = new Map();
    if(tag==='time'&&Number.isFinite(Date.parse(node.getAttribute('datetime'))))out.setAttribute('datetime',new Date(node.getAttribute('datetime')).toISOString());
    if(window.TxWikiBlockSchema) for(const attribute of [...node.attributes]) if(TxWikiBlockSchema.valid(attribute.name,attribute.value))out.setAttribute(attribute.name,attribute.value);
    if(tag==='details'&&node.dataset.open==='true')out.setAttribute('open','');
    if(['td','th'].includes(tag))for(const name of ['rowspan','colspan'])if(/^(?:[1-9]\d?|100)$/.test(node.getAttribute(name)||''))out.setAttribute(name,node.getAttribute(name));
    if (node.hasAttribute('class')) out.className = node.getAttribute('class').slice(0, 300);
    if (tag === 'a') {
      const href = node.getAttribute('href') || '';
      if (href) {
        try {
          const url = new URL(href, location.origin);
          if (['http:', 'https:', 'mailto:'].includes(url.protocol)&&(!window.TxWikiBlockSchema||TxWikiBlockSchema.safeHref(href))) out.setAttribute('href', url.href);
        } catch {}
      }
      if (node.getAttribute('target') === '_blank') {
        out.target = '_blank';
        out.rel = 'noopener noreferrer';
      }
    }
    if (tag === 'img') {
      const src = node.getAttribute('src') || '';
      if (src) {
        try {
          const url = new URL(src, location.origin);
          if (['http:', 'https:'].includes(url.protocol)) out.src = url.href;
        } catch {}
      }
      for (const key of ['alt', 'title', 'width', 'height'])
        if (node.hasAttribute(key)) out.setAttribute(key, node.getAttribute(key).slice(0, 500));
    }
    if (tag === 'iframe') {
      try {
        const url = new URL(node.getAttribute('src') || '');
        const policy=window.TxWikiEditorSettings?.iframe||{allowedDomains:['www.youtube-nocookie.com']};
        if (url.protocol === 'https:'&&!url.username&&!url.password&&(!url.port||url.port==='443')&&(policy.mode==='any'||policy.allowedDomains.includes(url.hostname))) out.src = url.href;
      } catch {}
      for (const key of ['title', 'loading','width','height'])
        if (node.hasAttribute(key)) out.setAttribute(key, node.getAttribute(key).slice(0, 200));
      if (node.hasAttribute('allowfullscreen')) out.setAttribute('allowfullscreen', '');
      out.setAttribute('sandbox','allow-scripts allow-same-origin allow-presentation');out.setAttribute('referrerpolicy','no-referrer');
    }
    if (['span', 'p', 'div'].includes(tag) && node.hasAttribute('style')) {
      for (const property of ['color', 'background-color', 'font-family', 'font-style', 'text-align', 'width', 'max-width']) {
        const rawStyle = node.getAttribute('style') || '';
        let value =
            (rawStyle.match(new RegExp('(?:^|;)\\s*' + property + '\\s*:\\s*([^;]+)', 'i')) ||
              [])[1]?.trim() || node.style.getPropertyValue(property).trim();
        if (property === 'font-family') value = value.replace(/^(['"])(.*)\1$/, '$2');
        if (['color','background-color'].includes(property)) value = canonicalStyleColor(value);
        if (
          property === 'font-family'
            ? /^(Arial|Courier New|Georgia|Lucida Sans Unicode|Tahoma|Times New Roman|Trebuchet MS|Verdana|inherit)$/i.test(
                value,
              )
            : property === 'font-style'
              ? /^(normal|italic|oblique)$/i.test(value)
              : property === 'text-align'
              ? /^(left|center|right|justify)$/i.test(value)
              : property === 'width'
                ? /^(?:1[2-9]\d|[2-9]\d{2}|1\d{3})px$/i.test(value)
                : property === 'max-width'
                  ? /^100%$/i.test(value)
              : property === 'color'
                ? /^(#[0-9a-f]{3,8}|inherit)$/i.test(value)
                : property === 'background-color'
                  ? /^(#[0-9a-f]{3,8}|transparent)$/i.test(value)
                  : /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value)
        )
          safeStyles.set(property, value);
      }
    }
    if (
      tag === 'span' &&
      node.hasAttribute('data-language') &&
      /^[a-z0-9_-]{1,24}$/i.test(node.getAttribute('data-language'))
    )
      out.dataset.language = node.getAttribute('data-language');
    if (tag === 'ol' && /^[1-9]\d{0,4}$/.test(node.getAttribute('start') || '')) out.setAttribute('start', node.getAttribute('start'));
    const formattingRules = {};
    if (['p','h1','h2','h3','h4','h5','h6','td','th'].includes(tag)) formattingRules['text-align'] = /^(left|center|right|justify)$/;
    if (['p','h1','h2','h3','h4','h5','h6'].includes(tag)) formattingRules['line-height'] = /^(1|1\.2|1\.5|1\.8|2|2\.5|3)$/;
    if (['p','h1','h2','h3','h4','h5','h6','ul','ol'].includes(tag)) formattingRules['padding-left'] = /^(?:0|40|80|120|160|200|240|280|320)px$/;
    if (tag === 'span') formattingRules['font-size'] = /^(12|14|16|18|20|24|28|32|36|48)px$/;
    if (tag === 'ul') formattingRules['list-style-type'] = /^(disc|circle|square|none)$/;
    if (tag === 'ol') formattingRules['list-style-type'] = /^(decimal|lower-alpha|upper-alpha|lower-roman|upper-roman|lower-greek)$/;
    if (['td','th','table'].includes(tag)) {
      formattingRules['border-color'] = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
      formattingRules['border-style'] = /^(none|solid|dashed|dotted|double)$/;
      formattingRules['border-width'] = /^(?:0|1|2|3|4|5|6|7|8)px$/;
    }
    if (['td','th'].includes(tag)) {
      formattingRules['vertical-align'] = /^(top|middle|bottom)$/;
      formattingRules['background-color'] = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
      formattingRules.padding = /^(?:0|2|4|6|8|10|12|14|16|20|24)px$/;
    }
    if (tag === 'table') {
      formattingRules.width = /^(?:[1-9]\d?|100)%$/;
      formattingRules['border-collapse'] = /^(collapse|separate)$/;
    }
    for (const [property, pattern] of Object.entries(formattingRules)) {
      let value = ((node.getAttribute('style') || '').match(new RegExp('(?:^|;)\\s*' + property + '\\s*:\\s*([^;]+)', 'i')) || [])[1]?.trim() || node.style.getPropertyValue(property).trim();
      if (['background-color','border-color'].includes(property)) value = canonicalStyleColor(value);
      if (pattern.test(value)) safeStyles.set(property, value);
    }
    if (tag === 'input' && node.getAttribute('type') === 'checkbox') {
      out.type = 'checkbox';
      out.disabled = true;
      if (node.hasAttribute('checked')) out.checked = true;
    }
    if (safeStyles.size) out.setAttribute('style', [...safeStyles].map(([property,value]) => property + ':' + value).join(';'));
    [...node.childNodes].forEach((child) => out.append(copySafe(child)));
    return out;
  };
  const clean = document.createElement('div');
  [...parsed.body.childNodes].forEach((child) => clean.append(copySafe(child)));
  let result = clean.innerHTML;
  codeBlocks.forEach((block, index) => {
    result = result.replace('WIKICODEBLOCK' + index + 'TOKEN', block);
  });
  return result;
}
async function categoriesTab(root) {
  const spaces = state.config.spaces || [],
    spaceOptions = spaces
      .map(
        (space) =>
          `<option value="${esc(space.slug)}" ${space.slug === state.space ? 'selected' : ''}>${esc(navigationTitle(space))} (${space.slug === 'main' ? '/' : '/' + space.slug})</option>`,
      )
      .join(''),
    langs = state.config.languages,
    languageOptions = langs
      .map(
        (lang) =>
          `<option value="${esc(lang)}" ${lang === state.lang ? 'selected' : ''}>${esc((state.config.languageCatalog || []).find((item) => item.code === lang)?.name || lang)}</option>`,
      )
      .join('');
  const categoryLabel = (c) =>
    c.names[state.lang] ||
    c.names[state.lang.split('-')[0]] ||
    Object.values(c.names)[0] ||
    t('Categoría', 'Category');
  root.innerHTML = `<section class="admin-section workspace-selector-section"><div><h2>${t('Espacio de trabajo', 'Working space')}</h2><p>${t('Elige el espacio cuyas categorías quieres administrar.', 'Choose the space whose categories you want to manage.')}</p></div><label class="workspace-select-label"><span class="admin-label">${t('Espacio de documentación', 'Documentation space')}</span><select class="settings-input" id="categoriesSpaceSelect">${spaceOptions}</select></label></section><section class="admin-section category-manager-section"><div class="section-heading"><div><h2>${t('Categorías de navegación', 'Navigation categories')}</h2><p>${t('Organiza las secciones de este espacio. Arrastra para cambiar el orden.', 'Organize this space. Drag categories to change their order.')}</p></div><span class="category-count">${state.categories.length}</span></div><div id="categoryRows" class="category-rows">${state.categories.map((category, index) => `<div class="category-row" draggable="true" data-category-id="${category.id}"><button type="button" class="drag-handle" aria-label="${t('Arrastrar categoría', 'Drag category')}" title="${t('Arrastrar para ordenar', 'Drag to reorder')}"><i class="fa-solid fa-grip-vertical"></i></button><span class="category-order">${String(index + 1).padStart(2, '0')}</span><span class="category-icon-preview">${pageIconMarkup(category.icon)}</span><strong>${esc(categoryLabel(category))}</strong><span class="category-parent-label">${category.parent_id ? esc(categoryLabel(state.categories.find((item) => Number(item.id) === Number(category.parent_id)) || { names: {} })) : t('Principal', 'Root')}</span><button class="icon-button edit-category" data-id="${category.id}" title="${t('Editar', 'Edit')}"><i class="fa-solid fa-pen"></i></button><button class="icon-button remove-category" data-id="${category.id}" title="${t('Eliminar', 'Delete')}"><i class="fa-solid fa-trash"></i></button></div>`).join('') || `<div class="empty-state">${t('Todavía no hay categorías.', 'No categories yet.')}</div>`}</div></section>`;
  const addCategoryButton = document.createElement('button');
  addCategoryButton.type = 'button';
  addCategoryButton.className = 'primary-button category-add-button';
  addCategoryButton.innerHTML = '<i class="fa-solid fa-plus" aria-hidden="true"></i> ' + t('Añadir categoría', 'Add category');
  const categoryHeading = $('.section-heading', root),
    categoryHeadingActions = document.createElement('div');
  categoryHeadingActions.className = 'category-heading-actions';
  categoryHeadingActions.append($('.category-count', categoryHeading), addCategoryButton);
  categoryHeading.append(categoryHeadingActions);
  if (!can('categories.create_edit')) addCategoryButton.hidden = true;
  if (!can('categories.create_edit')) $$('.edit-category', root).forEach((button) => (button.hidden = true));
  if (!can('categories.create_edit'))
    $$('.category-row', root).forEach((row) => {
      row.draggable = false;
      $('.drag-handle', row).hidden = true;
    });
  if (!can('categories.delete')) $$('.remove-category', root).forEach((button) => (button.hidden = true));
  $('#categoriesSpaceSelect', root).onchange = async (event) => {
    if (!(await confirmUnsaved())) {
      event.target.value = state.space;
      return;
    }
    await changeAdminSpace(event.target.value, 'categories', root);
  };
  const openCategoryEditor = (category = null) => {
    const names = { ...(category?.names || {}) };
    let brand;
    openAdminForm(root, {
      title: category ? t('Editar categoría', 'Edit category') : t('Añadir categoría', 'Add category'),
      fields: `<div class="category-name-editor"><label><span class="admin-label">${t('Idioma', 'Language')}</span><select class="settings-input" id="newCategoryLanguage">${languageOptions}</select></label><label><span class="admin-label">${t('Nombre de categoría', 'Category name')}</span><input class="settings-input" id="newCategoryName" maxlength="120" placeholder="${t('Por ejemplo: Guía', 'For example: Guide')}"></label></div><div class="category-fields-grid">${brandFields('categoryBrand', category?.icon || 'fa-solid fa-folder', 'fa-solid fa-folder')}<label><span class="admin-label">${t('Categoría principal', 'Parent category')}</span><select id="categoryParent" class="settings-input"><option value="">${t('Ninguna', 'None')}</option>${state.categories.map((category) => `<option value="${category.id}">${esc(categoryLabel(category))}</option>`).join('')}</select></label></div><label class="category-open-default admin-switch-row"><input id="categoryOpen" type="checkbox" role="switch" checked> ${t('Mantener abierta la subcategoría al ingresar a la página', 'Keep the subcategory expanded when opening the page')}</label>`,
      confirmText: category ? t('Guardar', 'Save') : t('Crear categoría', 'Create category'),
      mount: (form, showValidation) => {
        const language = $('#newCategoryLanguage', form), name = $('#newCategoryName', form);
        const parent = $('#categoryParent', form);
        brand = bindBrandFields(form, 'categoryBrand', { onChange: () => showValidation('') });
        let activeLanguage = language.value;
        name.value = names[activeLanguage] || '';
        language.onchange = () => {
          names[activeLanguage] = name.value.trim();
          activeLanguage = language.value;
          name.value = names[activeLanguage] || '';
          showValidation('');
        };
        if (category) {
          parent.querySelector(`option[value="${category.id}"]`)?.remove();
          parent.value = category.parent_id || '';
          $('#categoryOpen', form).checked = !!category.is_open;
        }
      },
      save: async (form, showValidation) => {
        names[$('#newCategoryLanguage', form).value] = $('#newCategoryName', form).value.trim();
        if (langs.some(lang => !names[lang])) {
          showValidation(t('Completa el nombre de la categoría en todos los idiomas activos.', 'Enter the category name in every active language.'));
          return false;
        }
        if (!brand.valid()) {
          showValidation(t('Selecciona un ícono válido o sube una imagen para la categoría.', 'Select a valid icon or upload an image for the category.'));
          return false;
        }
        return api('/api/admin/categories' + (category ? '/' + category.id : ''), {
          method: category ? 'PUT' : 'POST',
          body: JSON.stringify({
            names, icon: brand.value(),
            parentId: $('#categoryParent', form).value || null,
            isOpen: $('#categoryOpen', form).checked,
          }),
        });
      },
      refresh: async () => {
        const result = await api('/api/admin/categories');
        if (!root.isConnected) return;
        state.categories = result.categories || [];
        await categoriesTab(root);
        $(category ? `.edit-category[data-id="${category.id}"]` : '.category-add-button', root)?.focus({ preventScroll: true });
      },
    });
  };
  addCategoryButton.onclick = () => openCategoryEditor();
  $$('.edit-category', root).forEach((button) => {
    button.onclick = () => openCategoryEditor(state.categories.find((item) => item.id === Number(button.dataset.id)));
  });
  $$('.remove-category', root).forEach(
    (button) =>
      (button.onclick = async () => {
        const choice = await settledDialog({
          icon: 'warning',
          title: t('¿Eliminar esta categoría?', 'Delete this category?'),
          text: t(
            'La categoría y sus subcategorías se eliminarán.',
            'The category and its subcategories will be removed.',
          ),
          showCancelButton: true,
          confirmButtonText: t('Eliminar', 'Delete'),
          cancelButtonText: t('Cancelar', 'Cancel'),
          reverseButtons: true,
          showLoaderOnConfirm: true,
          allowOutsideClick: () => !TxDialog.isLoading(), allowEscapeKey: () => !TxDialog.isLoading(),
          preConfirm: async () => {
            try { await api('/api/admin/categories/' + button.dataset.id, { method: 'DELETE' }); return true; }
            catch (error) { TxDialog.showValidationMessage(esc(userErrorText(error))); return false; }
          },
          buttonsStyling: false,
          customClass: {
            popup: 'wiki-dialog-popup',
            title: 'wiki-dialog-title',
            confirmButton: 'danger-button',
            cancelButton: 'secondary-button',
          },
        });
        if (!choice.isConfirmed) return;
        try {
          await adminView('categories');
        } catch (e) {
          showError($('#adminPanel'), e);
        }
      }),
  );
  const rows = $('#categoryRows', root);
  let dragged = null;
  rows.addEventListener('dragstart', (event) => {
    const row = event.target.closest('.category-row');
    if (!row) return;
    dragged = row;
    row.classList.add('dragging');
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', row.dataset.categoryId);
  });
  rows.addEventListener('dragover', (event) => {
    const target = event.target.closest('.category-row');
    if (!target || !dragged || target === dragged) return;
    event.preventDefault();
    const rect = target.getBoundingClientRect();
    target.parentNode.insertBefore(
      dragged,
      event.clientY < rect.top + rect.height / 2 ? target : target.nextSibling,
    );
  });
  rows.addEventListener('dragend', async () => {
    if (!dragged) return;
    dragged.classList.remove('dragging');
    dragged = null;
    const categoryIds = $$('.category-row', rows).map((row) => Number(row.dataset.categoryId));
    try {
      await api('/api/admin/categories/order', { method: 'PUT', body: JSON.stringify({ categoryIds }) });
      await adminView('categories');
      setNotice(t('Orden de categorías guardado.', 'Category order saved.'));
    } catch (error) {
      showError($('#adminPanel'), error);
      await adminView('categories');
    }
  });
}
function closeMobileNav() {
  $('#sidebar').classList.remove('open');
  $('#mobileShade').classList.remove('open');
  syncPublicSidebarAccessibility();
}
function updateBrowserTitle(context) {
  const siteTitle = String(state.config.site.name || state.config.site.pageTitle || 'Teralth Wiki').trim();
  browserTitle = `${context} • ${siteTitle}`;
  if (loadingDepth === 0) document.title = browserTitle;
  const seo = state.config.site.seo || {};
  const canonical = document.querySelector('link[rel="canonical"]');
  const canonicalBase = seo.canonicalBase || document.querySelector('meta[name="wiki-canonical-base"]')?.content;
  if (canonical && canonicalBase) {
    const base = new URL(canonicalBase);
    const currentRoute = route();
    const isHomePage = currentRoute.slug && currentRoute.slug === state.homePageSlug;
    const path = isHomePage
      ? state.space === 'main' ? '/' : `/${encodeURIComponent(state.space)}`
      : location.pathname === '/' ? '/' : location.pathname.replace(/\/+$/, '');
    canonical.href = base.origin + base.pathname.replace(/\/+$/, '') + path;
  }
  const socialTitle = document.querySelector('meta[property="og:title"]');
  if (socialTitle) socialTitle.content = `${context} | ${siteTitle}`;
}
function renderFooterCopyright() {
  if (!state.config) return;
  $('#footerCopyright').textContent = `© ${new Date().getFullYear()} ${state.config.site.name}`;
}
function syncThemeControlLabels() {
  const label = t('Cambiar tema', 'Change theme');
  for (const button of [$('#themeToggle')]) {
    if (!button) continue;
    button.setAttribute('aria-label', label);
    button.setAttribute('title', label);
  }
}
function updateBrand() {
  const pageTitle = String(state.config.site.name || state.config.site.pageTitle || 'Teralth Wiki').trim(),
    isAdmin = route().page === 'admin',
    context = isAdmin ? t('Admin', 'Admin') : t('Página', 'Page');
  updateBrowserTitle(context);
  const applicationName = $('meta[name="application-name"]'),
    socialTitle = $('meta[property="og:title"]'),
    favicon = $('#siteFavicon');
  if (applicationName) applicationName.content = pageTitle;
  if (socialTitle) socialTitle.content = state.config.site.seo?.socialTitle || pageTitle;
  if (favicon) {
    favicon.href = state.config.site.favicon || '/assets/favicon.svg';
    favicon.type = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' }[favicon.href.split('.').at(-1)] || 'image/svg+xml';
  }
  renderFooterCopyright();
  const sidebarBrand = $('.admin-brand');
  if (sidebarBrand) sidebarBrand.innerHTML = adminBrandMarkup();
  $('#footerContent').textContent = String(state.config.site.sidebarLabel || t('Documentación', 'Documentation'));
  $('#brand .brand-name').textContent = state.config.site.name;
  $('#mobileDocsBrand .mobile-docs-name').textContent = state.config.site.name;
  $('#skipToContent').textContent = t('Saltar al contenido', 'Skip to content');
  $('#searchInput').setAttribute('aria-label', t('Buscar documentación', 'Search documentation'));
  syncArticleSearchLabels();
  $('#searchSuggestions').setAttribute('aria-label', t('Resultados de búsqueda', 'Search results'));
  $('#navTree').setAttribute('aria-label', t('Secciones', 'Sections'));
  $('#spaceDropdownMenu').setAttribute('aria-label', t('Espacios', 'Spaces'));
  syncThemeControlLabels();
  $('#openSidebar').setAttribute('aria-label', t('Abrir navegación', 'Open navigation'));
  $('#closeSidebar').setAttribute('aria-label', t('Cerrar navegación', 'Close navigation'));
  $('#mobileShade').setAttribute('aria-label', t('Cerrar navegación', 'Close navigation'));
  $('#mobileDocsSearch').setAttribute('aria-label', t('Buscar documentación', 'Search documentation'));
  const mark = $('#brand .brand-mark');
  const logo = String(state.config.site.logo || '');
  if (/^(https:\/\/|\/(?!\/))/.test(logo))
    mark.innerHTML =
      '<img src="' +
      esc(logo) +
      '" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:6px">';
  else mark.innerHTML = '<i class="fa-solid fa-book-open"></i>';
  $('#mobileDocsBrand .brand-mark').innerHTML = mark.innerHTML;
}
async function render(knownMe = null) {
  setAuthLink();
  renderHeaderLinks();
  renderLanguageMenu();
  updateBrand();
  renderSupportCard();
  const info = route();
  if (info.redirectPath) {
    history.replaceState(history.state, '', info.redirectPath + location.search + location.hash);
    info.redirectPath = '';
  }
  const returnValue = new URLSearchParams(location.search).get('next');
  if (returnValue) state.returnTo = safeLocalReturn(returnValue);
  state.space = info.space;
  renderSpaces();
  const me = knownMe || (await api('/api/auth/me'));
  state.user = me.user;
  state.csrf = me.csrfToken;
  if (state.user?.preferredLanguage && state.config.languages.includes(state.user.preferredLanguage) && !localStorage.getItem('wiki-language')) {
    state.lang = state.user.preferredLanguage;
    await loadTranslations(state.lang);
    renderLanguageMenu();
  }
  setAuthLink();
  if (me.pendingTwoFactor || me.pendingVerification || state.user?.mustChangePassword) {
    location.replace(me.pendingTwoFactor ? '/two-factor' : me.pendingVerification ? '/login' : '/change-password');
    return;
  }
  if (info.page === 'public-profile' || info.page === 'profile') {
    location.assign(location.pathname + location.search + location.hash);
    return;
  }
  if (info.page === 'admin') {
    if (can('admin.view')) {
      if (!info.tab || info.invalid) { setView('articleWrap'); state.pages = []; await loadPage('__invalid_admin_route__'); return; }
      state.adminTab = info.tab;
      await adminView(info.tab, { replaceUrl: true, editor: info.editor });
      return;
    }
    location.replace('/login?next=' + encodeURIComponent(location.pathname + location.search));
    return;
  }
  const publicUrl=new URL(location.href);if(['edit','settings','view'].includes(publicUrl.searchParams.get('tab'))){publicUrl.searchParams.delete('tab');publicUrl.searchParams.delete('new');history.replaceState({},'',publicUrl.pathname+publicUrl.search);}
  setView('articleWrap');
  await loadWiki();
}
async function boot() {
  try {
    const requestedLanguage = state.lang;
    const [me, config, translations] = await Promise.all([
      api('/api/auth/me'), api('/api/config'), getTranslations(requestedLanguage),
    ]);
    state.user = me.user;
    state.csrf = me.csrfToken;
    state.config = config;
    if (state.user?.mustChangePassword) {
      updateBrowserTitle(t('Página', 'Page'));
      location.replace('/change-password');
      return;
    }
    state.lang = state.config.languages.includes(state.lang) ? state.lang : state.config.languages[0];
    if (state.lang === requestedLanguage) {
      state.translations = translations;
      renderCookieNotice();
    } else await loadTranslations(state.lang);
    if ((localStorage.getItem('wiki-theme') || state.config.site.appearance?.defaultTheme) === 'light') {
      document.body.classList.add('light');
      document.documentElement.classList.add('theme-light');
      document.documentElement.dataset.theme = 'light';
    }
    state.space = route().space;
    renderSpaces();
    await render(me);
    const notice = new URLSearchParams(location.search).get('notice');
    if (notice === 'verified')
      setNotice(t('Correo confirmado. Ya puedes iniciar sesión.', 'Email confirmed. You can now sign in.'));
    if (notice === 'verify-invalid')
      setNotice(
        t(
          'El enlace de confirmación venció o no es válido.',
          'That confirmation link expired or is invalid.',
        ),
        'error',
      );
  } catch (e) {
    if (e.status === 428) {
      try {
        const me = await api('/api/auth/me');
        if (me.user?.mustChangePassword) {
          state.user = me.user;
          state.csrf = me.csrfToken;
          location.replace('/change-password');
          return;
        }
      } catch {}
    }
    if (isUserError(e)) {
      setNotice(userErrorText(e), 'error');
    } else showCouldNotStart(e, 'startup');
  }
}
document.addEventListener('click', (event) => {
  const sidebarAccount = $('#adminSidebarProfile details[open]');
  if (sidebarAccount && !sidebarAccount.contains(event.target)) sidebarAccount.open = false;
  if (!event.target.closest('.top-user-menu-wrap')) {
    $('#userMenu').classList.remove('open');
    $('#accountLink').setAttribute('aria-expanded', 'false');
  }
});
$('#spaceDropdownButton').onclick = () => {
  const picker = $('#spacePicker'),
    menu = $('#spaceDropdownMenu'),
    open = !menu.classList.contains('open');
  picker.classList.toggle('open', open);
  menu.classList.toggle('open', open);
  $('#spaceDropdownButton').setAttribute('aria-expanded', String(open));
};
document.addEventListener('click', (event) => {
  if (!event.target.closest('#spacePicker')) {
    $('#spacePicker').classList.remove('open');
    $('#spaceDropdownMenu').classList.remove('open');
    $('#spaceDropdownButton').setAttribute('aria-expanded', 'false');
  }
});
$('#languageButton').onclick = () => {
  const menu = $('#languageMenu');
  const open = !menu.classList.contains('open');
  menu.classList.toggle('open', open);
  $('#languageButton').setAttribute('aria-expanded', String(open));
};
document.addEventListener('click', (event) => {
  if (!event.target.closest('.language-control')) closeLanguageMenu();
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && $('#languageMenu').classList.contains('open')) {
    closeLanguageMenu();
    $('#languageButton').focus();
  }
});
$('#themeToggle').innerHTML = '<svg width="18" height="18" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M10 2a8 8 0 1 0 0 16 8 8 0 0 0 0-16Zm0 1.5v13a6.5 6.5 0 1 1 0-13Z"/></svg>';
function toggleSiteTheme() {
  const light = !document.body.classList.contains('light');
  document.body.classList.toggle('light', light);
  document.documentElement.classList.toggle('theme-light', light);
  const theme = light ? 'light' : 'dark';
  document.documentElement.dataset.theme = theme;
  localStorage.setItem('wiki-theme', theme);
  const sidebarBrand = $('.admin-brand');
  if (sidebarBrand) sidebarBrand.innerHTML = adminBrandMarkup();
  syncBrowserThemeColor();
  syncThemeControlLabels();
}
$('#themeToggle').onclick = toggleSiteTheme;
$('#searchInput').oninput = (e) => {
  clearTimeout(searchDebounceTimer);
  const value = e.target.value;
  filterNav(value);
  searchDebounceTimer = setTimeout(() => {
    renderSearchSuggestions(value);
  }, 140);
};
$('#searchInput').onkeydown = async (e) => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    if ($('#searchSuggestions').hidden) return;
    if (!searchMatches.length) return;
    e.preventDefault();
    searchSelection = searchSelection < 0
      ? (e.key === 'ArrowDown' ? 0 : searchMatches.length - 1)
      : (searchSelection + (e.key === 'ArrowDown' ? 1 : -1) + searchMatches.length) % searchMatches.length;
    $$('.search-suggestion', $('#searchSuggestions')).forEach((item, index) => {
      item.setAttribute('aria-selected', String(index === searchSelection));
      if (index === searchSelection) item.scrollIntoView({ block: 'nearest' });
    });
    $('#searchInput').setAttribute('aria-activedescendant', `search-option-${searchSelection}`);
  } else if (e.key === 'Enter' && !$('#searchSuggestions').hidden) {
    e.preventDefault();
    clearTimeout(searchDebounceTimer);
    const query = e.target.value, tag = searchTag;
    const selectedSlug = searchMatches[searchSelection]?.page.slug;
    // A debounce or network response can replace results between ArrowDown
    // and Enter. Resolve the current query before choosing a destination.
    if (!(await renderSearchSuggestions(query)) || !$('#searchDialog').open || $('#searchInput').value !== query || searchTag !== tag) return;
    const match = searchMatches.find(item=>item.page.slug===selectedSlug) || searchMatches[0];
    if (match) navigateToPage(match.page.slug);
  } else if (e.key === 'Escape') {
    $('#searchSuggestions').hidden = true;
    $('#searchInput').setAttribute('aria-expanded', 'false');
    $('#searchInput').removeAttribute('aria-activedescendant');
    e.stopPropagation();
  }
};
$('#searchSuggestions').onclick = (event) => {
  const option = event.target.closest('.search-suggestion');
  if (option) { event.preventDefault(); navigateToPage(option.dataset.slug); }
};
document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    openArticleSearch();
  }
  if (e.key === 'Escape') {
    closeMobileNav();
    $('#spacePicker').classList.remove('open');
    $('#spaceDropdownMenu').classList.remove('open');
    $('#spaceDropdownButton').setAttribute('aria-expanded', 'false');
  }
});
$('#openSidebar').onclick = () => {
  $('#sidebar').inert = false;
  $('#sidebar').classList.add('open');
  $('#mobileShade').classList.add('open');
};
$('#mobileDocsSearch').onclick = () => {
  $('#openSidebar').click();
  $('#searchInput').focus();
};
$('#closeSidebar').onclick = closeMobileNav;
$('#mobileShade').onclick = closeMobileNav;
window.addEventListener('popstate', async () => {
  if (state.dirty && document.body.classList.contains('wiki-editing') && !(await confirmUnsaved())) {
    history.pushState({}, '', state.editorUrl);
    return;
  }
  if (TxDialog.getPopup()) await TxDialog.close();
  showLoading();
  render().finally(hideLoading);
});
window.addEventListener('beforeunload', (e) => {
  if (state.dirty) {
    e.preventDefault();
    e.returnValue = '';
  }
});

function userAvatarMarkup(avatar, username = '') {
  const valid = /^\/media\/(?:(?:[A-Za-z0-9_-]{16,96}|avatar_[1-9]\d{0,14}|site-(?:logo(?:-light|-dark)?|favicon|seo_image)(?:_[a-f0-9]{12})?|(?:category|space)-[a-z0-9][a-z0-9_-]{0,120})|[a-f0-9-]{36})\.(?:png|jpg|gif|webp)$/.test(avatar || '');
  return valid ? '<img class="account-avatar" src="' + esc(avatar) + '" width="30" height="30" alt="">' : '<span class="account-initials" aria-hidden="true">' + esc(String(username).slice(0,2).toUpperCase()) + '</span>';
}
function renderPublicSidebar() {
  const row = $('.brand-row'); row.className = 'brand-row wiki-brand-row'; row.replaceChildren();
  const brand = $('#brand').cloneNode(true); brand.removeAttribute('id'); brand.className = 'brand wiki-sidebar-brand';
  row.append(brand);
  const close = document.createElement('button'); close.type = 'button'; close.className = 'icon-button mobile-close'; close.id = 'closeSidebar'; close.setAttribute('aria-label', t('Cerrar navegación', 'Close navigation')); close.innerHTML = '<i class="fa-solid fa-xmark"></i>'; close.onclick = closeMobileNav; row.append(close);
  syncPublicSidebarAccessibility();
}
function syncPublicSidebarAccessibility() {
  const sidebar = $('#sidebar');
  sidebar.inert = document.body.classList.contains('wiki-mode') && matchMedia('(max-width: 940px)').matches && !sidebar.classList.contains('open');
}
function renderArticleTags(tags = state.page?.tags || [], preview = false) {
  let section = $('#articleTags');
  if (!section) { section = document.createElement('section'); section.id = 'articleTags'; $('#lastEdited').before(section); }
  section.innerHTML = '<h2><i class="fa-solid fa-tags" aria-hidden="true"></i> Tags</h2><div class="article-tag-list">' + tags.map(tag => '<button type="button" class="search-tag" data-article-tag="' + esc(tag) + '">' + esc(tag) + '</button>').join('') + '</div>';
  section.hidden = tags.length === 0;
  $$('[data-article-tag]',section).forEach(button => { if (preview) button.disabled = true; else button.onclick = () => openArticleSearch(button.dataset.articleTag); });
}
let searchRequest = 0, searchTag = '';
function openArticleSearch(tag = '') {
  searchTag = tag; const dialog = ensureArticleSearch(); if (!dialog.open) dialog.showModal();
  $('#searchInput').value = ''; $('#searchInput').focus(); renderSearchSuggestions('');
}
function syncArticleSearchLabels() {
  const dialog = $('#searchDialog'); if (!dialog) return;
  const label = t('Buscar documentación', 'Search documentation');
  dialog.setAttribute('aria-label', label);
  $('#searchInput').placeholder = label;
  $('.sr-only', dialog).textContent = label;
  $('#searchTrigger span').textContent = t('Documentación', 'Documentation');
  $('#closeArticleSearch').setAttribute('aria-label', t('Cerrar buscador', 'Close search'));
}
function ensureArticleSearch() {
  let dialog = $('#searchDialog'); if (dialog) return dialog;
  dialog = document.createElement('dialog'); dialog.id = 'searchDialog'; dialog.className = 'article-search-dialog'; dialog.setAttribute('aria-label',t('Buscar documentación','Search documentation'));
  dialog.innerHTML = '<div class="article-search-header"><label class="sr-only" for="searchInput">' + t('Buscar documentación','Search documentation') + '</label><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><button type="button" class="icon-button" id="closeArticleSearch" aria-label="' + t('Cerrar buscador','Close search') + '">×</button></div><div id="searchFilters" class="search-filters" aria-label="Tags"></div>';
  const input = $('#searchInput'), results = $('#searchSuggestions');
  input.placeholder = t('Buscar documentación','Search documentation'); $('.article-search-header',dialog).insertBefore(input,$('#closeArticleSearch',dialog));
  dialog.append(results); document.body.append(dialog);
  $('#closeArticleSearch').onclick = () => dialog.close();
  dialog.addEventListener('click',event => { if (event.target === dialog) { const box = dialog.getBoundingClientRect(); if(event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close(); } });
  dialog.addEventListener('close',() => { searchRequest++; ($('#sidebar').inert ? $('#openSidebar') : $('#searchTrigger'))?.focus(); });
  $('#searchFilters').onclick = event => { const button = event.target.closest('[data-search-tag]'); if (button) { searchTag = searchTag === button.dataset.searchTag ? '' : button.dataset.searchTag; renderSearchSuggestions(input.value); } };
  const trigger = document.createElement('button'); trigger.id = 'searchTrigger'; trigger.className = 'article-search-trigger'; trigger.type = 'button'; trigger.innerHTML = '<i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><span>' + t('Documentación','Documentation') + '</span>'; trigger.onclick = () => openArticleSearch();
  $('.search-box').append(trigger); return dialog;
}
window.addEventListener('resize', syncPublicSidebarAccessibility);
window.addEventListener('resize', syncPublicColumns);
ensureArticleSearch();
$('#mobileDocsSearch').onclick = () => openArticleSearch();

renderCookieNotice();
showLoading();
boot().finally(() => {
  document.getElementById('bootSkeleton')?.remove();
  loadingDepth = 0;
  hideLoading();
});
