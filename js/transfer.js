/* One-time, browser-local file handoff. No upload, sessionStorage or file history. */
(() => {
  'use strict';

  const DB_NAME = 'tooltari-one-time-transfer';
  const STORE = 'pending';
  const TTL = 120_000;
  const MiB = 1024 * 1024;
  const MAX_FILES = 10;
  const MAX_FILE = 24 * MiB;
  const MAX_TOTAL = 50 * MiB;
  const MAX_TEXT = MiB;
  const TEXT_EXT = /\.(txt|md|markdown|csv|json|html?|css|js|ts|py)$/i;
  const encoder = new TextEncoder();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const actions = [
    { family: 'pdf', path: '/pdf-tools/merge-pdf', label: 'Merge PDF', multiple: true,
      hint: 'Combine PDFs; add another file in the tool if needed.' },
    { family: 'pdf', path: '/pdf-tools/split-pdf', label: 'Split PDF', hint: 'Extract selected pages.' },
    { family: 'pdf', path: '/pdf-tools/compress-pdf', label: 'Compress PDF', hint: 'Try a smaller copy.' },
    { family: 'pdf', path: '/pdf-tools/rotate-pdf', label: 'Rotate PDF', hint: 'Turn pages clockwise.' },
    { family: 'pdf', path: '/pdf-tools/add-page-numbers', label: 'Add Page Numbers', hint: 'Number the pages.' },
    { family: 'pdf', path: '/pdf-tools/delete-pages', label: 'Delete PDF Pages', hint: 'Remove selected pages.' },
    { family: 'pdf', path: '/pdf-tools/protect-pdf', label: 'Protect PDF', hint: 'Create a password-protected copy.' },
    { family: 'image', path: '/image-tools/convert-image', label: 'Convert Image Format', multiple: true,
      hint: 'Save as JPG, PNG or WebP.' },
    { family: 'image', path: '/image-tools/compress-image', label: 'Compress Image', hint: 'Try a smaller image.' },
    { family: 'image', path: '/image-tools/resize-image', label: 'Resize Image', hint: 'Change pixel dimensions.' },
    { family: 'image', path: '/image-tools/rotate-image', label: 'Rotate Image', hint: 'Rotate the image.' },
    { family: 'text', path: '/text-tools/word-counter', label: 'Count Words', hint: 'Count words, lines and characters.' },
    { family: 'text', path: '/text-tools/text-converter', label: 'Convert Text Case', hint: 'Change uppercase and lowercase.' },
    { family: 'text', path: '/developer-tools/base64-converter', label: 'Base64 Text', hint: 'Encode or decode text.' },
    { family: 'text', path: '/developer-tools/code-editor', label: 'Open Code Editor', hint: 'Edit and download plain text.' }
  ];

  const route = location.pathname.replace(/\.html$/, '').replace(/\/$/, '') || '/';
  const hex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  const fromHex = value => Uint8Array.from(value.match(/../g), pair => Number.parseInt(pair, 16));
  const startsWithBytes = (bytes, signature) =>
    signature.every((value, index) => bytes[index] === value);

  // Capture the key into private page memory and remove it from the current URL
  // before any of the destination's optional library scripts load.
  let pending = null;
  if (location.hash.startsWith('#tt-transfer=')) {
    const match = /^#tt-transfer=([a-f0-9]{32})\.([a-f0-9]{64})$/.exec(location.hash);
    pending = match ? { id: match[1], secret: match[2] } : {};
    history.replaceState(history.state, '', location.pathname + location.search);
  }

  async function identify(file) {
    const head = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
    const at = (offset, text) => startsWithBytes(head.subarray(offset), encoder.encode(text));
    let mime;
    let family;
    if (head.some((byte, index) => byte === 37 && index < 1019 && at(index, '%PDF-'))) {
      mime = 'application/pdf';
      family = 'pdf';
    } else if (startsWithBytes(head, [137, 80, 78, 71, 13, 10, 26, 10])) {
      mime = 'image/png';
      family = 'image';
    } else if (startsWithBytes(head, [255, 216, 255])) {
      mime = 'image/jpeg';
      family = 'image';
    } else if (at(0, 'RIFF') && at(8, 'WEBP')) {
      mime = 'image/webp';
      family = 'image';
    } else if (TEXT_EXT.test(file.name)) {
      if (file.size > MAX_TEXT) throw new Error('Text files must be 1 MB or smaller.');
      try {
        const text = decoder.decode(await file.arrayBuffer());
        if (!/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)) {
          mime = 'text/plain';
          family = 'text';
        }
      } catch {
        // Unsupported or invalid UTF-8 is never passed off as text.
      }
    }
    if (!family) {
      throw new Error('Unsupported file. Choose a PDF, JPG, PNG, WebP or UTF-8 text file.');
    }
    // Trust the detected bytes, not a misleading extension.
    const ext = { 'application/pdf': 'pdf', 'image/png': 'png',
      'image/jpeg': 'jpg', 'image/webp': 'webp' }[mime];
    const current = file.name.split('.').pop()?.toLowerCase();
    const matching = current === ext || (ext === 'jpg' && current === 'jpeg');
    const name = ext && !matching ? (file.name.replace(/\.[^.]+$/, '') || 'file') + '.' + ext : file.name;
    return { family, mime, file: new File([file], name, { type: mime, lastModified: file.lastModified }) };
  }

  async function inspect(files) {
    const list = Array.from(files);
    if (!list.length) throw new Error('Choose at least one file.');
    if (list.length > MAX_FILES) throw new Error('Choose at most 10 files.');
    if (list.some(file => !file.size || file.size > MAX_FILE) ||
        list.reduce((sum, file) => sum + file.size, 0) > MAX_TOTAL) {
      throw new Error('Choose non-empty files up to 24 MB each and 50 MB combined.');
    }
    const detected = await Promise.all(list.map(identify));
    const family = detected[0].family;
    if (detected.some(file => file.family !== family)) {
      throw new Error('Select PDFs together, images together, or one text file at a time.');
    }
    if (family === 'text' && detected.length !== 1) {
      throw new Error('Choose one text file (up to 1 MB) at a time.');
    }
    return {
      family,
      originalNames: list.map(file => file.name),
      files: detected.map(item => item.file),
      actions: actions.filter(action => action.family === family && (list.length === 1 || action.multiple))
    };
  }

  function openDatabase() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error('Temporary browser storage is unavailable.'));
        return;
      }
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore(STORE, { keyPath: 'id' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('Temporary browser storage is busy.'));
    });
  }

  async function transact(work) {
    const db = await openDatabase();
    try {
      return await new Promise((resolve, reject) => {
        const transaction = db.transaction(STORE, 'readwrite');
        const store = transaction.objectStore(STORE);
        let result;
        transaction.oncomplete = () => resolve(result);
        transaction.onerror = () => reject(transaction.error || new Error('Temporary storage failed.'));
        transaction.onabort = transaction.onerror;
        work(store, value => { result = value; });
      });
    } finally {
      db.close();
    }
  }

  function expireOld() {
    return transact(store => {
      const cursor = store.openCursor();
      cursor.onsuccess = () => {
        const row = cursor.result;
        if (!row) return;
        if (row.value.expires <= Date.now()) row.delete();
        row.continue();
      };
    });
  }

  function discard(id) {
    return transact(store => { store.delete(id); });
  }

  const boundData = (entry, index) =>
    encoder.encode(JSON.stringify([entry.id, entry.target, entry.expires, index]));

  // Encrypt filenames and file contents before writing. The key is not in IndexedDB.
  async function stage(files, target) {
    const checked = await inspect(files);
    if (!checked.actions.some(action => action.path === target)) {
      throw new Error('That tool cannot accept this selection.');
    }
    if (!window.crypto?.subtle || !window.crypto.getRandomValues) {
      throw new Error('Secure temporary handoff is unavailable in this browser.');
    }
    const id = hex(crypto.getRandomValues(new Uint8Array(16)));
    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 },
      true, ['encrypt', 'decrypt']);
    const secret = hex(new Uint8Array(await crypto.subtle.exportKey('raw', key)));
    const entry = { id, target, expires: Date.now() + TTL, parts: [] };
    for (const [index, file] of checked.files.entries()) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const header = JSON.stringify({ name: file.name, type: file.type, lastModified: file.lastModified });
      const bytes = await new Blob([header + '\n', file]).arrayBuffer();
      const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv,
        additionalData: boundData(entry, index) }, key, bytes);
      entry.parts.push({ iv, cipher });
    }
    await expireOld();
    await transact(store => { store.add(entry); });
    return { id, secret };
  }

  // Read and delete in one transaction. Even two tabs cannot consume the same entry twice.
  async function consume(token) {
    const entry = await transact((store, result) => {
      const request = store.get(token.id);
      request.onsuccess = () => {
        const row = request.result;
        if (row) store.delete(token.id);
        result(row);
      };
    });
    if (!entry || entry.expires <= Date.now()) {
      throw new Error('The temporary selection expired or was already opened.');
    }
    if (entry.target !== route || !actions.some(action => action.path === route)) {
      throw new Error('That temporary selection belongs to a different tool.');
    }
    const key = await crypto.subtle.importKey('raw', fromHex(token.secret), 'AES-GCM', false, ['decrypt']);
    const files = [];
    for (const [index, part] of entry.parts.entries()) {
      const bytes = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: part.iv,
        additionalData: boundData(entry, index) }, key, part.cipher));
      const end = bytes.indexOf(10);
      if (end < 0 || end > 8192) throw new Error('The temporary selection is invalid.');
      const meta = JSON.parse(decoder.decode(bytes.subarray(0, end)));
      files.push(new File([bytes.subarray(end + 1)], meta.name, { type: meta.type,
        lastModified: meta.lastModified }));
    }
    const checked = await inspect(files);
    if (!checked.actions.some(action => action.path === route)) {
      throw new Error('The selected files are not compatible with this tool.');
    }
    return checked.files;
  }

  function notice() {
    const message = document.createElement('p');
    message.className = 'transfer-notice';
    message.id = 'transferNotice';
    message.setAttribute('role', 'status');
    message.tabIndex = -1;
    document.querySelector('main')?.prepend(message);
    return message;
  }

  async function deliver() {
    const token = pending;
    pending = null;
    if (!token) return;
    const message = notice();
    message.textContent = 'Opening your temporary local file selection…';
    try {
      if (!token.id || !token.secret) throw new Error('The temporary selection is invalid.');
      const files = await consume(token);
      const input = document.getElementById('fileInput') || document.getElementById('fileImporter');
      if (input) {
        const detail = { files, tasks: [], handled: false };
        input.dispatchEvent(new CustomEvent('tooltari:files', { detail }));
        if (!detail.handled) throw new Error('The import control was not ready.');
        await Promise.all(detail.tasks);
      } else {
        const text = document.getElementById('rawInputText');
        if (!text || files.length !== 1) throw new Error('This tool cannot open that file.');
        text.value = await files[0].text();
        text.dispatchEvent(new Event('input', { bubbles: true }));
        text.dispatchEvent(new Event('change', { bubbles: true }));
      }
      message.textContent = files.length === 1 ? 'Your selected file is ready. No re-upload needed.' :
        `${files.length} selected files are ready. No re-upload needed.`;
    } catch (error) {
      message.textContent = `Could not open the selection: ${error.message || 'temporary storage is unavailable'}. Pick your file here or retry from Home.`;
      message.classList.add('transfer-error');
    }
    message.focus();
  }

  // The home picker uses these local-only functions. The receiving page has
  // already stripped the key from the URL before its other scripts run.
  window.ToolTariTransfer = Object.freeze({ inspect, stage, discard, expireOld });
  document.addEventListener('DOMContentLoaded', () => {
    // Cleanup is best effort if storage was disabled. A normal tool still works.
    expireOld().catch(() => {});
    if (pending) {
      // DOMContentLoaded listeners on the legacy tool establish their controls first.
      setTimeout(() => deliver(), 0);
    }
  });
})();
