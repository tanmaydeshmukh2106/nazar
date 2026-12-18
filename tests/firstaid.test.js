import test from 'node:test';
import assert from 'node:assert/strict';
import { FIRST_AID, firstAidFor } from '../src/firstaid.js';

test('every SOS case has sourced, short, plain first-aid steps', () => {
  for (const [kind, advice] of Object.entries(FIRST_AID)) {
    assert.ok(advice.title, `${kind} needs a title`);
    assert.ok(advice.steps.length >= 3 && advice.steps.length <= 6, `${kind} needs 3 to 6 steps`);
    assert.equal(advice.steps[0], 'Call 112 now.', `${kind} must put the emergency call first`);
    assert.match(advice.source.url, /^https:\/\//, `${kind} source must be HTTPS`);
    assert.match(advice.source.name, /NHS|Red Cross/, `${kind} source must be a recognised health body`);
    for (const step of advice.steps) {
      assert.doesNotMatch(step, /[·😀-🙏]/u, `${kind} has forbidden punctuation or emoji`);
    }
    assert.equal(firstAidFor(kind), advice);
  }
});

test('unknown SOS cases use the cautious fallback', () => {
  assert.equal(firstAidFor('not-a-case'), FIRST_AID.unsure);
});
