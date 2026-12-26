import test from 'node:test';
import assert from 'node:assert/strict';
import { LocketSocialAdapter } from '../src/social.mjs';

const session = { idToken: 'private-session-token', localId: 'self', refreshToken: 'private-refresh' };
const response = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json', ...headers },
});
const string = value => ({ stringValue: value });
const array = values => ({ arrayValue: { values: values.map(string) } });
const date = value => ({ timestampValue: value });
function mock(replies) {
  const calls = [];
  const adapter = new LocketSocialAdapter({ fetchImpl: async (url, options) => {
    calls.push({ url: String(url), ...options });
    assert.ok(replies.length, 'unexpected upstream request');
    const next = replies.shift();
    if (next instanceof Error) throw next;
    return next;
  } });
  return { adapter, calls };
}
const doc = (path, fields) => ({ name: `projects/locket-4252a/databases/(default)/documents/${path}`, fields });

test('editable profile reads actual named fields and strips unrelated account data', async () => {
  const { adapter, calls } = mock([response({ result: { status: 200, data: {
    uid: 'self', first_name: 'Mai', last_name: 'Nguyễn', username: 'mai', birthdate: '2000-02-29',
    profile_picture_url: 'https://images.example/avatar.jpg', email: 'private@example.test', idToken: 'private',
  } } })]);
  assert.deepEqual(await adapter.profile(session), {
    uid: 'self', name: 'Mai Nguyễn', firstName: 'Mai', lastName: 'Nguyễn', username: 'mai',
    avatarUrl: 'https://images.example/avatar.jpg', birthdate: '2000-02-29',
  });
  assert.deepEqual(JSON.parse(calls[0].body), { data: { user_uid: 'self' } });
  assert.equal(adapter.socialCapabilities.profileEdit, true);
  assert.deepEqual(adapter.socialCapabilities.editableFields, ['firstName', 'lastName', 'birthdate']);
});

test('profile update sends only sourced fields and verifies persisted values before success', async () => {
  const { adapter, calls } = mock([
    response({ result: { status: 200 } }),
    response({ result: { data: { uid: 'self', first_name: 'Mai', last_name: '', username: 'original', birthdate: '2000-02-29' } } }),
  ]);
  const result = await adapter.updateProfile(session, { firstName: ' Mai ', lastName: '', birthdate: '2000-02-29' });
  assert.equal(result.updated, true);
  assert.equal(result.user.name, 'Mai');
  assert.equal(result.user.username, 'original');
  assert.match(calls[0].url, /\/changeProfileInfo$/);
  assert.deepEqual(JSON.parse(calls[0].body), { data: { first_name: 'Mai', last_name: '', birthdate: '2000-02-29' } });
  assert.match(calls[1].url, /\/fetchUserV2$/);
  assert.equal(calls[0].headers.Authorization, 'Bearer private-session-token');
  assert.match(calls[0].headers['User-Agent'], /^Luma\//);
  assert.equal(calls[0].headers['X-Ios-Bundle-Identifier'], undefined);
});

test('profile edit rejects unknown fields, impossible dates and invalid names before networking', async () => {
  const { adapter, calls } = mock([]);
  for (const changes of [{}, null, [], { username: 'new-name' }, { avatarUrl: 'https://example.test/p.jpg' },
    { firstName: ' ' }, { firstName: null }, { lastName: 'x'.repeat(101) }, { birthdate: '2001-02-29' },
    { birthdate: '3000-01-01' }, { birthdate: '2000-2-9' }, { uid: 'someone', firstName: 'Mai' }]) {
    await assert.rejects(adapter.updateProfile(session, changes), { code: 'INVALID_INPUT' });
  }
  assert.equal(calls.length, 0);
});

test('profile edit never retries or claims saved data after a lost, denied or mismatched response', async () => {
  const lost = mock([new Error('connection closed')]);
  await assert.rejects(lost.adapter.updateProfile(session, { firstName: 'Mai' }), { code: 'SOCIAL_ACTION_UNCONFIRMED' });
  assert.equal(lost.calls.length, 1);
  const denied = mock([response({ result: { status: 403, errors: ['Permission denied'] } })]);
  await assert.rejects(denied.adapter.updateProfile(session, { firstName: 'Mai' }), { code: 'ACCESS_DENIED' });
  assert.equal(denied.calls.length, 1);
  for (const reply of [response({ result: { data: { uid: 'self', first_name: 'Old' } } }),
    response({ result: { data: { uid: 'someone', first_name: 'Mai' } } }), new Error('read failed')]) {
    const pending = mock([response({ result: { status: 200 } }), reply]);
    await assert.rejects(pending.adapter.updateProfile(session, { firstName: 'Mai' }), { code: 'SOCIAL_ACTION_UNCONFIRMED' });
    assert.equal(pending.calls.length, 2);
  }
});

test('unsupported notification inbox is explicit and performs no guessed upstream request', async () => {
  const { adapter, calls } = mock([]);
  assert.equal(adapter.socialCapabilities.notifications, false);
  await assert.rejects(adapter.notifications(session), { code: 'NOT_IMPLEMENTED', status: 501 });
  await assert.rejects(adapter.notifications({}), { code: 'AUTH_REQUIRED' });
  assert.equal(calls.length, 0);
});

test('history uses the signed-in account named database and real Firestore pagination', async () => {
  const { adapter, calls } = mock([response({ documents: [
    doc('history/self/entries/h1', { canonical_uid: string('canonical-1'), user: string('friend'), date: date('2026-12-07T00:00:00Z'),
      thumbnail_url: string('https://media.example/image.jpg'), caption: string('Hello'), private_email: string('omit') }),
  ], nextPageToken: 'opaque-next' })]);
  const result = await adapter.history(session, { limit: 20, cursor: 'opaque-previous' });
  const url = new URL(calls[0].url);
  assert.match(url.pathname, /\/databases\/locket\/documents\/history\/self\/entries$/);
  assert.equal(url.searchParams.get('orderBy'), 'date desc');
  assert.equal(url.searchParams.get('pageToken'), 'opaque-previous');
  assert.equal(url.searchParams.get('pageSize'), '20');
  assert.equal(result.cursor, 'opaque-next');
  assert.equal(result.hasMore, true);
  assert.equal(result.moments[0].id, 'canonical-1');
  assert.equal(result.moments[0].imageUrl, 'https://media.example/image.jpg');
  assert.equal(result.moments[0].private_email, undefined);
  assert.equal(calls[0].headers.Authorization, 'Bearer private-session-token');
});

test('author history filters upstream and pages ten with a scoped date/name cursor', async () => {
  const authorDoc = index => ({ name: `projects/locket-4252a/databases/locket/documents/history/self/entries/h${index}`,
    fields: { canonical_uid: string(`moment-${index}`), user: string('friend'), date: date(`2026-12-07T00:00:${String(30 - index).padStart(2, '0')}Z`) } });
  const { adapter, calls } = mock([response(Array.from({ length: 11 }, (_, i) => ({ document: authorDoc(i) }))),
    response([{ document: authorDoc(10) }])]);
  const first = await adapter.history(session, { userId: 'friend', limit: 10 });
  assert.equal(first.moments.length, 10);
  assert.equal(first.hasMore, true);
  assert.match(first.cursor, /^hq1\./);
  assert.match(calls[0].url, /\/databases\/locket\/documents\/history\/self:runQuery$/);
  const query = JSON.parse(calls[0].body).structuredQuery;
  assert.equal(query.limit, 11);
  assert.deepEqual(query.where.fieldFilter, { field: { fieldPath: 'user' }, op: 'EQUAL', value: string('friend') });
  assert.equal(query.orderBy[0].direction, 'DESCENDING');
  assert.equal(query.orderBy[1].field.fieldPath, '__name__');
  const next = await adapter.history(session, { userId: 'friend', limit: 10, cursor: first.cursor });
  assert.deepEqual(next, { moments: [{ id: 'moment-10', userId: 'friend', userName: '', caption: '', imageUrl: null, videoUrl: null, createdAt: '2026-12-07T00:00:20.000Z' }], cursor: null, hasMore: false });
  const start = JSON.parse(calls[1].body).structuredQuery.startAt;
  assert.equal(start.before, false);
  assert.deepEqual(start.values, [date('2026-12-07T00:00:21Z'), { referenceValue: authorDoc(9).name }]);
  await assert.rejects(adapter.history(session, { userId: 'other', limit: 10, cursor: first.cursor }), { code: 'INVALID_INPUT' });
  await assert.rejects(adapter.history({ ...session, localId: 'other' }, { userId: 'friend', limit: 10, cursor: first.cursor }), { code: 'INVALID_INPUT' });
  for (const cursor of ['not-a-query-cursor', {}, 1]) await assert.rejects(adapter.history(session, { userId: 'friend', limit: 10, cursor }), { code: 'INVALID_INPUT' });
  assert.equal(calls.length, 2);
});

test('export pagination keeps the Vietnam period bound and disambiguates equal timestamps', async () => {
  const range = { start: '2025-12-31T17:00:00.000Z', end: '2026-01-31T17:00:00.000Z' };
  const row = id => ({ document: { name: 'projects/locket-4252a/databases/locket/documents/history/self/entries/' + id,
    fields: { user: string('self'), date: date(range.start), canonical_uid: string(id) } } });
  const { adapter, calls } = mock([response([row('b'), row('a')]), response([row('a')])]);
  const options = { range, userId: 'self', limit: 1 };
  const first = await adapter.history(session, options);
  const second = await adapter.history(session, { ...options, cursor: first.cursor });
  assert.deepEqual([...first.moments, ...second.moments].map(item => item.id), ['b', 'a']);
  assert.equal(second.hasMore, false);
  const [initial, next] = calls.map(call => JSON.parse(call.body).structuredQuery);
  assert.deepEqual(initial.startAt, { values: [date(range.end)], before: false });
  assert.deepEqual(next.startAt, { values: [date(range.start), { referenceValue: row('b').document.name }], before: false });
  assert.deepEqual(next.endAt, { values: [date(range.start)], before: false });
  await assert.rejects(adapter.history(session, { ...options, cursor: first.cursor,
    range: { start: range.end, end: '2026-02-28T17:00:00.000Z' } }), { code: 'INVALID_INPUT' });
  assert.equal(calls.length, 2);
});

test('author history never falls back to scanning after denial or missing upstream index', async () => {
  const { adapter, calls } = mock([response([{ readTime: '2026-12-07T00:00:00Z' }])]);
  assert.deepEqual(await adapter.history(session, { userId: 'friend', limit: 10 }), { moments: [], cursor: null, hasMore: false });
  assert.equal(calls.length, 1);
  const denied = mock([response({ error: { message: 'PERMISSION_DENIED' } }, 403)]);
  await assert.rejects(denied.adapter.history(session, { userId: 'friend', limit: 10 }), { code: 'ACCESS_DENIED' });
  assert.equal(denied.calls.length, 1);
  const missingIndex = mock([response({ error: { message: 'The query requires an index', status: 'FAILED_PRECONDITION' } }, 400)]);
  await assert.rejects(missingIndex.adapter.history(session, { userId: 'friend', limit: 10 }));
  assert.equal(missingIndex.calls.length, 1);
});

test('moment reaction sends a sourced payload and requires upstream confirmation', async () => {
  const { adapter, calls } = mock([response({ result: { data: ['moment-1'], status: 200 } })]);
  assert.deepEqual(await adapter.reactToMoment(session, { momentId: 'moment-1', reaction: '💛' }), {
    reacted: true, momentId: 'moment-1', reaction: '💛',
  });
  assert.match(calls[0].url, /\/reactToMoment$/);
  assert.deepEqual(JSON.parse(calls[0].body), { data: { moment_uid: 'moment-1', reaction: '💛' } });
  assert.equal(calls[0].headers.Authorization, 'Bearer private-session-token');
  assert.match(calls[0].headers['User-Agent'], /^Luma\//);
  assert.equal(calls[0].headers['X-Ios-Bundle-Identifier'], undefined);
});

test('social writes never retry on a lost response and never report success without confirmation', async () => {
  for (const reply of [new Error('socket closed'), response({ result: { status: 200 } })]) {
    const { adapter, calls } = mock([reply]);
    await assert.rejects(adapter.sendMessage(session, { receiverId: 'friend', text: 'Xin chào' }), { code: 'SOCIAL_ACTION_UNCONFIRMED' });
    assert.equal(calls.length, 1);
  }
  const { adapter } = mock([response({ result: { status: 403, errors: ['Permission denied'] } })]);
  await assert.rejects(adapter.reactToMoment(session, { momentId: 'm', reaction: '🔥' }), { code: 'ACCESS_DENIED' });
});

test('moment activity preserves owner/subscription denial instead of returning fake zero counts', async () => {
  const { adapter, calls } = mock([response({ result: { status: 401, errors: ['You do not own this moment'] } })]);
  await assert.rejects(adapter.momentActivity(session, { momentId: 'm' }));
  assert.equal(calls.length, 1);
});

const ownedMomentDocument = (owner = 'self', momentId = 'own-photo') => ({
  name: 'projects/locket-4252a/databases/locket/documents/history/self/entries/history-entry',
  fields: { canonical_uid: string(momentId), user: string(owner) },
});

test('moment deletion verifies actual history ownership and confirms the exact upstream deleted ID', async () => {
  const { adapter, calls } = mock([
    response([{ document: ownedMomentDocument() }]),
    response({ result: { data: ['own-photo'] } }),
  ]);
  assert.deepEqual(await adapter.deleteMoment(session, { momentId: 'own-photo', ownerId: 'friend' }), { deleted: true, momentId: 'own-photo' });
  assert.match(calls[0].url, /\/databases\/locket\/documents\/history\/self:runQuery$/);
  assert.deepEqual(JSON.parse(calls[0].body).structuredQuery.where, {
    fieldFilter: { field: { fieldPath: 'canonical_uid' }, op: 'EQUAL', value: string('own-photo') },
  });
  assert.match(calls[1].url, /\/deleteMomentV2$/);
  assert.deepEqual(JSON.parse(calls[1].body), { data: { moment_uid: 'own-photo', owner_uid: 'self', delete_globally: true } });
  assert.equal(calls[1].headers.Authorization, 'Bearer private-session-token');
});

test('friend moments, invalid identifiers and malformed ownership cannot cause a delete write', async () => {
  const invalid = mock([]);
  for (const momentId of ['', '../other', null, 'x'.repeat(257)]) {
    await assert.rejects(invalid.adapter.deleteMoment(session, { momentId }), { code: 'INVALID_INPUT' });
  }
  await assert.rejects(invalid.adapter.deleteMoment({}, { momentId: 'm' }), { code: 'AUTH_REQUIRED' });
  assert.equal(invalid.calls.length, 0);
  const cases = [
    [[{ document: ownedMomentDocument('friend') }], 'ACCESS_DENIED'],
    [[{ document: ownedMomentDocument('self', 'another-photo') }], 'UPSTREAM_PROTOCOL'],
    [[{ document: { ...ownedMomentDocument(), name: ownedMomentDocument().name.replace('/self/', '/other/') } }], 'UPSTREAM_PROTOCOL'],
    [[{ document: ownedMomentDocument() }, { document: ownedMomentDocument() }], 'UPSTREAM_PROTOCOL'],
  ];
  for (const [body, code] of cases) {
    const { adapter, calls } = mock([response(body)]);
    await assert.rejects(adapter.deleteMoment(session, { momentId: 'own-photo' }), { code });
    assert.equal(calls.length, 1);
  }
});

test('legacy history entries fall back to their exact document ID and absent history remains unverified', async () => {
  const legacy = { name: 'projects/locket-4252a/databases/locket/documents/history/self/entries/legacy-photo', fields: { user: string('self') } };
  const { adapter, calls } = mock([response([]), response(legacy), response({ result: { data: ['legacy-photo'] } })]);
  assert.deepEqual(await adapter.deleteMoment(session, { momentId: 'legacy-photo' }), { deleted: true, momentId: 'legacy-photo' });
  assert.match(calls[1].url, /\/locket\/documents\/history\/self\/entries\/legacy-photo$/);
  const missing = mock([response([]), response({ error: { message: 'NOT_FOUND' } }, 404)]);
  await assert.rejects(missing.adapter.deleteMoment(session, { momentId: 'new-photo' }), { code: 'MOMENT_OWNERSHIP_UNVERIFIED', status: 409 });
  assert.equal(missing.calls.length, 2);
  const foreignLegacy = mock([response([]), response({ ...legacy, fields: { user: string('friend') } })]);
  await assert.rejects(foreignLegacy.adapter.deleteMoment(session, { momentId: 'legacy-photo' }), { code: 'ACCESS_DENIED' });
  assert.equal(foreignLegacy.calls.length, 2);
  for (const canonical_uid of ['', 'different-photo']) {
    const mismatch = mock([response([]), response({ ...legacy, fields: { ...legacy.fields, canonical_uid: string(canonical_uid) } })]);
    await assert.rejects(mismatch.adapter.deleteMoment(session, { momentId: 'legacy-photo' }), { code: 'UPSTREAM_PROTOCOL' });
    assert.equal(mismatch.calls.length, 2);
  }
});

test('failed ownership reads never proceed to the destructive delete endpoint', async () => {
  for (const reply of [new Error('connection lost'), response({ error: { message: 'Denied' } }, 403)]) {
    const { adapter, calls } = mock([reply]);
    await assert.rejects(adapter.deleteMoment(session, { momentId: 'own-photo' }));
    assert.equal(calls.length, 1);
    assert.doesNotMatch(calls[0].url, /deleteMomentV2/);
  }
});

test('denied, lost or unmatched deletion responses never report success or replay a destructive write', async () => {
  for (const reply of [new Error('connection lost'), response({ result: { data: [] } }),
    response({ result: { data: ['different-photo'] } }), response({ result: { status: 200 } })]) {
    const { adapter, calls } = mock([response([{ document: ownedMomentDocument() }]), reply]);
    await assert.rejects(adapter.deleteMoment(session, { momentId: 'own-photo' }), { code: 'SOCIAL_ACTION_UNCONFIRMED' });
    assert.equal(calls.length, 2);
  }
  const denied = mock([response([{ document: ownedMomentDocument() }]), response({ result: { status: 403, errors: ['Denied'] } })]);
  await assert.rejects(denied.adapter.deleteMoment(session, { momentId: 'own-photo' }), { code: 'ACCESS_DENIED' });
  assert.equal(denied.calls.length, 2);
});

test('activity normalizes views and paginated reactions; optional reaction failure is explicit', async () => {
  const { adapter, calls } = mock([
    response({ result: { status: 200, data: { count: 2, moment_views: [{ user: 'friend', viewed_at: { _seconds: 1 } }] } } }),
    response({ documents: [doc('moments/m/reactions/r1', { user: string('friend'), string: string('💛'), created_at: date('2026-12-07T00:00:00Z') })], nextPageToken: 'next' }),
    response({ documents: [] }),
  ]);
  const result = await adapter.momentActivity(session, { momentId: 'm' });
  assert.equal(result.viewCount, 2);
  assert.equal(result.views[0].uid, 'friend');
  assert.equal(result.reactions[0].reaction, '💛');
  assert.match(calls[2].url, /pageToken=next/);
  const limited = mock([
    response({ result: { data: { count: 0, moment_views: [] } } }),
    response({ error: { message: 'PERMISSION_DENIED' } }, 403),
  ]);
  const partial = await limited.adapter.momentActivity(session, { momentId: 'm' });
  assert.equal(partial.warnings[0].code, 'ACCESS_DENIED');
});

test('viewer activity preserves only returned public profiles and actual timestamps', async () => {
  const { adapter } = mock([
    response({ result: { data: { count: 4, moment_views: [
      { user: { uid: 'friend', first_name: 'An', last_name: 'Nhiên', username: 'annhien', profile_picture_url: 'https://images.example/an.jpg', private_email: 'omit@example.com' }, viewed_at: { _seconds: 1 } },
      { user: 'legacy', created_at: '2026-12-12T00:00:00Z' },
      { user: { uid: 'unsafe-avatar', full_name: 'Linh', avatar: 'javascript:alert(1)' } },
      { user: { uid: '../invalid', name: 'Invalid' } }, null,
    ] } } }),
    response({ documents: [] }),
  ]);
  const result = await adapter.momentActivity(session, { momentId: 'm' });
  assert.equal(result.viewCount, 4);
  assert.deepEqual(result.viewers[0], { uid: 'friend', userId: 'friend', name: 'An Nhiên', username: 'annhien', avatar: 'https://images.example/an.jpg', viewedAt: '1970-01-01T00:00:01.000Z' });
  assert.deepEqual(result.viewers[1], { uid: 'legacy', userId: 'legacy', viewedAt: '2026-12-12T00:00:00.000Z' });
  assert.deepEqual(result.viewers[2], { uid: 'unsafe-avatar', userId: 'unsafe-avatar', name: 'Linh', viewedAt: null });
  assert.equal(result.viewers.length, 3);
});

test('username lookup follows only official public links and never sends session credentials there', async () => {
  const { adapter, calls } = mock([
    new Response('', { status: 302, headers: { location: 'https://locket.com/friend/test' } }),
    new Response('<a href="https://locket.camera/invites/REALtoken123">Open</a>', { headers: { 'Content-Type': 'text/html' } }),
    response({ result: { data: { user: { uid: 'friend', first_name: 'An', username: 'an', profile_picture_url: 'https://images.example/avatar.jpg', private_email: 'omit' } } } }),
  ]);
  const result = await adapter.searchFriend(session, { username: '@an' });
  assert.equal(result.user.uid, 'friend');
  assert.equal(result.user.name, 'An');
  assert.equal(result.user.private_email, undefined);
  for (const call of calls.slice(0, 2)) {
    assert.equal(call.headers.Authorization, undefined);
    assert.equal(call.headers.Cookie, undefined);
    assert.equal(call.redirect, 'manual');
  }
  assert.deepEqual(JSON.parse(calls[2].body), { data: { invite_token: 'REALtoken123' } });
  const unsafe = mock([new Response('', { status: 302, headers: { location: 'https://evil.example/' } })]);
  await assert.rejects(unsafe.adapter.searchFriend(session, { username: 'an' }), { code: 'UPSTREAM_PROTOCOL' });
  assert.equal(unsafe.calls.length, 1);
});

test('friend request reads paginate and enrich only listed IDs; denied collection is fatal', async () => {
  const { adapter, calls } = mock([
    response({ documents: [doc('users/self/incoming_friend_requests/incoming', {})] }),
    response({ documents: [doc('users/self/outgoing_friend_requests/outgoing', {})] }),
    response({ result: { data: [{ uid: 'incoming', first_name: 'Mai' }, { uid: 'outgoing', first_name: 'Nam' }, { uid: 'unrelated', first_name: 'Ignore' }] } }),
  ]);
  const result = await adapter.friendRequests(session);
  assert.equal(result.incoming[0].name, 'Mai');
  assert.equal(result.outgoing[0].name, 'Nam');
  assert.deepEqual(JSON.parse(calls[2].body).data.user_uids, ['incoming', 'outgoing']);
  const denied = mock([response({ error: { message: 'PERMISSION_DENIED' } }, 403), response({})]);
  await assert.rejects(denied.adapter.friendRequests(session), { code: 'ACCESS_DENIED' });
});

test('friend actions validate one target and use no fabricated device version', async () => {
  const { adapter, calls } = mock([response({ result: { status: 200 } }), response({ result: { status: 200 } })]);
  assert.equal((await adapter.friendAction(session, { userId: 'friend', action: 'request' })).success, true);
  assert.equal((await adapter.friendAction(session, { userId: 'friend', action: 'accept' })).updated, true);
  const request = JSON.parse(calls[0].body).data;
  assert.equal(request.user_uid, 'friend');
  assert.equal(request.platform, undefined);
  assert.equal(JSON.parse(calls[1].body).data.ios_version, undefined);
  await assert.rejects(adapter.friendAction(session, { userId: 'self', action: 'remove' }), { code: 'INVALID_INPUT' });
  await assert.rejects(adapter.friendAction(session, { userId: 'friend', action: 'cancel' }), { code: 'NOT_IMPLEMENTED' });
  assert.equal(calls.length, 2);
});

test('conversation discovery resolves user-scoped references and refuses unrelated membership', async () => {
  const { adapter } = mock([
    response({ documents: [doc('users/self/conversations/c1', { unread_count: { integerValue: '2' } })] }),
    response(doc('conversations/c1', { members: array(['self', 'friend']), latest_message: { mapValue: { fields: { body: string('Hello'), sender: string('friend'), created_at: date('2026-12-07T00:00:00Z') } } } })),
  ]);
  const result = await adapter.conversations(session);
  assert.equal(result.conversations[0].id, 'c1');
  assert.equal(result.conversations[0].userId, 'friend');
  assert.equal(result.conversations[0].unreadCount, 2);
  assert.equal(result.conversations[0].lastMessage, 'Hello');
  const denied = mock([response({ documents: [doc('users/self/conversations/c2', { members: array(['someone', 'friend']) })] })]);
  await assert.rejects(denied.adapter.conversations(session), { code: 'UPSTREAM_PROTOCOL' });
});

test('message page verifies membership, uses true Firestore cursor and returns chronological messages', async () => {
  const { adapter, calls } = mock([
    response(doc('conversations/c', { members: array(['self', 'friend']) })),
    response({ documents: [doc('conversations/c/messages/b', { sender: string('friend'), body: string('new'), created_at: date('2026-12-07T01:00:00Z') }),
      doc('conversations/c/messages/a', { sender: string('self'), body: string('old'), created_at: date('2026-12-07T00:00:00Z') })], nextPageToken: 'older-page' }),
  ]);
  const result = await adapter.messages(session, { conversationId: 'c', cursor: 'opaque/previous', limit: 20 });
  assert.deepEqual(result.messages.map(m => m.text), ['old', 'new']);
  assert.equal(result.messages[0].isMe, true);
  assert.equal(result.cursor, 'older-page');
  assert.equal(result.hasMore, true);
  const query = new URL(calls[1].url).searchParams;
  assert.equal(query.get('pageToken'), 'opaque/previous');
  assert.equal(query.get('orderBy'), 'created_at desc');
  const denied = mock([response(doc('conversations/c', { members: array(['outsider']) }))]);
  await assert.rejects(denied.adapter.messages(session, { conversationId: 'c' }), { code: 'ACCESS_DENIED' });
  assert.equal(denied.calls.length, 1);
});

test('sending chat creates one client token, normalized confirmation and no fake message ID/time', async () => {
  const { adapter, calls } = mock([response({ result: { status: 200, data: { conversation_uid: 'c' } } })]);
  const result = await adapter.sendMessage(session, { receiverId: 'friend', text: 'Hi', momentId: 'm' });
  const payload = JSON.parse(calls[0].body).data;
  assert.match(calls[0].url, /\/sendChatMessageV2$/);
  assert.equal(payload.receiver_uid, 'friend');
  assert.equal(payload.moment_uid, 'm');
  assert.match(payload.client_token, /^[A-F0-9-]{36}$/);
  assert.equal(result.message.clientToken, payload.client_token);
  assert.equal(result.id, null);
  assert.equal(result.message.createdAt, null);
  assert.equal(result.conversationId, 'c');
});

test('Rollcall sends protobuf ISO year/week and rejects unknown response schema', async () => {
  const { adapter, calls } = mock([response({ result: { data: { posts: [{ canonical_uid: 'p', user: 'friend', thumbnail_url: 'https://media.example/p.jpg', date: { _seconds: 100 } }] } } })]);
  const result = await adapter.rollcall(session, { year: 2026, week: 50 });
  assert.equal(result.posts[0].id, 'p');
  assert.equal(result.posts[0].imageUrl, 'https://media.example/p.jpg');
  assert.equal(JSON.parse(calls[0].body).data.week_of_year.value, '50');
  assert.equal(JSON.parse(calls[0].body).data.year.value, '2026');
  await assert.rejects(adapter.rollcall(session, { year: 2026, week: 54 }), { code: 'INVALID_INPUT' });
  const unknown = mock([response({ result: { data: { unfamiliar: [] } } })]);
  await assert.rejects(unknown.adapter.rollcall(session, { year: 2026, week: 50 }), { code: 'UPSTREAM_PROTOCOL' });
});

test('invalid IDs and empty messages never reach the network; document cursors cannot loop', async () => {
  const { adapter, calls } = mock([]);
  await assert.rejects(adapter.messages(session, { conversationId: '../outside' }), { code: 'INVALID_INPUT' });
  await assert.rejects(adapter.sendMessage(session, { receiverId: 'friend', text: ' ' }), { code: 'INVALID_INPUT' });
  await assert.rejects(adapter.reactToMoment(session, { momentId: 'm', reaction: '' }), { code: 'INVALID_INPUT' });
  await assert.rejects(adapter.searchFriend(session, { username: 'https://evil.example' }), { code: 'INVALID_INPUT' });
  assert.equal(calls.length, 0);
  const repeated = mock([response({ nextPageToken: 'repeat' }), response({ nextPageToken: 'repeat' })]);
  await assert.rejects(repeated.adapter.allDocuments('users/self/conversations', session), { code: 'UPSTREAM_PROTOCOL' });
});
