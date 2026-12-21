import { createApp } from '../src/server.mjs';
import { createSupabaseSessionStore } from '../src/session-store.mjs';
import { createSupabaseProfileStore } from '../src/profile-store.mjs';
import { createSupabaseAdminStateStore } from '../src/admin-state-store.mjs';
import { createSupabaseAdminStore } from '../src/admin-store.mjs';
import { createSupabaseEngagementStore } from '../src/engagement-store.mjs';
import { createSupabaseScheduleStore } from '../src/scheduled-posts.mjs';
import { isIP } from 'node:net';

// Vercel overwrites this header at its edge. Use it only for Vercel-hosted
// requests; local and other hosts continue using their transport address.
export function vercelClientAddress(req) {
  const address = req.headers['x-vercel-forwarded-for'];
  return typeof address === 'string' && isIP(address.trim()) ? address.trim() : req.socket?.remoteAddress || 'unknown';
}

export function createHostedApp({ env = process.env, ...options } = {}) {
  const key = env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SECRET_KEY;
  const configured = Boolean(env.SUPABASE_URL || key);
  if (env.VERCEL && !configured) throw new Error('Hosted login requires a shared Supabase session store.');
  const sessionStore = configured ? createSupabaseSessionStore({ url: env.SUPABASE_URL, serviceRoleKey: key }) : undefined;
  const profileStore = configured ? createSupabaseProfileStore({ url: env.SUPABASE_URL, serviceRoleKey: key }) : undefined;
  const adminStateStore = configured ? createSupabaseAdminStateStore({ url: env.SUPABASE_URL, serviceRoleKey: key }) : undefined;
  const adminStore = configured ? createSupabaseAdminStore({ url: env.SUPABASE_URL, serviceRoleKey: key }) : undefined;
  const engagementStore = configured ? createSupabaseEngagementStore({ url: env.SUPABASE_URL, serviceRoleKey: key }) : undefined;
  const scheduleStore = configured ? createSupabaseScheduleStore({ url: env.SUPABASE_URL, serviceRoleKey: key }) : undefined;
  return createApp({ ...options, ...(env.VERCEL ? { getClientAddress: vercelClientAddress } : {}),
    grantGoldToAll: options.grantGoldToAll ?? false,
    hostedDeployment: Boolean(env.VERCEL), engagementStore, scheduleStore, schedulerSecret: env.CRON_SECRET,
    mediaEncryptionKey: env.SERVER_ENCRYPTION_KEY,
    publicOrigin: env.PUBLIC_ORIGIN || 'https://locketqmst.vercel.app', sessionStore, profileStore, adminStateStore, adminStore,
    adminUids: env.ADMIN_LOCKET_UIDS,
    allowLocalAdminSetup: !env.VERCEL });
}

// One app per warm function instance; Vercel owns the HTTP listener.
export function createVercelHandler(app) {
  const request = app.listeners('request')[0];
  return async function handler(req, res) {
    const url = new URL(req.url, 'https://locketqmst.vercel.app');
    const routedPath = url.searchParams.get('__luma_path');
    if (routedPath !== null) {
      url.searchParams.delete('__luma_path');
      const query = url.searchParams.toString();
      req.url = `/api/${routedPath}${query ? `?${query}` : ''}`;
    }
    return request(req, res);
  };
}

export default createVercelHandler(createHostedApp());
