(() => {
  window.TxWikiEditorPlugins.attachment = (editor, c) =>
    c.add('wikiattachment', c.t('Adjunto', 'Attachment'), 'upload-from-device', async () => {
      const root = document.createElement('div'),
        label = document.createElement('label'),
        file = document.createElement('input');
      file.type = 'file';
      file.accept = '.pdf,.txt,.md,.csv,.json';
      label.textContent = c.t('Archivo', 'File');
      label.append(file);
      root.append(label);
      const result = await TxDialog.fire({
        title: c.t('Adjuntar archivo', 'Attach file'),
        html: root,
        showCancelButton: true,
        confirmButtonText: c.t('Subir', 'Upload'),
        cancelButtonText: c.t('Cancelar', 'Cancel'),
        preConfirm: async () => {
          if (!file.files[0] || file.files[0].size > 5 * 1024 * 1024) {
            TxDialog.showValidationMessage(
              c.t('Elige un archivo de hasta 5 MB.', 'Choose a file no larger than 5 MB.'),
            );
            return false;
          }
          return c.uploadAttachment(file.files[0]);
        },
      });
      if (result.isConfirmed && editor.getBody()?.isConnected) {
        const data = result.value;
        if (!/^\/attachments\/[a-f0-9]{32}$/.test(data.url)) throw Error('Invalid attachment response.');
        c.replace(
          null,
          '<p class="wiki-attachment"><a href="' +
            c.esc(data.url) +
            '"><i class="fa-regular fa-file" aria-hidden="true"></i> ' +
            c.esc(data.name) +
            ' (' +
            Math.ceil(data.size / 1024) +
            ' KB)</a></p>',
        );
      }
    });
})();
