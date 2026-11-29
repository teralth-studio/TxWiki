(() => {
  window.TxWikiEditorPlugins.countdown = (editor, c) =>
    c.add('wikicountdown', c.t('Cuenta atrás', 'Countdown'), 'insert-time', () => {
      const node = c.selected('time[data-countdown]');
      c.dialog(
        c.t('Cuenta atrás', 'Countdown'),
        [
          c.input('date', c.t('Fecha y hora con zona u offset', 'Date and time with timezone or offset')),
          c.input('timezone', c.t('Zona horaria', 'Timezone')),
          c.input('title', c.t('Título', 'Title')),
          c.input('zero', c.t('Mensaje al finalizar', 'Message at zero')),
        ],
        {
          date: node?.getAttribute('datetime') || new Date(Date.now() + 86400000).toISOString(),
          timezone: node?.dataset.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone,
          title: node?.dataset.title || '',
          zero: node?.dataset.zero || '',
        },
        (data) => {
          const date = new Date(data.date);
          if (!/(Z|[+-]\d\d:\d\d)$/i.test(data.date) || !Number.isFinite(date.getTime()))
            throw Error(
              c.t(
                'Incluye la zona horaria u offset en la fecha.',
                'Include the timezone or offset in the date.',
              ),
            );
          try {
            new Intl.DateTimeFormat('en', { timeZone: data.timezone }).format(date);
          } catch {
            throw Error('Invalid timezone.');
          }
          c.replace(
            node,
            '<time datetime="' +
              date.toISOString() +
              '" data-countdown="true" data-timezone="' +
              c.esc(data.timezone) +
              '"' +
              (data.title ? ' data-title="' + c.esc(data.title.slice(0, 200)) + '"' : '') +
              ' data-zero="' +
              c.esc(data.zero.slice(0, 200)) +
              '">' +
              c.esc(date.toLocaleString(undefined, { timeZone: data.timezone })) +
              '</time>',
          );
        },
      );
    });
})();
