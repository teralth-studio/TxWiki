'use strict';
module.exports = Object.freeze({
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
    endpoints: {
      pageEmbed: '/api/page-embed/',
      mentions: '/api/admin/editor/mentions',
      linkCheck: '/api/admin/editor/check-links',
      attachmentUpload: '/api/admin/editor/attachments',
    },
});
