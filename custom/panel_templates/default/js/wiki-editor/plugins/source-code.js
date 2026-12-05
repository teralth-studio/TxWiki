(() => {
  window.TxWikiEditorPlugins['source-code'] = (editor, c) => {
    if (!c.capabilities?.sourceCode) return;
    const { t, esc } = c;
    let current = null,
      forceClose = () => {};
    const open = async () => {
      if (!c.capabilities?.sourceCode || editor.wikiPreview?.active || current) return;
      const original = c.getHtml?.() || editor.getContent(),
        key = c.storageKey + ':source';
      let prefs = {
        dark: !document.body.classList.contains('light'),
        fontSize: 14,
        wrap: false,
        lineNumbers: true,
        whitespace: false,
        tabSize: 2,
      };
      try {
        const saved = JSON.parse(localStorage.getItem(key));
        for (const name of ['fontSize', 'wrap', 'lineNumbers', 'whitespace', 'tabSize'])
          if (typeof saved?.[name] === typeof prefs[name]) prefs[name] = saved[name];
      } catch {}
      const root = document.createElement('div');
      root.className = 'wiki-source';
      root.innerHTML =
        '<div class="wiki-source-tools"></div><div class="wiki-source-settings" hidden></div><div class="wiki-source-editor"></div><div class="wiki-source-review" role="status" hidden></div>';
      const tools = root.firstElementChild,
        settings = root.children[1],
        host = root.children[2],
        review = root.lastElementChild;
      let source = null,
        busy = false,
        accepted = false,
        discard = false,
        disposed = false,
        settleDiscard = null;
      forceClose = () => {
        disposed = true;
        TxDialog.close({ isConfirmed: false, isDismissed: true, dismiss: 'replaced' });
      };
      const persist = () => {
        try {
          localStorage.setItem(key, JSON.stringify(prefs));
        } catch {}
        source?.configure(prefs);
      };
      const control = (label, action) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'secondary-button';
        button.textContent = label;
        button.addEventListener('click', action);
        tools.append(button);
        return button;
      };
      control(t('Pantalla completa', 'Fullscreen'), () => {
        const popup = root.closest('dialog');
        popup?.classList.toggle('wiki-source-fullscreen');
        source?.focus();
      });
      control(t('Copiar código', 'Copy code'), async () => {
        try {
          await navigator.clipboard.writeText(source?.getValue() || '');
          review.hidden = false;
          review.textContent = t('Copiado', 'Copied');
        } catch {
          review.hidden = false;
          review.textContent = t('No se pudo copiar', 'Could not copy');
        }
      });
      control(t('Formatear código', 'Format code'), async () => {
        if (!source || busy) return;
        busy = true;
        try {
          const formatter = await c.loadLibrary('format');
          source.setValue(await formatter.format(source.getValue()));
        } catch (error) {
          review.hidden = false;
          review.textContent = error.message;
        } finally {
          busy = false;
        }
      });
      control(t('Cambiar tema', 'Change theme'), () => {
        prefs.dark = !prefs.dark;
        persist();
      });
      control('T−', () => {
        prefs.fontSize = Math.max(12, prefs.fontSize - 1);
        persist();
      }).setAttribute('aria-label', t('Reducir tamaño del texto', 'Decrease font size'));
      control('T+', () => {
        prefs.fontSize = Math.min(24, prefs.fontSize + 1);
        persist();
      }).setAttribute('aria-label', t('Aumentar tamaño del texto', 'Increase font size'));
      const gear = control(t('Ajustes', 'Settings'), () => {
        settings.hidden = !settings.hidden;
      });
      gear.setAttribute('aria-label', t('Ajustes', 'Settings'));
      gear.textContent = '';
      const gearIcon = document.createElement('i');
      gearIcon.className = 'fa-solid fa-gear';
      gearIcon.setAttribute('aria-hidden', 'true');
      gear.append(gearIcon);
      const bottom = document.createElement('div');
      bottom.className = 'wiki-source-bottom';
      bottom.append(gear);
      root.append(bottom);
      for (const [name, label] of [
        ['wrap', t('Ajustar líneas', 'Line wrap')],
        ['lineNumbers', t('Números de línea', 'Line numbers')],
        ['whitespace', t('Mostrar espacios', 'Show whitespace')],
      ]) {
        const row = document.createElement('label'),
          input = document.createElement('input');
        input.type = 'checkbox';
        input.setAttribute('role', 'switch');
        input.checked = prefs[name];
        input.addEventListener('change', () => {
          prefs[name] = input.checked;
          persist();
        });
        row.append(input, document.createTextNode(label));
        settings.append(row);
      }
      const tabLabel = document.createElement('label'),
        tab = document.createElement('select');
      tabLabel.append(document.createTextNode(t('Tamaño de tabulación', 'Tab size')), tab);
      for (const value of [2, 4, 8]) tab.add(new Option(String(value), String(value)));
      tab.value = String(prefs.tabSize);
      tab.onchange = () => {
        prefs.tabSize = Number(tab.value);
        persist();
      };
      settings.append(tabLabel);
      const discardPrompt = () =>
        new Promise((resolve) => {
          settleDiscard = resolve;
          review.hidden = false;
          review.replaceChildren();
          const message = document.createElement('p');
          message.textContent = t('¿Descartar los cambios sin guardar?', 'Discard unsaved changes?');
          const yes = document.createElement('button'),
            no = document.createElement('button');
          yes.type = no.type = 'button';
          yes.className = no.className = 'secondary-button';
          yes.textContent = t('Descartar', 'Discard');
          no.textContent = t('Seguir editando', 'Keep editing');
          yes.onclick = () => {
            discard = true;
            settleDiscard = null;
            resolve(true);
          };
          no.onclick = () => {
            review.hidden = true;
            settleDiscard = null;
            resolve(false);
            source?.focus();
          };
          review.append(message, no, yes);
          no.focus();
        });
      current = TxDialog.fire({
        title: t('Código fuente', 'Source code'),
        html: root,
        width: 'min(1200px, 96vw)',
        showCancelButton: true,
        confirmButtonText: t('Guardar código', 'Save code'),
        cancelButtonText: t('Cancelar', 'Cancel'),
        allowOutsideClick: false,
        focusConfirm: false,
        beforeDismiss: () =>
          !editor.getBody()?.isConnected || disposed || discard || !source || source.getValue() === original
            ? true
            : discardPrompt(),
        didOpen: async () => {
          try {
            const runtime = await c.loadLibrary('source');
            if (disposed) return;
            source = runtime.create({
              parent: host,
              text: original,
              settings: prefs,
              onChange: () => {
                accepted = false;
                review.hidden = true;
              },
            });
            source.focus();
          } catch (error) {
            review.hidden = false;
            review.textContent = error.message;
          }
        },
        preConfirm: async () => {
          if (!source || busy) return false;
          const value = source.getValue();
          if (value.length > 2 * 1024 * 1024) {
            TxDialog.showValidationMessage(t('El documento supera los 2 MB.', 'The document exceeds 2 MB.'));
            return false;
          }
          const result = await c.api('/api/admin/editor/source', {
            method: 'POST',
            body: JSON.stringify({ html: value }),
          });
          if (disposed) return false;
          if (result.changed && !accepted) {
            source.setValue(result.html);
            accepted = true;
            review.hidden = false;
            review.textContent = t(
              'Se eliminó contenido no permitido o se corrigió el HTML. Revisa el resultado y vuelve a guardar para aplicarlo.',
              'Unsupported content was removed or HTML was corrected. Review the result and save again to apply it.',
            );
            if (Array.isArray(result.warnings) && result.warnings.length) {
              const details = document.createElement('p');
              details.textContent = result.warnings.join(' ');
              review.append(details);
            }
            const apply = document.createElement('button'),
              back = document.createElement('button');
            apply.type = back.type = 'button';
            apply.className = 'primary-button';
            back.className = 'secondary-button';
            apply.textContent = t('Aplicar', 'Apply');
            back.textContent = t('Volver', 'Back');
            apply.onclick = () => TxDialog.clickConfirm();
            back.onclick = () => {
              source.setValue(value);
              accepted = false;
              review.hidden = true;
              source.focus();
            };
            review.append(back, apply);
            return false;
          }
          editor.undoManager.transact(() => editor.setContent(result.html));
          editor.dispatch('change');
          return true;
        },
        didDestroy: () => {
          disposed = true;
          settleDiscard?.(true);
          settleDiscard = null;
          source?.destroy();
          current = null;
        },
      });
      await current;
    };
    c.add('wikisource', t('Código fuente', 'Source code'), 'sourcecode', open);
    editor.on('remove', () => {
      if (current) forceClose();
    });
  };
})();
