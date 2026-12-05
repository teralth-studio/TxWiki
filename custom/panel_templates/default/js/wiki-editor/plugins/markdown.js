(() => {
  window.TxWikiEditorPlugins.markdown = (editor, c) => {
    c.add('wikiexportmd', c.t('Exportar Markdown', 'Export Markdown'), 'export', async () => {
      try {
        const result = await c.api('/api/admin/editor/markdown/export', {
          method: 'POST',
          body: JSON.stringify({ html: c.getHtml?.() || editor.getContent() }),
        });
        const root = document.createElement('div'),
          field = document.createElement('textarea');
        field.value = result.markdown;
        field.readOnly = true;
        field.setAttribute('aria-label', 'Markdown');
        field.style.width = '100%';
        field.style.minHeight = '40dvh';
        root.append(field);
        if (result.warnings?.length) {
          const note = document.createElement('p');
          note.textContent = result.warnings.join(' ');
          root.append(note);
        }
        const answer = await TxDialog.fire({
          title: c.t('Exportar Markdown', 'Export Markdown'),
          html: root,
          showCancelButton: true,
          showDenyButton: true,
          confirmButtonText: c.t('Descargar', 'Download'),
          denyButtonText: c.t('Copiar', 'Copy'),
          cancelButtonText: c.t('Cancelar', 'Cancel'),
          preDeny: async () => {
            await navigator.clipboard.writeText(result.markdown);
            return false;
          },
        });
        if (answer.isConfirmed) {
          const url = URL.createObjectURL(
              new Blob([result.markdown], { type: 'text/markdown;charset=utf-8' }),
            ),
            link = document.createElement('a');
          link.href = url;
          link.download = 'page.md';
          link.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        }
      } catch (error) {
        editor.windowManager.alert(error.message);
      }
    });
    c.add('wikiimportmd', c.t('Importar Markdown', 'Import Markdown'), 'upload-from-device', () => {
      const root = document.createElement('div'),
        label = document.createElement('label'),
        file = document.createElement('input'),
        replace = document.createElement('input'),
        mode = document.createElement('label');
      root.className = 'wiki-markdown-import';
      label.className = 'wiki-markdown-import__label';
      file.type = 'file';
      file.accept = '.md,text/markdown';
      file.required = true;
      file.className = 'wiki-markdown-import__file';
      file.setAttribute('aria-label', c.t('Archivo Markdown', 'Markdown file'));
      label.textContent = c.t('Sube un archivo .md', 'Upload a .md file');
      label.htmlFor = 'wiki-markdown-import-file-' + editor.id;
      file.id = label.htmlFor;
      replace.type = 'checkbox';
      replace.setAttribute('role', 'switch');
      replace.className = 'wiki-markdown-import__switch';
      mode.className = 'wiki-markdown-import__replace';
      mode.append(
        replace,
        document.createTextNode(c.t('Reemplazar el contenido actual', 'Replace current content')),
      );
      root.append(label, file, mode);
      let result = null,
        reviewed = false;
      file.onchange = () => {
        result = null;
        reviewed = false;
        TxDialog.resetValidationMessage();
        TxDialog.getConfirmButton().disabled = !file.files?.length;
      };
      replace.onchange = () => {
        reviewed = false;
        TxDialog.resetValidationMessage();
      };
      const bookmark = editor.selection.getBookmark(2, true);
      TxDialog.fire({
        title: c.t('Importar Markdown', 'Import Markdown'),
        html: root,
        showCancelButton: true,
        confirmButtonText: c.t('Continuar', 'Continue'),
        cancelButtonText: c.t('Cancelar', 'Cancel'),
        willOpen: () => {
          TxDialog.getConfirmButton().disabled = true;
        },
        preConfirm: async () => {
          const selected = file.files?.[0];
          if (!selected) {
            TxDialog.showValidationMessage(c.t('Selecciona un archivo .md.', 'Choose a .md file.'));
            return false;
          }
          if (!/\.md$/i.test(selected.name)) {
            TxDialog.showValidationMessage(c.t('Selecciona un archivo .md válido.', 'Choose a valid .md file.'));
            return false;
          }
          if (selected.size > 1024 * 1024) {
            TxDialog.showValidationMessage(c.t('El archivo no puede superar 1 MB.', 'The file must be no larger than 1 MB.'));
            return false;
          }
          if (!result) {
            let markdown;
            try {
              markdown = await selected.text();
            } catch {
              TxDialog.showValidationMessage(c.t('No se pudo leer el archivo.', 'Could not read the file.'));
              return false;
            }
            try {
              result = await c.api('/api/admin/editor/markdown/import', {
                method: 'POST',
                body: JSON.stringify({ markdown }),
              });
            } catch (error) {
              TxDialog.showValidationMessage(error.message);
              return false;
            }
          }
          if (replace.checked && !reviewed) {
            reviewed = true;
            TxDialog.showValidationMessage(
              c.t(
                'Se reemplazará el contenido. Confirma de nuevo para continuar.',
                'The content will be replaced. Continue again to confirm.',
              ),
            );
            return false;
          }
          editor.undoManager.transact(() => {
            const body = editor.getBody();
            const empty =
              !body.textContent.trim() &&
              !body.querySelector('img,table,hr,pre,iframe,video,audio,svg,ul,ol,blockquote,details,div');
            if (replace.checked || empty) editor.setContent(result.html);
            else {
              editor.selection.moveToBookmark(bookmark);
              editor.insertContent(result.html);
            }
          });
          editor.dispatch('change');
          return true;
        },
      });
    });
    editor.on('keydown', (event) => {
      if (event.key !== ' ' || event.ctrlKey || event.metaKey || event.altKey) return;
      const node = c.selected('p');
      if (!node || node.children.length) return;
      const value = node.textContent;
      if (/^#{1,4}$/.test(value)) {
        event.preventDefault();
        editor.undoManager.transact(() => {
          node.textContent = '';
          editor.execCommand('FormatBlock', false, 'h' + value.length);
        });
      } else if (value === '>' || value === '-' || /^\d+\.$/.test(value)) {
        event.preventDefault();
        editor.undoManager.transact(() => {
          node.textContent = '';
          editor.execCommand(
            value === '>' ? 'mceBlockQuote' : value === '-' ? 'InsertUnorderedList' : 'InsertOrderedList',
          );
        });
      }
    });
  };
})();
