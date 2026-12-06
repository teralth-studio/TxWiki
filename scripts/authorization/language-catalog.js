'use strict';

function languageMutationPermission(item, languages, priorCatalog) {
  const code = String(item.code).toLowerCase();
  const existing = priorCatalog.find((entry) => entry.code.toLowerCase() === code);
  const previousCode = String(item.previousCode || '').toLowerCase();
  const previous = priorCatalog.find((entry) => entry.code.toLowerCase() === previousCode);
  const migratingFromAnotherCode = previous && previous.code.toLowerCase() !== code;
  const previousCodeRemains =
    migratingFromAnotherCode &&
    languages.some((entry) => entry.code.toLowerCase() === previous.code.toLowerCase());

  if (previousCodeRemains) return 'invalid';

  if (existing) {
    const changed =
      existing.code !== item.code ||
      existing.name !== item.name.trim() ||
      Boolean(existing.enabled) !== item.enabled;
    return changed || migratingFromAnotherCode ? 'edit' : null;
  }

  return migratingFromAnotherCode ? 'edit' : 'create';
}

module.exports = { languageMutationPermission };
