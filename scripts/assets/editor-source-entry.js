import { minimalSetup, EditorView } from 'codemirror';
import { EditorState, Compartment } from '@codemirror/state';
import { html } from '@codemirror/lang-html';
import { lineNumbers, highlightWhitespace, keymap } from '@codemirror/view';
import { indentUnit, bracketMatching, foldGutter, foldKeymap, indentOnInput, syntaxHighlighting, defaultHighlightStyle } from '@codemirror/language';
import { closeBrackets, closeBracketsKeymap, autocompletion, completionKeymap } from '@codemirror/autocomplete';
import { searchKeymap, highlightSelectionMatches } from '@codemirror/search';
import { indentWithTab } from '@codemirror/commands';

export function create({ parent, text, onChange = () => {}, settings = {} }) {
  const options = new Compartment(), appearance = new Compartment();
  const extensions = value => [
    ...(value.wrap ? [EditorView.lineWrapping] : []),
    ...(value.lineNumbers !== false ? [lineNumbers()] : []),
    ...(value.whitespace ? [highlightWhitespace()] : []),
    EditorState.tabSize.of([2, 4, 8].includes(value.tabSize) ? value.tabSize : 2),
    indentUnit.of(' '.repeat([2, 4, 8].includes(value.tabSize) ? value.tabSize : 2)),
  ];
  const theme = value => EditorView.theme({
    '&': { height: '100%', backgroundColor: value.dark ? '#111113' : '#ffffff', color: value.dark ? '#fafafa' : '#18181b', fontSize: Math.max(12, Math.min(24, value.fontSize || 14)) + 'px' },
    '.cm-content': { fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace', caretColor: value.dark ? '#fafafa' : '#18181b' },
    '.cm-gutters': { backgroundColor: value.dark ? '#18181b' : '#fafafa', color: value.dark ? '#a1a1aa' : '#52525b', borderRight: '1px solid ' + (value.dark ? '#3f3f46' : '#e4e4e7') },
    '.cm-scroller': { overflow: 'auto' },
    '&.cm-focused': { outline: '2px solid ' + (value.dark ? '#a1a1aa' : '#71717a'), outlineOffset: '-2px' },
  }, { dark: Boolean(value.dark) });
  const view = new EditorView({ parent, state: EditorState.create({ doc: text, extensions: [
    minimalSetup, html({ autoCloseTags: true }), bracketMatching(), foldGutter(), indentOnInput(), closeBrackets(), autocompletion(), highlightSelectionMatches(), syntaxHighlighting(defaultHighlightStyle), keymap.of([...closeBracketsKeymap,...completionKeymap,...searchKeymap,...foldKeymap,indentWithTab]), options.of(extensions(settings)), appearance.of(theme(settings)),
    EditorView.contentAttributes.of({ 'aria-label': 'HTML source code editor', spellcheck: 'false' }),
    EditorView.updateListener.of(update => { if (update.docChanged) onChange(update.state.doc.toString()); }),
  ] }) });
  return {
    view, getValue: () => view.state.doc.toString(),
    setValue: value => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: value } }),
    configure: value => { settings = { ...settings, ...value }; view.dispatch({ effects: [options.reconfigure(extensions(settings)), appearance.reconfigure(theme(settings))] }); },
    focus: () => view.focus(), destroy: () => view.destroy(),
  };
}
