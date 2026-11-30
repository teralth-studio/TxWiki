(() => {
  const escapeHtml = value =>
    String(value).replace(/[&<>"']/g, character =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character],
    );

  function pageRange(current, total) {
    if (total <= 7) return Array.from({ length: total }, (_, index) => index + 1);
    if (current <= 3) return [1, 2, 3, '…', total - 2, total - 1, total];
    if (current === 4) return [1, 2, 3, 4, '…', total - 2, total - 1, total];
    if (current >= total - 3) return [1, 2, 3, '…', total - 3, total - 2, total - 1, total];
    return [1, '…', current - 1, current, current + 1, '…', total - 2, total - 1, total];
  }

  function render(container, currentPage, totalPages, dataAttribute, labels) {
    if (!(container instanceof HTMLElement)) throw new TypeError('Pagination requires a container element.');
    if (!Number.isSafeInteger(currentPage) || !Number.isSafeInteger(totalPages) || totalPages < 1)
      throw new TypeError('Pagination page values must be positive integers.');
    if (!/^data-[a-z]+-page$/.test(dataAttribute)) throw new TypeError('Invalid pagination data attribute.');

    const current = Math.min(Math.max(1, currentPage), totalPages);
    const previous = escapeHtml(labels.previous);
    const next = escapeHtml(labels.next);
    const control = (page, label, iconClass, disabled) =>
      `<button type="button" class="btn btn-primary max-sm:btn-square" ${dataAttribute}="${page}" aria-label="${label}" ${disabled ? 'disabled' : ''}><span class="${iconClass} size-5 shrink-0" aria-hidden="true"></span><span class="hidden sm:inline">${label}</span></button>`;
    const numbers = pageRange(current, totalPages).map(page => {
      if (page === '…') return '<span class="px-1 text-base-content/60" aria-hidden="true">…</span>';
      const active = page === current;
      return `<button type="button" class="btn btn-outline btn-primary btn-square" ${dataAttribute}="${page}"${active ? ' aria-current="page"' : ''} aria-label="${escapeHtml(labels.page)} ${page}">${page}</button>`;
    }).join('');

    container.classList.add('tx-pagination');
    container.innerHTML =
      control(current - 1, previous, 'icon-[tabler--chevron-left]', current === 1) +
      numbers +
      control(current + 1, next, 'icon-[tabler--chevron-right]', current === totalPages);
  }

  window.TxPagination = Object.freeze({ render });
})();
