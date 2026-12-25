'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');
const { test } = require('node:test');

const root = path.resolve(__dirname, '..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const site = 'https://tooltari.netlify.app';
const main = read('index.html');
const sitemap = [...read('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]);

test('Home has 19 unique accessible anchor destinations', () => {
  const cards = [...main.matchAll(/<a class="tool-card[^"]*" href="([^"]+)" aria-labelledby="([^"]+)">/g)];
  assert.equal(cards.length, 19);
  assert.equal(new Set(cards.map(card => card[1])).size, 19);
  for (const [, url, label] of cards) {
    assert.ok(fs.existsSync(path.join(root, url.slice(1) + '.html')), url);
    assert.ok(main.includes(`id="${label}" class="card-title"`), label);
  }
});

test('Sitemap paths use their exact canonical with one descriptive H1 and working social asset', () => {
  assert.ok(sitemap.length >= 20);
  assert.equal(new Set(sitemap).size, sitemap.length);
  const titles = new Set();
  const descriptions = new Set();
  for (const url of sitemap) {
    const route = new URL(url).pathname;
    const file = read(route === '/' ? 'index.html' : route.slice(1) + '.html');
    assert.ok(!route.includes('.html') && !route.includes('history'));
    assert.ok(file.includes(`rel="canonical" href="${url}"`));
    assert.equal([...file.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '').matchAll(/<h1\b/gi)].length, 1, route);
    const title = file.match(/<title>([^<]+)<\/title>/)[1];
    const description = file.match(/name="description" content="([^"]+)"/)[1];
    assert.ok(!titles.has(title) && !descriptions.has(description));
    titles.add(title);
    descriptions.add(description);
    for (const match of file.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
      const structured = JSON.parse(match[1]);
      assert.equal(structured.url, url);
      assert.ok(!structured.aggregateRating);
    }
  }
  assert.ok(read('robots.txt').includes('User-agent: OAI-Searchbot\nAllow: /'));
  const png = fs.readFileSync(path.join(root, 'images/tooltari-social.png'));
  assert.equal(png.subarray(1, 4).toString(), 'PNG');
  assert.equal(png.readUInt32BE(16), 1200);
  assert.equal(png.readUInt32BE(20), 630);
});

test('Every indexed internal HTML anchor points to a file or a local section', () => {
  for (const url of sitemap) {
    const route = new URL(url).pathname;
    const file = read(route === '/' ? 'index.html' : route.slice(1) + '.html');
    for (const match of file.matchAll(/<a\b[^>]*href="(\/[^"#?]*)/g)) {
      const dest = match[1].slice(1);
      if (!dest) continue;
      assert.ok([dest, dest + '.html'].some(file => fs.existsSync(path.join(root, file))), match[1]);
    }
  }
});

test('File-bearing home and supported tools do not load ad scripts; information pages preserve ads', () => {
  for (const url of sitemap) {
    const name = new URL(url).pathname.slice(1);
    if (!name.includes('/')) continue;
    assert.doesNotMatch(read(name + '.html'), /googlesyndication|amp-auto-ads/, name);
  }
  assert.doesNotMatch(main, /adsbygoogle\.js/);
  assert.match(read("about.html"), /adsbygoogle\.js/);
});

test('Inline scripts on indexed sites parse, including the HTML editor template', () => {
  for (const url of [...sitemap, site + '/history']) {
    const route = new URL(url).pathname;
    const page = read(route === '/' ? 'index.html' : route.slice(1) + '.html');
    for (const [_, options, code] of page.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
      if (/\b(src|type)=/.test(options)) continue;
      assert.doesNotThrow(() => new vm.Script(code, { filename: route }));
    }
  }
});

function utility(crypto = webcrypto) {
  const context = {
    window: { crypto }, Uint8Array, TextEncoder, TextDecoder, btoa, atob, console
  };
  vm.runInNewContext(read('js/utility-engine.js'), context);
  return context.window.ToolTariUtilityEngine;
}

test('Base64 round-trips Unicode, whitespace and Latin letters', () => {
  const api = utility();
  const value = 'Gujarati ગુજરાતી / हिंदी / café\nNew line';
  assert.equal(api.base64Decode(api.base64Encode(value)), value);
});

test('Base64 rejects malformed input and non-UTF-8 bytes in the text tool', () => {
  const api = utility();
  assert.throws(() => api.base64Decode('%%%'), /Invalid Base64/);
  assert.throws(() => api.base64Decode('/w=='), /Invalid Base64/);
});

test('Passwords respect character selection and include selected classes', () => {
  const api = utility();
  const onlyUpper = api.generatePassword(24, { upper: true, lower: false, nums: false, symbols: false });
  assert.match(onlyUpper, /^[A-Z]{24}$/);
  const defaultPassword = api.generatePassword(16);
  for (const pattern of [/[a-z]/, /[A-Z]/, /[0-9]/, /[^a-zA-Z0-9]/]) assert.match(defaultPassword, pattern);
});

test('Passwords fail closed without Web Crypto, invalid length or any category', () => {
  assert.throws(() => utility(null).generatePassword(), /Secure random/);
  assert.throws(() => utility().generatePassword(129), /length/);
  assert.throws(() => utility().generatePassword(8, { upper: false, lower: false, nums: false, symbols: false }), /Select at least one/);
});

test('Text conversion and counts handle empty and multiline cases', () => {
  const api = utility();
  assert.equal(api.convertCase('Hello WORLD.', 'lower'), 'hello world.');
  assert.equal(api.analyzeText('').words, 0);
  assert.equal(api.analyzeText('Hello, world.\nGoodbye.').lines, 2);
  assert.equal(api.analyzeText('Hello, world.\nGoodbye.').sentences, 2);
});

test('Unavailable legacy PDF action has no direct document or password inputs', () => {
  const page = read('pdf-tools/unlock-pdf.html');
  assert.match(page, /Currently unavailable/);
  assert.doesNotMatch(page, /<input|pdf-engine\.js|transfer\.js|adsbygoogle/);
});
