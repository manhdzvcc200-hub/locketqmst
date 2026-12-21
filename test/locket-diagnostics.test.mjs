import test from 'node:test';
import assert from 'node:assert/strict';
import { storageDiagnostic } from '../src/locket-diagnostics.mjs';

test('Storage diagnostics retain HTTP status and Firebase denial details', () => {
  const body = { error: { code: 403, message: 'Permission denied.', status: 'PERMISSION_DENIED',
    details: [{ reason: 'APP_CHECK_TOKEN_INVALID' }] } };
  const diagnostic = storageDiagnostic({ operation: 'uploadStart', status: 403, body: JSON.stringify(body) });
  assert.deepEqual(diagnostic, { event: 'locket.storage', operation: 'uploadStart', httpStatus: 403,
    responseBody: JSON.stringify(body) });
});

test('Storage diagnostics redact credentials, object metadata and tokens nested in JSON', () => {
  const body = { error: { code: 403, message: 'Denied for private-user with Bearer private-id-token',
    details: [{ reason: 'PERMISSION_DENIED', idToken: 'unknown-id-token', refresh_token: 'unknown-refresh',
      'X-Firebase-AppCheck': 'unknown-app-check', authorization: 'unknown-credential' }] },
  name: 'users/private-user/moments/thumbnails/private.jpg', creator: 'private-user', bucket: 'private-bucket',
  downloadTokens: 'private-download-token', metadata: { creator: 'another-user', firebaseStorageDownloadTokens: 'unknown-download-token' },
  mediaUrl: 'https://firebasestorage.googleapis.com/v0/b/locket-img/o/users%2Fprivate-user%2Fprivate.jpg?alt=media&token=unknown-download-token',
  uploadUrl: 'https://firebasestorage.googleapis.com/upload?upload_id=unknown-upload-id',
  quoted: 'refreshToken="extra-secret" name=private-filename',
  note: 'private-refresh-token private-appcheck private-user' };
  const diagnostic = storageDiagnostic({ operation: 'uploadMetadata', status: 403, body: JSON.stringify(body),
    secrets: ['private-id-token', 'private-refresh-token', 'private-appcheck', 'private-user'] });
  assert.doesNotMatch(diagnostic.responseBody,
    /private-|unknown-|another-user|extra-secret/);
  assert.match(diagnostic.responseBody, /PERMISSION_DENIED/);
  assert.equal(JSON.parse(diagnostic.responseBody).error.code, 403);
});

test('Storage diagnostics preserve non-JSON denials while redacting inline authorization and URLs', () => {
  const body = '<html>403 Forbidden: Invalid Firebase private-token; Authorization: Bearer other-token; '
    + 'https://firebasestorage.googleapis.com/upload?upload_id=private-upload&token=private-download '
    + 'creator=private-user bucket=private-bucket</html>';
  const diagnostic = storageDiagnostic({ operation: 'uploadImage', status: 403, body });
  assert.match(diagnostic.responseBody, /403 Forbidden/);
  assert.doesNotMatch(diagnostic.responseBody, /private-|other-token/);
  assert.equal(diagnostic.httpStatus, 403);
});

test('Storage diagnostics redact supplied secrets without changing JSON error field names', () => {
  const diagnostic = storageDiagnostic({ operation: 'uploadStart', status: 401,
    body: JSON.stringify({ error: { code: 401, message: 'me denied', status: 'UNAUTHENTICATED' } }), secrets: ['me'] });
  assert.equal(JSON.parse(diagnostic.responseBody).error.message, '[REDACTED] denied');
});

test('Storage diagnostics retain empty initialization bodies and exclude unrelated operations', () => {
  assert.deepEqual(storageDiagnostic({ operation: 'uploadStart', status: 200, body: '' }), {
    event: 'locket.storage', operation: 'uploadStart', httpStatus: 200, responseBody: '',
  });
  for (const operation of ['login', 'refresh', 'postMomentV2', 'uploadUnknown']) {
    assert.equal(storageDiagnostic({ operation, status: 403, body: 'private' }), undefined);
  }
});

test('Storage diagnostics cap Unicode output at 8 KiB after redaction', () => {
  const diagnostic = storageDiagnostic({ operation: 'uploadImage', status: 500,
    body: 'đ'.repeat(10_000) + 'Bearer private-token' });
  assert.ok(Buffer.byteLength(diagnostic.responseBody) <= 8192);
  assert.match(diagnostic.responseBody, /…\[truncated\]$/);
  assert.doesNotMatch(diagnostic.responseBody, /private-token|\uFFFD/);
});


test('video Storage diagnostics retain the stage and redact Firebase token metadata', () => {
  for (const operation of ['videoUploadStart', 'videoUploadBytes', 'videoUploadMetadata']) {
    const diagnostic = storageDiagnostic({ operation, status: 403, body: JSON.stringify({
      error: { code: 403, status: 'PERMISSION_DENIED' },
      metadata: { firebaseStorageDownloadTokens: 'private-token' },
    }) });
    assert.equal(diagnostic.operation, operation);
    assert.match(diagnostic.responseBody, /PERMISSION_DENIED/);
    assert.doesNotMatch(diagnostic.responseBody, /private-token/);
  }
});
