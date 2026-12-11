'use strict';

function validEmailAddress(value) {
  if (typeof value !== 'string' || value.length > 254) return false;
  const at = value.indexOf('@');
  if (at < 1 || at !== value.lastIndexOf('@') || at > 64) return false;
  const localParts = value.slice(0, at).split('.');
  const domainLabels = value.slice(at + 1).split('.');
  return localParts.every(part => /^[a-z0-9!#$%&'*+\/=?^_`{|}~-]+$/i.test(part)) &&
    domainLabels.length > 1 &&
    domainLabels.every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
}

function senderEmailAddress(value) {
  const sender = String(value).trim();
  const addressStart = sender.endsWith('>') ? sender.lastIndexOf('<') : -1;
  return addressStart >= 0 ? sender.slice(addressStart + 1, -1).trim() : sender;
}

module.exports = { senderEmailAddress, validEmailAddress };
