const { wikiDocument } = require('./public-frontend');
function sendErrorPage(res, status) {
  const code = Number.isInteger(status) && status >= 400 && status <= 599 ? status : 500;
  res.status(code).set('Cache-Control', 'no-store').type('html').send(wikiDocument(code));
}
module.exports = { sendErrorPage };
