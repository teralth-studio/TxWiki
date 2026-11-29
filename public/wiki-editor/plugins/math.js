(() => {
  window.TxWikiEditorPlugins.math = (editor, c) => {
    c.add('wikimath', c.t('Fórmula', 'Math formula'), 'math-equation', () => {
      const node = c.selected('[data-math]'),
        id = 'math-preview-' + Math.random().toString(36).slice(2);
      let sequence = 0,
        timer,
        closed = false;
      const render = async (api) => {
        const stamp = ++sequence,
          data = api.getData(),
          preview = document.getElementById(id);
        if (!preview) return;
        try {
          const runtime = await c.loadLibrary('math'),
            html = runtime.render(data.source, data.mode === 'block');
          if (!closed && stamp === sequence) {
            preview.innerHTML = html;
            preview.setAttribute('aria-label', data.source);
          }
        } catch (error) {
          if (!closed && stamp === sequence) preview.textContent = error.message;
        }
      };
      c.dialog(
        c.t('Fórmula', 'Math formula'),
        [
          c.select('mode', c.t('Formato', 'Format'), ['inline', 'block']),
          c.textarea('source', 'LaTeX'),
          { type: 'htmlpanel', html: '<div id="' + id + '" class="wiki-math-preview" role="status"></div>' },
        ],
        { mode: node?.dataset.math || 'block', source: node?.textContent || 'E = mc^2' },
        () => false,
        {
          onChange: (api) => {
            clearTimeout(timer);
            timer = setTimeout(() => render(api), 200);
          },
          onSubmit: async (api) => {
            try {
              const data = api.getData(),
                runtime = await c.loadLibrary('math');
              runtime.render(data.source, data.mode === 'block');
              if (closed || !editor.getBody()?.isConnected) return;
              const tag = data.mode === 'inline' ? 'span' : 'div';
              c.replace(
                node,
                '<' + tag + ' data-math="' + data.mode + '">' + c.esc(data.source) + '</' + tag + '>',
              );
              api.close();
            } catch (error) {
              editor.windowManager.alert(error.message);
            }
          },
          onClose: () => {
            closed = true;
            clearTimeout(timer);
          },
        },
      );
    });
  };
})();
