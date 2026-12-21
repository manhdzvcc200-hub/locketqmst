const STORAGE_OPERATIONS = new Set(['uploadStart', 'uploadImage', 'uploadMetadata', 'videoUploadStart', 'videoUploadBytes', 'videoUploadMetadata']);
const PRIVATE_KEY = /^(?:authorization|password|token|idtoken|refreshtoken|accesstoken|appcheck(?:token)?|xfirebaseappcheck|(?:firebasestorage)?downloadtokens?|localid|userid|useruid|uid|email|phonenumber|name|creator|bucket)$/i;
const PRIVATE_FIELD = /(["']?(?:authorization|password|token|id[_-]?token|refresh[_-]?token|access[_-]?token|app[_-]?check(?:[_-]?token)?|x-firebase-appcheck|(?:firebaseStorage)?download[_-]?tokens?|local[_-]?id|user[_-]?(?:id|uid)|uid|email|phone[_-]?number|name|creator|bucket)["']?\s*[:=]\s*)(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s,;<>&]+)/gi;
const REDACTED = '[REDACTED]';
const MAX_BODY_BYTES = 8 * 1024;

/** Server log data only: never attach upstream bodies to browser responses. */
export function storageDiagnostic({ operation, status, body, secrets = [] }) {
  if (!STORAGE_OPERATIONS.has(operation)) return undefined;
  const privateValues = [...new Set(secrets.filter(value => typeof value === 'string' && value.length)
    .flatMap(value => [value, encodeURIComponent(value)]))].sort((a, b) => b.length - a.length);
  function safeText(value) {
    let text = value;
    for (const secret of privateValues) text = text.split(secret).join(REDACTED);
    return text
      .replace(/\b(Bearer|Firebase)\s+[^\s"'<>;,]+/gi, '$1 [REDACTED]')
      .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, REDACTED)
      .replace(/([?&](?:amp;)?(?:token|upload_id|uploadId|access_token|refresh_token|key|name)=)[^&\s"'<>]*/gi, '$1[REDACTED]')
      .replace(/(\/o\/)[^?\s"'<>]+/g, '$1[REDACTED]')
      .replace(/(users(?:\/|%2f))[^/\s?"'<>]+/gi, '$1[REDACTED]')
      .replace(PRIVATE_FIELD, '$1[REDACTED]');
  }
  function safeValue(value) {
    if (typeof value === 'string') return safeText(value);
    if (Array.isArray(value)) return value.map(safeValue);
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, child]) =>
      [key, PRIVATE_KEY.test(key.replace(/[^a-z0-9]/gi, '')) ? REDACTED : safeValue(child)]));
    return value;
  }
  const source = typeof body === 'string' ? body : JSON.stringify(body ?? '');
  let responseBody;
  try { responseBody = JSON.stringify(safeValue(JSON.parse(source))); }
  catch { responseBody = safeText(source); }
  const bytes = Buffer.from(responseBody);
  if (bytes.length > MAX_BODY_BYTES) {
    const suffix = '…[truncated]';
    responseBody = bytes.subarray(0, MAX_BODY_BYTES - Buffer.byteLength(suffix)).toString('utf8').replace(/\uFFFD$/, '') + suffix;
  }
  return { event: 'locket.storage', operation, httpStatus: status, responseBody };
}
