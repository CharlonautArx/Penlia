import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

test('isolated group voice delivery, access, forwarding and recall', async (t) => {
  assert.equal(process.env.PGHOST, '127.0.0.1');
  assert.equal(process.env.PGDATABASE, 'penlia_p0_test');
  assert.equal(process.env.PGUSER, 'penlia_app');
  assert.match(process.env.PGPORT ?? '', /^55\d{3}$/);
  const folder = await mkdtemp(join(tmpdir(), 'penlia-voice-test-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const clip = join(folder, 'tone.m4a');
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100',
    '-t', '1.25', '-c:a', 'aac', '-b:a', '64k', clip]);
  const bytes = await readFile(clip);

  const { pool } = await import('../db.mjs');
  const { createApiServer } = await import('../http.mjs');
  const server = createApiServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await pool.end();
  });
  async function call(who, path, method = 'GET', body, expected = 200) {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/v1' + path, {
      method,
      headers: {
        ...(who ? { authorization: 'Bearer ' + who.token } : {}),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = response.headers.get('content-type')?.includes('json');
    const result = json ? await response.json() : Buffer.from(await response.arrayBuffer());
    assert.equal(response.status, expected, method + ' ' + path + ' ' + (json ? JSON.stringify(result) : ''));
    return result;
  }

  const users = ['voice_alice', 'voice_bob', 'voice_outsider'];
  const [alice, bob, outsider] = await Promise.all(users.map((username) => call(null, '/register', 'POST', {
    username, name: username, password: 'synthetic-test-only-79!',
  }, 201)));
  const friendship = await call(alice, '/friends', 'POST', { userId: bob.user.id });
  await call(bob, '/friends/accept', 'POST', { id: friendship.id });
  const { id: group } = await call(alice, '/groups', 'POST', { name: '隔离语音测试' }, 201);
  const path = '/groups/' + group;
  const invitation = await call(alice, path + '/invites', 'POST', { userId: bob.user.id }, 201);
  await call(bob, '/group-invites/accept', 'POST', { id: invitation.id });
  const upload = { clientId: randomUUID(), mime: 'audio/mp4', base64: bytes.toString('base64'), durationMs: 60000 };
  await call(null, '/chat-voice', 'POST', upload, 401);
  await call(alice, '/chat-voice', 'POST', { ...upload, base64: Buffer.alloc(40).toString('base64') }, 400);
  const { media } = await call(alice, '/chat-voice', 'POST', upload, 201);
  assert.ok(media.durationMs > 1100 && media.durationMs < 1450, 'The server measures the AAC file');
  assert.deepEqual((await call(alice, '/chat-voice', 'POST', upload, 201)).media, media);
  await call(alice, '/moments', 'POST', {
    clientId: randomUUID(), body: '语音不能进入动态附件', scope: 'friends', mediaIds: [media.id],
  }, 404);
  await call(bob, path + '/messages', 'POST', { clientId: randomUUID(), mediaIds: [media.id] }, 404);
  await call(alice, path + '/messages', 'POST', { clientId: randomUUID(), content: '混合消息', mediaIds: [media.id] }, 400);
  const apiMedia = '/moment-media/' + media.id;
  await call(bob, apiMedia, 'GET', undefined, 404);
  const send = { clientId: upload.clientId, mediaIds: [media.id], silent: true, noReply: true };
  const line = await call(alice, path + '/messages', 'POST', send, 201);
  assert.deepEqual(await call(alice, path + '/messages', 'POST', send, 201), line);
  const { messages } = await call(bob, path + '/messages');
  assert.equal(messages.length, 1);
  assert.deepEqual(messages[0].media, [media]);
  assert.equal(messages[0].silent, true);
  assert.equal(messages[0].noReply, true);
  assert.deepEqual(await call(bob, apiMedia), bytes);
  await call(outsider, apiMedia, 'GET', undefined, 404);
  await call(bob, '/p1/reports', 'POST', {
    clientId: randomUUID(), kind: 'harassment', groupId: group, anchorId: line.id, messageIds: [line.id],
  });
  const copied = (await call(alice, '/chat-voice', 'POST', { ...upload, clientId: randomUUID() }, 201)).media;
  const { id: forwarded } = await call(alice, '/chat-records', 'POST', {
    clientId: randomUUID(), peerId: bob.user.id, lines: [
      { kind: 'voice', time: Date.now(), author: 'Alice', body: '[语音]', mediaIds: [copied.id] },
    ],
  }, 201);
  assert.deepEqual((await call(bob, '/chat-records/' + forwarded)).lines[0].media, [copied]);
  assert.deepEqual(await call(bob, '/moment-media/' + copied.id), bytes);
  await call(outsider, '/moment-media/' + copied.id, 'GET', undefined, 404);
  await call(bob, path + '/recall', 'POST', { id: line.id }, 404);
  await call(alice, path + '/recall', 'POST', { id: line.id });
  const [recalled] = (await call(bob, path + '/messages')).messages;
  assert.equal(recalled.recalled, true);
  assert.deepEqual(recalled.media, []);
  await call(bob, apiMedia, 'GET', undefined, 404);
});
