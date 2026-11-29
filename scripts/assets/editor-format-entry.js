import * as prettier from 'prettier/standalone';
import * as html from 'prettier/plugins/html';
export const format = text => prettier.format(text, { parser: 'html', plugins: [html], printWidth: 100 });
