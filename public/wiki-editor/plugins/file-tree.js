(() => {
  window.TxWikiEditorPlugins['file-tree'] = (editor, c) => {
    function original(node) {
      if (!node) return 'project/\n  src/\n    index.js\n  README.md';
      if (node.dataset.treeSource !== undefined) return node.dataset.treeSource;
      return [...node.querySelectorAll('li')]
        .map((item) => {
          let depth = -1;
          for (let parent = item.parentElement; parent && parent !== node; parent = parent.parentElement)
            if (parent.tagName === 'UL') depth++;
          return (
            '  '.repeat(Math.max(0, depth)) +
            (item.querySelector(':scope > span,:scope > details > summary')?.textContent || '').trim()
          );
        })
        .join('\n');
    }
    function parse(source) {
      if (source.length > 30000) throw Error('The file tree is too large.');
      const lines = source.split('\n').filter((line) => line.trim());
      if (lines.length > 500) throw Error('Use no more than 500 entries.');
      const entries = lines.map((line) => {
        const prefix = line.match(/^[\s│├└─+|`-]*/)[0];
        return {
          depth: Math.min(20, Math.floor(prefix.replace(/\t/g, '  ').length / 2)),
          name: line.slice(prefix.length).trim(),
        };
      });
      let index = 0;
      const list = (depth) => {
        let html = '<ul>';
        while (index < entries.length && entries[index].depth >= depth) {
          const item = entries[index++],
            children =
              index < entries.length && entries[index].depth > item.depth ? list(entries[index].depth) : '';
          html +=
            '<li>' +
            (children
              ? '<details open><summary><i class="fa-solid fa-folder"></i> ' +
                c.esc(item.name) +
                '</summary>' +
                children +
                '</details>'
              : '<span><i class="fa-regular fa-file"></i> ' + c.esc(item.name) + '</span>') +
            '</li>';
        }
        return html + '</ul>';
      };
      return entries.length ? list(entries[0].depth) : '<ul></ul>';
    }
    editor.wikiParseFileTree = parse;
    c.add('wikifiletree', c.t('Árbol de archivos', 'File tree'), 'folder', () =>
      c.dialog(
        c.t('Árbol de archivos', 'File tree'),
        [
          c.textarea(
            'source',
            c.t('Archivos y carpetas (dos espacios por nivel)', 'Files and folders (two spaces per level)'),
          ),
        ],
        { source: original(c.selected('.wiki-file-tree')) },
        (data) =>
          c.replace(
            c.selected('.wiki-file-tree'),
            '<section class="wiki-file-tree" data-tree-source="' +
              c.esc(data.source) +
              '">' +
              parse(data.source) +
              '</section>',
          ),
      ),
    );
  };
})();
