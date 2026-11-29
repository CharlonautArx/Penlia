import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const model = readFileSync(new URL('../assets/penlili/penlili.glb', import.meta.url));
const viewer = readFileSync(new URL('../assets/penlili/mobile.html', import.meta.url), 'utf8');
const document = JSON.parse(model.subarray(20, 20 + model.readUInt32LE(12)));
const poses = ['Content', 'Curious', 'Drowsy', 'Feed', 'HighFive', 'Joy', 'Play', 'Pout',
  'Shy', 'Sleep', 'Surprise', 'Tickle', 'Welcome', 'Wink'];

test('Penlili packages the same glTF asset for offline rendering', () => {
  assert.equal(model.toString('ascii', 0, 4), 'glTF');
  assert.equal(model.readUInt32LE(4), 2);
  const payload = viewer.match(/<script id="asset" type="application\/octet-stream">([^<]+)<\/script>/)?.[1];
  assert.ok(payload);
  assert.deepEqual(Buffer.from(payload, 'base64'), model);
  assert.match(viewer, /default-src 'none'; connect-src blob:/);
});

test('Penlili includes deforming facial geometry, a shared skin and the authored clips', () => {
  assert.equal(document.skins.length, 1);
  assert.equal(document.skins[0].joints.length, 16);
  const exposedNodes = ['Hair', 'Ear.L', 'Ear.R', 'Head', 'Root', 'Hand.L', 'Hand.R', 'Foot.L', 'Foot.R'];
  for (const name of exposedNodes) {
    assert.ok(document.skins[0].joints.some(index => document.nodes[index].name === name), name);
  }
  const targets = new Set(document.meshes.flatMap(mesh => mesh.extras?.targetNames ?? []));
  for (const name of ['PuffL', 'PuffR', 'PokeL', 'PokeR', 'Blink', 'Wide', 'Squint', 'Smile', 'Pout', 'Closed', 'GazeX', 'GazeY']) {
    assert.ok(targets.has(name), name);
  }
  assert.deepEqual(document.animations.map(clip => clip.name).sort(), poses);
  assert.ok(document.animations.every(clip => clip.channels.some(channel => channel.target.path === 'rotation')));
  assert.ok(document.images.some(image => image.bufferView !== undefined), 'Iris texture must be embedded');
});
