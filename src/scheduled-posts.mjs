import { randomUUID } from 'node:crypto';
import { storageDownloadUrl } from './locket.mjs';

const error = (code, status, message) => Object.assign(new Error(message), { code, status });
const unavailable = () => error('SCHEDULE_STORE_UNAVAILABLE', 503, 'Chưa truy cập được hàng đợi đăng ảnh.');
const limit = () => error('SCHEDULE_LIMIT', 429, 'Bạn có thể xếp tối đa 20 ảnh đang chờ.');
export const jobView = job => Object.fromEntries(['id', 'batchId', 'position', 'scheduledAt', 'status', 'error', 'publishedId'].filter(key => job[key] !== undefined).map(key => [key, job[key]]));
const batchView = ({ batchId, jobs }) => ({ batchId, jobs: jobs.map(jobView) });

// Explicitly project the RPC payload. Never serialize image bytes or arbitrary
// client-supplied object properties into either queue.
function metadata(uid, { requestId, images, recipients, intervalMinutes, startAt }) {
  return { requestId, recipients, intervalMinutes, startAt, images: images.map(({ uploadId, storagePath, downloadUrl, md5, caption }) => {
    if (typeof uploadId !== 'string' || !/^[a-f0-9]{32}$/.test(md5) || typeof caption !== 'string' || [...caption].length > 200) throw unavailable();
    return { uploadId, storagePath, downloadUrl: storageDownloadUrl(downloadUrl, uid, storagePath), md5, caption };
  }) };
}

export function createMemoryScheduleStore({ now = Date.now } = {}) {
  const jobs = new Map(), batches = new Map(), uploads = new Map();
  const previous = key => {
    const batchId = batches.get(key);
    return batchId && batchView({ batchId, jobs: [...jobs.values()].filter(job => job.batchId === batchId) });
  };
  function checkLimit(uid, n) {
    if ([...jobs.values()].filter(job => job.uid === uid && ['pending', 'publishing'].includes(job.status)).length + n > 20) throw limit();
  }
  function finish(job, outcome) {
    if (['cancelled', 'failed'].includes(outcome.status)) {
      uploads.set(job.id, { id: job.id, uid: job.uid, sessionId: job.sessionId, storagePath: job.storagePath, dueAt: now(), attempts: 0 });
    }
    // A published or uncertain file may be serving a live Locket moment.
    for (const key of ['sessionId', 'claim', 'storagePath', 'downloadUrl', 'md5']) delete job[key];
    Object.assign(job, outcome);
  }
  function expire() {
    for (const job of jobs.values()) {
      if (job.status === 'publishing' && job.claimedAt < now() - 10 * 60_000)
        finish(job, { status: 'uncertain', error: 'Lượt đăng bị gián đoạn. Kiểm tra Locket trước khi xếp lại ảnh.' });
      if (job.status === 'pending' && job.createdAt < now() - 8 * 86400_000)
        finish(job, { status: 'failed', error: 'Lịch đăng đã hết hạn.' });
    }
  }
  return {
    async stage(uid, sessionId, { requestId, files }) {
      const replay = previous(uid + ':' + requestId);
      if (replay) return replay;
      checkLimit(uid, files.length);
      for (const { id, storagePath } of files) {
        uploads.set(id, { id, uid, sessionId, storagePath, dueAt: now() + 10 * 60_000, attempts: 0 });
      }
      return null;
    },
    async enqueue(uid, sessionId, payload) {
      const key = uid + ':' + payload.requestId, replay = previous(key);
      if (replay) return replay;
      checkLimit(uid, payload.images.length);
      const { images, recipients, intervalMinutes, startAt } = metadata(uid, payload);
      const batchId = randomUUID();
      const created = images.map(({ uploadId, ...image }, position) => {
        const stage = uploads.get(uploadId);
        if (!stage || stage.uid !== uid || stage.sessionId !== sessionId || stage.storagePath !== image.storagePath
          || stage.claim || stage.dueAt <= now()) throw unavailable();
        return { id: uploadId, uid, sessionId, batchId, position, status: 'pending', createdAt: now(),
          scheduledAt: new Date(startAt + position * intervalMinutes * 60_000).toISOString(), ...image, recipients };
      });
      if (new Set(created.map(job => job.id)).size !== created.length) throw unavailable();
      batches.set(key, batchId);
      for (const job of created) { jobs.set(job.id, job); uploads.delete(job.id); }
      return batchView({ batchId, jobs: created });
    },
    async list(uid) { return [...jobs.values()].filter(job => job.uid === uid).sort((a, b) => b.scheduledAt.localeCompare(a.scheduledAt)).slice(0, 100).map(jobView); },
    async cancel(uid, id) {
      const job = jobs.get(id);
      if (!job || job.uid !== uid || job.status !== 'pending') return false;
      finish(job, { status: 'cancelled' }); return true;
    },
    async claim() {
      expire();
      const job = [...jobs.values()].filter(job => job.status === 'pending' && Date.parse(job.scheduledAt) <= now()).sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))[0];
      if (!job) return null;
      job.status = 'publishing'; job.claimedAt = now(); job.claim = randomUUID(); return structuredClone(job);
    },
    async complete(id, claim, outcome) {
      const job = jobs.get(id);
      if (!job || job.claim !== claim || job.status !== 'publishing' || !['uncertain', 'published', 'failed'].includes(outcome.status)) throw unavailable();
      finish(job, outcome);
    },
    async cleanup() {
      expire();
      let removed = 0;
      for (const [id, job] of jobs) {
        if (['pending', 'publishing'].includes(job.status)) continue;
        if (job.status !== 'failed' && job.createdAt >= now() - 30 * 86400_000) continue;
        jobs.delete(id); removed++;
      }
      for (const [key, batchId] of batches) if (![...jobs.values()].some(job => job.batchId === batchId)) batches.delete(key);
      return removed;
    },
    async claimCleanup(id) {
      const file = [...uploads.values()].find(row => (id ? row.id === id : row.dueAt <= now()) && (!row.claim || row.claimedAt < now() - 10 * 60_000));
      if (!file) return null;
      file.claim = randomUUID(); file.claimedAt = now();
      return structuredClone(file);
    },
    async cleanupComplete(id, claim, deleted) {
      const file = uploads.get(id);
      if (!file || file.claim !== claim) throw unavailable();
      if (deleted === true) uploads.delete(id);
      else { delete file.claim; file.dueAt = now() + 60_000 * 2 ** Math.min(++file.attempts, 8); }
    },
  };
}

export function createSupabaseScheduleStore({ url, serviceRoleKey, fetchImpl = fetch } = {}) {
  const origin = new URL(url);
  if (origin.protocol !== 'https:' || origin.pathname !== '/' || origin.username || origin.password || origin.search || origin.hash || !serviceRoleKey) throw new Error('Invalid Supabase schedule configuration');
  async function rpc(action, body) {
    try {
      const response = await fetchImpl(`${origin.origin}/rest/v1/rpc/luma_schedule_${action}`, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15_000),
        headers: { apikey: serviceRoleKey, ...(serviceRoleKey.split('.').length === 3 ? { Authorization: `Bearer ${serviceRoleKey}` } : {}), 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      if (!response.ok) throw unavailable();
      const result = await response.json();
      if (result?.state === 'limit') throw limit();
      return result;
    } catch (cause) { if (cause.code === 'SCHEDULE_LIMIT') throw cause; throw unavailable(); }
  }
  return {
    async stage(uid, sessionId, { requestId, files }) {
      const result = await rpc('stage', { p_uid: uid, p_session_id: sessionId,
        p_payload: { requestId, files: files.map(({ id, storagePath }) => ({ id, storagePath })) } });
      if (result?.state === 'staged') return null;
      if (!result || typeof result.batchId !== 'string' || !Array.isArray(result.jobs)) throw unavailable();
      return batchView(result);
    },
    async enqueue(uid, sessionId, payload) {
      const result = await rpc('enqueue', { p_uid: uid, p_session_id: sessionId, p_payload: metadata(uid, payload) });
      if (!result || typeof result.batchId !== 'string' || !Array.isArray(result.jobs)) throw unavailable();
      return batchView(result);
    },
    async list(uid) {
      const rows = await rpc('list', { p_uid: uid });
      if (!Array.isArray(rows) || rows.length > 100 || rows.some(row => !row || typeof row.id !== 'string' || typeof row.batchId !== 'string'
        || !Number.isInteger(row.position) || typeof row.scheduledAt !== 'string' || !Number.isFinite(Date.parse(row.scheduledAt))
        || !['pending', 'publishing', 'published', 'failed', 'uncertain', 'cancelled'].includes(row.status))) throw unavailable();
      return rows.map(jobView);
    },
    cancel: (uid, id) => rpc('cancel', { p_uid: uid, p_id: id }),
    claim: () => rpc('claim', {}),
    async complete(id, claim, outcome) { if (await rpc('complete', { p_id: id, p_claim: claim, p_outcome: outcome }) !== true) throw unavailable(); },
    async claimCleanup(id) {
      const row = await rpc('cleanup_claim', { p_id: id || null });
      if (row === null) return null;
      if (!row || typeof row.id !== 'string' || typeof row.uid !== 'string' || typeof row.sessionId !== 'string'
        || typeof row.storagePath !== 'string' || typeof row.claim !== 'string') throw unavailable();
      return row;
    },
    async cleanupComplete(id, claim, deleted) {
      if (await rpc('cleanup_complete', { p_id: id, p_claim: claim, p_deleted: deleted }) !== true) throw unavailable();
    },
    async cleanup() {
      const result = await rpc('purge', {});
      if (!Number.isInteger(result) || result < 0) throw unavailable();
      return result;
    },
  };
}

export function createScheduleRunner({ store, openSession, finishSession, publish, cleanupAsset, now = Date.now } = {}) {
  let running;
  async function execute() {
    let processed = 0;
    // Keep cron requests within the function duration; later minutes drain the rest.
    const deadline = now() + 40_000;
    while (processed < 3 && now() < deadline) {
      const job = await store.claim(); if (!job) break;
      let handle, attempted = false, outcome;
      try {
        handle = await openSession(job.sessionId);
        if (!handle?.record?.auth || handle.record.auth.localId !== job.uid || handle.record.expiresAt <= now()) throw new Error('Phiên xếp lịch đã hết hạn. Đăng nhập và xếp lại ảnh.');
        const result = await publish(handle.record, job, () => { attempted = true; });
        outcome = { status: 'published', publishedId: result.id };
      } catch (cause) {
        outcome = { status: attempted ? 'uncertain' : 'failed', error: attempted
          ? 'Chưa xác nhận được lượt đăng. Kiểm tra Locket trước khi xếp lại ảnh.'
          : 'Chưa gửi ảnh: phiên đăng nhập, quyền truy cập hoặc danh sách bạn bè đã thay đổi. Đăng nhập và xếp lại ảnh.' };
      } finally {
        if (handle) try { await finishSession(handle); } catch { /* A confirmed upload must not be retried. */ }
      }
      await store.complete(job.id, job.claim, outcome); processed++;
    }
    return { processed };
  }
  let cleanupRunning;
  async function executeCleanup() {
    const purged = await store.cleanup(), deadline = now() + 45_000;
    let processed = 0, removed = 0;
    while (processed < 25 && now() < deadline) {
      const job = await store.claimCleanup();
      if (!job) break;
      let deleted = false, handle;
      try {
        handle = await openSession(job.sessionId);
        if (handle?.record?.auth?.localId === job.uid && handle.record.expiresAt > now() && typeof cleanupAsset === 'function') {
          deleted = await cleanupAsset(handle.record.auth, { storagePath: job.storagePath }, handle.record) === true;
        }
      } catch { /* Keep the storage reference for another attempt. */ }
      finally { if (handle) try { await finishSession(handle); } catch { /* Persist deletion independently. */ } }
      await store.cleanupComplete(job.id, job.claim, deleted);
      processed++;
      if (deleted) removed++;
    }
    return { processed, removed, purged };
  }
  return {
    run() { if (!running) running = execute().finally(() => { running = undefined; }); return running; },
    runCleanup() { if (!cleanupRunning) cleanupRunning = executeCleanup().finally(() => { cleanupRunning = undefined; }); return cleanupRunning; },
  };
}
