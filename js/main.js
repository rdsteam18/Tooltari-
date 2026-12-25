// ==========================================================================
// ToolTari Main.js - Core UI Orchestration & Controller
// Handles bindings, event configurations, layouts, and DOM states
// ==========================================================================

(function() {
  'use strict';

  let activeDownloadUrl;

  // Global UI Variables
  const UI = {
    selectedFiles: [],

    // Core Elements
    hamburger: document.getElementById('hamburgerBtn'),
    mainNav: document.getElementById('mainNav'),
    dropzone: document.getElementById('dropzone') || document.querySelector('.dropzone'),
    fileInput: document.getElementById('fileInput'),

    // Panels
    uploadPanel: document.getElementById('uploadPanel'),
    dashboardPanel: document.getElementById('dashboardPanel'),
    progressPanel: document.getElementById('progressPanel'),
    successPanel: document.getElementById('successPanel'),

    // Bindings
    fileList: document.getElementById('fileList'),
    progressBarFill: document.getElementById('progressBarFill'),
    progressMessage: document.getElementById('progressMessage'),
    btnAction: document.getElementById('btnActionTrigger'),
    btnReset: document.getElementById('btnReset'),
    downloadAnchor: document.getElementById('downloadAnchor'),
    errorAlert: document.getElementById('errorAlert'),
    errorMessage: document.getElementById('errorMessage'),

    // Clipboard elements
    btnCopy: document.getElementById('btnCopy'),
    copySuccessTip: document.getElementById('copySuccessTip'),
    resultTextarea: document.getElementById('resultTextarea')
  };

  // Helper: Format file size
  function formatSize(bytes) {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  }

  // Build output filenames from a local basename and the actual output extension.
  function makeDownloadName(originalName, outputName, qualifier = '') {
    const basename = String(originalName || outputName || 'download').split(/[\\/]/).pop();
    const extension = /\.([a-z0-9]{1,10})$/i.exec(String(outputName || originalName || ''));
    const stem = basename.replace(/\.[^.]+$/, '')
      .normalize('NFC')
      .replace(/[<>:"|?*\u0000-\u001f\u007f]/g, '_')
      .replace(/[. ]+$/g, '').trim()
      .replace(/_ToolTari$/i, '');
    const safeStem = Array.from(stem || 'download').slice(0, 160).join('');
    const suffix = /^[a-z0-9_-]{1,40}$/i.test(qualifier) ? '_' + qualifier : '';
    return safeStem + suffix + '_ToolTari' + (extension ? '.' + extension[1].toLowerCase() : '');
  }

  // Keep the touch menu, keyboard navigation and assistive technology in sync.
  if (UI.hamburger && UI.mainNav) {
    UI.hamburger.setAttribute('aria-controls', UI.mainNav.id);
    const setMenuOpen = (open) => {
      UI.mainNav.classList.toggle('open', open);
      UI.hamburger.setAttribute('aria-expanded', String(open));

    };
    setMenuOpen(false);
    UI.hamburger.addEventListener('click', () => {
      setMenuOpen(!UI.mainNav.classList.contains('open'));
    });
    UI.mainNav.addEventListener('click', (event) => {
      if (event.target.closest('a')) setMenuOpen(false);
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && UI.mainNav.classList.contains('open')) {
        setMenuOpen(false);
        UI.hamburger.focus();
      }
    });
  }

  // Let browsers without clipboard access fall back to manual copying.
  if (UI.btnCopy && UI.resultTextarea) {
    UI.btnCopy.addEventListener('click', async () => {
      UI.resultTextarea.select();
      UI.resultTextarea.setSelectionRange(0, UI.resultTextarea.value.length);
      try {
        if (!navigator.clipboard) throw new Error('Clipboard unavailable');
        await navigator.clipboard.writeText(UI.resultTextarea.value);
        if (UI.copySuccessTip) {
          UI.copySuccessTip.classList.add('show');
          setTimeout(() => UI.copySuccessTip.classList.remove('show'), 2000);
        }
      } catch {
        showError('Automatic copy is unavailable. Copy the selected text manually.');
      }
    });
  }

  // 3. FILE DROPZONE LISTENERS
  if (UI.dropzone && UI.fileInput) {
    // Open selector on click
    UI.dropzone.addEventListener('click', (event) => {
      if (event.target !== UI.fileInput) UI.fileInput.click();
    });

    // Drag-over styling
    UI.dropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      UI.dropzone.classList.add('dragover');
    });

    UI.dropzone.addEventListener('dragleave', () => {
      UI.dropzone.classList.remove('dragover');
    });

    UI.dropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      UI.dropzone.classList.remove('dragover');

      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        handleFileSelection(e.dataTransfer.files);
      }
    });

    UI.fileInput.addEventListener('change', () => {
      if (UI.fileInput.files && UI.fileInput.files.length > 0) {
        handleFileSelection(UI.fileInput.files);
      }
    });
    UI.fileInput.addEventListener('tooltari:files', event => {
      const detail = event.detail;
      detail.handled = true;
      if (UI.selectedFiles.length) {
        detail.tasks.push(Promise.reject(new Error('A newer file selection is already open.')));
        return;
      }
      handleFileSelection(detail.files);
    });
  }

  const addPdfButton = document.getElementById('btnAddPdfFiles');
  if (addPdfButton && UI.fileInput) {
    addPdfButton.addEventListener('click', () => UI.fileInput.click());
  }

  // Handle File imports
  function handleFileSelection(filesList) {
    const isMultiAllowed = UI.fileInput.hasAttribute('multiple');

    const nextSelection = isMultiAllowed ? [...UI.selectedFiles, ...filesList] : [filesList[0]];
    const maxFiles = Number(UI.fileInput.dataset.maxFiles) || null;
    const maxBytes = Number(UI.fileInput.dataset.maxBytes) || null;
    const selectionNotice = document.getElementById('fileSelectionNotice');
    if ((maxFiles && nextSelection.length > maxFiles) ||
        (maxBytes && nextSelection.reduce((total, file) => total + file.size, 0) > maxBytes)) {
      if (selectionNotice) selectionNotice.textContent = 'Choose up to 10 images, with a total size of at most 50 MB.';
      UI.fileInput.value = '';
      return;
    }
    if (selectionNotice) selectionNotice.textContent = '';
    UI.selectedFiles = nextSelection;

    renderFilesList();
    hideError();

    // Switch UI panels
    if (UI.uploadPanel) UI.uploadPanel.style.display = 'none';
    if (UI.dashboardPanel) {
      UI.dashboardPanel.style.display = 'block';
      UI.dashboardPanel.classList.add('animate-slide-up');
    }
  }

  // File names come from the device. Render them as text, not HTML.
  function renderFilesList() {
    if (!UI.fileList) return;
    const canReorder = UI.fileInput?.hasAttribute('multiple') &&
      window.location.pathname.startsWith('/pdf-tools/merge-pdf');
    const makeButton = (className, label, faIcon, action) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = className;
      button.setAttribute('aria-label', label);
      button.title = label;
      const icon = document.createElement('i');
      icon.className = `fa-solid ${faIcon}`;
      icon.setAttribute('aria-hidden', 'true');
      button.appendChild(icon);
      button.addEventListener('click', action);
      return button;
    };
    UI.fileList.replaceChildren();
    UI.selectedFiles.forEach((file, index) => {
      const item = document.createElement('div');
      item.className = 'file-item';
      item.dataset.index = String(index);
      const details = document.createElement('div');
      details.className = 'file-details';
      const icon = document.createElement('i');
      icon.className = `fa-solid ${getFileIcon(file.name)}`;
      icon.setAttribute('aria-hidden', 'true');
      const name = document.createElement('span');
      name.className = 'file-name';
      name.title = name.textContent = file.name;
      const size = document.createElement('span');
      size.className = 'file-size';
      size.textContent = `(${formatSize(file.size)})`;
      details.append(icon, name, size);
      const controls = document.createElement('div');
      controls.className = 'file-controls';
      const shift = (direction, className) => {
        const next = index + direction;
        if (!UI.selectedFiles[next]) return;
        [UI.selectedFiles[index], UI.selectedFiles[next]] =
          [UI.selectedFiles[next], UI.selectedFiles[index]];
        renderFilesList();
        const movedItem = UI.fileList.children[next];
        const nextControl = movedItem.querySelector('.' + className);
        (nextControl.disabled ? movedItem.querySelector('.btn-remove-file') : nextControl).focus();
      };
      if (canReorder) {
        const up = makeButton('btn-move-up', `Move ${file.name} up`, 'fa-arrow-up',
          () => shift(-1, 'btn-move-up'));
        const down = makeButton('btn-move-down', `Move ${file.name} down`, 'fa-arrow-down',
          () => shift(1, 'btn-move-down'));
        up.disabled = index === 0;
        down.disabled = index === UI.selectedFiles.length - 1;
        controls.append(up, down);
      }
      const remove = makeButton('btn-remove-file', `Remove ${file.name}`, 'fa-trash-can', () => {
        UI.selectedFiles.splice(index, 1);
        if (!UI.selectedFiles.length) {
          resetWorkspace();
          UI.dropzone?.querySelector('button')?.focus();
        } else {
          renderFilesList();
          const next = UI.fileList.children[Math.min(index, UI.fileList.children.length - 1)];
          next.querySelector('.btn-remove-file').focus();
        }
      });
      controls.appendChild(remove);
      item.append(details, controls);
      UI.fileList.appendChild(item);
    });
  }

  // Resolve FA icon class by extension
  function getFileIcon(filename) {
    const ext = filename.split('.').pop().toLowerCase();
    if (ext === 'pdf') return 'fa-file-pdf';
    if (['jpg', 'jpeg', 'png', 'webp', 'svg', 'gif'].includes(ext)) return 'fa-file-image';
    if (['zip', 'rar', 'tar', 'gz'].includes(ext)) return 'fa-file-zipper';
    return 'fa-file-code';
  }

  // Error messaging helpers
  function showError(msg) {
    if (UI.errorAlert && UI.errorMessage) {
      UI.errorMessage.textContent = msg;
      UI.errorAlert.style.display = 'flex';
      UI.errorAlert.classList.add('animate-fade-in');

      // Auto scroll to error
      UI.errorAlert.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } else {
      alert(msg);
    }
  }

  function hideError() {
    if (UI.errorAlert) {
      UI.errorAlert.style.display = 'none';
    }
  }

  // Reset workspace layout back to dropzone
  function resetWorkspace() {
    if (activeDownloadUrl) URL.revokeObjectURL(activeDownloadUrl);
    activeDownloadUrl = null;
    UI.downloadAnchor?.removeAttribute('href');
    UI.selectedFiles = [];
    if (UI.fileInput) UI.fileInput.value = '';

    if (UI.uploadPanel) {
      UI.uploadPanel.style.display = 'block';
      UI.uploadPanel.classList.add('animate-fade-in');
    }
    if (UI.dashboardPanel) UI.dashboardPanel.style.display = 'none';
    if (UI.progressPanel) UI.progressPanel.style.display = 'none';
    if (UI.successPanel) UI.successPanel.style.display = 'none';

    hideError();
  }

  if (UI.btnReset) {
    UI.btnReset.addEventListener('click', resetWorkspace);
  }

  // Preserve a useful local log without retaining inputs, generated secrets or filenames.
  function addHistoryEntry(toolName, _inputSummary, _resultSummary, status = 'Success') {
    try {
      const stored = JSON.parse(localStorage.getItem('tooltari_history') || '[]');
      const history = Array.isArray(stored) ? stored : [];
      history.unshift({
        id: 'hist_' + Date.now() + '_' + Math.random().toString(36).slice(2, 11),
        toolName,
        timestamp: new Date().toISOString(),
        status
      });
      localStorage.setItem('tooltari_history', JSON.stringify(history.slice(0, 100)));
    } catch {
      // Storage can be blocked; the tool result is still usable.
    }
  }

  // Dynamic navigation links injection for History, Code Editor, Compiler
  document.addEventListener('DOMContentLoaded', () => {
    const mainNav = document.getElementById('mainNav');
    if (mainNav) {
      const ul = mainNav.querySelector('ul');
      if (ul) {
        // Clear active classes if we are on a custom page
        const path = window.location.pathname;

        // Add Compiler link
        if (!ul.querySelector('a[href*="compiler"]')) {
          const li = document.createElement('li');
          const isCompActive = path.includes('compiler');
          li.innerHTML = `<a href="/developer-tools/compiler" class="${isCompActive ? 'active' : ''}">Compiler</a>`;
          ul.appendChild(li);
        }
        // Add Code Editor link
        if (!ul.querySelector('a[href*="code-editor"]')) {
          const li = document.createElement('li');
          const isEdActive = path.includes('code-editor');
          li.innerHTML = `<a href="/developer-tools/code-editor" class="${isEdActive ? 'active' : ''}">Code Editor</a>`;
          ul.appendChild(li);
        }
        // Add History link
        if (!ul.querySelector('a[href*="history"]')) {
          const li = document.createElement('li');
          const isHistActive = path.includes('history');
          li.innerHTML = `<a href="/history" class="${isHistActive ? 'active' : ''}">History</a>`;
          ul.appendChild(li);
        }
      }
    }
  });

  // Export helper globally
  window.ToolTariUI = {
    UI,
    showError,
    hideError,
    resetWorkspace,
    renderFilesList,
    formatSize,
    makeDownloadName,
    addHistoryEntry,

    // Switch visual panels helper
    showProgress(percent, msg) {
      if (UI.dashboardPanel) UI.dashboardPanel.style.display = 'none';
      if (UI.progressPanel) {
        UI.progressPanel.style.display = 'block';
        UI.progressPanel.classList.add('animate-fade-in');
      }
      if (UI.progressMessage) UI.progressMessage.textContent = msg;
      if (UI.progressBarFill) UI.progressBarFill.style.width = percent + '%';
    },

    showSuccess(downloadUrl, filename, toolName = 'Unknown Tool') {
      if (UI.progressPanel) UI.progressPanel.style.display = 'none';
      if (UI.successPanel) {
        UI.successPanel.style.display = 'block';
        UI.successPanel.classList.add('animate-slide-up');
      }
      if (activeDownloadUrl && activeDownloadUrl !== downloadUrl) URL.revokeObjectURL(activeDownloadUrl);
      activeDownloadUrl = downloadUrl.startsWith('blob:') ? downloadUrl : null;
      if (UI.downloadAnchor) {
        UI.downloadAnchor.href = downloadUrl;
        const original = UI.selectedFiles.length === 1 ? UI.selectedFiles[0].name : undefined;
        UI.downloadAnchor.download = makeDownloadName(original, filename);
      }

      // Auto-detect toolName from page header if not passed
      if (toolName === 'Unknown Tool') {
        const h1 = document.querySelector('h1');
        if (h1) {
          toolName = h1.textContent.trim();
        }
      }

      const ext = filename ? filename.split('.').pop().toLowerCase() : '';
      addHistoryEntry(toolName);

      // Check if it's an image and show preview
      if (UI.successPanel && filename) {
        // Remove existing success preview if any
        const existingPreview = UI.successPanel.querySelector('.success-preview-container');
        if (existingPreview) existingPreview.remove();

        if (['jpg', 'jpeg', 'png', 'webp', 'svg', 'gif'].includes(ext)) {
          const previewDiv = document.createElement('div');
          previewDiv.className = 'success-preview-container';
          previewDiv.style.margin = '1.5rem auto';
          previewDiv.style.maxWidth = '300px';
          previewDiv.style.maxHeight = '200px';
          previewDiv.style.overflow = 'hidden';
          previewDiv.style.borderRadius = 'var(--radius-md)';
          previewDiv.style.border = '1px solid var(--border-color)';
          previewDiv.style.display = 'flex';
          previewDiv.style.justifyContent = 'center';
          previewDiv.style.alignItems = 'center';
          previewDiv.style.background = '#f1f5f9';
          previewDiv.style.boxShadow = 'var(--shadow-sm)';

          const img = document.createElement('img');
          img.src = downloadUrl;
          img.style.maxWidth = '100%';
          img.style.maxHeight = '100%';
          img.style.objectFit = 'contain';
          img.alt = 'Output Preview';

          previewDiv.appendChild(img);

          const screen = UI.successPanel.querySelector('.success-screen');
          if (screen) {
            const downloadBtn = screen.querySelector('.btn-download');
            if (downloadBtn) {
              screen.insertBefore(previewDiv, downloadBtn);
            } else {
              screen.appendChild(previewDiv);
            }
          }
        }
      }
    }
  };

  // Dynamic Share Bar and Favicon Injection
  function initGlobalEnhancements() {
    // 1. Dynamic Favicon Injection (if missing or incorrect)
    let link = document.querySelector("link[rel~='icon']");
    if (!link) {
      link = document.createElement('link');
      link.rel = 'icon';
      link.type = 'image/svg+xml';
      document.head.appendChild(link);
    }
    link.href = '/favicon.svg';
    link.type = 'image/svg+xml';

    // 2. CSS Style Injection for Floating Share Bar
    const shareStyle = document.createElement('style');
    shareStyle.textContent = `
      .tooltari-share-bar {
        position: fixed;
        left: 20px;
        top: 55%;
        transform: translateY(-50%);
        background: #ffffff;
        border: 1px solid rgba(0, 0, 0, 0.08);
        box-shadow: 0 10px 30px rgba(15, 23, 42, 0.08);
        border-radius: 99px;
        padding: 0.75rem 0.5rem;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 0.75rem;
        z-index: 9999;
        transition: all 0.3s ease;
      }
      .tooltari-share-bar .share-title {
        color: #64748b;
        font-size: 1.1rem;
        display: flex;
        align-items: center;
        justify-content: center;
        width: 40px;
        height: 30px;
      }
      .tooltari-share-bar .share-divider {
        width: 24px;
        height: 1px;
        background: #e2e8f0;
        margin: 0;
        border: none;
      }
      .tooltari-share-btn {
        width: 42px;
        height: 42px;
        border-radius: 50%;
        display: flex;
        align-items: center;
        justify-content: center;
        color: #ffffff;
        text-decoration: none;
        font-size: 1.2rem;
        transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
        border: none;
        cursor: pointer;
      }
      .tooltari-share-btn:hover {
        transform: scale(1.1);
        box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
      }
      .tooltari-share-whatsapp {
        background-color: #25d366;
      }
      .tooltari-share-telegram {
        background-color: #0088cc;
      }
      .tooltari-share-x {
        background-color: #0f172a;
      }
      .tooltari-share-copy {
        background-color: #eef2ff;
        color: #4f46e5;
      }
      @media (max-width: 768px) {
        .tooltari-share-bar {
          left: 50%;
          top: auto;
          bottom: 20px;
          transform: translateX(-50%);
          flex-direction: row;
          padding: 0.5rem 0.75rem;
          height: auto;
          box-shadow: 0 -4px 20px rgba(15, 23, 42, 0.12);
        }
        .tooltari-share-bar .share-title {
          height: 40px;
          width: 30px;
        }
        .tooltari-share-bar .share-divider {
          width: 1px;
          height: 24px;
        }
      }
    `;
    document.head.appendChild(shareStyle);

    // 3. HTML Share Bar Elements Building
    const currentUrl = window.location.href;
    const currentTitle = document.title || 'ToolTari - Free online tools';

    const shareBar = document.createElement('div');
    shareBar.className = 'tooltari-share-bar';
    shareBar.innerHTML = `
      <div class="share-title" title="Share this Tool"><i class="fa-solid fa-share-nodes"></i></div>
      <div class="share-divider"></div>
      <a href="https://api.whatsapp.com/send?text=${encodeURIComponent(currentTitle + ' ' + currentUrl)}" target="_blank" class="tooltari-share-btn tooltari-share-whatsapp" title="Share on WhatsApp">
        <i class="fa-brands fa-whatsapp"></i>
      </a>
      <a href="https://t.me/share/url?url=${encodeURIComponent(currentUrl)}&text=${encodeURIComponent(currentTitle)}" target="_blank" class="tooltari-share-btn tooltari-share-telegram" title="Share on Telegram">
        <i class="fa-brands fa-telegram"></i>
      </a>
      <a href="https://twitter.com/intent/tweet?url=${encodeURIComponent(currentUrl)}&text=${encodeURIComponent(currentTitle)}" target="_blank" class="tooltari-share-btn tooltari-share-x" title="Share on X (Twitter)">
        <i class="fa-brands fa-x-twitter"></i>
      </a>
      <button class="tooltari-share-btn tooltari-share-copy" id="btnTooltariGlobalShareCopy" title="Copy Tool Link">
        <i class="fa-solid fa-link"></i>
      </button>
    `;

    document.body.appendChild(shareBar);

    // Copy action binding
    const globalCopyBtn = document.getElementById('btnTooltariGlobalShareCopy');
    if (globalCopyBtn) {
      globalCopyBtn.addEventListener('click', () => {
        navigator.clipboard.writeText(currentUrl).then(() => {
          alert('Tool URL copied to clipboard!');
        }).catch(err => {
          console.error('Failed to copy share link:', err);
        });
      });
    }
  }

  // Bind to DOM loaded
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initGlobalEnhancements);
  } else {
    initGlobalEnhancements();
  }

  console.log('ToolTari UI Orchestration logic initialized.');
})();
