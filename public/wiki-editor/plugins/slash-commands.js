(() => {
  window.TxWikiEditorPlugins['slash-commands'] = (editor, c) => {
    editor.ui.registry.addAutocompleter('wikiSlash', {
      trigger: '/',
      minChars: 0,
      columns: 1,
      maxResults: 30,
      fetch: (pattern) =>
        Promise.resolve(
          c.commands
            .filter((command) => command.label.toLowerCase().includes(pattern.toLowerCase()))
            .map((command) => ({ value: command.name, text: command.label, icon: command.icon })),
        ),
      onAction: (api, range, value) => {
        const command = c.commands.find((command) => command.name === value);
        editor.selection.setRng(range);
        editor.insertContent('');
        api.hide();
        window.setTimeout(() => command?.action(), 0);
      },
    });
  };
})();
