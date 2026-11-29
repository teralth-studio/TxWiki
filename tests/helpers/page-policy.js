import pagePolicy from '../../scripts/page-html-policy.js';
import fs from 'node:fs';
import vm from 'node:vm';
import sanitizeHtml from 'sanitize-html';
const source = fs.readFileSync('server.js', 'utf8').replace(/\r\n/g, '\n'), context = {};
context.policy = pagePolicy;
export const sanitizePagePreview = html => require('../../scripts/editor-content').cleanContent(html);
