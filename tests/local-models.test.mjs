import assert from 'node:assert/strict';
import test from 'node:test';

import { audienceAllows, canSeeEntry, defaultPrivacy, selectableAudience } from '../src/features/space/model.ts';
import { confirmName, creditConversation, emptyPet, feedPet, migratePetDocuments, proposeName } from '../src/features/pet/model.ts';

const owner = 'owner';
const now = Date.UTC(2026, 10, 19, 8);
const day = 86_400_000;

test('audiences authorize only accepted friends selected by the rule', () => {
  for (const [mode, ids, visible] of [
    ['friends', [], ['a', 'b']],
    ['self', [], []],
    ['allow', ['a'], ['a']],
    ['deny', ['a'], ['b']],
  ]) {
    const audience = { mode, ids };
    assert.equal(audienceAllows(audience, owner, owner, false), true);
    assert.deepEqual(['a', 'b'].filter((friend) => audienceAllows(audience, owner, friend, true)), visible);
    assert.equal(audienceAllows(audience, owner, 'a', false), false);
  }
  assert.deepEqual(
    selectableAudience({ mode: 'allow', ids: ['a', 'unknown', 'a'] }, ['a', 'b']),
    { mode: 'allow', ids: ['a'] },
  );
});

test('entry scope, space access and history all apply to a friend viewing a post', () => {
  const entry = { ownerId: owner, at: now - 12 * day, audience: { mode: 'allow', ids: ['a'] } };
  const settings = defaultPrivacy();
  assert.equal(canSeeEntry(entry, settings, 'a', true, now), true);
  assert.equal(canSeeEntry(entry, settings, 'b', true, now), false);
  assert.equal(canSeeEntry(entry, { ...settings, history: '3d' }, 'a', true, now), false);
  assert.equal(canSeeEntry(entry, { ...settings, history: '180d' }, 'a', true, now), true);
  const closed = { ...settings, history: '3d', access: { mode: 'deny', ids: ['a'] } };
  assert.equal(canSeeEntry({ ...entry, at: now }, closed, 'a', true, now), false);
  assert.equal(canSeeEntry(entry, closed, owner, false, now), true);
});

test('a pending name or rename needs confirmation by the other participant', () => {
  const proposal = proposeName(emptyPet(), '小满', now);
  assert.equal(confirmName(proposal, now, false), proposal);
  assert.equal(proposal.name, undefined);
  const pet = confirmName(proposal, now, true);
  assert.equal(pet.name, '小满');
  const renamed = proposeName(pet, '小澄', now);
  assert.equal(renamed.name, '小满');
  assert.equal(confirmName(renamed, now, true).name, '小澄');
});

test('pet energy comes from a two-sided exchange, and replay does not add energy', () => {
  const pet = confirmName(proposeName(emptyPet(), '云团', now), now, true);
  const a = { id: 'simulated-1', mine: true, timestamp: now };
  const b = { ...a, id: 'simulated-2' };
  const later = { id: 'simulated-3', mine: false, timestamp: now + 7 * day };
  const waiting = creditConversation(pet, [a, b]);
  assert.equal(waiting.energy, 0);
  assert.equal(waiting.vitality, pet.vitality);
  const played = creditConversation(waiting, [a, b, later]);
  assert.equal(played.energy, 4);
  assert.equal(played.vitality, 47);
  assert.equal(creditConversation(played, [a, b, later]), played);
  assert.equal(creditConversation(played, []), played);
  assert.equal(feedPet(played, '', now), played);
  const fed = feedPet(played, 'feed-1', now);
  assert.equal(fed.energy, 0);
  assert.equal(fed.vitality, 54);
  assert.equal(fed.last.label, '聊天能量');
  const funded = { ...fed, energy: 8 };
  assert.equal(feedPet(funded, 'feed-1', now + 100), funded);
});

test('only unique two-sided events count, at most four times per 24 hours', () => {
  let pet = confirmName(proposeName(emptyPet(), '云团', now), now, true);
  const turn = (n, at) => [
    { id: 'simulated-m' + n, mine: true, timestamp: at },
    { id: 'simulated-o' + n, mine: false, timestamp: at + 1 },
  ];
  const first = turn(1, now);
  const bodyTrap = { ...first[0], get text() { throw new Error('pet read the conversation body'); } };
  pet = creditConversation(pet, [bodyTrap, first[1]]);
  assert.equal(pet.energy, 4);
  assert.equal(creditConversation(pet, first), pet);
  pet = creditConversation(pet, turn(2, now + 5_000));
  assert.equal(pet.energy, 4);
  for (let n = 3; n < 9; n++) pet = creditConversation(pet, turn(n, now + n * 180_000));
  assert.equal(pet.energy, 16);
  pet = creditConversation(pet, turn(10, now + 2 * day));
  assert.equal(pet.energy, 20);
});

test('pet migration discards old content digests and preserves the existing pet', () => {
  const pet = { ...emptyPet(), name: '小澄', energy: 19, vitality: 49, seen: ['simulated-demo'] };
  const old = { friend: { ...pet, fingerprints: { mine: ['obsolete'] } } };
  assert.deepEqual(migratePetDocuments(old), { friend: pet });
  const current = { friend: pet };
  assert.equal(migratePetDocuments(current), current);
});
