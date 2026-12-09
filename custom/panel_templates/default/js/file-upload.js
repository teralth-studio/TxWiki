(() => {
  const isSpanish = () => document.documentElement.lang?.toLowerCase().startsWith('es');
  const text = (spanish, english) => (isSpanish() ? spanish : english);
  const imageTypes = new Set(['.avif', '.gif', '.jpeg', '.jpg', '.png', '.webp']);
  const setButtonLabel = (button, label) => {
    const icon = button.firstElementChild;
    button.replaceChildren(icon, document.createTextNode(label));
    button.setAttribute('aria-label', label);
  };
  const formatFileSize = bytes => {
    if (bytes < 1024) return `${bytes} B`;
    const units = ['KB', 'MB', 'GB'];
    let value = bytes / 1024, unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
      value /= 1024;
      unit++;
    }
    return `${Number(value.toFixed(value < 10 ? 2 : 0))} ${units[unit]}`;
  };

  const isPhotoInput = input => {
    const accepted = input.accept.split(',').map(value => value.trim().toLowerCase()).filter(Boolean);
    return !input.multiple && accepted.length > 0 && accepted.every(value =>
      value.startsWith('image/') || imageTypes.has(value),
    );
  };

  function makeButton(className, label, iconClass) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.setAttribute('aria-label', label);
    const icon = document.createElement('span');
    icon.className = iconClass;
    icon.setAttribute('aria-hidden', 'true');
    button.append(icon, document.createTextNode(label));
    return button;
  }

  function makeFileCard(file, input, index) {
    const maxSize = Number(input.dataset.maxSize);
    const tooLarge = Number.isSafeInteger(maxSize) && maxSize > 0 && file.size > maxSize;
    const card = document.createElement('div');
    card.className = `tx-file-upload-card${tooLarge ? ' is-invalid' : ''}`;

    const heading = document.createElement('div');
    heading.className = 'tx-file-upload-heading';
    const details = document.createElement('div');
    details.className = 'tx-file-upload-details';
    const iconBox = document.createElement('span');
    iconBox.className = `tx-file-upload-icon-box${tooLarge ? ' is-invalid' : ''}`;
    const icon = document.createElement('span');
    icon.className = 'icon-[tabler--file] size-5 shrink-0';
    icon.setAttribute('aria-hidden', 'true');
    iconBox.append(icon);
    const textGroup = document.createElement('div');
    textGroup.className = 'tx-file-upload-text';
    const filename = document.createElement('p');
    filename.className = 'tx-file-upload-filename';
    filename.textContent = file.name;
    const status = document.createElement('p');
    status.className = `tx-file-upload-status${tooLarge ? ' is-error' : ''}`;
    status.textContent = tooLarge
      ? text('El archivo supera el límite de tamaño.', 'File exceeds size limit.')
      : formatFileSize(file.size);
    if (tooLarge) status.setAttribute('role', 'alert');
    textGroup.append(filename, status);
    details.append(iconBox, textGroup);

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'tx-file-upload-remove';
    remove.setAttribute('aria-label', text(`Quitar ${file.name}`, `Remove ${file.name}`));
    remove.innerHTML = '<span class="icon-[tabler--trash] size-4 shrink-0" aria-hidden="true"></span>';
    remove.addEventListener('click', () => {
      const transfer = new DataTransfer();
      Array.from(input.files || []).forEach((selected, selectedIndex) => {
        if (selectedIndex !== index) transfer.items.add(selected);
      });
      input.files = transfer.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    heading.append(details, remove);

    const progress = document.createElement('div');
    progress.className = 'tx-file-upload-progress';
    progress.setAttribute('role', 'progressbar');
    progress.setAttribute('aria-valuenow', tooLarge ? '0' : '100');
    progress.setAttribute('aria-valuemin', '0');
    progress.setAttribute('aria-valuemax', '100');
    progress.setAttribute('aria-label', tooLarge
      ? text('Archivo supera el límite de tamaño', 'File exceeds size limit')
      : text('Archivo listo para subir', 'File ready to upload'));
    const track = document.createElement('span');
    track.className = 'tx-file-upload-progress-track';
    const progressBar = document.createElement('div');
    progressBar.className = 'tx-file-upload-progress-bar';
    progressBar.style.width = tooLarge ? '0%' : '100%';
    track.append(progressBar);
    const progressValue = document.createElement('span');
    progressValue.className = 'tx-file-upload-progress-value';
    progressValue.textContent = tooLarge ? '0%' : '100%';
    progress.append(track, progressValue);
    card.append(heading, progress);
    return card;
  }

  function enhancePhotoInput(input) {
    const wrapper = document.createElement('div');
    wrapper.className = 'tx-photo-upload flex flex-wrap items-center gap-3 sm:gap-5';
    wrapper.dataset.fileUploadControl = '';

    const previewArea = document.createElement('div');
    previewArea.className = 'group relative flex size-17 shrink-0 items-center justify-center overflow-hidden rounded-box border-2 border-dotted border-base-content/30';
    const placeholder = document.createElement('span');
    placeholder.className = 'icon-[tabler--user-square] size-9 shrink-0 text-base-content/50';
    placeholder.setAttribute('aria-hidden', 'true');
    const image = document.createElement('img');
    image.className = 'absolute inset-0 size-full rounded-box object-contain';
    image.alt = text('Vista previa de la foto', 'Photo preview');
    image.hidden = true;
    previewArea.append(placeholder, image);

    const actions = document.createElement('div');
    actions.className = 'flex grow items-center gap-x-2';
    const upload = makeButton('primary-button button-primary', text('Subir foto', 'Upload photo'), 'icon-[tabler--upload]');
    const clear = document.createElement('button');
    clear.type = 'button';
    clear.className = 'btn btn-soft btn-error';
    clear.textContent = text('Eliminar', 'Delete');
    clear.setAttribute('aria-label', text('Eliminar foto', 'Delete photo'));
    const selectionStatus = document.createElement('span');
    selectionStatus.className = 'sr-only';
    selectionStatus.setAttribute('role', 'status');
    actions.append(upload, clear);
    input.after(wrapper);
    input.classList.add('tx-file-upload-native');
    wrapper.append(previewArea, actions, selectionStatus);

    const sync = () => {
      wrapper.hidden = input.hidden || Boolean(input.closest('[hidden]'));
      upload.disabled = input.matches(':disabled');
      setButtonLabel(upload, text('Subir foto', 'Upload photo'));
      clear.textContent = text('Eliminar', 'Delete');
      clear.hidden = !input.files?.length && !input.dataset.currentSrc;
      clear.disabled = input.matches(':disabled');
      clear.setAttribute('aria-label', text('Eliminar foto', 'Delete photo'));
      image.alt = text('Vista previa de la foto', 'Photo preview');
      const file = input.files?.[0];
      selectionStatus.textContent = file
        ? text(`Archivo seleccionado: ${file.name}`, `File selected: ${file.name}`)
        : '';
      if (file) {
        image.removeAttribute('src');
        image.hidden = true;
        placeholder.hidden = false;
      } else if (input.dataset.currentSrc) {
        image.src = input.dataset.currentSrc;
        image.hidden = false;
        placeholder.hidden = true;
      } else {
        image.removeAttribute('src');
        image.hidden = true;
        placeholder.hidden = false;
      }
    };

    upload.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      if (!input.matches(':disabled')) input.click();
    });
    clear.addEventListener('click', () => {
      input.value = '';
      const clearValue = input.dataset.clearValue || '';
      input.dataset.currentSrc = clearValue;
      const target = document.getElementById(input.dataset.clearTarget);
      if (target) target.value = clearValue;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      input.dispatchEvent(new Event('tx-file-upload-clear', { bubbles: true }));
    });
    input.addEventListener('change', sync);
    sync();
    input._txFileUploadSync = sync;
  }

  function enhanceGeneralInput(input) {
    const wrapper = document.createElement('div');
    wrapper.className = 'tx-file-upload';
    wrapper.dataset.fileUploadControl = '';

    const dropArea = document.createElement('div');
    dropArea.className = 'tx-file-upload-drop';
    const prompt = document.createElement('div');
    prompt.className = 'tx-file-upload-prompt';
    const instruction = document.createElement('p');
    instruction.className = 'tx-file-upload-instruction';
    const upload = makeButton(
      'tx-file-upload-button',
      text('Arrastra y suelta para subir', 'Drag & Drop to Upload'),
      'icon-[tabler--file-upload] size-4 shrink-0',
    );
    const or = document.createElement('p');
    or.className = 'tx-file-upload-or';
    or.textContent = text('o', 'or');
    const browse = document.createElement('button');
    browse.type = 'button';
    browse.className = 'tx-file-upload-browse';
    browse.textContent = text('Examinar', 'Browse');
    prompt.append(instruction, upload, or, browse);

    const previews = document.createElement('div');
    previews.className = 'tx-file-upload-previews';
    dropArea.append(prompt, previews);
    input.after(wrapper);
    input.classList.add('tx-file-upload-native');
    wrapper.append(dropArea);

    const sync = () => {
      wrapper.hidden = input.hidden || Boolean(input.closest('[hidden]'));
      upload.disabled = input.matches(':disabled');
      browse.disabled = input.matches(':disabled');
      const maxSize = Number(input.dataset.maxSize);
      const limit = Number.isSafeInteger(maxSize) && maxSize > 0
        ? text(`de hasta ${formatFileSize(maxSize)}`, `no larger than ${formatFileSize(maxSize)}`)
        : '';
      instruction.textContent = input.multiple
        ? limit
          ? text(`Elige archivos ${limit} cada uno.`, `Choose files ${limit} each.`)
          : text('Elige archivos para subir.', 'Choose files to upload.')
        : limit
          ? text(`Elige un archivo ${limit}.`, `Choose a file ${limit}.`)
          : text('Elige un archivo para subir.', 'Choose a file to upload.');
      setButtonLabel(upload, text('Arrastra y suelta para subir', 'Drag & Drop to Upload'));
      browse.textContent = text('Examinar', 'Browse');
      browse.setAttribute('aria-label', text('Buscar archivos', 'Browse files'));
      const files = Array.from(input.files || []);
      previews.replaceChildren(...files.map((file, index) => makeFileCard(file, input, index)));
    };
    const openPicker = event => {
      event.preventDefault();
      event.stopPropagation();
      if (!input.matches(':disabled')) input.click();
    };
    upload.addEventListener('click', openPicker);
    browse.addEventListener('click', openPicker);
    input.addEventListener('change', sync);
    wrapper.addEventListener('dragover', event => {
      if (input.matches(':disabled')) return;
      event.preventDefault();
      dropArea.classList.add('is-drag-over');
    });
    wrapper.addEventListener('dragleave', event => {
      if (!wrapper.contains(event.relatedTarget)) dropArea.classList.remove('is-drag-over');
    });
    wrapper.addEventListener('drop', event => {
      dropArea.classList.remove('is-drag-over');
      if (input.matches(':disabled') || !event.dataTransfer?.files.length) return;
      event.preventDefault();
      try {
        const transfer = new DataTransfer();
        const files = input.multiple ? [...event.dataTransfer.files] : [event.dataTransfer.files[0]];
        files.forEach(file => transfer.items.add(file));
        input.files = transfer.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      } catch (error) {
        if (!window.TxNotify) throw error;
        window.TxNotify.show(text('No se pudieron añadir los archivos arrastrados. Usa Examinar.', 'Could not add the dropped files. Use Browse.'), 'error');
      }
    });
    sync();
    input._txFileUploadSync = sync;
  }

  function enhance(input) {
    if (input.dataset.fileUploadEnhanced || input.closest('.tox')) return;
    input.dataset.fileUploadEnhanced = 'true';
    if (isPhotoInput(input)) enhancePhotoInput(input);
    else enhanceGeneralInput(input);
  }

  function scan(root = document) {
    if (root instanceof HTMLInputElement && root.type === 'file') enhance(root);
    root.querySelectorAll?.('input[type="file"]').forEach(enhance);
  }

  scan();
  new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'attributes') {
        const inputs = record.target instanceof HTMLInputElement
          ? [record.target]
          : record.target.querySelectorAll?.('input[type="file"]') || [];
        inputs.forEach(input => {
          if (input.type === 'file') {
            enhance(input);
            input._txFileUploadSync?.();
          }
        });
      }
      record.addedNodes.forEach(node => {
        if (node instanceof Element) scan(node);
      });
    }
  }).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['hidden', 'disabled', 'type', 'lang'],
    childList: true,
    subtree: true,
  });
})();
