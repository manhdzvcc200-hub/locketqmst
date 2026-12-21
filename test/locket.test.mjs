import test from 'node:test';
import assert from 'node:assert/strict';
import { LocketAdapter, LocketError, MAX_IMAGE_BYTES, LOCKET_FIREBASE_APP_BUNDLE_ID, LOCKET_STORAGE_HEADERS } from '../src/locket.mjs';

const session = { idToken: 'test-id', refreshToken: 'test-refresh', localId: 'me', expiresAt: Date.now() + 60_000 };
const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x01]);
const response = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json', ...headers },
});
function mockFetch(replies, options = {}) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url: String(url), ...options });
    assert.ok(replies.length, 'unexpected upstream request');
    const reply = replies.shift();
    if (reply instanceof Error) throw reply;
    return reply;
  };
  return { calls, adapter: new LocketAdapter({ fetchImpl, apiKey: 'public-project-key', ...options }) };
}

test('email login sends the standard Firebase payload and public application context with Luma identity', async () => {
  const { adapter, calls } = mockFetch([response({ idToken: 'id', refreshToken: 'refresh', localId: 'uid',
    expiresIn: '3600', email: 'me@example.test', displayName: 'Minh' })]);
  const before = Date.now();
  const result = await adapter.login(' me@example.test ', 'password');
  assert.equal(result.localId, 'uid');
  assert.equal(result.profile.name, 'Minh');
  assert.ok(result.expiresAt >= before + 3_600_000);
  assert.deepEqual(JSON.parse(calls[0].body), { email: 'me@example.test', password: 'password', returnSecureToken: true });
  assert.match(calls[0].url, /accounts:signInWithPassword\?key=public-project-key$/);
  assert.equal(calls[0].headers['X-Ios-Bundle-Identifier'], LOCKET_FIREBASE_APP_BUNDLE_ID);
  assert.equal(calls[0].headers['X-Firebase-AppCheck'], undefined);
  assert.equal(calls[0].headers.Authorization, undefined);
  assert.match(calls[0].headers['User-Agent'], /^Luma\//);
});

test('phone password login exchanges the custom token and confirms identity with Firebase lookup', async () => {
  const { adapter, calls } = mockFetch([
    response({ result: { status: 200, token: 'issued-custom-token' } }),
    response({ idToken: 'issued-id-token', refreshToken: 'issued-refresh-token', expiresIn: '3600', isNewUser: false }),
    response({ users: [{ localId: 'confirmed-uid', displayName: 'Tên từ Firebase', photoUrl: 'https://example.test/avatar.jpg',
      phoneNumber: '+84901234567', passwordHash: 'must-not-return', customAttributes: 'must-not-return' }] }),
  ]);
  const before = Date.now();
  const result = await adapter.loginPhone(' +84901234567 ', 'phone-password');
  assert.equal(calls.length, 3);
  assert.equal(calls[0].url, 'https://api.locketcamera.com/signInWithPhonePassword');
  assert.deepEqual(JSON.parse(calls[0].body), { data: { phone: '+84901234567', password: 'phone-password' } });
  assert.match(calls[1].url, /accounts:signInWithCustomToken\?key=public-project-key$/);
  assert.deepEqual(JSON.parse(calls[1].body), { token: 'issued-custom-token', returnSecureToken: true });
  assert.match(calls[2].url, /accounts:lookup\?key=public-project-key$/);
  assert.deepEqual(JSON.parse(calls[2].body), { idToken: 'issued-id-token' });
  for (const [index, request] of calls.entries()) {
    assert.equal(request.headers.Authorization, undefined);
    assert.equal(request.headers['X-Firebase-AppCheck'], undefined);
    assert.equal(request.headers['X-Ios-Bundle-Identifier'], index === 0 ? undefined : LOCKET_FIREBASE_APP_BUNDLE_ID);
    assert.match(request.headers['User-Agent'], /^Luma\//);
  }
  assert.equal(result.localId, 'confirmed-uid');
  assert.equal(result.idToken, 'issued-id-token');
  assert.equal(result.refreshToken, 'issued-refresh-token');
  assert.ok(result.expiresAt >= before + 3_600_000);
  assert.deepEqual(result.profile, { uid: 'confirmed-uid', name: 'Tên từ Firebase', username: '', avatarUrl: 'https://example.test/avatar.jpg' });
  assert.doesNotMatch(JSON.stringify(result), /phone-password|issued-custom-token|84901234567|must-not-return/);
});

test('phone login only attaches an operator-supplied App Check value and never retries', async () => {
  const { adapter, calls } = mockFetch([
    response({ result: { status: 200, token: 'custom' } }),
    response({ idToken: 'id', refreshToken: 'refresh', localId: 'same-uid', expiresIn: 3600 }),
    response({ users: [{ localId: 'same-uid' }] }),
  ], { appCheckToken: 'operator-provided-test-value' });
  assert.equal((await adapter.loginPhone('+14155552671', 'password')).localId, 'same-uid');
  assert.equal(calls.length, 3);
  for (const request of calls) assert.equal(request.headers['X-Firebase-AppCheck'], 'operator-provided-test-value');
});

test('phone credentials and E.164/password limits are validated before any request', async () => {
  const { adapter, calls } = mockFetch([]);
  for (const phone of [undefined, 84901234567, '', '0901234567', '84901234567', '+012345678', '+1234567',
    '+1234567890123456', '+84 901234567', '+84-901234567', '+84\n901234567', '+８４９０１２３４５６７']) {
    await assert.rejects(adapter.loginPhone(phone, 'password'), { code: 'INVALID_INPUT', status: 400 });
  }
  for (const password of [undefined, 123, '', '  ', 'a'.repeat(4097)]) {
    await assert.rejects(adapter.loginPhone('+84901234567', password), { code: 'INVALID_INPUT', status: 400 });
  }
  assert.equal(calls.length, 0);
});

test('phone bad credentials use a safe generic 401 and stop before token exchange', async () => {
  for (const reply of [
    response({ result: { status: 400, errors: ['password=private-password phone=+84901234567 token=private-token'] } }),
    response({ error: { message: 'INVALID_PASSWORD private-password' } }, 400),
    response({ error: { message: 'private-token' } }, 401),
  ]) {
    const { adapter, calls } = mockFetch([reply]);
    await assert.rejects(adapter.loginPhone('+84901234567', 'private-password'), error => {
      assert.equal(error.code, 'AUTH_INVALID'); assert.equal(error.status, 401);
      assert.equal(error.message, 'Số điện thoại hoặc mật khẩu chưa đúng.');
      assert.doesNotMatch(JSON.stringify(error), /84901234567|private-password|private-token/);
      return true;
    });
    assert.equal(calls.length, 1);
  }
});

test('phone rate limits and application/configuration denials retain their distinct safe errors', async () => {
  for (const [reply, expected] of [
    [response({ result: { status: 429 } }), { code: 'RATE_LIMITED', status: 429 }],
    [response({ result: { status: 400, errors: ['TOO_MANY_ATTEMPTS_TRY_LATER'] } }), { code: 'RATE_LIMITED', status: 429 }],
    [response({ result: { status: 403, errors: ['Invalid App Check token'] } }), { code: 'APP_CHECK_REQUIRED', status: 403 }],
    [response({ error: { message: 'USER_DISABLED' } }, 400), { code: 'ACCOUNT_DISABLED', status: 403 }],
  ]) {
    const { adapter, calls } = mockFetch([reply]);
    await assert.rejects(adapter.loginPhone('+84901234567', 'private-password'), expected);
    assert.equal(calls.length, 1);
  }
  const limitedExchange = mockFetch([
    response({ result: { status: 200, token: 'custom-must-not-leak' } }),
    response({ error: { message: 'TOO_MANY_ATTEMPTS_TRY_LATER custom-must-not-leak' } }, 429),
  ]);
  await assert.rejects(limitedExchange.adapter.loginPhone('+84901234567', 'private-password'), error => {
    assert.equal(error.code, 'RATE_LIMITED'); assert.equal(error.operation, 'phoneTokenExchange');
    assert.doesNotMatch(JSON.stringify(error), /84901234567|private-password|custom-must-not-leak/); return true;
  });
  assert.equal(limitedExchange.calls.length, 2);
});

test('malformed phone success and token-exchange responses fail closed without further calls', async () => {
  for (const result of [{}, { status: 200 }, { status: 200, token: {} }, { status: 300, token: 'custom' }]) {
    const { adapter, calls } = mockFetch([response({ result })]);
    await assert.rejects(adapter.loginPhone('+84901234567', 'password'), { code: 'UPSTREAM_PROTOCOL', operation: 'loginPhone' });
    assert.equal(calls.length, 1);
  }
  for (const identity of [{}, { idToken: 'id', expiresIn: '3600' }, { idToken: 'id', refreshToken: 'refresh', expiresIn: 0 }]) {
    const { adapter, calls } = mockFetch([response({ result: { status: 200, token: 'custom' } }), response(identity)]);
    await assert.rejects(adapter.loginPhone('+84901234567', 'password'), { code: 'UPSTREAM_PROTOCOL', operation: 'phoneTokenExchange' });
    assert.equal(calls.length, 2);
  }
});

test('phone identity must match one confirmed lookup account, with no fallback to JWT claims', async () => {
  for (const lookup of [{}, { users: [] }, { users: [{ displayName: 'No UID' }] },
    { users: [{ localId: 'uid' }, { localId: 'other' }] }, { users: [{ localId: 'different-from-exchange' }] }]) {
    const { adapter, calls } = mockFetch([
      response({ result: { status: 200, token: 'custom' } }),
      response({ idToken: 'server-issued-id', refreshToken: 'refresh', localId: 'uid', expiresIn: '3600' }), response(lookup),
    ]);
    await assert.rejects(adapter.loginPhone('+84901234567', 'password'), { code: 'UPSTREAM_PROTOCOL', operation: 'phoneAccountLookup' });
    assert.equal(calls.length, 3);
  }
  const disabled = mockFetch([
    response({ result: { status: 200, token: 'custom' } }),
    response({ idToken: 'id', refreshToken: 'refresh', expiresIn: '3600' }),
    response({ users: [{ localId: 'disabled-uid', disabled: true }] }),
  ]);
  await assert.rejects(disabled.adapter.loginPhone('+84901234567', 'password'), { code: 'ACCOUNT_DISABLED', status: 403 });
});

test('refresh uses the refresh-token form and retains the profile server-side', async () => {
  const { adapter, calls } = mockFetch([response({ id_token: 'new-id', refresh_token: 'rotated', user_id: 'me', expires_in: '1800' })]);
  const result = await adapter.refresh({ ...session, profile: { uid: 'me', name: 'My name' } });
  assert.equal(result.idToken, 'new-id');
  assert.equal(result.refreshToken, 'rotated');
  assert.equal(result.profile.name, 'My name');
  assert.deepEqual(Object.fromEntries(new URLSearchParams(calls[0].body)), {
    grant_type: 'refresh_token', refresh_token: 'test-refresh',
  });
  assert.equal(calls[0].headers['Content-Type'], 'application/x-www-form-urlencoded');
});

test('invalid credentials yield a typed error without raw response or credentials', async () => {
  const { adapter } = mockFetch([response({ error: { message: 'INVALID_LOGIN_CREDENTIALS password=secret' } }, 400)]);
  await assert.rejects(adapter.login('me@example.test', 'secret'), error => {
    assert.ok(error instanceof LocketError);
    assert.equal(error.code, 'AUTH_INVALID');
    assert.equal(error.status, 401);
    assert.equal(error.upstreamStatus, 400);
    assert.doesNotMatch(JSON.stringify(error), /secret|me@example|INVALID_LOGIN_CREDENTIALS/);
    return true;
  });
});

test('Google ErrorInfo API-key restrictions are configuration errors, without leaking metadata', async () => {
  for (const reason of ['API_KEY_IOS_APP_BLOCKED', 'API_KEY_SERVICE_BLOCKED', 'API_KEY_HTTP_REFERRER_BLOCKED']) {
    const { adapter, calls } = mockFetch([response({ error: {
      code: 403, status: 'PERMISSION_DENIED', message: 'The caller is not permitted.',
      details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason, domain: 'googleapis.com',
        metadata: { consumer: 'projects/private-project', service: 'identitytoolkit.googleapis.com',
          'debug-email': 'private@example.test', credential: 'do-not-serialize-this' } }],
    } }, 403)]);
    await assert.rejects(adapter.login('private@example.test', 'private-password'), error => {
      assert.equal(error.code, 'INTEGRATION_CONFIG');
      assert.equal(error.status, 503);
      assert.equal(error.upstreamStatus, 403);
      assert.equal(error.operation, 'login');
      assert.doesNotMatch(JSON.stringify(error), /private-project|private@example|private-password|do-not-serialize|googleapis/);
      return true;
    });
    assert.equal(calls.length, 1, 'a restricted key must not trigger a retry with a different client identity');
    assert.equal(calls[0].headers['X-Ios-Bundle-Identifier'], LOCKET_FIREBASE_APP_BUNDLE_ID);
  }
});

test('unrecognized Google ErrorInfo reasons retain a generic denial without serializing details', async () => {
  const { adapter } = mockFetch([response({ error: { status: 'PERMISSION_DENIED', message: 'Permission denied.',
    details: [null, { '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'UNKNOWN_POLICY',
      metadata: { account: 'private@example.test', credential: 'sensitive-detail' } }],
  } }, 403)]);
  await assert.rejects(adapter.login('private@example.test', 'private-password'), error => {
    assert.equal(error.code, 'ACCESS_DENIED');
    assert.doesNotMatch(JSON.stringify(error), /private@example|private-password|sensitive-detail|UNKNOWN_POLICY/);
    return true;
  });
});

test('App Check failures are exposed instead of adding a token or retrying', async () => {
  const { adapter, calls } = mockFetch([response({ result: { status: 403, errors: ['Invalid App Check token'] } })]);
  await assert.rejects(adapter.profile(session), { code: 'APP_CHECK_REQUIRED', status: 403 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].headers['X-Firebase-AppCheck'], undefined);
});

test('the observed Firebase service denial is distinct from bad credentials or App Check', async () => {
  const blocked = response({ error: {
    code: 403, message: 'Permission denied on the service.', status: 'PERMISSION_DENIED',
    details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'ACCESS_DENIED',
      domain: 'googleapis.com', metadata: { service: 'identitytoolkit.googleapis.com' } }],
  } }, 403);
  const { adapter, calls } = mockFetch([blocked]);
  await assert.rejects(adapter.login('owner@example.test', 'private-password'), error => {
    assert.equal(error.code, 'AUTH_SERVICE_DENIED');
    assert.equal(error.status, 503);
    assert.equal(error.upstreamStatus, 403);
    assert.doesNotMatch(JSON.stringify(error), /owner@example|private-password|metadata/);
    return true;
  });
  assert.equal(calls.length, 1);
});

test('connection preflight sends empty JSON, reports denial and never attempts account login', async () => {
  const { adapter, calls } = mockFetch([response({ error: {
    message: 'Permission denied on the service.', status: 'PERMISSION_DENIED',
    details: [{ reason: 'ACCESS_DENIED' }],
  } }, 403)]);
  assert.deepEqual(await adapter.checkAuthConfiguration(), {
    state: 'blocked', code: 'AUTH_SERVICE_DENIED', loginVerified: false,
    message: 'Kết nối đăng nhập Locket đang bị máy chủ từ chối. Chưa cần nhập lại mật khẩu.',
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body, '{}');
  assert.equal(calls[0].headers.Authorization, undefined);
  assert.equal(calls[0].headers['X-Firebase-AppCheck'], undefined);
});

test('missing account input only proves service reachability, not successful account login', async () => {
  const { adapter, calls } = mockFetch([response({ error: { message: 'MISSING_EMAIL' } }, 400)]);
  const connection = await adapter.checkAuthConfiguration();
  assert.equal(connection.state, 'reachable');
  assert.equal(connection.loginVerified, false);
  assert.equal(calls.length, 1);
});

test('callable HTTP-200 inner failures and non-JSON denial are not treated as success', async () => {
  const first = mockFetch([response({ result: { status: 401, errors: ['Please sign in'] } })]);
  await assert.rejects(first.adapter.profile(session), { code: 'AUTH_EXPIRED', status: 401 });
  const second = mockFetch([new Response('<html>blocked</html>', { status: 403 })]);
  await assert.rejects(second.adapter.profile(session), { code: 'ACCESS_DENIED', status: 403 });
});

test('rate limits, malformed sessions and transport failures have distinct errors', async () => {
  await assert.rejects(mockFetch([response({ error: { message: 'TOO_MANY_ATTEMPTS_TRY_LATER' } }, 400)]).adapter.login('a@b.test', 'x'),
    { code: 'RATE_LIMITED', status: 429, retryable: true });
  await assert.rejects(mockFetch([response({ idToken: 'id', refreshToken: 'r', localId: 'u' })]).adapter.login('a@b.test', 'x'),
    { code: 'UPSTREAM_PROTOCOL' });
  await assert.rejects(mockFetch([response(null)]).adapter.login('a@b.test', 'x'),
    { code: 'UPSTREAM_PROTOCOL' });
  await assert.rejects(mockFetch([new TypeError('fetch failed with private details')]).adapter.profile(session),
    { code: 'NETWORK_ERROR', retryable: true });
});

test('profile strips unrelated fields and rejects non-HTTPS avatar URLs', async () => {
  const { adapter } = mockFetch([response({ result: { status: 200, data: { uid: 'me', first_name: 'An',
    last_name: 'Nguyen', username: 'an', profile_picture_url: 'javascript:bad', private_field: 'unused' } } })]);
  assert.deepEqual(await adapter.profile(session), { uid: 'me', name: 'An Nguyen', username: 'an', avatarUrl: null });
});

test('friends follows Firestore pages and enriches only listed friend UIDs', async () => {
  const { adapter, calls } = mockFetch([
    response({ documents: [{ name: 'users/me/friends/a', fields: { user: { stringValue: 'a' } } }], nextPageToken: 'next' }),
    response({ documents: [{ name: 'users/me/friends/b' }] }),
    response({ result: { status: 200, data: [{ uid: 'a', first_name: 'An' }, { uid: 'b', username: 'Binh' }, { uid: 'other', first_name: 'Unexpected' }] } }),
  ]);
  const result = await adapter.friends(session);
  assert.deepEqual(result.friends.map(friend => [friend.uid, friend.name]), [['a', 'An'], ['b', 'Binh']]);
  assert.match(calls[1].url, /pageToken=next/);
  assert.deepEqual(JSON.parse(calls[2].body), { data: { user_uids: ['a', 'b'] } });
});

test('68 friends resolve by ID across mixed profile formats, without individual requests', async () => {
  const ids = Array.from({ length: 68 }, (_, i) => 'friend' + i);
  const rows = ids.map((uid, index) => ({
    [index % 2 ? 'user_uid' : 'localId']: uid,
    [['display_name', 'name', 'full_name'][index % 3]]: 'Bạn ' + index,
    [index % 2 ? 'avatarUrl' : 'profilePictureUrl']: 'https://example.test/' + uid + '.jpg',
  }));
  const { adapter, calls } = mockFetch([
    response({ documents: ids.map(uid => ({ name: 'users/me/friends/' + uid })) }),
    ...[0, 20, 40, 60].map(offset => {
      const users = rows.slice(offset, offset + 20).reverse();
      return response({ result: { data: offset === 20 ? users : { users } } });
    }),
  ]);
  const { friends, warnings } = await adapter.friends(session);
  assert.deepEqual(friends, ids.map((uid, index) => ({
    uid, name: 'Bạn ' + index, username: '', avatarUrl: 'https://example.test/' + uid + '.jpg',
  })));
  assert.equal(warnings, undefined);
  assert.equal(calls.length, 5);
});

test('membership-only reads still follow all pages, exclude removed IDs and skip every profile call', async () => {
  const { adapter, calls } = mockFetch([
    response({ documents: [{ name: 'users/me/friends/a' }], nextPageToken: 'more' }),
    response({ documents: [{ name: 'users/me/friends/b' }, { name: 'users/me/friends/c' }] }),
  ]);
  const result = await adapter.friends(session, { includeProfiles: false, knownProfiles: [{ id: 'removed', name: 'Old' }] });
  assert.deepEqual(result.friends.map(friend => friend.uid), ['a', 'b', 'c']);
  assert.equal(result.warnings, undefined);
  assert.equal(calls.length, 2);
  assert.match(calls[1].url, /pageToken=more/);
});

test('typed public friend fields survive rate limits and conflicting IDs cannot supply names', async () => {
  const { adapter, calls } = mockFetch([
    response({ documents: [
      { name: 'users/me/friends/a', fields: { first_name: { stringValue: 'An' }, lastName: { stringValue: 'Nguyễn' },
        profile_picture_url: { stringValue: 'https://example.test/an.jpg' }, email: { stringValue: 'private' } } },
      { name: 'users/me/friends/b', fields: { profile: { mapValue: { fields: {
        user_uid: { stringValue: 'b' }, display_name: { stringValue: 'Bình' }, avatar: { stringValue: 'http://example.test/b' },
      } } } } },
      { name: 'users/me/friends/c', fields: { user: { mapValue: { fields: {
        uid: { stringValue: 'other' }, display_name: { stringValue: 'Wrong' },
      } } } } },
    ] }),
    response({ result: { status: 429, errors: ['Rate limited'] } }),
  ]);
  const result = await adapter.friends(session);
  assert.deepEqual(result.friends[0], { uid: 'a', name: 'An Nguyễn', username: '', avatarUrl: 'https://example.test/an.jpg' });
  assert.equal(result.friends[1].name, 'Bình');
  assert.equal(result.friends[1].avatarUrl, null);
  assert.equal(result.friends[2].name, 'Bạn Locket');
  assert.equal(calls.length, 2);
});

test('batch and single responses reject conflicting aliases and preserve previously supplied avatar', async () => {
  const { adapter } = mockFetch([
    response({ documents: [{ name: 'users/me/friends/a' }, { name: 'users/me/friends/b' }] }),
    response({ result: { data: [{ uid: 'a', localId: 'b', name: 'Wrong' }, { user_uid: 'b', avatarUrl: 'https://example.test/b' }] } }),
    response({ result: { data: { user_uid: 'other', name: 'Wrong' } } }),
    response({ result: { data: { localId: 'b', name: 'Bình' } } }),
  ]);
  const { friends, warnings } = await adapter.friends(session);
  assert.equal(friends[0].name, 'Bạn Locket');
  assert.deepEqual(friends[1], { uid: 'b', name: 'Bình', username: '', avatarUrl: 'https://example.test/b' });
  assert.ok(warnings.some(warning => warning.code === 'UPSTREAM_PROTOCOL'));
});

test('feed retains explicit author metadata and discards mismatched or unsupported profile fields', async () => {
  const { adapter } = mockFetch([response({ result: { data: [
    { user: { user_uid: 'a', first_name: 'An', last_name: 'Nguyễn', profilePictureUrl: 'https://example.test/an', email: 'private' } },
    { user: 'b', user_name: 'Bình', user_avatar_url: 'https://example.test/b' },
    { user_uid: 'c', user: { uid: 'other', name: 'Wrong', avatarUrl: 'https://example.test/other' } },
  ] } })]);
  const { moments } = await adapter.feed(session);
  assert.deepEqual(moments.map(item => [item.userId, item.userName, item.avatar]), [
    ['a', 'An Nguyễn', 'https://example.test/an'], ['b', 'Bình', 'https://example.test/b'], [null, '', undefined],
  ]);
  assert.doesNotMatch(JSON.stringify(moments), /private|Wrong|other/);
});

test('friend-list denial is fatal, while profile enrichment failure is an explicit warning', async () => {
  await assert.rejects(mockFetch([response({ error: { message: 'PERMISSION_DENIED' } }, 403)]).adapter.friends(session),
    { code: 'ACCESS_DENIED' });
  const { adapter } = mockFetch([
    response({ documents: [{ name: 'users/me/friends/a' }] }),
    response({ result: { status: 429, errors: ['Too many requests'] } }),
  ]);
  const result = await adapter.friends(session);
  assert.equal(result.friends[0].uid, 'a');
  assert.equal(result.warnings[0].code, 'RATE_LIMITED');
});

test('feed normalizes media/timestamps without manufacturing history cursors', async () => {
  const { adapter, calls } = mockFetch([response({ result: { status: 200, sync_token: 'sync-next', data: [
    { canonical_uid: 'moment', user: 'friend', thumbnail_url: 'https://example.test/img.jpg',
      date: { _seconds: 1_700_000_000, _nanoseconds: 0 }, overlays: [{ overlay_type: 'caption', alt_text: 'Xin chào' }] },
  ] } })]);
  const result = await adapter.feed(session, { limit: 10, cursor: 'sync-before' });
  assert.equal(result.cursor, 'sync-next');
  assert.equal(result.hasMore, false);
  assert.deepEqual(result.moments[0], { id: 'moment', userId: 'friend', userName: '', caption: 'Xin chào',
    imageUrl: 'https://example.test/img.jpg', videoUrl: null, createdAt: '2023-11-14T22:13:20.000Z' });
  const sent = JSON.parse(calls[0].body).data;
  assert.equal(sent.sync_token, 'sync-before');
  assert.equal(sent.last_fetch, undefined);
  const unchanged = mockFetch([response({ result: { status: 304, data: [] } })]);
  assert.deepEqual(await unchanged.adapter.feed(session), { moments: [], cursor: null, hasMore: false });
});

test('publishing requires selected recipients and a small JPEG before network activity', async () => {
  const { adapter, calls } = mockFetch([]);
  await assert.rejects(adapter.publishImage(session, { bytes: jpeg, recipients: [] }), { code: 'INVALID_INPUT' });
  await assert.rejects(adapter.publishImage(session, { bytes: new Uint8Array(MAX_IMAGE_BYTES + 1), recipients: ['a'] }), { code: 'INVALID_INPUT' });
  assert.equal(calls.length, 0);
});

test('image publish preserves more than 100 explicit recipients in a single Locket post', async () => {
  const recipients = Array.from({ length: 150 }, (_, index) => `friend-${index}`);
  const { adapter, calls } = mockFetch([
    response({}, 200, { 'x-goog-upload-url': 'https://firebasestorage.googleapis.com/upload/session' }),
    response({ downloadTokens: 'storage-issued' }),
    response({ result: { status: 200, data: { canonical_uid: 'all-friends-moment' } } }),
  ]);
  const result = await adapter.publishImage(session, { bytes: jpeg, recipients });
  assert.equal(result.moment.id, 'all-friends-moment');
  const posts = calls.filter(call => new URL(call.url).pathname === '/postMomentV2');
  assert.equal(posts.length, 1);
  const sent = JSON.parse(posts[0].body).data;
  assert.deepEqual(sent.recipients, recipients);
  assert.equal(sent.sent_to_all, false);
  assert.equal(sent.sent_to_self_only, false);
});

test('image publish uploads bytes, uses the returned media token and never broadcasts', async () => {
  const { adapter, calls } = mockFetch([
    response({}, 200, { 'x-goog-upload-url': 'https://firebasestorage.googleapis.com/upload/session' }),
    response({ downloadTokens: 'storage-issued' }),
    response({ result: { status: 200, data: { canonical_uid: 'new-moment' } } }),
  ]);
  const result = await adapter.publishImage(session, { bytes: jpeg, caption: 'Hello', recipients: ['a', 'a', 'b'] });
  assert.equal(result.moment.id, 'new-moment');
  assert.match(result.moment.imageUrl, /token=storage-issued$/);
  const uploadStart = new URL(calls[0].url);
  const uploadMetadata = JSON.parse(calls[0].body);
  assert.equal(uploadStart.pathname, `/v0/b/locket-img/o/${encodeURIComponent(uploadMetadata.name)}`);
  assert.equal(uploadStart.searchParams.get('uploadType'), 'resumable');
  assert.equal(uploadStart.searchParams.get('name'), uploadMetadata.name);
  assert.match(uploadMetadata.name, /^users\/me\/moments\/thumbnails\/[a-f0-9]{20}\.jpg$/);
  assert.equal(calls[0].headers['X-Goog-Upload-Content-Type'], 'image/jpeg');
  assert.equal(calls[0].headers['X-Goog-Upload-Content-Length'], String(jpeg.length));
  assert.equal(calls[0].headers.Authorization, 'Firebase test-id');
  assert.equal(calls[1].method, 'PUT');
  assert.equal(calls[1].headers['X-Goog-Upload-Command'], 'upload, finalize');
  assert.equal(calls[1].body, jpeg);
  assert.equal(calls[1].headers.Authorization, 'Firebase test-id');
  const sent = JSON.parse(calls[2].body).data;
  assert.deepEqual(sent.recipients, ['a', 'b']);
  assert.equal(sent.sent_to_all, false);
  assert.equal(sent.sent_to_self_only, false);
  assert.equal(sent.overlays[0].data.text, 'Hello');
  assert.equal(calls[0].headers['X-Ios-Bundle-Identifier'], undefined);
  assert.equal(calls[0].headers['X-Firebase-GMPID'], LOCKET_STORAGE_HEADERS['X-Firebase-GMPID']);
  assert.equal(calls[0].headers['X-Firebase-Storage-Version'], 'ios/12.12.1');
  assert.equal(calls[0].headers['X-Client-Version'], 'iOS/FirebaseSDK/10.23.1/FirebaseCore-iOS');
  for (const request of calls) assert.equal(request.headers['X-Ios-Bundle-Identifier'], undefined);
});

const reservedPath = 'users/me/moments/thumbnails/0123456789abcdef0123.jpg';
const objectUrl = `https://firebasestorage.googleapis.com/v0/b/locket-img/o/${encodeURIComponent(reservedPath)}`;
const storedImage = { storagePath: reservedPath, downloadUrl: `${objectUrl}?alt=media&token=media-issued` };

test('pre-upload saves the reserved JPEG privately without creating a Locket moment', async () => {
  const { adapter, calls } = mockFetch([
    response({}, 200, { 'x-goog-upload-url': 'https://firebasestorage.googleapis.com/upload/session' }),
    response({ downloadTokens: 'media-issued' }),
  ]);
  const asset = await adapter.uploadImageAsset(session, { bytes: jpeg, objectPath: reservedPath });
  assert.deepEqual(asset, storedImage);
  assert.equal(calls.length, 2);
  const start = JSON.parse(calls[0].body);
  assert.equal(start.name, reservedPath);
  assert.deepEqual(start.metadata, { visibility: 'private', creator: 'me' });
  assert.equal(start.cacheControl, 'private, no-store');
  assert.equal(calls[1].method, 'PUT');
  assert.equal(calls[1].body, jpeg);
});

test('scheduled publish sends the stored URL and checksum directly to postMomentV2 exactly once', async () => {
  const { adapter, calls } = mockFetch([response({ result: { status: 200, data: { canonical_uid: 'scheduled' } } })]);
  const md5 = 'a0123456789bcdefa0123456789bcdef';
  const result = await adapter.publishImageUrl(session, { ...storedImage, caption: 'Later', recipients: ['a', 'a', 'b'], md5 });
  assert.equal(result.moment.id, 'scheduled');
  assert.equal(result.moment.imageUrl, storedImage.downloadUrl);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.locketcamera.com/postMomentV2');
  assert.equal(calls[0].method, 'POST');
  const sent = JSON.parse(calls[0].body).data;
  assert.equal(sent.thumbnail_url, storedImage.downloadUrl);
  assert.equal(sent.md5, md5);
  assert.equal(sent.caption, 'Later');
  assert.deepEqual(sent.recipients, ['a', 'b']);
  assert.equal(sent.sent_to_all, false);
});

test('storage operations require the authenticated owner and matching object metadata before any request', async () => {
  const { adapter, calls } = mockFetch([]);
  const other = { ...session, localId: 'other' };
  for (const [auth, code] of [[null, 'AUTH_REQUIRED'], [other, 'INVALID_INPUT']]) {
    await assert.rejects(adapter.uploadImageAsset(auth, { bytes: jpeg, objectPath: reservedPath }), { code });
    await assert.rejects(adapter.deleteStorageAsset(auth, { storagePath: reservedPath }), { code });
    await assert.rejects(adapter.publishImageUrl(auth, { ...storedImage, recipients: ['a'] }), { code });
  }
  const mismatch = { ...storedImage, storagePath: reservedPath.replace('0123.jpg', '0124.jpg') };
  await assert.rejects(adapter.deleteStorageAsset(session, mismatch), { code: 'INVALID_INPUT' });
  await assert.rejects(adapter.publishImageUrl(session, { ...mismatch, recipients: ['a'] }), { code: 'INVALID_INPUT' });
  assert.equal(calls.length, 0);
});

test('storage cleanup treats a missing object as deleted and preserves an explicit permission failure', async () => {
  const { adapter, calls } = mockFetch([
    new Response(null, { status: 204 }),
    response({ error: { message: 'Not found' } }, 404),
    response({ error: { message: 'Permission denied' } }, 403),
  ]);
  assert.equal(await adapter.deleteStorageAsset(session, storedImage), true);
  assert.equal(await adapter.deleteStorageAsset(session, { storagePath: reservedPath }), true);
  await assert.rejects(adapter.deleteStorageAsset(session, storedImage), {
    code: 'STORAGE_DELETE_FAILED', operation: 'storageDelete', upstreamStatus: 403,
  });
  assert.equal(calls.length, 3);
  for (const request of calls) {
    assert.equal(request.method, 'DELETE');
    assert.equal(request.url, objectUrl);
    assert.equal(request.headers.Authorization, 'Firebase test-id');
  }
});

test('upload rejects untrusted redirect hosts and missing issued download tokens', async () => {
  const first = mockFetch([response({}, 200, { 'x-goog-upload-url': 'https://untrusted.example/upload' })]);
  await assert.rejects(first.adapter.publishImage(session, { bytes: jpeg, recipients: ['a'] }), { code: 'UPSTREAM_PROTOCOL' });
  assert.equal(first.calls.length, 1);
  const second = mockFetch([
    response({}, 200, { 'x-goog-upload-url': 'https://firebasestorage.googleapis.com/upload' }), response({}), response({}),
  ]);
  await assert.rejects(second.adapter.publishImage(session, { bytes: jpeg, recipients: ['a'] }), { code: 'UPSTREAM_PROTOCOL' });
  assert.equal(second.calls.length, 3);
  assert.equal(second.calls[2].method, 'GET');
  assert.equal(second.calls[2].headers.Authorization, 'Firebase test-id');
  assert.ok(!second.calls.some(call => call.url.endsWith('/postMomentV2')));
});

test('image upload reads its exact object metadata when finalize omits the issued token', async () => {
  const { adapter, calls } = mockFetch([
    response({}, 200, { 'x-goog-upload-url': 'https://firebasestorage.googleapis.com/upload' }),
    response({}), response({ downloadTokens: 'metadata-issued,second' }),
    response({ result: { status: 200, data: { canonical_uid: 'new-moment' } } }),
  ]);
  const result = await adapter.publishImage(session, { bytes: jpeg, recipients: ['friend'] });
  const path = JSON.parse(calls[0].body).name;
  assert.equal(calls[2].url, `https://firebasestorage.googleapis.com/v0/b/locket-img/o/${encodeURIComponent(path)}`);
  assert.equal(calls[2].method, 'GET');
  assert.equal(calls[2].headers.Authorization, 'Firebase test-id');
  assert.match(result.moment.imageUrl, /token=metadata-issued$/);
  assert.equal(calls.filter(call => call.url.endsWith('/postMomentV2')).length, 1);
});

test('uncertain publish response does not trigger an automatic duplicate send', async () => {
  const { adapter, calls } = mockFetch([
    response({}, 200, { 'x-goog-upload-url': 'https://firebasestorage.googleapis.com/upload' }),
    response({ downloadTokens: 'issued' }), new TypeError('connection reset after submit'),
  ]);
  await assert.rejects(adapter.publishImage(session, { bytes: jpeg, recipients: ['a'] }), { code: 'PUBLISH_UNCONFIRMED' });
  assert.equal(calls.length, 3);
});

test('only an explicitly configured App Check token is attached', async () => {
  let sent;
  const adapter = new LocketAdapter({ appCheckToken: 'operator-provided-test-value', fetchImpl: async (_url, options) => {
    sent = options; return response({ result: { status: 200, data: { uid: 'me' } } });
  } });
  await adapter.profile(session);
  assert.equal(sent.headers['X-Firebase-AppCheck'], 'operator-provided-test-value');
  assert.equal(sent.headers['X-Client-Version'], undefined);
  assert.equal(sent.headers['X-Firebase-GMPID'], undefined);
});

for (const appCheckToken of [undefined, 'operator-provided-test-value']) {
  test(`auth and session requests ${appCheckToken ? 'attach the configured' : 'omit an unconfigured'} App Check token`, async () => {
    const { adapter, calls } = mockFetch([
      response({ error: { message: 'MISSING_EMAIL' } }, 400),
      response({ idToken: 'id', refreshToken: 'refresh', localId: 'uid', expiresIn: '3600' }),
      response({ id_token: 'new-id', refresh_token: 'new-refresh', user_id: 'uid', expires_in: '3600' }),
      response({ result: { status: 200, data: { uid: 'uid' } } }),
    ], { appCheckToken });
    assert.equal((await adapter.checkAuthConfiguration()).state, 'reachable');
    const signedIn = await adapter.login('owner@example.test', 'test-password');
    const refreshed = await adapter.refresh(signedIn);
    await adapter.profile(refreshed);
    assert.equal(calls.length, 4);
    for (const [index, request] of calls.entries()) {
      assert.equal(request.headers['X-Firebase-AppCheck'], appCheckToken);
      assert.equal(request.headers['X-Ios-Bundle-Identifier'], index < 3 ? LOCKET_FIREBASE_APP_BUNDLE_ID : undefined);
      assert.match(request.headers['User-Agent'], /^Luma\//);
      if (index < 3) assert.equal(request.headers.Authorization, undefined);
    }
    assert.equal(calls[0].body, '{}');
    assert.equal(calls[2].headers['Content-Type'], 'application/x-www-form-urlencoded');
    assert.equal(calls[3].headers.Authorization, 'Bearer new-id');
  });
}

test('auth retains its bundle context and image Storage uses the public iOS resumable context', async () => {
  const { adapter, calls } = mockFetch([
    response({ error: { message: 'MISSING_EMAIL' } }, 400),
    response({ idToken: 'id', refreshToken: 'refresh', localId: 'uid', expiresIn: '3600' }),
    response({ id_token: 'new-id', refresh_token: 'new-refresh', user_id: 'uid', expires_in: '3600' }),
    response({}, 200, { 'x-goog-upload-url': 'https://firebasestorage.googleapis.com/upload/session' }),
    response({ downloadTokens: 'storage-issued' }),
    response({ result: { status: 200, data: { canonical_uid: 'new-moment' } } }),
  ]);
  await adapter.checkAuthConfiguration();
  const signedIn = await adapter.login('owner@example.test', 'test-password');
  const refreshed = await adapter.refresh(signedIn);
  await adapter.publishImage(refreshed, { bytes: jpeg, recipients: ['friend'] });
  assert.equal(calls.length, 6);
  for (const [index, request] of calls.entries()) {
    assert.equal(request.headers['X-Ios-Bundle-Identifier'], index < 3 ? 'com.locket.Locket' : undefined);
    if (index === 3 || index === 4) assert.equal(request.headers['User-Agent'], LOCKET_STORAGE_HEADERS['User-Agent']);
    else assert.match(request.headers['User-Agent'], /^Luma\//);
    assert.equal(request.headers['X-Firebase-AppCheck'], undefined);
  }
  assert.deepEqual(JSON.parse(calls[0].body), {});
  assert.equal(JSON.parse(calls[1].body).clientType, undefined);
  assert.deepEqual(Object.fromEntries(new URLSearchParams(calls[2].body)), {
    grant_type: 'refresh_token', refresh_token: 'refresh',
  });
  assert.equal(calls[4].method, 'PUT');
  assert.equal(calls[4].headers.Authorization, 'Firebase new-id');
});


test('friend hydration continues after a failed batch and fills missing real profiles', async () => {
  const ids = Array.from({length:21}, (_, i) => `friend${i}`);
  const {adapter, calls} = mockFetch([
    response({documents: ids.map(uid => ({name:`users/me/friends/${uid}`}))}),
    response({error:{message:'PERMISSION_DENIED'}},403),
    response({result:{data:[{uid:ids[20],first_name:'Mai',username:'mai',profile_picture_url:'https://example.test/mai.jpg'}]}}),
    ...ids.slice(0,8).map(uid => response({result:{data:{uid,first_name:'An',username:uid,profile_picture_url:'https://example.test/an.jpg'}}})),
  ]);
  const result = await adapter.friends(session);
  assert.equal(result.friends[20].name, 'Mai');
  assert.equal(result.friends[0].username, 'friend0');
  assert.match(calls[2].url,/fetchUsers$/);
  assert.match(calls[3].url,/fetchUserV2$/);
  assert.deepEqual(JSON.parse(calls[3].body),{data:{user_uid:'friend0'}});
  assert.equal(result.warnings.at(-1).code,'FRIEND_PROFILES_INCOMPLETE');
  assert.equal(calls.length,11,'fallback work is bounded');
});

test('empty friend batch responses hydrate via profile endpoint and rate limits stop extra calls', async () => {
  const {adapter,calls} = mockFetch([
    response({documents:[{name:'users/me/friends/a'},{name:'users/me/friends/b'}]}),
    response({result:{data:[]}}),
    response({result:{data:{uid:'a',first_name:'An',username:'an'}}}),
    response({result:{status:429,errors:['Too many requests']}}),
  ]);
  const result = await adapter.friends(session);
  assert.equal(result.friends[0].name,'An'); assert.equal(calls.length,4);
  assert.ok(result.warnings.some(w=>w.code==='RATE_LIMITED'));
  assert.equal(result.warnings.at(-1).code,'FRIEND_PROFILES_INCOMPLETE');
});

test('cached friend identities advance profile fallback while current membership remains authoritative', async () => {
  const ids = Array.from({length:10}, (_, index) => `friend${index}`);
  const {adapter, calls} = mockFetch([
    response({documents:ids.map(uid => ({name:`users/me/friends/${uid}`}))}), response({result:{data:[]}}),
    ...ids.slice(0,8).map(uid => response({result:{data:{uid,first_name:'Real',username:uid}}})),
    response({documents:ids.map(uid => ({name:`users/me/friends/${uid}`}))}), response({result:{data:[{uid:ids[0]}]}}),
    ...ids.slice(8).map(uid => response({result:{data:{uid,first_name:'New',username:uid}}})),
  ]);
  const first = await adapter.friends(session);
  const knownProfiles = [...first.friends, {uid:'removed',name:'Former friend',username:'removed'}];
  const next = await adapter.friends(session, {knownProfiles});
  assert.deepEqual(calls.slice(12).map(call => JSON.parse(call.body).data.user_uid),ids.slice(8));
  assert.equal(next.friends[0].name,'Real', 'a partial response must not erase cached real metadata');
  assert.equal(next.friends[9].name,'New');
  assert.deepEqual(next.friends.map(friend => friend.uid),ids, 'cached former friends are excluded');
  assert.equal(next.warnings,undefined);
});

test('friend reads and hydration share one deadline below the session request timeout', async t => {
  let clock = 0;
  const timeouts = [], budgets = new WeakMap(), ids = Array.from({length:200}, (_, index) => `friend${index}`);
  t.mock.method(Date,'now',() => clock);
  t.mock.method(AbortSignal,'timeout',milliseconds => {
    const signal = new AbortController().signal; budgets.set(signal,milliseconds); return signal;
  });
  const adapter = new LocketAdapter({fetchImpl:async (url,{signal}) => {
    const budget = budgets.get(signal); timeouts.push(budget);
    if (String(url).includes('/friends?')) {
      clock += 1_000;
      return response({documents:ids.map(uid => ({name:`users/me/friends/${uid}`}))});
    }
    clock += budget;
    throw Object.assign(new Error('Synthetic timeout'),{name:'TimeoutError'});
  }});
  const result = await adapter.friends(session);
  assert.equal(result.friends.length,ids.length);
  assert.equal(clock,20_000);
  assert.deepEqual(timeouts,[8_000,8_000,4_000,3_000,3_000,1_000]);
  assert.equal(result.warnings.at(-1).code,'FRIEND_PROFILES_INCOMPLETE');
});

test('an incomplete friendship pagination deadline fails without returning a partial recipient list', async t => {
  let clock = 0, calls = 0;
  const timeouts = [];
  t.mock.method(Date,'now',() => clock);
  const adapter = new LocketAdapter();
  adapter.request = async (_url,{timeoutMs,operation}) => {
    assert.equal(operation,'friends'); timeouts.push(timeoutMs); calls++; clock += timeoutMs;
    return {data:{documents:[{name:`users/me/friends/friend${calls}`}],nextPageToken:`page${calls}`}};
  };
  await assert.rejects(adapter.friends(session),{code:'UPSTREAM_TIMEOUT',operation:'friends'});
  assert.equal(clock,20_000);
  assert.deepEqual(timeouts,[8_000,8_000,4_000]);
});

test('friend profile fallback stops on expired auth and rejects a profile for another UID', async () => {
  const expired = mockFetch([
    response({documents:[{name:'users/me/friends/a'}]}), response({result:{data:[]}}),
    response({error:{message:'TOKEN_EXPIRED'}},401),
  ]);
  await assert.rejects(expired.adapter.friends(session),error => error.status === 401);
  assert.equal(expired.calls.length,3);
  const wrong = mockFetch([
    response({documents:[{name:'users/me/friends/a'}]}), response({result:{data:[]}}),
    response({result:{data:{uid:'another-user',first_name:'Wrong profile'}}}),
  ]);
  const result = await wrong.adapter.friends(session);
  assert.equal(result.friends[0].uid,'a');
  assert.equal(result.friends[0].name,'Bạn Locket');
  assert.ok(result.warnings.some(warning => warning.code === 'UPSTREAM_PROTOCOL'));
});

test('photo publishing accepts issued firebaseStorageDownloadTokens in exact object metadata', async () => {
  const { adapter, calls } = mockFetch([
    response({}, 200, { 'x-goog-upload-url': 'https://firebasestorage.googleapis.com/upload' }),
    response({}), response({ metadata: { firebaseStorageDownloadTokens: 'custom-issued,second' } }),
    response({ result: { data: { canonical_uid: 'metadata-moment' } } }),
  ]);
  const result = await adapter.publishImage(session, { bytes: jpeg, recipients: ['friend'] });
  assert.match(result.moment.imageUrl, /token=custom-issued$/);
  assert.equal(calls[2].method, 'GET');
  assert.equal(new URL(calls[2].url).pathname, new URL(calls[0].url).pathname);
  assert.equal(JSON.parse(calls[3].body).data.thumbnail_url, result.moment.imageUrl);
});

test('styled image publish sends the exact native gradient and emoji metadata without duplicating the emoji', async () => {
  const { adapter, calls } = mockFetch([
    response({}, 200, { 'x-goog-upload-url': 'https://firebasestorage.googleapis.com/upload/session' }),
    response({ downloadTokens: 'storage-issued' }),
    response({ result: { status: 200, data: { canonical_uid: 'styled-moment' } } }),
  ]);
  const caption = '💖 Yêu bản thân mỗi ngày 🌸';
  const result = await adapter.publishImage(session, { bytes: jpeg, caption, recipients: ['friend'],
    captionStyle: { text: 'Yêu bản thân mỗi ngày 🌸', emoji: '💖', colors: ['#ff758c', '#ff7eb3'], textColor: '#ffffff' } });
  assert.equal(calls.length, 3);
  const sent = JSON.parse(calls[2].body).data;
  assert.equal(Object.hasOwn(sent, 'caption'), false, 'a second plain caption must not override the decorative overlay');
  assert.equal(result.moment.caption, caption, 'the returned moment keeps the full caption for the local feed');
  assert.deepEqual(sent.overlays, [{ overlay_type: 'caption', overlay_id: 'caption:miss_you', alt_text: caption,
    data: { type: 'static_content', text: 'Yêu bản thân mỗi ngày 🌸', text_color: '#FFFFFF',
      max_lines: { '@type': 'type.googleapis.com/google.protobuf.Int64Value', value: '1' },
      background: { material_blur: 'regular', colors: ['#FF758C', '#FF7EB3'] }, icon: { data: '💖', type: 'emoji' } } }]);
});

test('invalid native caption styles are rejected before any Storage upload starts', async () => {
  const { adapter, calls } = mockFetch([]);
  const captionStyle = { text: 'Hello', emoji: '💖', colors: ['#ff758c', '#ff7eb3'], textColor: '#ffffff' };
  for (const invalidStyle of [{ ...captionStyle, text: 'Different' }, { ...captionStyle, colors: ['#fff', '#ffffff'] },
    { ...captionStyle, overlay_id: 'caption:review' }, { ...captionStyle, text: '<script>' }]) {
    await assert.rejects(adapter.publishImage(session, { bytes: jpeg, caption: '💖 Hello', captionStyle: invalidStyle, recipients: ['friend'] }), { code: 'INVALID_INPUT' });
  }
  assert.equal(calls.length, 0);
});
