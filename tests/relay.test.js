import test from 'node:test';
import assert from 'node:assert/strict';
import { newKey, importKey, seal, unseal, topicFor, sha256Hex, toB64url, fromB64url, Seen } from '../src/relay.js';

test('the relay topic is nz- plus the first 20 hex characters of SHA-256 of the pair code', async () => {
  // SHA-256("abc") is the standard test vector ba7816bf...
  assert.equal(await sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(await topicFor('abc'), 'nz-ba7816bf8f01cfea4141');
  const t = await topicFor('k7m2pq');
  assert.match(t, /^nz-[0-9a-f]{20}$/);
  assert.notEqual(t, await topicFor('k7m2pr'));
});

test('a pairing key is 16 random bytes written as 22 base64url characters', () => {
  const k = newKey();
  assert.match(k, /^[A-Za-z0-9_-]{22}$/);
  assert.equal(fromB64url(k).length, 16);
  assert.notEqual(k, newKey());
  const bytes = new Uint8Array([251, 255, 0, 62, 63]);
  assert.deepEqual([...fromB64url(toB64url(bytes))], [...bytes]);
});

test('a sealed alert opens with the same key and never with another', async () => {
  const kText = newKey(), key = await importKey(kText), other = await importKey(newKey());
  const alert = { v: 2, id: 'a1', level: 'voice', title: 'Aaru is heading to the balcony door', at: 1766000000000 };
  const box = await seal(key, alert);
  assert.deepEqual(await unseal(key, box), alert);
  assert.equal(await unseal(other, box), null);
  assert.ok(!box.includes('Aaru') && !box.includes('balcony'), 'nothing readable travels');
});

test('every message gets a fresh iv, and a changed byte is rejected', async () => {
  const key = await importKey(newKey());
  const a = await seal(key, { id: 1 }), b = await seal(key, { id: 1 });
  assert.notEqual(a, b);
  const raw = Buffer.from(a, 'base64');
  raw[20] ^= 1;
  assert.equal(await unseal(key, raw.toString('base64')), null);
  assert.equal(await unseal(key, 'not base64 at all'), null);
  assert.equal(await unseal(key, ''), null);
});

test('a wrong-length key is refused', async () => {
  await assert.rejects(importKey(toB64url(new Uint8Array(8))));
});

test('an alert that arrives directly and through the relay is shown once', () => {
  const s = new Seen(1000);
  assert.equal(s.first('x', 0), true);
  assert.equal(s.first('x', 10), false);
  assert.equal(s.first('y', 20), true);
  assert.equal(s.first('x', 2000), true, 'forgotten after the time to live');
  assert.equal(s.first(undefined, 0), true, 'messages without an id always pass');
});
