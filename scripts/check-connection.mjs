import { LocketAdapter } from '../src/locket.mjs';

const adapter = new LocketAdapter({
  apiKey: process.env.LOCKET_FIREBASE_API_KEY || undefined,
  appCheckToken: process.env.LOCKET_APP_CHECK_TOKEN || undefined,
});
const connection = await adapter.checkAuthConfiguration();
console.log(JSON.stringify({ checkedAt: new Date().toISOString(), credentialless: true, ...connection }, null, 2));
if (connection.state !== 'reachable') process.exitCode = 1;
