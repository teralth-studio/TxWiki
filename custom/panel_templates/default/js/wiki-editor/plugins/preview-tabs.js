(() => {
  window.TxWikiEditorPlugins['preview-tabs'] = (editor, c) => {
    const { t, preview, content } = c;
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
