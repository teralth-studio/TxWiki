(() => {
  const plugins = (window.TxWikiEditorPlugins = window.TxWikiEditorPlugins || {});
  plugins.common = (editor, context) => {
    const { t, esc } = context;
    const commands = (editor.wikiCommands = []);
    const collectionIcons = {
      steps: 'ordered-list',
      changelog: 'revision-history',
      faq: 'help',
      tabs: 'new-tab',
      columns: 'wiki-columns',
    };
    const add = (name, label, icon, action) => {
      editor.ui.registry.addButton(name, { tooltip: label, icon, onAction: action });
      editor.ui.registry.addMenuItem(name, { text: label, icon, onAction: action });
      if (!name.startsWith('wikiedit')) commands.push({ name, label, icon, action });
    };
    const selected = (selector) =>
      editor.dom.getParent(editor.selection.getNode(), selector, editor.getBody());
    const clipboardButton = (label, source) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'icon-button';
      button.setAttribute('aria-label', label);
      button.title = label;
      const icon = document.createElement('i');
      icon.className = 'fa-solid fa-copy';
      icon.setAttribute('aria-hidden', 'true');
      button.append(icon);
      let timer;
      button.onclick = async () => {
        try {
          await navigator.clipboard.writeText(source());
          window.TxNotify?.show(t('Contenido copiado exitosamente', 'Content copied successfully'), 'success');
          clearTimeout(timer);
          icon.className = 'fa-solid fa-check';
          timer = setTimeout(() => { icon.className = 'fa-solid fa-copy'; }, 2000);
        } catch {
          window.TxNotify?.show(t('No se pudo copiar', 'Could not copy'), 'error');
        }
      };
      return button;
    };
    const exitableBlockSelector =
      '[data-callout],.hint,blockquote,pre,table,.wiki-code-group,.wiki-page-embed,[data-page-embed],[data-diagram],[data-math],[data-spoiler],.wiki-columns,.wiki-column,.wiki-steps,.wiki-faq,.wiki-tabs,.wiki-spoiler,.wiki-api,.wiki-file-tree,.wiki-gallery,.wiki-attachment,.wiki-before-after,.wiki-hotspots,.wiki-changelog,.wiki-copyable,p[style*="line-height"]';
    let lastEnter = null,
      pendingEnter = null;
    const protectCalloutHeaders = () => {
      editor.getBody()?.querySelectorAll('[data-callout] > summary,[data-callout] > .wiki-callout-heading')
        .forEach(header => header.setAttribute('contenteditable', 'false'));
    };
    editor.on('init SetContent Undo Redo', protectCalloutHeaders);
    const contextAtSelection = () =>
      editor.dom.getParent(editor.selection.getNode(), exitableBlockSelector, editor.getBody());
    const lineAtSelection = (context) =>
      editor.dom.getParent(
        editor.selection.getNode(),
        'p,li,h1,h2,h3,h4,h5,h6,pre,td,th',
        context,
      ) || context;
    const cursorAtSelection = () => {
      const range = editor.selection.getRng();
      return range.collapsed ? { container: range.startContainer, offset: range.startOffset } : null;
    };
    const exitBlock = (context) => {
      const body = editor.getBody();
      let block = context;
      while (block.parentElement && block.parentElement !== body) block = block.parentElement;
      if (block.parentElement !== body) return;
      const paragraph = editor.dom.create('p', {}, '<br data-mce-bogus="1">');
      editor.undoManager.transact(() => block.parentNode.insertBefore(paragraph, block.nextSibling));
      editor.nodeChanged();
      editor.dispatch('change');
      editor.focus();
      editor.selection.setCursorLocation(paragraph, 0);
    };
    editor.on('keydown', (event) => {
      if (event.isComposing || event.keyCode === 229 || !editor.selection.isCollapsed()) return;
      const block = contextAtSelection();
      const math = selected('[data-math]');
      if (event.key === 'Enter' && math && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        if (event.shiftKey && math.dataset.math === 'block') {
          editor.execCommand('InsertLineBreak');
          lastEnter = null;
        } else if (lastEnter?.context === math || event.shiftKey) {
          lastEnter = null;
          exitBlock(math);
        } else lastEnter = { context: math };
        return;
      }
      if (block && ['Delete', 'Backspace'].includes(event.key) &&
          !block.textContent.trim() && !block.querySelector('img,iframe,input,[data-page-id]')) {
        event.preventDefault();
        const paragraph = editor.dom.create('p', {}, '<br data-mce-bogus="1">');
        editor.undoManager.transact(() => {
          block.replaceWith(paragraph);
          editor.selection.setCursorLocation(paragraph, 0);
        });
        editor.dispatch('change');
        return;
      }
      if (event.key !== 'Enter' || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) {
        lastEnter = null;
        pendingEnter = null;
        return;
      }
      if (event.isComposing || event.keyCode === 229 || !editor.selection.isCollapsed()) return;
      const context = block;
      if (!context) {
        lastEnter = null;
        pendingEnter = null;
        return;
      }
      const line = lineAtSelection(context);
      const cursor = cursorAtSelection();
      if (
        cursor &&
        lastEnter?.context === context &&
        lastEnter.line === line &&
        lastEnter.container === cursor.container &&
        lastEnter.offset === cursor.offset
      ) {
        event.preventDefault();
        lastEnter = null;
        pendingEnter = null;
        exitBlock(context);
        return;
      }
      lastEnter = null;
      pendingEnter = context;
    });
    editor.on('keyup', (event) => {
      if (event.key !== 'Enter' || !pendingEnter) return;
      const context = contextAtSelection();
      const cursor = cursorAtSelection();
      lastEnter = context === pendingEnter && cursor
        ? { context, line: lineAtSelection(context), ...cursor }
        : null;
      pendingEnter = null;
    });
    const replace = (node, html) =>
      editor.undoManager.transact(() => {
        if (node && TxWikiBlockSchema.valid('id', node.id)) {
          const template = editor.getDoc().createElement('div');
          template.innerHTML = html;
          const first = template.firstElementChild;
          if (first) {
            if (!first.id) first.id = node.id;
            const aliases = node.getAttribute('data-anchor-aliases');
            if (aliases && !first.hasAttribute('data-anchor-aliases'))
              first.setAttribute('data-anchor-aliases', aliases);
            html = template.innerHTML;
          }
        }
        if (node) editor.dom.setOuterHTML(node, html);
        else {
          const lockedHeader = selected('.wiki-callout-heading, [data-callout] > summary');
          const callout = lockedHeader?.closest('[data-callout]');
          if (callout) {
            const paragraph = editor.dom.create('p', {}, '<br data-mce-bogus="1">');
            callout.after(paragraph);
            editor.selection.setCursorLocation(paragraph, 0);
          }
          editor.insertContent(html + '<p></p>');
        }
        protectCalloutHeaders();
        const fixedHeader = selected('.wiki-callout-heading, [data-callout] > summary');
        const editableBody = fixedHeader?.closest('[data-callout]')?.querySelector(':scope > .hint-body > p');
        if (editableBody) editor.selection.setCursorLocation(editableBody, 0);
        editor.nodeChanged();
        editor.dispatch('change');
      });
    const dialog = (title, items, initialData, onSubmit, extra = {}) =>
      editor.windowManager.open({
        title,
        size: 'normal',
        body: { type: 'panel', items },
        initialData,
        buttons: [
          { type: 'cancel', text: t('Cancelar', 'Cancel') },
          { type: 'submit', text: t('Guardar', 'Save'), primary: true },
        ],
        onSubmit: (api) => {
          try {
            if (onSubmit(api.getData(), api) !== false) api.close();
          } catch (error) {
            editor.windowManager.alert(error.message);
          }
        },
        ...extra,
      });
    const input = (name, label) => ({ type: 'input', name, label });
    const select = (name, label, values) => ({
      type: 'selectbox',
      name,
      label,
      items: values.map((item) => (typeof item === 'string' ? { text: item, value: item } : item)),
    });
    const check = (name, label) => ({ type: 'checkbox', name, label });
    const textarea = (name, label) => ({ type: 'textarea', name, label });
    const preserved = (node, selector, fallback = '<p></p>') =>
      node?.querySelector(selector)?.innerHTML || fallback;
    const loadLibrary = async (name) => {
      const globals = {
        source: 'TxWikiSource',
        format: 'TxWikiFormat',
        diagram: 'TxWikiDiagram',
        math: 'TxWikiMath',
      };
      if (!Object.hasOwn(globals, name)) throw Error('Unknown local library.');
      const pending = (window.TxWikiLibraries ||= {});
      if (!pending[name])
        pending[name] = new Promise((resolve, reject) => {
          if (window[globals[name]]) return resolve(window[globals[name]]);
          const script = document.createElement('script');
          const url = '/vendor/wiki/' + name + '.min.js';
          script.src = context.assetUrl?.(url) || url;
          script.onload = () => resolve(window[globals[name]]);
          script.onerror = () => {
            script.remove();
            delete pending[name];
            reject(Error('Could not load ' + name + '.'));
          };
          document.head.append(script);
        });
      return pending[name];
    };
    const collection = (name, label, selector, itemClass, heading = 'h3', options = []) => {
      const open = () => {
        const node = selected(selector);
        let entries = node
          ? [...node.children]
              .filter((child) => child.classList.contains(itemClass))
              .map((child) => ({
                id: child.id || '',
                title: child.querySelector(heading)?.textContent || '',
                html: child.querySelector('.wiki-item-body')?.innerHTML || '<p></p>',
                version: child.querySelector('[data-version]')?.textContent || '',
                date: child.querySelector('time')?.getAttribute('datetime') || '',
                tag: child.querySelector('[data-badge]')?.textContent || 'Added',
              }))
          : [];
        if (!entries.length) entries = [{ title: label, html: '<p></p>' }];
        let index = 0,
          preferences = { sync: node?.dataset.sync || '', onlyOne: node?.dataset.onlyOne === 'true' };
        const read = (api) => {
          const data = api.getData(),
            item = entries[index];
          if (data.title !== undefined) item.title = data.title;
          for (const key of ['version', 'date', 'tag']) if (data[key] !== undefined) item[key] = data[key];
          for (const key of ['sync', 'onlyOne']) if (data[key] !== undefined) preferences[key] = data[key];
        };
        const config = () => ({
          title: label,
          body: {
            type: 'panel',
            items: [
              select(
                'item',
                t('Elemento', 'Item'),
                entries.map((item, i) => ({ text: i + 1 + '. ' + (item.title || label), value: String(i) })),
              ),
              input('title', t('Título', 'Title')),
              ...options,
              ...(name === 'changelog'
                ? [
                    input('version', t('Versión', 'Version')),
                    input('date', t('Fecha (AAAA-MM-DD)', 'Date (YYYY-MM-DD)')),
                    select('tag', t('Tipo de cambio', 'Change type'), [
                      'Added',
                      'Fixed',
                      'Changed',
                      'Removed',
                    ]),
                  ]
                : []),
            ],
          },
          initialData: {
            ...preferences,
            item: String(index),
            title: entries[index].title,
            version: entries[index].version || '',
            date: entries[index].date || '',
            tag: entries[index].tag || 'Added',
          },
          buttons: [
            { type: 'custom', name: 'add', text: t('Añadir', 'Add') },
            { type: 'custom', name: 'remove', text: t('Quitar', 'Remove') },
            { type: 'custom', name: 'up', text: '↑', tooltip: t('Subir', 'Move up') },
            { type: 'custom', name: 'down', text: '↓', tooltip: t('Bajar', 'Move down') },
            { type: 'cancel', text: t('Cancelar', 'Cancel') },
            { type: 'submit', text: t('Guardar', 'Save'), primary: true },
          ],
          onChange: (api, event) => {
            if (event.name !== 'item') return;
            const next = Number(api.getData().item);
            read(api);
            index = next;
            api.redial(config());
          },
          onAction: (api, event) => {
            read(api);
            if (event.name === 'add') {
              if (entries.length >= 50) return;
              entries.push({ title: label, html: '<p></p>', version: '', date: '', tag: 'Added' });
              index = entries.length - 1;
            }
            if (event.name === 'remove') {
              if (entries.length === 1) return;
              entries.splice(index, 1);
              index = Math.min(index, entries.length - 1);
            }
            if (['up', 'down'].includes(event.name)) {
              const next = index + (event.name === 'up' ? -1 : 1);
              if (next < 0 || next >= entries.length) return;
              [entries[index], entries[next]] = [entries[next], entries[index]];
              index = next;
            }
            api.redial(config());
          },
          onSubmit: (api) => {
            read(api);
            const data = api.getData(),
              attrs =
                data.sync && /^[a-z0-9_-]{1,64}$/i.test(data.sync)
                  ? ' data-sync="' + esc(data.sync) + '"'
                  : '';
            replace(
              node,
              '<section class="wiki-' +
                name +
                '"' +
                attrs +
                (data.onlyOne ? ' data-only-one="true"' : '') +
                '>' +
                entries
                  .map((item) =>
                    name === 'faq'
                      ? '<details' +
                        (TxWikiBlockSchema.valid('id', item.id) ? ' id="' + esc(item.id) + '"' : '') +
                        ' class="' +
                        itemClass +
                        '"><summary>' +
                        esc(item.title) +
                        '</summary><div class="wiki-item-body">' +
                        item.html +
                        '</div></details>'
                      : '<section' +
                        (TxWikiBlockSchema.valid('id', item.id) ? ' id="' + esc(item.id) + '"' : '') +
                        ' class="' +
                        itemClass +
                        '"><' +
                        heading +
                        '>' +
                        esc(item.title) +
                        '</' +
                        heading +
                        '>' +
                        (name === 'changelog'
                          ? '<p><strong data-version="true">' +
                            esc((item.version || '').slice(0, 80)) +
                            '</strong> ' +
                            (/^\d{4}-\d\d-\d\d$/.test(item.date || '')
                              ? '<time datetime="' + esc(item.date) + '">' + esc(item.date) + '</time> '
                              : '') +
                            '<span data-badge="' +
                            ({ Added: 'success', Fixed: 'info', Changed: 'warning', Removed: 'error' }[
                              item.tag
                            ] || 'neutral') +
                            '">' +
                            esc(item.tag || 'Added') +
                            '</span></p>'
                          : '') +
                        '<div class="wiki-item-body">' +
                        item.html +
                        '</div></section>',
                  )
                  .join('') +
                '</section>',
            );
            api.close();
          },
        });
        editor.windowManager.open(config());
      };
      add('wiki' + name, label, collectionIcons[name] || 'template', open);
      editor.ui.registry.addContextToolbar('wiki' + name + 'context', {
        predicate: (node) => node.matches(selector),
        items: 'wiki' + name,
        position: 'node',
        scope: 'node',
      });
    };
    return {
      ...context,
      clipboardButton,
      add,
      selected,
      replace,
      dialog,
      input,
      select,
      check,
      textarea,
      preserved,
      commands,
      loadLibrary,
      collection,
    };
  };
})();
