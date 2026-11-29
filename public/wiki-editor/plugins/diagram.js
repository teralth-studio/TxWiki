(() => {
  window.TxWikiEditorPlugins.diagram = (editor, c) => {
    const templates = {
      flowchart: 'flowchart TD\n  A[Start] --> B{Ready?}\n  B -->|Yes| C[Finish]',
      mindmap: 'mindmap\n  root((Project))\n    Docs\n    Code',
      class: 'classDiagram\n  class Page {\n    +title\n    +publish()\n  }',
      sequence: 'sequenceDiagram\n  Reader->>Wiki: Open page\n  Wiki-->>Reader: Documentation',
      state: 'stateDiagram-v2\n  [*] --> Draft\n  Draft --> Published',
      activity: 'flowchart TD\n  Start --> Write\n  Write --> Review\n  Review --> Publish',
      usecase: '@startuml\nactor Reader\nReader --> (Read documentation)\n@enduml',
    };
    c.add('wikidiagram', c.t('Diagrama', 'Diagram'), 'wiki-diagram', () => {
      const node = c.selected('[data-diagram]'),
        id = 'diagram-preview-' + Math.random().toString(36).slice(2);
      let sequence = 0,
        timer,
        closed = false;
      const renderSource = async (data, renderId) => {
        const runtime = await c.loadLibrary('diagram');
        if (data.engine === 'plantuml') {
          if (!c.diagramPolicy?.plantumlEnabled) throw Error('PlantUML is not enabled.');
          const result = await c.api('/api/diagram/plantuml', {
            method: 'POST',
            body: JSON.stringify({ source: data.source }),
          });
          return runtime.sanitizeSVG(result.svg, data.title, data.description);
        }
        if (data.template === 'usecase') throw Error('Use-case diagrams require your own PlantUML server.');
        return runtime.render(data.source, {
          dark: !document.body.classList.contains('light'),
          id: renderId,
          title: data.title,
          description: data.description,
        });
      };
      const render = async (api) => {
        const stamp = ++sequence,
          data = api.getData(),
          preview = document.getElementById(id);
        if (!preview) return;
        try {
          const html = await renderSource(data, id + '-' + stamp);
          if (!closed && stamp === sequence) preview.innerHTML = html;
        } catch (error) {
          if (!closed && stamp === sequence) preview.textContent = error.message;
        }
      };
      c.dialog(
        c.t('Diagrama', 'Diagram'),
        [
          c.select(
            'engine',
            c.t('Motor', 'Engine'),
            c.diagramPolicy?.plantumlEnabled ? ['mermaid', 'plantuml'] : ['mermaid'],
          ),
          c.select(
            'template',
            c.t('Plantilla', 'Template'),
            Object.keys(templates).filter((name) => name !== 'usecase' || c.diagramPolicy?.plantumlEnabled),
          ),
          c.input('title', c.t('Título', 'Title')),
          c.textarea('description', c.t('Descripción', 'Description')),
          c.textarea('source', c.t('Código Mermaid', 'Mermaid source')),
          {
            type: 'htmlpanel',
            html: '<div id="' + id + '" class="wiki-diagram-preview" role="status"></div>',
          },
        ],
        {
          engine: node?.dataset.diagram || 'mermaid',
          template: 'flowchart',
          title: node?.dataset.title || '',
          description: node?.dataset.description || '',
          source: node?.textContent || templates.flowchart,
        },
        () => false,
        {
          onChange: (api, event) => {
            if (event.name === 'engine')
              api.setData({
                source:
                  api.getData().engine === 'plantuml' ? '@startuml\nA -> B\n@enduml' : templates.flowchart,
                template: 'flowchart',
              });
            if (event.name === 'template')
              api.setData({
                source:
                  api.getData().engine === 'plantuml'
                    ? api.getData().template === 'usecase'
                      ? templates.usecase
                      : '@startuml\nA -> B\n@enduml'
                    : templates[api.getData().template],
              });
            clearTimeout(timer);
            timer = setTimeout(() => render(api), 300);
          },
          onSubmit: async (api) => {
            const data = api.getData();
            if (!data.title.trim() || !data.description.trim()) {
              editor.windowManager.alert(
                c.t('Escribe el título y la descripción.', 'Enter a title and description.'),
              );
              return;
            }
            try {
              await renderSource(data, id + '-validate');
              if (closed || !editor.getBody()?.isConnected) return;
              c.replace(
                node,
                '<pre data-diagram="' +
                  (data.engine === 'plantuml' ? 'plantuml' : 'mermaid') +
                  '" data-title="' +
                  c.esc(data.title.slice(0, 200)) +
                  '" data-description="' +
                  c.esc(data.description.slice(0, 1000)) +
                  '">' +
                  c.esc(data.source) +
                  '</pre>',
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
