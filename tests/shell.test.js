import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SHELL, ruleFor } from '../src/shell.js';

const root = fileURLToPath(new URL('..', import.meta.url));

function sourceFiles(dir) {
  const files = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) files.push(...sourceFiles(path));
    else if (name.endsWith('.js')) files.push(`./${relative(root, path).replaceAll('\\', '/')}`);
  }
  return files;
}

test('the shell contains every existing precache file and source module', () => {
  for (const path of SHELL) {
    const file = path === './' ? root : join(root, path);
    assert.ok(existsSync(file), `${path} is missing from the repository`);
  }
  const listed = new Set(SHELL.map(path => path === './' ? path : `./${path.replace(/^\.\//, '')}`));
  for (const path of sourceFiles(join(root, 'src'))) assert.ok(listed.has(path), `${path} is missing from SHELL`);
});

test('same-origin shell resources and Google Fonts CSS use network-first caching', () => {
  const scope = 'https://example.test/nazar/';
  assert.equal(ruleFor('https://example.test/nazar/index.html', scope), 'fresh');
  assert.equal(ruleFor('https://example.test/nazar/preview.html', scope), 'fresh');
  assert.equal(ruleFor('https://fonts.googleapis.com/css2?family=Inter', scope), 'fresh');
  assert.equal(ruleFor('https://fonts.googleapis.com/favicon.ico', scope), null);
  assert.equal(ruleFor('https://example.test/nazarious/index.html', scope), null);
});

test('approved third-party libraries and models use cache-first rules', () => {
  const scope = 'https://example.test/nazar/';
  for (const host of ['cdn.jsdelivr.net', 'cdnjs.cloudflare.com', 'storage.googleapis.com', 'fonts.gstatic.com']) {
    assert.equal(ruleFor(`https://${host}/asset.js`, scope), 'pinned', host);
  }
});

test('live traffic and unsafe requests remain outside the worker', () => {
  const scope = 'https://example.test/nazar/';
  assert.equal(ruleFor('https://peerjs.com/peerjs/id', scope), null);
  assert.equal(ruleFor('https://0.peerjs.com/peerjs/id', scope), null);
  assert.equal(ruleFor('https://ntfy.sh/nazar', scope), null);
  assert.equal(ruleFor('https://example.test/nazar/index.html', scope, 'POST'), null);
  assert.equal(ruleFor('https://example.test/nazar/video.mp4', scope, 'GET', { Range: 'bytes=0-' }), null);
  assert.equal(ruleFor('https://other.test/nazar/index.html', scope), null);
});
