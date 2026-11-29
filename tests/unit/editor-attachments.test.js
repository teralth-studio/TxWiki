const test = require('node:test'),
  assert = require('node:assert/strict');
const { validAttachment, referencesAttachment } = require('../../scripts/editor-attachments');
test('attachments validate bytes and are never published through internal notes or drafts', () => {
  assert.equal(validAttachment({ originalname: 'document.pdf', buffer: Buffer.from('not a PDF') }), false);
  assert.equal(validAttachment({ originalname: 'document.pdf', buffer: Buffer.from('%PDF-1.7') }), true);
  assert.equal(
    validAttachment({ originalname: 'image.svg', buffer: Buffer.from('<svg onload="x"/>') }),
    false,
  );
  assert.equal(validAttachment({ originalname: 'data.txt', buffer: Buffer.from([0xff, 0xfe]) }), false);
  const id = 'a'.repeat(32);
  assert.equal(
    referencesAttachment(
      { en: '<aside data-internal="true"><a href="/attachments/' + id + '">Private</a></aside>' },
      id,
    ),
    false,
  );
  assert.equal(referencesAttachment({ en: '<a href="/attachments/' + id + '">Public</a>' }, id), true);
});
