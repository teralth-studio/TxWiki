(() => {
  const runtime = window.TxReactToastify;
  if (!runtime) throw new Error('The notification library could not load.');

  const { React, createRoot, Slide, ToastContainer, toast } = runtime;
  const rootElement = document.createElement('div');
  rootElement.id = 'tx-react-toastify-root';
  document.body.append(rootElement);
  const root = createRoot(rootElement);
  const isSpanish = () => document.documentElement.lang?.toLowerCase().startsWith('es');
  const text = (spanish, english) => (isSpanish() ? spanish : english);
  const renderContainer = () => root.render(React.createElement(ToastContainer, {
    position: 'bottom-right',
    autoClose: 3500,
    pauseOnHover: false,
    theme: 'colored',
    transition: Slide,
  }));
  const labelCloseButtons = () => {
    rootElement.querySelectorAll('.Toastify__close-button').forEach(button => {
      button.setAttribute('aria-label', text('Cerrar notificación', 'Dismiss notification'));
    });
  };

  renderContainer();
  const toastObserver = new MutationObserver(labelCloseButtons);
  toastObserver.observe(rootElement, { childList: true, subtree: true });
  const settingsObserver = new MutationObserver(labelCloseButtons);
  settingsObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['lang'],
  });

  window.TxNotify = Object.freeze({
    show(message, type = 'info') {
      if (!['success', 'error', 'info', 'warning'].includes(type))
        throw new TypeError(`Unsupported notification type: ${type}`);
      const value = String(message ?? '').trim();
      if (!value) throw new TypeError('Notification message cannot be empty.');
      return toast[type](value, { autoClose: 3500 });
    },
  });
})();
