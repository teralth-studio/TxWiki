(function (root, factory) {
  const config = factory();
  if (typeof module === 'object' && module.exports) module.exports = config;
  else root.TxWikiEditorSettings = config;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';
  return Object.freeze({
    sourceCode: { allowedRoles: ['administrator'] },
    internalNotes: { allowedRoles: ['administrator'] },
    iframe: {
      mode: 'allowlist',
      allowedDomains: [
        'www.youtube-nocookie.com',
        'www.youtube.com',
        'player.vimeo.com',
        'www.google.com',
        'maps.google.com',
        'discord.com',
      ],
      allowedRoles: ['administrator'],
      advancedRoles: ['administrator'],
    },
    diagram: { engine: 'mermaid', plantumlEnabled: false, plantumlServer: null, maxSourceLength: 20000 },
    copyButton: {
      blocks: [
        'spoiler',
        'quote',
        'steps',
        'faq',
        'tabs',
        'columns',
        'changelog',
        'file-tree',
        'api',
        'copyable',
        'cmd',
      ],
    },
    smartTypography: { enabled: true },
    endpoints: {
      pageEmbed: '/api/page-embed/',
      mentions: '/api/admin/editor/mentions',
      linkCheck: '/api/admin/editor/check-links',
      attachmentUpload: '/api/admin/editor/attachments',
    },
  });
});
