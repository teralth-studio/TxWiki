(() => {
  window.TxWikiEditorPlugins['block-handle'] = (editor, c) => {
    let target = null,
      drag = null;
    const handle = document.createElement('button');
    handle.type = 'button';
    handle.className = 'wiki-block-handle';
    handle.textContent = '⠿';
    handle.setAttribute('aria-label', c.t('Mover o editar bloque', 'Move or edit block'));
    handle.hidden = true;
    document.body.append(handle);
    const selector =
      'p,h1,h2,h3,h4,blockquote,ul,ol,table,figure,details,section,[data-callout],[data-math],[data-diagram]';
    const choose = (event) => {
      if (drag || !editor.getBody()?.isConnected || editor.wikiPreview?.active) return;
      const node = event.target.closest?.(selector);
      if (
        !node ||
        !editor.getBody().contains(node) ||
        node === editor.getBody() ||
        node.closest('[data-wiki-ui]')
      )
        return;
      target = node;
      const rect = node.getBoundingClientRect();
      handle.style.top = Math.max(0, rect.top + window.scrollY) + 'px';
      handle.style.left = Math.max(0, rect.left + window.scrollX - 28) + 'px';
      handle.hidden = false;
    };
    const move = (offset) => {
      if (!target?.isConnected) return;
      const sibling = offset < 0 ? target.previousElementSibling : target.nextElementSibling;
      if (!sibling || sibling.hasAttribute('data-wiki-ui')) return;
      editor.undoManager.transact(() => {
        if (offset < 0) sibling.before(target);
        else sibling.after(target);
      });
      editor.dispatch('change');
      target.scrollIntoView({ block: 'nearest' });
    };
    handle.onclick = () => {
      if (!target?.isConnected || drag?.moved) return;
      const root = document.createElement('div');
      for (const [label, action] of [
        [
          c.t('Duplicar', 'Duplicate'),
          () => {
            editor.undoManager.transact(() => {
              const clone = target.cloneNode(true);
              clone.removeAttribute('id');
              clone.querySelectorAll('[data-wiki-ui]').forEach((node) => node.remove());
              clone.querySelectorAll('[id]').forEach((node) => node.removeAttribute('id'));
              clone.removeAttribute('data-anchor-aliases');
              clone
                .querySelectorAll('[data-anchor-aliases]')
                .forEach((node) => node.removeAttribute('data-anchor-aliases'));
              target.after(clone);
            });
          },
        ],
        [c.t('Eliminar', 'Delete'), () => editor.undoManager.transact(() => target.remove())],
        [c.t('Subir', 'Move up'), () => move(-1)],
        [c.t('Bajar', 'Move down'), () => move(1)],
        [
          c.t('Convertir bloque', 'Convert block'),
          () => {
            editor.selection.select(target, true);
            editor.wikiConvertBlock?.();
          },
        ],
      ]) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'secondary-button';
        button.textContent = label;
        button.onclick = async () => {
          await TxDialog.close();
          action();
          editor.dispatch('change');
        };
        root.append(button);
      }
      TxDialog.fire({
        title: c.t('Bloque', 'Block'),
        html: root,
        showConfirmButton: false,
        showCancelButton: true,
        cancelButtonText: c.t('Cerrar', 'Close'),
      });
    };
    handle.onkeydown = (event) => {
      if (event.altKey && ['ArrowUp', 'ArrowDown'].includes(event.key)) {
        event.preventDefault();
        move(event.key === 'ArrowUp' ? -1 : 1);
      }
    };
    handle.onpointerdown = (event) => {
      drag = { startX: event.clientX, startY: event.clientY, moved: false, before: null, after: false };
      handle.setPointerCapture(event.pointerId);
    };
    handle.onpointermove = (event) => {
      if (!drag || !target) return;
      if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 8) return;
      drag.moved = true;
      const hit = document.elementFromPoint(event.clientX, event.clientY)?.closest(selector);
      if (hit && hit !== target && !target.contains(hit) && editor.getBody().contains(hit)) {
        drag.before = hit;
        drag.after = event.clientY > hit.getBoundingClientRect().top + hit.getBoundingClientRect().height / 2;
      }
    };
    handle.onpointerup = () => {
      const ended = drag;
      if (ended?.moved && ended.before?.isConnected && target?.isConnected) {
        editor.undoManager.transact(() =>
          ended.after ? ended.before.after(target) : ended.before.before(target),
        );
        editor.dispatch('change');
      }
      setTimeout(() => (drag = null), 0);
    };
    editor.on('init', () => editor.getBody().addEventListener('pointermove', choose));
    const hide = () => {
      if (!drag) handle.hidden = true;
    };
    document.addEventListener('scroll', hide, true);
    editor.on('remove', () => {
      editor.getBody()?.removeEventListener('pointermove', choose);
      handle.remove();
      document.removeEventListener('scroll', hide, true);
    });
  };
})();
