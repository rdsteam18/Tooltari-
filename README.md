# ToolTari (Netlify static edition)

A collection of tools for PDFs, images, text, QR codes, and source files.
Open the home page, choose a tool, and download the result. No account is needed.

## Running the site

Serve this directory over HTTP; open the site from the server root.
The site does not require a production build. Netlify serves clean URLs, while
old `.html` addresses continue to work. On a basic Python static server, open a
tool by its `.html` path if the clean route is not available.

```sh
python3 -m http.server 8000
```

## Key behaviors

- Home detects common PDF/JPG/PNG/WebP signatures and UTF-8 text, and opens
  only matching tools. One or more compatible files (up to 10, 24 MB each and
  50 MB total; text up to 1 MB) carry into the destination automatically.
  The file copy is encrypted in IndexedDB only after an action is chosen;
  it is scoped to that action, consumed transactionally once, deleted on
  cancellation, and expires after two minutes. Abandoned copies are cleaned
  when Home or a supported tool next opens. The key is not in browser storage and the URL fragment
  is removed before loading the target tool's optional libraries.

- PDF merge order can be changed with a pointer or the Move Up and Move Down buttons.
- JPG, PNG and WebP conversion accepts up to 10 files and 50 MB combined.
  Each successful copy is downloadable even if another image fails.
- PDF and image compression compare sizes and retain the original when the
  compressed output would not be smaller.
- A single processed PDF or image uses its original basename plus `_ToolTari`.
  Separate split ranges have differentiating suffixes; a merge is named
  `Merged_PDF_ToolTari.pdf`. Output extensions reflect the format being downloaded.
- Protect PDF creates a separate password-protected copy through the pinned
  `@cantoo/pdf-lib` browser bundle and requires a modern browser. Its asset integrity
  is checked by the browser. Store the password and original safely.
- Code Editor can edit and save plain text even if the optional Monaco CDN fails.
  The Code Workspace can edit and download source. Remote execution is unavailable;
  it does not transfer the code to the old compiler service.

## Privacy and discoverability

Document and image processing runs in the browser. Some tools download libraries.
Informational pages retain advertising. The file-selection home page does not run ad scripts. Recent activity stores
tool names, outcomes and timestamps on that device, not filenames or content.
Clear legacy entries from Activity History when using a shared device.

Search engines can follow standard home-page links. Canonical clean URLs,
page descriptions, visible instructions, the sitemap and the social thumbnail
describe the actual tools. History, test files and legacy duplicates are not
included in the sitemap. Search rankings or the appearance of rich results
cannot be guaranteed.

## Tests

Run dependency-free route, HTML, privacy and utility regressions using Node 20+:

```sh
node --test tests/site.test.cjs
```

To run browser tests, install Playwright and pdf-lib in a temporary directory
and set `NODE_PATH` to its `node_modules`. Install Playwright Chromium there or
set `CHROMIUM_PATH` to a suitable system executable. Then run:

```sh
node --test tests/browser.test.cjs
```

Browser tests start a localhost server, generate synthetic fixtures, and
block outside network requests. For the optional Protect PDF end-to-end test,
set `PDF_PROTECT_FIXTURE` to the exact pinned public browser bundle declared
by that page. Set `QR_LIBRARY_FIXTURE` to the existing pinned QR library
for the optional QR test. No existing private document or credential is needed.

After a deployment, smoke-test the Netlify clean URLs, optional CDN delivery,
one PDF download, one image batch and the social image. Browser QA on localhost
doesn't prove deployment or final search indexing.
