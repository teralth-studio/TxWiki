/* Bootstrap Dialog integration. Content HTML is supplied by trusted application templates. */
(() => {
  let active = null, sequence = 0, requestSequence = 0;
  const dismissed = reason => ({ isConfirmed: false, isDenied: false, isDismissed: true, dismiss: reason });
  const api = {
    getPopup: () => active?.element || null,
    getHtmlContainer: () => active?.body || null,
    getInput: () => active?.input || null,
    getConfirmButton: () => active?.confirm || null,
    getCancelButton: () => active?.cancel || null,
    isLoading: () => Boolean(active?.pending),
    clickConfirm: () => active?.confirm.click(),
    showValidationMessage(message) {
      if (!active) return;
      active.validation.textContent = String(message || '').replace(/<[^>]*>/g, '');
      active.validation.hidden = false;
      active.input?.setAttribute('aria-invalid', 'true');
    },
    resetValidationMessage() {
      if (!active) return;
      active.validation.hidden = true;
      active.validation.textContent = '';
      active.input?.removeAttribute('aria-invalid');
    },
    close: result => active?.finish(result || dismissed('close')),
    async fire(options = {}) {
      if (typeof window.TxBootstrap?.default !== 'function') throw new Error('The dialog component could not load. Reload the page and try again.');
      const request = ++requestSequence;
      if (active) await active.finish(dismissed('replaced'));
      if (request !== requestSequence) return dismissed('replaced');
      const trigger = document.activeElement;
      const element = document.createElement('dialog');
      const id = 'tx-dialog-' + ++sequence;
      element.className = 'dialog dialog-scrollable tx-dialog ' + (options.customClass?.popup || '');
      element.dataset.bsTheme = document.body.classList.contains('light') ? 'light' : 'dark';
      if (options.width) element.style.setProperty('--bs-dialog-width', typeof options.width === 'number' ? options.width + 'px' : options.width);
      const header = document.createElement('div'); header.className = 'dialog-header';
      const title = document.createElement('h2'); title.className = 'dialog-title ' + (options.customClass?.title || '');
      title.id = id + '-title'; title.textContent = options.titleText || options.title || '';
      element.setAttribute('aria-labelledby', title.id);
      const close = document.createElement('button'); close.type = 'button'; close.className = 'dialog-close icon-button';
      close.setAttribute('aria-label', document.documentElement.lang?.startsWith('es') ? 'Cerrar' : 'Close'); close.textContent = '×';
      header.append(title, close);
      const body = document.createElement('div'); body.className = 'dialog-body';
      const content = document.createElement('div'); content.className = 'dialog-content ' + (options.customClass?.htmlContainer || ''); body.append(content);
      if (options.text) { const text = document.createElement('p'); text.textContent = options.text; content.append(text); }
      if (options.html instanceof Node) content.append(options.html);
      else if (typeof options.html === 'string') { const template = document.createElement('template'); template.innerHTML = options.html; content.append(template.content); }
      let input;
      if (options.input) {
        const label = document.createElement('label'); label.className = 'dialog-input-label ' + (options.customClass?.inputLabel || '');
        label.htmlFor = id + '-input'; label.textContent = options.inputLabel || '';
        input = document.createElement(options.input === 'select' ? 'select' : options.input === 'textarea' ? 'textarea' : 'input');
        input.id = label.htmlFor; input.className = 'dialog-input settings-input ' + (options.customClass?.input || '');
        if (input.tagName === 'INPUT') input.type = ['password', 'email', 'text', 'color', 'number', 'file', 'url'].includes(options.input) ? options.input : 'text';
        for (const [name, value] of Object.entries(options.inputAttributes || {})) {
          if (['autocomplete', 'autocapitalize', 'maxlength', 'minlength', 'min', 'max', 'step', 'accept', 'placeholder', 'spellcheck', 'inputmode'].includes(name)) input.setAttribute(name, value);
        }
        if (options.inputPlaceholder) input.setAttribute('placeholder', options.inputPlaceholder);
        if (options.input === 'select') {
          if (options.inputPlaceholder) input.add(new Option(options.inputPlaceholder, ''));
          for (const [value, text] of Object.entries(options.inputOptions || {})) input.add(new Option(String(text), value));
        }
        if (options.inputValue !== undefined) input.value = String(options.inputValue);
        body.append(label, input);
      }
      const validation = document.createElement('div'); validation.className = 'dialog-validation'; validation.id = id + '-validation';
      validation.setAttribute('role', 'alert'); validation.hidden = true; body.append(validation);
      if (input) { input.setAttribute('aria-describedby', validation.id); input.addEventListener('input', () => api.resetValidationMessage()); }
      const footer = document.createElement('div'); footer.className = 'dialog-footer';
      const button = (name, text, classes) => {
        const node = document.createElement('button'); node.type = 'button'; node.className = 'dialog-' + name + ' ' + classes;
        node.textContent = text; return node;
      };
      const confirm = button('confirm', options.confirmButtonText || 'OK', options.customClass?.confirmButton || 'primary-button');
      const cancel = button('cancel', options.cancelButtonText || 'Cancel', options.customClass?.cancelButton || 'secondary-button');
      const deny = button('deny', options.denyButtonText || 'No', options.customClass?.denyButton || 'secondary-button');
      confirm.hidden = options.showConfirmButton === false; cancel.hidden = !options.showCancelButton; deny.hidden = !options.showDenyButton;
      footer.append(cancel, deny, confirm); element.append(header, body, footer); document.body.append(element);
      const instance = new window.TxBootstrap.default(element, { backdrop: 'static', keyboard: true });
      let resolve, shown, dismissalCheck=null, finished = false, result = dismissed('close');
      const promise = new Promise(yes => { resolve = yes; });
      const context = { element, body: content, input, confirm, cancel, validation, pending: false, finish: null };
      const finish = async value => {
        if (finished) return promise;
        if (value?.isDismissed && value.dismiss !== 'replaced' && options.beforeDismiss){
          if(!dismissalCheck)dismissalCheck=Promise.resolve(options.beforeDismiss(value.dismiss)).finally(()=>{dismissalCheck=null;});
          if(await dismissalCheck===false)return false;
        }
        if (finished) return promise;
        finished = true; result = value;
        try { await shown; await instance.hide(); }
        finally {
          instance.dispose(); element.remove();
          if (active === context) active = null;
          try { options.didClose?.(); options.didDestroy?.(); }
          finally { if (options.returnFocus !== false && trigger?.isConnected) trigger.focus({ preventScroll: true }); resolve(result); }
        }
        return result;
      };
      context.finish = finish; active = context;
      element.addEventListener('hidden.bs.dialog', () => { if (!finished) finish(dismissed('close')); });
      const allowed = value => typeof value === 'function' ? value() : value !== false;
      element.addEventListener('hide.bs.dialog', event => { if (!finished) event.preventDefault(); });
      element.addEventListener('cancel', event => { event.preventDefault(); if (!context.pending && allowed(options.allowEscapeKey)) finish(dismissed('esc')); });
      element.addEventListener('cancel.bs.dialog', () => { if (!context.pending && allowed(options.allowEscapeKey)) finish(dismissed('esc')); });
      element.addEventListener('click', event => {
        if (event.target !== element || context.pending || !allowed(options.allowOutsideClick)) return;
        const rect = element.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) finish(dismissed('backdrop'));
      });
      close.onclick = cancel.onclick = () => { if (!context.pending) finish(dismissed('cancel')); };
      const submit = async denied => {
        if (context.pending || finished || (!denied && confirm.disabled)) return;
        api.resetValidationMessage(); context.pending = true;
        const disabled = [...element.querySelectorAll('button')].map(button => [button, button.disabled]);
        disabled.forEach(([button]) => { button.disabled = true; }); element.setAttribute('aria-busy', 'true');
        try {
          const value = input?.value ?? true;
          const error = !denied && options.inputValidator ? await options.inputValidator(value) : null;
          if (finished || active !== context) return;
          if (error) { api.showValidationMessage(error); return; }
          const callback = denied ? options.preDeny : options.preConfirm;
          const response = callback ? await callback(value) : value;
          if (response === false || !validation.hidden || finished) return;
          await finish({ isConfirmed: !denied, isDenied: denied, isDismissed: false, value: response });
        } catch (error) { if (!finished && active === context) api.showValidationMessage(error?.message || 'Could not complete this action.'); }
        finally {
          context.pending = false; element.removeAttribute('aria-busy');
          disabled.forEach(([button, value]) => { button.disabled = value; });
        }
      };
      confirm.onclick = () => submit(false); deny.onclick = () => submit(true);
      element.addEventListener('submit', event => { if (event.defaultPrevented) return; event.preventDefault(); submit(false); });
      element.addEventListener('keydown', event => {
        if (event.key === 'Enter' && event.target === input && input?.tagName !== 'TEXTAREA') { event.preventDefault(); submit(false); }
      });
      try {
        options.willOpen?.(element);
        if (!finished) {
          shown = instance.show(trigger);
          await shown;
          if (!finished) {
            const focus = input || (options.focusConfirm === false ? cancel.hidden ? title : cancel : confirm.hidden ? close : confirm);
            if (input || !element.contains(document.activeElement)) { if (focus === title) title.tabIndex = -1; focus.focus(); }
            options.didOpen?.(element);
          }
        }
      } catch (error) { await finish(dismissed('error')); throw error; }
      return promise;
    },
  };
  window.TxDialog = api;
})();
