(() => {
  'use strict';
  let loading;
  const instances = new Set();
  const load = () =>
    (loading ||= new Promise((resolve, reject) => {
      if (window.tinymce) {
        resolve();
        return;
      }
      const script = document.createElement('script');
      script.src = '/vendor/tinymce/8.11.0/tinymce.min.js';
      script.onload = resolve;
      script.onerror = () => {
        script.remove();
        loading = null;
        reject(new Error('The editor could not be loaded.'));
      };
      document.head.append(script);
    }));
  const safeUrl = (value) => {
    try {
      if (!TxWikiBlockSchema.safeHref(value)) return '';
      const url = new URL(String(value).trim(), location.href);
      return ['https:', 'http:', 'mailto:'].includes(url.protocol) && !url.username && !url.password
        ? url.href
        : '';
    } catch {
      return '';
    }
  };
  function registerBlocks(editor, options) {
    const { t, esc } = options;
    const button = (name, tooltip, icon, onAction) =>
      editor.ui.registry.addButton(name, { tooltip, icon, onAction });
    const icons = {
      'wiki-diagram':
        '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="6" height="5" rx="1"/><rect x="15" y="3" width="6" height="5" rx="1"/><rect x="9" y="16" width="6" height="5" rx="1"/><path d="M6 8v2h12V8M12 10v6"/></g></svg>',
      'wiki-keyboard':
        '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="M6 9h.01M9 9h.01M12 9h.01M15 9h.01M18 9h.01M6 12h.01M9 12h.01M12 12h.01M15 12h.01M18 12h.01M8 15h8"/></g></svg>',
      'wiki-columns':
        '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M12 3v18"/></g></svg>',
      'wiki-card-grid':
        '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="13" y="3" width="8" height="8" rx="1.5"/><rect x="3" y="13" width="8" height="8" rx="1.5"/><rect x="13" y="13" width="8" height="8" rx="1.5"/></g></svg>',
    };
    for (const [name, svg] of Object.entries(icons)) editor.ui.registry.addIcon(name, svg);
    const exitFullscreen = () => {
      document.body.classList.remove('wiki-editor-fullscreen');
      editor
        .getBody()
        .closest('#pageEditor, #wipContentSettings')
        ?.classList.remove('wiki-editor-fullscreen-panel');
    };
    button('wikiscreen', t('Pantalla completa', 'Fullscreen'), 'fullscreen', () => {
      const active = document.body.classList.toggle('wiki-editor-fullscreen');
      editor
        .getBody()
        .closest('#pageEditor, #wipContentSettings')
        ?.classList.toggle('wiki-editor-fullscreen-panel', active);
    });
    const escape = (event) => {
      if (event.key === 'Escape' && !document.querySelector('.tox-dialog')) exitFullscreen();
    };
    document.addEventListener('keydown', escape, true);
    editor.on('remove', () => {
      exitFullscreen();
      document.removeEventListener('keydown', escape, true);
    });
    editor.ui.registry.addButton('wikitasks', {
      tooltip: t('Lista de tareas', 'Task list'),
      icon: 'checklist',
      onAction: () => editor.insertContent('<ul><li><input type="checkbox" disabled> </li></ul>'),
    });
    const context = window.TxWikiEditorPlugins.common(editor, {
      ...options,
      safeUrl,
      content: editor.getElement(),
    });
    for (const name of window.TxWikiEditorConfig.customPlugins)
      window.TxWikiEditorPlugins[name](editor, context);
    const toolbarCommands = new Set(
      window.TxWikiEditorConfig.toolbar
        .join(' ')
        .split(/\s+/)
        .filter((name) => /^[a-z][a-z0-9_-]*$/i.test(name)),
    );
    const insertCommands = context.commands.filter((command) => !toolbarCommands.has(command.name));
    editor.ui.registry.addMenuButton('wikiinsert', {
      text: t('Insertar', 'Insert'),
      fetch: (callback) =>
        callback(
          insertCommands.map((command) => ({
            type: 'menuitem',
            text: command.label,
            icon: command.icon,
            onAction: command.action,
          })),
        ),
    });
    editor.ui.registry.addNestedMenuItem('wikiblocks', {
      text: t('Bloques de wiki', 'Wiki blocks'),
      getSubmenuItems: () =>
        insertCommands.map((command) => ({
          type: 'menuitem',
          text: command.label,
          icon: command.icon,
          onAction: command.action,
        })),
    });
    editor.ui.registry.addToggleButton('codeformat', {
      icon: 'sourcecode',
      tooltip: t('Código', 'Inline code'),
      onAction: () => editor.execCommand('mceToggleFormat', false, 'code'),
      onSetup: (api) => editor.formatter.formatChanged('code', api.setActive),
    });
  }
  function pinToolbar(editor, dock) {
    const placeholder = document.createElement('div');
    placeholder.className = 'wiki-toolbar-placeholder';
    dock.before(placeholder);
    placeholder.append(dock);
    let pinned = false, frame = 0;
    const readingLayout = document.querySelector('#readingLayout');
    const update = () => {
      frame = 0;
      const bounds = placeholder.getBoundingClientRect();
      const header = document.querySelector('.topbar');
      const top = Math.max(8, (header && getComputedStyle(header).visibility !== 'hidden' ? header.getBoundingClientRect().bottom : 0) + 8);
      const next = placeholder.getClientRects().length > 0 && !placeholder.classList.contains('wiki-toolbar-settings-hidden') && bounds.top < top;
      if (next !== pinned) {
        pinned = next;
        dock.classList.toggle('is-floating', pinned);
      }
      if (pinned) {
        dock.style.width = Math.min(bounds.width, innerWidth - 16) + 'px';
        dock.style.left = Math.max(8, Math.min(bounds.left, innerWidth - dock.offsetWidth - 8)) + 'px';
        dock.style.top = top + 'px';
      } else {
        for (const name of ['width', 'left', 'top']) dock.style.removeProperty(name);
        if (dock.offsetHeight) placeholder.style.minHeight = dock.offsetHeight + 'px';
      }
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
    const resize = new ResizeObserver(schedule);
    resize.observe(dock);
    resize.observe(placeholder);
    window.addEventListener('scroll', schedule, { passive: true, capture: true });
    readingLayout?.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    editor.on('init focus blur', schedule);
    schedule();
    editor.on('remove', () => {
      resize.disconnect();
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule, true);
      readingLayout?.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      placeholder.remove();
    });
  }
  let modules;
  async function loadModules(options) {
    if (!modules)
      modules = (async () => {
        await new Promise((resolve, reject) => {
          const script = document.createElement('script'),
            url = '/vendor/wiki/plugins.min.js';
          script.src = options.assetUrl?.(url) || url;
          script.onload = resolve;
          script.onerror = () => {
            script.remove();
            reject(Error('Could not load editor plugins.'));
          };
          document.head.append(script);
        });
      })().catch((error) => {
        modules = null;
        throw error;
      });
    await modules;
  }
  async function mount(content, options) {
    await load();
    await loadModules(options);
    if (!content.isConnected) return null;
    const { t, esc } = options;
    tinymce.addI18n('wiki', options.translations || {});
    const dock = document.createElement('div');
    dock.className = 'wiki-tinymce-toolbar';
    content.before(dock);
    dock.id = 'wiki-toolbar-' + content.id;
    const [editor] = await tinymce.init({
      ...window.TxWikiEditorConfig,
      toolbar: window.TxWikiEditorConfig.toolbar
        .map((row) =>
          row
            .replace(/\bwikisource\b/g, options.capabilities?.sourceCode ? 'wikisource' : '')
            .replace(/\bmedia\b/g, options.capabilities?.iframe ? 'media' : ''),
        )
        .join(' | '),
      valid_elements:
        window.TxWikiEditorConfig.valid_elements
          .split(',')
          .map((rule) => {
            const attrs = Object.keys(TxWikiBlockSchema.attributes).join('|');
            return rule.includes('[')
              // codeql[js/incomplete-sanitization] This builds TinyMCE configuration from bundled schema metadata, not user HTML.
              ? rule.replace(/\]/g, '|class|' + attrs + ']')
              : rule + '[class|' + attrs + ']';
          })
          .join(',') +
        ',section[class|' +
        Object.keys(TxWikiBlockSchema.attributes).join('|') +
        ']',
      extended_valid_elements:
        'details[class|open|' +
        Object.keys(TxWikiBlockSchema.attributes).join('|') +
        '],time[datetime|' +
        Object.keys(TxWikiBlockSchema.attributes).join('|') +
        '],kbd[class],iframe[src|title|width|height|loading|sandbox|referrerpolicy|allowfullscreen|allow|class|' +
        Object.keys(TxWikiBlockSchema.attributes).join('|') +
        ']',
      target: content,
      inline: true,
      base_url: '/vendor/tinymce/8.11.0',
      suffix: '.min',
      license_key: 'gpl',
      language: 'wiki',
      skin: 'oxide',
      promotion: false,
      branding: true,
      menubar: 'file edit view insert format tools table help',
      menu: {
        file: { title: 'File', items: 'wikiimportmd wikiexportmd' },
        tools: {
          title: 'Tools',
          items: (options.capabilities?.sourceCode ? 'wikisource ' : '') + 'wikia11y searchreplace wordcount',
        },
        insert: {
          title: 'Insert',
          items:
            'image link ' +
            (options.capabilities?.iframe ? 'media ' : '') +
            'codesample inserttable hr | wikiblocks',
        },
      },
      toolbar_mode: 'floating',
      font_size_formats: '12px 14px 16px 18px 20px 24px 28px 32px 36px 48px',
      line_height_formats: '1 1.2 1.5 1.8 2 2.5 3',
      fixed_toolbar_container: '#' + dock.id,
      toolbar_persist: true,
      browser_spellcheck: true,
      convert_urls: false,
      relative_urls: false,
      allow_script_urls: false,
      allow_html_in_named_anchor: false,
      paste_data_images: false,
      automatic_uploads: true,
      image_caption: true,
      image_advtab: false,
      link_default_target: '_blank',
      link_rel_list: [{ title: 'noopener noreferrer', value: 'noopener noreferrer' }],
      quickbars_selection_toolbar: 'bold italic link forecolor wikiconvert blocks',
      quickbars_insert_toolbar: false,
      media_live_embeds: false,
      media_filter_html: true,
      urlconverter_callback: (url, node, onSave, name) => (name === 'href' ? safeUrl(url) : url),
      images_upload_handler: options.upload,
      setup: (editor) => {
        registerBlocks(editor, options);
        editor.on('input change undo redo', () => {
          if (editor.initialized) options.onChange?.(editor);
        });
        editor.on('init', () => {
          pinToolbar(editor, dock);
        });
        editor.on('remove', () => instances.delete(editor));
      },
    });
    if (!editor) {
      dock.remove();
      throw new Error('The editor could not initialize.');
    }
    instances.add(editor);
    return editor;
  }
  // Removed views must not leave toolbar observers or editor instances behind.
  new MutationObserver(() => {
    for (const editor of instances) if (!editor.getBody()?.isConnected) editor.remove();
  }).observe(document.body, { childList: true, subtree: true });
  async function mountSimple(content, options) {
    await load();
    const dock=document.createElement('div');dock.className='wiki-tinymce-toolbar';dock.id='wiki-toolbar-'+content.id;content.before(dock);
    const [editor]=await tinymce.init({target:content,inline:true,license_key:'gpl',base_url:'/vendor/tinymce/8.11.0',suffix:'.min',plugins:'link image table lists',menubar:false,toolbar:'undo redo | bold italic underline | forecolor backcolor | link image table | bullist numlist',toolbar_mode:'floating',fixed_toolbar_container:'#'+dock.id,toolbar_persist:true,promotion:false,branding:true,convert_urls:false,relative_urls:false,paste_data_images:false,automatic_uploads:true,images_upload_handler:options.upload,link_default_target:'_blank',link_rel_list:[{title:'noopener noreferrer',value:'noopener noreferrer'}],contextmenu:'link image table',valid_elements:'p[style],div[style],br,h2[style],h3[style],strong,b,em,i,u,s,span[style],a[href|title|target|rel],img[src|alt|width|height],ul,ol,li,table[style],thead,tbody,tfoot,tr,td[colspan|rowspan|style],th[colspan|rowspan|style],caption,hr',setup:editor=>{editor.on('init',()=>pinToolbar(editor,dock));editor.on('input change undo redo',()=>options.onChange?.(editor));editor.on('remove',()=>instances.delete(editor));}});
    if(!editor){dock.remove();throw Error('The editor could not initialize.');}instances.add(editor);return editor;
  }
  window.TxWikiEditor = { mount, mountSimple, safeUrl };
})();
