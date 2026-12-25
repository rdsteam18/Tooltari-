/* The homepage reads file signatures locally and recommends actual available tools. */
(() => {
  'use strict';

  const picker = document.getElementById('smartFileInput');
  const choose = document.getElementById('smartChoose');
  const clear = document.getElementById('smartClear');
  const drop = document.getElementById('smartDrop');
  const status = document.getElementById('smartStatus');
  const list = document.getElementById('smartFiles');
  const results = document.getElementById('smartActions');
  const directory = document.getElementById('toolDirectory');
  const transfer = window.ToolTariTransfer;
  let selection = null;
  let revision = 0;
  let staging = false;
  let cancelled = false;
  let leaving = false;
  let storedId = null;

  function message(text, error = false) {
    status.textContent = text;
    status.classList.toggle('transfer-error', error);
  }

  function restoreDirectory() {
    selection = null;
    list.replaceChildren();
    results.replaceChildren();
    directory.hidden = false;
    clear.hidden = true;
  }

  function cancel() {
    revision++;
    const wasStaging = staging;
    cancelled = true;
    if (storedId) transfer.discard(storedId).catch(() => {});
    restoreDirectory();
    picker.value = '';
    message(wasStaging ? 'Selection cancelled. Cleaning up the temporary transfer…' :
      'Selection cleared. Choose another file when ready.');
    if (!wasStaging) choose.focus();
  }

  async function chooseFiles(files) {
    if (staging) return;
    const current = ++revision;
    restoreDirectory();
    message('Checking file types on your device…');
    try {
      const info = await transfer.inspect(files);
      if (current !== revision) return;
      selection = info;
      clear.hidden = false;
      directory.hidden = true;
      for (const [index, file] of info.files.entries()) {
        const line = document.createElement('li');
        const name = info.originalNames[index] === file.name ? file.name :
          info.originalNames[index] + ' → ' + file.name + ' (detected format)';
        line.textContent = name + ' · ' + window.ToolTariUI.formatSize(file.size);
        list.appendChild(line);
      }
      const family = { pdf: 'PDF', image: 'image', text: 'text' }[info.family];
      message(`${info.files.length} ${family} file${info.files.length === 1 ? '' : 's'} detected. Choose a compatible tool below.`);
      for (const action of info.actions) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'smart-action';
        const label = document.createElement('strong');
        label.textContent = action.label;
        const hint = document.createElement('span');
        hint.textContent = action.hint;
        button.append(label, hint);
        button.addEventListener('click', () => openTool(action.path));
        results.appendChild(button);
      }
      results.querySelector('button')?.focus({ preventScroll: true });
    } catch (error) {
      if (current !== revision) return;
      message(error.message || 'Could not check the selected files.', true);
      picker.value = '';
    }
  }

  async function openTool(path) {
    if (!selection || staging) return;
    staging = true;
    cancelled = false;
    storedId = null;
    choose.disabled = picker.disabled = true;
    for (const button of results.querySelectorAll('button')) button.disabled = true;
    message('Preparing a one-time local handoff…');
    try {
      const token = await transfer.stage(selection.files, path);
      storedId = token.id;
      if (cancelled) {
        await transfer.discard(storedId);
        message('Selection cleared. No file transfer retained.');
        return;
      }
      leaving = true;
      // The fragment is not included in the HTTP request.
      location.assign(path + '#tt-transfer=' + token.id + '.' + token.secret);
    } catch (error) {
      if (storedId) await transfer.discard(storedId).catch(() => {});
      leaving = false;
      message(cancelled ? 'Selection cleared.' :
        'Could not pass the file to this tool. ' +
        (error.message || 'Temporary storage is unavailable.') + ' You can retry or clear the selection to open a tool directly.', !cancelled);
    } finally {
      if (!leaving) {
        staging = false;
        choose.disabled = picker.disabled = false;
        for (const button of results.querySelectorAll('button')) button.disabled = false;
        if (cancelled) choose.focus();
      }
    }
  }

  choose.addEventListener('click', () => picker.click());
  picker.addEventListener('change', () => {
    if (picker.files.length) chooseFiles(picker.files);
  });
  clear.addEventListener('click', cancel);
  drop.addEventListener('dragover', event => {
    event.preventDefault();
    if (!staging) drop.classList.add('smart-dragover');
  });
  drop.addEventListener('dragleave', () => drop.classList.remove('smart-dragover'));
  drop.addEventListener('drop', event => {
    event.preventDefault();
    drop.classList.remove('smart-dragover');
    if (!staging && event.dataTransfer.files.length) chooseFiles(event.dataTransfer.files);
  });
  window.addEventListener('pagehide', () => {
    if (!leaving) {
      cancelled = true;
      if (storedId) transfer.discard(storedId).catch(() => {});
    }
  });
  // A Back navigation can restore this document from the back-forward cache.
  window.addEventListener('pageshow', event => {
    if (!event.persisted) return;
    leaving = false;
    staging = false;
    storedId = null;
    choose.disabled = picker.disabled = false;
    cancel();
  });
})();
