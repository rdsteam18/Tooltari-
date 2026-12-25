'use strict';

const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { after, before, test } = require('node:test');
const { chromium } = require('playwright');
const { PDFDocument } = require('pdf-lib');

const root = path.resolve(__dirname, '..');
const baselineBundle = require.resolve('pdf-lib/dist/pdf-lib.min.js');
const encryptionBundle = process.env.PDF_PROTECT_FIXTURE;
const qrBundle = process.env.QR_LIBRARY_FIXTURE;
let server, browser, base, fixturePdf;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.xml': 'application/xml' };

before(async () => {
  server = http.createServer(async (request, response) => {
    const urlPath = new URL(request.url, 'http://localhost').pathname;
    const resolved = path.resolve(root, urlPath === '/' ? 'index.html' : '.' + urlPath);
    if (!resolved.startsWith(root + path.sep)) return response.writeHead(403).end();
    const file = path.extname(resolved) ? resolved : resolved + '.html';
    try {
      const bytes = await fs.readFile(file);
      response.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' }).end(bytes);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ['--no-sandbox']
  });
  const pdf = await PDFDocument.create();
  pdf.addPage([300, 300]).drawText('ToolTari synthetic fixture page one');
  pdf.addPage([330, 330]).drawText('ToolTari synthetic fixture page two');
  fixturePdf = Buffer.from(await pdf.save());
});

after(async () => {
  await browser?.close();
  await new Promise(resolve => server?.close(resolve));
});

async function withPage(_testCase, fn, viewport) {
  const page = await browser.newPage({ viewport, acceptDownloads: true });
  page.setDefaultTimeout(7_000);
  const faults = [];
  page.on('pageerror', error => faults.push(error.message));
  await page.route('**/*', async route => {
    const url = route.request().url();
    if (url.startsWith(base) || url.startsWith('blob:')) return route.continue();
    if (url.includes('@cantoo/pdf-lib@') && encryptionBundle) {
      return route.fulfill({ path: encryptionBundle, contentType: 'text/javascript' });
    }
    if (url.includes('davidshimjs-qrcodejs/') && qrBundle) {
      return route.fulfill({ path: qrBundle, contentType: 'text/javascript' });
    }
    if (url.includes('pdf-lib@1.17.1')) {
      return route.fulfill({ path: baselineBundle, contentType: 'text/javascript' });
    }
    return route.abort();
  });
  try {
    await fn(page);
    assert.deepEqual(faults, [], 'Uncaught browser errors');
  } finally {
    await page.close();
  }
}

async function visit(page, route) {
  const response = await page.goto(base + route, { waitUntil: 'load' });
  assert.equal(response.status(), 200);
}

async function selectedFile(page, fixture, name, mimeType) {
  await page.locator('#fileInput').setInputFiles({ buffer: fixture, name, mimeType });
}

async function output(page, selector = '#downloadAnchor') {
  const item = page.locator(selector).first();
  await item.waitFor({ state: 'visible' });
  const result = await Promise.all([page.waitForEvent('download'), item.click()]);
  return {
    name: result[0].suggestedFilename(),
    bytes: await fs.readFile(await result[0].path())
  };
}

test('Chromium: responsive landing width, keyboard card focus and mobile menu state', async () => {
  for (const width of [320, 390, 768, 1280]) {
    await withPage(null, async page => {
      await visit(page, '/');
      assert.equal(await page.locator('a.tool-card').count(), 19);
      const range = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
      assert.ok(range[0] <= range[1] + 1, `Horizontal overflow at ${width}: ${range}`);
      const card = page.getByRole('link', { name: 'Merge PDF', exact: true });
      await card.focus();
      assert.ok(await card.evaluate(node => node === document.activeElement));
      await card.press('Enter');
      await page.waitForURL('**/pdf-tools/merge-pdf');
      if (width <= 390) {
        const menu = page.getByRole('button', { name: 'Toggle navigation menu' });
        await menu.click();
        assert.equal(await menu.getAttribute('aria-expanded'), 'true');
        await page.keyboard.press('Escape');
        assert.equal(await menu.getAttribute('aria-expanded'), 'false');
      }
    }, { width, height: 850 });
  }
});

test('Chromium: PDF merge, literal filename rendering, keyboard order, filename privacy', async () => {
  await withPage(null, async page => {
    await visit(page, '/pdf-tools/merge-pdf');
    await page.locator('#fileInput').setInputFiles([
      { name: 'Demo <em>label>.pdf', mimeType: 'application/pdf', buffer: fixturePdf },
      { name: 'Second.pdf', mimeType: 'application/pdf', buffer: fixturePdf }
    ]);
    const first = page.locator('.file-name').first();
    assert.match(await first.textContent(), /<em>label/);
    assert.equal(await first.locator('em').count(), 0);
    await page.getByRole('button', { name: 'Move Second.pdf up' }).press('Enter');
    assert.equal(await first.textContent(), 'Second.pdf');
    await page.locator('#btnActionTrigger').click();
    const pdf = await output(page);
    assert.equal(pdf.name, 'Merged_PDF_ToolTari.pdf');
    assert.equal((await PDFDocument.load(pdf.bytes)).getPageCount(), 4);
    assert.doesNotMatch(await page.evaluate(() => localStorage.getItem('tooltari_history')), /Second|label/);
  });
});

test('Chromium: PDF rotate, delete pages, add numbers and compress download readable named files', async () => {
  for (const tool of ['rotate-pdf', 'delete-pages', 'add-page-numbers', 'compress-pdf']) {
    await withPage(null, async page => {
      await visit(page, '/pdf-tools/' + tool);
      await selectedFile(page, fixturePdf, 'Sample.Report.pdf', 'application/pdf');
      if (tool === 'rotate-pdf') await page.locator('#rotateAngle').selectOption('90');
      if (tool === 'delete-pages') await page.locator('#deleteIndices').fill('2');
      if (tool === 'compress-pdf') {
        await page.locator('#cardLow').press('Enter');
        assert.equal(await page.locator('#cardLow').getAttribute('aria-pressed'), 'true');
      }
      await page.locator('#btnActionTrigger').click();
      const pdf = await output(page);
      assert.equal(pdf.name, 'Sample.Report_ToolTari.pdf');
      const doc = await PDFDocument.load(pdf.bytes);
      assert.equal(doc.getPageCount(), tool === 'delete-pages' ? 1 : 2);
      if (tool === 'rotate-pdf') assert.equal(doc.getPage(0).getRotation().angle, 90);
      if (tool === 'compress-pdf') assert.ok(pdf.bytes.length <= fixturePdf.length);
    });
  }
});

test('Chromium: PDF split uses distinct page-range filenames for multi-output', async () => {
  await withPage(null, async page => {
    await visit(page, '/pdf-tools/split-pdf');
    await selectedFile(page, fixturePdf, 'Notes.pdf', 'application/pdf');
    await page.locator('#pageRanges').fill('1,2');
    await page.locator('#btnActionTrigger').click();
    const pdf = await output(page, '#splitDownloadsList a');
    assert.equal(pdf.name, 'Notes_pages_1-1_ToolTari.pdf');
    assert.equal((await PDFDocument.load(pdf.bytes)).getPageCount(), 1);
    const names = await page.locator('#splitDownloadsList a').evaluateAll(nodes => nodes.map(node => node.download));
    assert.deepEqual(names, ['Notes_pages_1-1_ToolTari.pdf', 'Notes_pages_2-2_ToolTari.pdf']);
  });
});

test('Chromium: defensive PDF protection exports a file that refuses unauthenticated opening',
  { skip: !encryptionBundle }, async () => {
    await withPage(null, async page => {
      await visit(page, '/pdf-tools/protect-pdf');
      await selectedFile(page, fixturePdf, 'Synthetic.pdf', 'application/pdf');
      await page.locator('#pdfPassword').fill('synthetic-test-only-27');
      await page.locator('#btnActionTrigger').click();
      const pdf = await output(page);
      assert.equal(pdf.name, 'Synthetic_ToolTari.pdf');
      const encryption = require(encryptionBundle);
      await assert.rejects(() => encryption.PDFDocument.load(pdf.bytes));
      const verified = await encryption.PDFDocument.load(pdf.bytes, { password: 'synthetic-test-only-27' });
      assert.equal(verified.getPageCount(), 2);
      assert.doesNotMatch(await page.evaluate(() => localStorage.getItem('tooltari_history')), /synthetic-test/);
    });
  });

test('Chromium: image conversion, resizing, rotation and compression produce correct files', async () => {
  for (const tool of ['convert-image', 'resize-image', 'rotate-image', 'compress-image']) {
    await withPage(null, async page => {
      await visit(page, '/image-tools/' + tool);
      const png = Buffer.from(await page.evaluate(() => {
        const canvas = document.createElement('canvas');
        canvas.width = 16;
        canvas.height = 12;
        canvas.getContext('2d').fillRect(0, 0, 4, 4);
        return canvas.toDataURL('image/png').split(',')[1];
      }), 'base64');
      await selectedFile(page, png, 'Photo.original.png', 'image/png');
      if (tool === 'convert-image') await page.locator('#targetFormat').selectOption('jpeg');
      if (tool === 'resize-image') {
        await page.locator('#resizeWidth').fill('24');
        await page.locator('#resizeHeight').fill('18');
      }
      if (tool === 'rotate-image') await page.locator('#rotateAngle').selectOption('90');
      await page.locator('#btnActionTrigger').click();
      const file = await output(page, tool === 'convert-image' ? '#batchResults a' : '#downloadAnchor');
      assert.equal(file.name, 'Photo.original_ToolTari.' + (tool === 'convert-image' ? 'jpg' : 'png'));
      if (tool === 'convert-image') assert.equal(file.bytes.readUInt16BE(0), 0xffd8);
      if (tool === 'resize-image') {
        assert.equal(file.bytes.readUInt32BE(16), 24);
        assert.equal(file.bytes.readUInt32BE(20), 18);
      }
      if (tool === 'rotate-image') {
        assert.equal(file.bytes.readUInt32BE(16), 12);
        assert.equal(file.bytes.readUInt32BE(20), 16);
      }
      if (tool === 'compress-image') assert.ok(file.bytes.length <= png.length);
    });
  }
});

test('Chromium: editor works with its CDN blocked and keeps text when switching language', async () => {
  await withPage(null, async page => {
    await visit(page, '/developer-tools/code-editor');
    const editor = page.getByRole('textbox', { name: 'Source code' });
    await editor.fill('{"test":1}');
    await page.locator('#editorLang').selectOption('json');
    await page.locator('#btnFormat').click();
    assert.equal(await editor.inputValue(), '{\n  "test": 1\n}');
    const file = await output(page, '#btnDownload');
    assert.equal(file.name, 'tooltari-code.json');
    assert.equal(JSON.parse(file.bytes.toString()).test, 1);
  });
});

test('Chromium: compiler downloads non-executed source and never posts it', async () => {
  await withPage(null, async page => {
    const posts = [];
    page.on('request', request => { if (request.method() === 'POST') posts.push(request.url()); });
    await visit(page, '/developer-tools/compiler');
    await page.locator('#languageSelect').selectOption('python');
    const synthetic = 'print("ToolTari fixture")';
    await page.getByRole('textbox', { name: 'Source code' }).fill(synthetic);
    const file = await output(page, '#downloadBtn');
    assert.equal(file.name, 'tooltari-code.py');
    assert.equal(file.bytes.toString(), synthetic);
    assert.match(await page.getByRole('status').textContent(), /unavailable/);
    assert.deepEqual(posts, []);
  });
});

test('Chromium: batch conversion reports a bad image without losing successful outputs', async () => {
  await withPage(null, async page => {
    await visit(page, '/image-tools/convert-image');
    const png = Buffer.from(await page.evaluate(() => {
      const fixture = document.createElement('canvas');
      fixture.width = 8;
      fixture.height = 8;
      return fixture.toDataURL('image/png').split(',')[1];
    }), 'base64');
    const valid = { name: 'First.png', mimeType: 'image/png', buffer: png };
    await page.locator('#fileInput').setInputFiles(Array.from({ length: 11 }, (_, i) => ({
      ...valid, name: 'Fixture-' + i + '.png'
    })));
    assert.match(await page.locator('#fileSelectionNotice').textContent(), /10 images/);
    await page.locator('#fileInput').setInputFiles([
      valid,
      { name: 'Broken.png', mimeType: 'image/png', buffer: Buffer.from('synthetic invalid graphic') }
    ]);
    await page.locator('#btnActionTrigger').click();
    await page.locator('#batchResults a').waitFor();
    assert.equal(await page.locator('#batchStatus').textContent(), '1 of 2 images converted.');
    assert.match(await page.locator('#batchResults').textContent(), /Broken.png/);
    const file = await output(page, '#batchResults a');
    assert.equal(file.name, 'First_ToolTari.png');
  });
});

test('Chromium: QR downloads a PNG without putting source text in local history',
  { skip: !qrBundle }, async () => {
    await withPage(null, async page => {
      await visit(page, '/developer-tools/qr-generator');
      assert.equal(await page.evaluate(() => localStorage.getItem('tooltari_history')), null);
      await page.locator('#qrInputText').fill('https://example.com/synthetic-qr');
      await page.locator('#btnActionTrigger').click();
      const file = await output(page, '#btnSaveQR');
      assert.equal(file.name, 'QR_Code_ToolTari.png');
      assert.equal(file.bytes.subarray(1, 4).toString(), 'PNG');
      assert.equal(file.bytes.readUInt32BE(16), 200);
      assert.doesNotMatch(await page.evaluate(() => localStorage.getItem('tooltari_history')), /synthetic-qr/);
    });
  });

async function transferRows(page) {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('tooltari-one-time-transfer', 1);
    request.onerror = () => reject(request.error);
    request.onupgradeneeded = () => request.result.createObjectStore('pending', { keyPath: 'id' });
    request.onsuccess = () => {
      const db = request.result;
      const query = db.transaction('pending').objectStore('pending').count();
      query.onerror = () => reject(query.error);
      query.onsuccess = () => { db.close(); resolve(query.result); };
    };
  }));
}

async function smartSelect(page, files) {
  await page.locator('#smartFileInput').setInputFiles(files);
  await page.locator('#smartActions button').first().waitFor();
}

async function smartOpen(page, action, path) {
  await page.locator('#smartActions').getByRole('button', { name: action }).click();
  await page.waitForURL(url => url.pathname === path && url.hash === '');
  await page.waitForFunction(() => document.getElementById('transferNotice')?.textContent.includes('ready.'));
  assert.equal(await transferRows(page), 0, 'Consumed temporary file record should be deleted');
}

test('Chromium: smart PDF upload recommends only PDFs and rotates without selecting again', async () => {
  await withPage(null, async page => {
    const posts = [];
    page.on('request', request => {
      if (request.method() === 'POST' || request.url().includes('Synthetic.Report')) posts.push(request.url());
    });
    await visit(page, '/');
    await smartSelect(page, [{ name: 'Synthetic.Report.pdf', mimeType: 'application/pdf', buffer: fixturePdf }]);
    assert.equal(await transferRows(page), 0, 'No file is stored before an action is chosen');
    assert.equal(await page.locator('#smartActions button').count(), 7);
    assert.equal(await page.locator('#toolDirectory').isVisible(), false);
    assert.doesNotMatch(await page.locator('#smartActions').textContent(), /Image|Unlock|Base64/);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await smartOpen(page, /Rotate PDF/, '/pdf-tools/rotate-pdf');
    assert.equal(await page.locator('.file-name').textContent(), 'Synthetic.Report.pdf');
    await page.locator('#rotateAngle').selectOption('90');
    await page.locator('#btnActionTrigger').click();
    const pdf = await output(page);
    assert.equal(pdf.name, 'Synthetic.Report_ToolTari.pdf');
    assert.equal((await PDFDocument.load(pdf.bytes)).getPage(0).getRotation().angle, 90);
    assert.deepEqual(posts, []);
    assert.doesNotMatch(await page.evaluate(() => localStorage.getItem('tooltari_history')), /Synthetic/);
  }, { width: 320, height: 900 });
});

test('Chromium: smart image upload detects actual bytes, prefills resize, and supports a batch', async () => {
  await withPage(null, async page => {
    await visit(page, '/');
    const png = Buffer.from(await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 40;
      canvas.height = 25;
      canvas.getContext('2d').fillRect(0, 0, 8, 8);
      return canvas.toDataURL('image/png').split(',')[1];
    }), 'base64');
    await smartSelect(page, [{ name: 'Photo.jpeg', mimeType: 'application/octet-stream', buffer: png }]);
    assert.equal(await page.locator('#smartActions button').count(), 4);
    await smartOpen(page, /Resize Image/, '/image-tools/resize-image');
    assert.equal(await page.locator('#resizeWidth').inputValue(), '40');
    assert.equal(await page.locator('#resizeHeight').inputValue(), '25');
    await page.locator('#resizeWidth').fill('20');
    await page.locator('#resizeHeight').fill('10');
    await page.locator('#btnActionTrigger').click();
    const image = await output(page);
    assert.equal(image.name, 'Photo_ToolTari.png');
    assert.equal(image.bytes.readUInt32BE(16), 20);
    assert.equal(image.bytes.readUInt32BE(20), 10);
    await visit(page, '/');
    await smartSelect(page, ['First.png', 'Second.png'].map(name =>
      ({ name, mimeType: 'image/png', buffer: png })));
    assert.equal(await page.locator('#smartActions button').count(), 1);
    await smartOpen(page, /Convert Image Format/, '/image-tools/convert-image');
    assert.equal(await page.locator('.file-name').count(), 2);
    await page.locator('#btnActionTrigger').click();
    await page.locator('#batchResults a').first().waitFor();
    assert.equal(await page.locator('#batchResults a').count(), 2);
  });
});

test('Chromium: smart text and code open actual UTF-8 text without re-upload', async () => {
  await withPage(null, async page => {
    await visit(page, '/');
    const value = 'Hello हिंदी world';
    await smartSelect(page, [{ name: 'Story.txt', mimeType: 'text/plain', buffer: Buffer.from(value) }]);
    assert.equal(await page.locator('#smartActions button').count(), 4);
    await smartOpen(page, /Count Words/, '/text-tools/word-counter');
    assert.equal(await page.locator('#rawInputText').inputValue(), value);
    assert.equal(await page.locator('#statWords').textContent(), '3');
    await visit(page, '/');
    const json = '{"synthetic":true}';
    await smartSelect(page, [{ name: 'object.json', mimeType: 'application/json', buffer: Buffer.from(json) }]);
    await smartOpen(page, /Open Code Editor/, '/developer-tools/code-editor');
    assert.equal(await page.getByRole('textbox', { name: 'Source code' }).inputValue(), json);
    assert.equal(await page.locator('#editorLang').inputValue(), 'json');
  });
});

test('Chromium: one transferred PDF can add another file in the merge workspace', async () => {
  await withPage(null, async page => {
    await visit(page, '/');
    await smartSelect(page, [{ name: 'First.pdf', mimeType: 'application/pdf', buffer: fixturePdf }]);
    await smartOpen(page, /Merge PDF/, '/pdf-tools/merge-pdf');
    await page.locator('#btnAddPdfFiles').waitFor();
    const chooser = page.waitForEvent('filechooser');
    await page.locator('#btnAddPdfFiles').click();
    await (await chooser).setFiles({ name: 'Second.pdf', mimeType: 'application/pdf', buffer: fixturePdf });
    assert.equal(await page.locator('.file-name').count(), 2);
    await page.locator('#btnActionTrigger').click();
    const merged = await output(page);
    assert.equal((await PDFDocument.load(merged.bytes)).getPageCount(), 4);
  });
});

test('Chromium: smart upload rejects unsupported and mixed files and clears without storage', async () => {
  await withPage(null, async page => {
    await visit(page, '/');
    await page.locator('#smartFileInput').setInputFiles({
      name: 'unknown.mp4', mimeType: 'video/mp4', buffer: Buffer.from('not a supported file')
    });
    await page.waitForFunction(() => document.getElementById('smartStatus').textContent.includes('Unsupported'));
    assert.equal(await page.locator('#smartActions button').count(), 0);
    assert.equal(await page.locator('#toolDirectory').isVisible(), true);
    await page.locator('#smartFileInput').setInputFiles([
      { name: 'one.pdf', mimeType: 'application/pdf', buffer: fixturePdf },
      { name: 'one.txt', mimeType: 'text/plain', buffer: Buffer.from('synthetic') }
    ]);
    await page.waitForFunction(() => document.getElementById('smartStatus').textContent.includes('together'));
    assert.equal(await transferRows(page), 0);
    await smartSelect(page, [{ name: 'cancel.txt', mimeType: 'text/plain', buffer: Buffer.from('synthetic') }]);
    await page.locator('#smartClear').click();
    assert.equal(await page.locator('#toolDirectory').isVisible(), true);
    assert.equal(await page.locator('#smartActions button').count(), 0);
    assert.equal(await transferRows(page), 0);
    assert.equal(await page.locator('#smartChoose').evaluate(node => node === document.activeElement), true);
  });
});

test('Chromium: encrypted one-time records never expose name/content or key; wrong route and expiry fail closed', async () => {
  await withPage(null, async page => {
    await visit(page, '/');
    const token = await page.evaluate(async () => {
      const staged = await ToolTariTransfer.stage([
        new File(['synthetic-sensitive-content'], 'synthetic-name.txt', { type: 'text/plain' })
      ], '/text-tools/word-counter');
      const row = await new Promise((resolve, reject) => {
        const req = indexedDB.open('tooltari-one-time-transfer', 1);
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const query = db.transaction('pending').objectStore('pending').get(staged.id);
          query.onsuccess = () => { db.close(); resolve(query.result); };
        };
      });
      const ciphertext = new TextDecoder().decode(row.parts[0].cipher);
      return { ...staged, keys: Object.keys(row).sort(), ciphertext, visible: JSON.stringify(row) };
    });
    assert.deepEqual(token.keys, ['expires', 'id', 'parts', 'target']);
    assert.doesNotMatch(token.visible, /synthetic|secret/);
    assert.doesNotMatch(token.ciphertext, /synthetic|sensitive/);
    assert.equal(await transferRows(page), 1);
    await page.goto(base + '/text-tools/text-converter#tt-transfer=' + token.id + '.' + token.secret);
    await page.waitForFunction(() => document.getElementById('transferNotice')?.textContent.includes('different tool'));
    assert.equal(await page.locator('#rawInputText').inputValue(), '');
    assert.equal(await transferRows(page), 0);
    assert.equal(new URL(page.url()).hash, '');
    await page.goto(base + '/text-tools/word-counter#tt-transfer=' + token.id + '.' + token.secret);
    await page.waitForFunction(() => document.getElementById('transferNotice')?.textContent.includes('already opened'));
    assert.equal(await page.locator('#rawInputText').inputValue(), '');
    await visit(page, '/');
    await page.evaluate(async () => {
      const file = new File(['synthetic'], 'expiry.txt', { type: 'text/plain' });
      const cancelled = await ToolTariTransfer.stage([file], '/text-tools/word-counter');
      await ToolTariTransfer.discard(cancelled.id);
      await ToolTariTransfer.stage([file], '/text-tools/word-counter');
      const now = Date.now();
      Date.now = () => now + 121000;
      await ToolTariTransfer.expireOld();
    });
    assert.equal(await transferRows(page), 0);
  });
});

test('Chromium: cancelling an in-flight encrypted handoff deletes the staged copy', async () => {
  await withPage(null, async page => {
    await visit(page, '/');
    await page.evaluate(() => {
      const encrypt = crypto.subtle.encrypt.bind(crypto.subtle);
      crypto.subtle.encrypt = async (...args) => {
        await new Promise(resolve => setTimeout(resolve, 800));
        return encrypt(...args);
      };
    });
    await smartSelect(page, [{ name: 'cancel.txt', mimeType: 'text/plain', buffer: Buffer.from('synthetic') }]);
    await page.locator('#smartActions button').first().click();
    await page.locator('#smartClear').click();
    await page.waitForFunction(() => document.getElementById('smartStatus').textContent.includes('No file transfer retained'));
    assert.equal(new URL(page.url()).pathname, '/');
    assert.equal(await transferRows(page), 0);
    assert.equal(await page.locator('#smartChoose').isEnabled(), true);
  });
});

test('Chromium: storage unavailable is a friendly error without navigation or network upload', async () => {
  await withPage(null, async page => {
    await page.addInitScript(() => Object.defineProperty(window, 'indexedDB', { value: undefined }));
    const postRequests = [];
    page.on('request', request => { if (request.method() === 'POST') postRequests.push(request.url()); });
    await visit(page, '/');
    await smartSelect(page, [{ name: 'fixture.txt', mimeType: 'text/plain', buffer: Buffer.from('synthetic') }]);
    await page.locator('#smartActions button').first().click();
    await page.waitForFunction(() => document.getElementById('smartStatus').textContent.includes('Temporary browser storage'));
    assert.equal(new URL(page.url()).pathname, '/');
    assert.deepEqual(postRequests, []);
    await page.locator('#smartClear').click();
    assert.equal(await page.locator('#toolDirectory').isVisible(), true);
  });
});
