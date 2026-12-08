(() => {
  window.TxWikiEditorPlugins['preview-tabs'] = (editor, c) => {
    const { t, preview, content } = c;
    if (!preview) return;
    if (c.livePreview) {
      const split = document.createElement('div');
      split.className = 'wiki-live-split';
      const source = document.createElement('div');
      source.className = 'wiki-live-source';
      const divider = document.createElement('div');
      divider.className = 'wiki-live-divider';
      divider.tabIndex = 0;
      divider.setAttribute('role', 'separator');
      divider.setAttribute('aria-label', t('Cambiar tamaño de paneles', 'Resize editor panels'));
      divider.setAttribute('aria-orientation', 'vertical');
      divider.setAttribute('aria-valuemin', '25');
      divider.setAttribute('aria-valuemax', '75');
      const reader = document.createElement('section');
      reader.className = 'wiki-live-reader';
      reader.setAttribute('aria-label', t('Vista previa', 'Preview'));
      const notes = document.createElement('input');
      notes.type = 'checkbox';
      if (c.capabilities?.internalNotes) {
        const label = document.createElement('label');
        label.className = 'wiki-preview-notes';
        label.append(notes, document.createTextNode(t('Mostrar notas internas', 'Show internal notes')));
        reader.append(label);
        notes.onchange = () => refresh();
      }
      const message = document.createElement('p');
      message.setAttribute('role', 'status');
      reader.append(message);
      let width = 50;
      function resize(value) {
        width = Math.max(25, Math.min(75, Math.round(value)));
        split.style.setProperty('--editor-width', width + '%');
        divider.setAttribute('aria-valuenow', String(width));
      }
      resize(width);
      divider.onkeydown = event => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        resize(event.key === 'Home' ? 25 : event.key === 'End' ? 75 : width + (event.key === 'ArrowLeft' ? -5 : 5));
      };
      divider.onpointerdown = event => {
        if (event.button !== 0) return;
        divider.setPointerCapture(event.pointerId);
      };
      divider.onpointermove = event => {
        if (!divider.hasPointerCapture(event.pointerId)) return;
        const bounds = split.getBoundingClientRect();
        resize(100 * (event.clientX - bounds.left) / bounds.width);
      };
      let revision = 0, pending, frame, disposed = false, running = false;
      const refresh = () => {
        revision++;
        reader.setAttribute('aria-busy', 'true');
        clearTimeout(pending);
        pending = setTimeout(render, 350);
      };
      async function render() {
        if (disposed || running || split.closest('[hidden]')) return;
        running = true;
        const current = revision;
        try {
          const next = await preview({ showInternalNotes: notes.checked });
          if (disposed || current !== revision) return;
          next.classList.add('wiki-editor-preview');
          frame?.wikiCleanup?.();
          if (frame) {
            frame.replaceWith(next);
            frame = next;
          } else {
            frame = next;
            reader.append(frame);
          }
          next.wikiReady?.();
          message.textContent = '';
          message.hidden = true;
        } catch (error) {
          if (!disposed && current === revision) {
            message.textContent = error.message;
            message.hidden = false;
          }
        } finally {
          running = false;
          if (!disposed && current !== revision) refresh();
          else reader.setAttribute('aria-busy', 'false');
        }
      }
      const theme = new MutationObserver(() => {
        frame?.shadowRoot?.querySelector('body')?.classList.toggle('light', document.body.classList.contains('light'));
      });
      editor.on('init', () => {
        const dock = content.previousElementSibling;
        dock.before(split);
        source.append(dock, content);
        split.append(source, divider, reader);
        theme.observe(document.body, { attributes: true, attributeFilter: ['class'] });
        refresh();
      });
      editor.on('input change undo redo SetContent', refresh);
      editor.on('remove', () => {
        disposed = true;
        clearTimeout(pending);
        theme.disconnect();
        frame?.wikiCleanup?.();
        frame?.remove();
      });
      editor.wikiRefreshPreview = refresh;
      return;
    }
    let frame = null,
      bookmark = null,
      active = false,
      busy = false,
      scroll = 0,
      disposed = false;
    const tabs = document.createElement('div');
    tabs.className = 'wiki-editor-tabs';
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', t('Modo de edición', 'Editing mode'));
    const edit = document.createElement('button'),
      view = document.createElement('button'),
      notes = document.createElement('input'),
      label = document.createElement('label');
    for (const button of [edit, view]) {
      button.type = 'button';
      button.className = 'secondary-button';
      button.setAttribute('role', 'tab');
    }
    edit.textContent = t('Editor', 'Editor');
    view.textContent = t('Vista previa', 'Preview');
    edit.setAttribute('aria-selected', 'true');
    view.setAttribute('aria-selected', 'false');
    view.tabIndex = -1;
    notes.type = 'checkbox';
    notes.setAttribute('role', 'switch');
    label.append(notes, document.createTextNode(t('Mostrar notas internas', 'Show internal notes')));
    label.hidden = true;
    tabs.append(edit, view, label);
    const toolbar = () =>
      content.previousElementSibling?.classList.contains('wiki-toolbar-placeholder')
        ? content.previousElementSibling
        : null;
    const enter = async () => {
      if (busy || disposed) return;
      busy = true;
      view.disabled = true;
      try {
        if (!active) {
          bookmark = editor.selection.getBookmark(2, true);
          scroll = document.querySelector('#readingLayout')?.scrollTop || 0;
        }
        const next = await preview({ showInternalNotes: notes.checked });
        if (disposed) return;
        next.classList.add('wiki-editor-preview');
        frame?.wikiCleanup?.();
        frame?.remove();
        frame = next;
        content.after(frame);
        frame.wikiReady?.();
        content.hidden = true;
        const dock = toolbar();
        if (dock) dock.hidden = true;
        active = true;
        label.hidden = !c.capabilities?.internalNotes;
        edit.setAttribute('aria-selected', 'false');
        view.setAttribute('aria-selected', 'true');
        edit.tabIndex = -1;
        view.tabIndex = 0;
      } catch (error) {
        editor.windowManager.alert(error.message);
      } finally {
        busy = false;
        view.disabled = false;
      }
    };
    const leave = () => {
      if (!active || busy) return;
      frame.hidden = true;
      content.hidden = false;
      const dock = toolbar();
      if (dock) dock.hidden = false;
      label.hidden = true;
      edit.setAttribute('aria-selected', 'true');
      view.setAttribute('aria-selected', 'false');
      edit.tabIndex = 0;
      view.tabIndex = -1;
      active = false;
      editor.focus();
      if (bookmark) editor.selection.moveToBookmark(bookmark);
      const reader = document.querySelector('#readingLayout');
      if (reader) reader.scrollTop = scroll;
    };
    view.onclick = enter;
    edit.onclick = leave;
    notes.onchange = enter;
    [edit, view].forEach(
      (button) =>
        (button.onkeydown = (event) => {
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
          event.preventDefault();
          const target =
            event.key === 'Home' ? edit : event.key === 'End' ? view : button === edit ? view : edit;
          target.click();
          target.focus();
        }),
    );
    const observer = new MutationObserver(() => {
      const body = frame?.shadowRoot?.querySelector('body');
      if (body) body.classList.toggle('light', document.body.classList.contains('light'));
    });
    observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    editor.on('init', () => {
      const dock = content.previousElementSibling;
      dock.before(tabs);
    });
    editor.on('SetContent', () => {
      if (active) enter();
    });
    editor.on('remove', () => {
      disposed = true;
      observer.disconnect();
      frame?.wikiCleanup?.();
      frame?.remove();
      tabs.remove();
    });
    editor.wikiPreview = {
      enter,
      leave,
      get active() {
        return active;
      },
    };
  };
})();
