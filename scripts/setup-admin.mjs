import { createApp } from '../src/server.mjs';
import { createSupabaseAdminStateStore } from '../src/admin-state-store.mjs';

const stateStore = createSupabaseAdminStateStore({
  url: process.env.SUPABASE_URL,
  serviceRoleKey: process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY,
});
const server = createApp({ adapter: {}, publicOrigin: '', hostedDeployment: false,
  adminStateStore: stateStore, allowLocalAdminSetup: true });

// This operator-only setup page remains on loopback. Hosted /setup stays disabled.
server.listen(4176, '127.0.0.1', () => {
  console.log('Thiết lập quản trị dùng chung tại http://127.0.0.1:4176/admin');
});
server.on('error', () => {
  console.error('Chưa mở được trang thiết lập. Hãy kiểm tra cổng 4176.');
  process.exitCode = 1;
});
