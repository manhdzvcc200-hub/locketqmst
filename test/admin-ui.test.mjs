import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import vm from 'node:vm';
import { giftInviteUrl } from '../public/membership.js';

const html = await readFile(new URL('../src/admin.html', import.meta.url), 'utf8');
const css = await readFile(new URL('../public/admin.css', import.meta.url), 'utf8');
const js = await readFile(new URL('../public/admin.js', import.meta.url), 'utf8');
const deployment = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));
const sw = await readFile(new URL('../public/sw.js', import.meta.url), 'utf8');

function attributes(tag) {
  return Object.fromEntries([...tag.matchAll(/([\w-]+)\s*=\s*"([^"]*)"/g)].map(([, key, value]) => [key, value]));
}
const tags = [...html.matchAll(/<([a-z][a-z0-9-]*)\b[^>]*>/gi)].map(([source, tag]) => ({ tag: tag.toLowerCase(), ...attributes(source), source }));
const idTags = tags.filter(tag => tag.id);
const byId = new Map(idTags.map(tag => [tag.id, tag]));

async function htmlFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = await Promise.all(entries.map(entry => {
    const path = new URL(entry.name + (entry.isDirectory() ? '/' : ''), directory);
    return entry.isDirectory() ? htmlFiles(path) : entry.name.endsWith('.html') ? [path] : [];
  }));
  return files.flat();
}

test('the authenticated admin document cannot be published as a public static HTML asset', async () => {
  await assert.rejects(readFile(new URL('../public/admin.html', import.meta.url)), { code: 'ENOENT' });
  assert.match(html, /<title>Quản trị viên/);
  for (const file of await htmlFiles(new URL('../public/', import.meta.url))) {
    const source = await readFile(file, 'utf8');
    assert.doesNotMatch(source, /id="admin-dashboard"|id="admin-gift-form"|id="admin-user-list"/, file.pathname);
  }
  assert.equal(deployment.outputDirectory, 'public');
  assert.match(deployment.functions['api/index.mjs'].includeFiles, /(?:^|[,{])src\/admin\.html(?:[,}]|$)/);
  assert.deepEqual(deployment.redirects.find(rule => rule.source === '/admin-login.html'), {
    source: '/admin-login.html', destination: '/admin', statusCode: 302,
  }, 'the legacy static login asset must redirect before Vercel filesystem handling');
  for (const alias of ['/admin', '/admin/', '/admin.html', '/admin/login', '/admin/:path*']) {
    const rewrite = deployment.rewrites.find(rule => rule.source === alias);
    assert.ok(rewrite, `missing server rewrite for ${alias}`);
    assert.equal(rewrite.destination, '/api/index?__luma_path=admin/page');
    assert.doesNotMatch(rewrite.destination, /\/admin\.html(?:$|\?)/);
  }
});

test('the service worker never intercepts or caches admin documents and API responses', () => {
  const listeners = new Map();
  const origin = 'https://locketqmst.vercel.app';
  vm.runInNewContext(sw, {
    URL,
    self: { location: { origin }, addEventListener(type, handler) { listeners.set(type, handler); } },
  });
  const handler = listeners.get('fetch');
  assert.equal(typeof handler, 'function');
  for (const path of ['/admin', '/admin/', '/admin.html', '/admin/login', '/admin-login.html', '/api/admin/page', '/api/admin/users', '/api/gold', '/api/system-banner']) {
    let intercepted = false;
    handler({ request: { method: 'GET', url: origin + path }, respondWith() { intercepted = true; } });
    assert.equal(intercepted, false, `${path} must remain a fresh server request`);
  }
});

test('public HTML uses a short TTL while private routes and downloads keep separate cache rules', () => {
  const rule = deployment.headers.find(item => item.source === '/((?!api|admin|sw\\.js|downloads).*)');
  assert.deepEqual(rule?.headers, [{ key: 'Cache-Control', value: 'public, max-age=120' }]);
  const iconRule = deployment.headers.find(item => item.source.includes('favicon'));
  const frameRule = deployment.headers.find(item => item.source.includes('regular-'));
  const assetRule = deployment.headers.find(item => item.source === '/assets/:path*');
  const apkRule = deployment.headers.find(item => item.source.endsWith('LocketQMST-1.0.0.apk'));
  assert.equal(iconRule?.headers[0]?.value, 'public, max-age=31536000, s-maxage=31536000, immutable');
  assert.equal(frameRule?.headers[0]?.value, 'public, max-age=31536000, s-maxage=31536000, immutable');
  assert.equal(assetRule?.headers[0]?.value, 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800');
  assert.equal(apkRule?.headers.at(-1)?.value, 'public, max-age=31536000, s-maxage=31536000, immutable');
});

test('service worker caches static assets first and keeps HTML network-first', async () => {
  const listeners = new Map(), requests = [];
  const cached = new Response('cached app');
  const context = vm.createContext({
    URL, Request, Response,
    self: { location: { origin: 'https://locketqmst.vercel.app' }, addEventListener(type, handler) { listeners.set(type, handler); } },
    caches: { open: async () => ({ match: async request => String(request.url || request).endsWith('/app.js') ? cached : null, put: async () => {} }) },
    fetch: async request => { requests.push(String(request.url || request)); return new Response('fresh network'); },
  });
  vm.runInContext(sw, context);
  const handler = listeners.get('fetch');
  let staticResponse;
  handler({ request: { method: 'GET', url: 'https://locketqmst.vercel.app/app.js' }, respondWith(value) { staticResponse = value; } });
  assert.equal(await (await staticResponse).text(), 'cached app');
  assert.deepEqual(requests, []);
  let htmlResponse;
  handler({ request: { method: 'GET', url: 'https://locketqmst.vercel.app/' }, respondWith(value) { htmlResponse = value; } });
  assert.equal(await (await htmlResponse).text(), 'fresh network');
  assert.deepEqual(requests, ['https://locketqmst.vercel.app/']);
});

test('admin browser assets contain no privileged server credentials or persistent authentication state', () => {
  assert.doesNotMatch(html + js, /SUPABASE_SERVICE_ROLE_KEY|SUPABASE_SECRET_KEY|sb_secret_[A-Za-z0-9_-]+|service_role|refreshToken|idToken/);
  assert.doesNotMatch(html + js, /https:\/\/[^\s'"<>]+\.supabase\.co|Authorization\s*[:=]|Bearer\s+[A-Za-z0-9]/i);
  assert.doesNotMatch(js, /document\.cookie|sessionStorage\s*\.\s*setItem/);
  const storageWrites = [...js.matchAll(/localStorage\s*\.\s*setItem\s*\(\s*['"]([^'"]+)['"]/g)];
  assert.ok(storageWrites.length > 0, 'theme preference should persist without authentication data');
  for (const [, key] of storageWrites) assert.equal(key, 'luma.preferences.v1');
  assert.doesNotMatch(js, /(?:localStorage|sessionStorage)\s*\.\s*setItem\s*\([^\n;]*(?:csrfToken|isGold|isAdmin|refreshToken|idToken)/i);
  assert.doesNotMatch(html, /<input\b[^>]*type="password"|\/api\/admin\/(?:setup|login)/);
  for (const tag of tags.filter(tag => tag.tag === 'script')) {
    assert.ok(tag.src?.startsWith('/'), 'admin scripts must be same-origin external assets');
    assert.equal(tag.type, 'module');
  }
});

test('admin tab and form accessibility references resolve to unique real elements', () => {
  assert.equal(byId.size, idTags.length, 'duplicate IDs break label and tab relationships');
  for (const tag of tags) for (const reference of ['aria-controls', 'aria-labelledby', 'aria-describedby', 'for']) {
    for (const target of (tag[reference] || '').split(/\s+/).filter(Boolean)) {
      assert.ok(byId.has(target), `${tag.tag} ${tag.id || ''} has dangling ${reference}=${target}`);
    }
  }
  const tabs = tags.filter(tag => tag.role === 'tab');
  const panels = tags.filter(tag => tag.role === 'tabpanel');
  assert.ok(tabs.length >= 4);
  assert.ok(panels.length >= 3);
  assert.equal(tabs.filter(tag => tag['aria-selected'] === 'true').length, 1);
  for (const tab of tabs) {
    assert.equal(tab.tag, 'button');
    assert.equal(tab.type, 'button');
    assert.ok(tab['aria-controls']);
    if (tab['aria-selected'] !== 'true') assert.equal(tab.tabindex, '-1');
    for (const id of tab['aria-controls'].split(/\s+/)) assert.equal(byId.get(id).role, 'tabpanel');
  }
  for (const panel of panels) {
    assert.equal(byId.get(panel['aria-labelledby']).role, 'tab');
    assert.equal(panel.tabindex, '0');
  }
  for (const id of ['gift-uses', 'gift-plan', 'gift-expiry', 'banner-enabled', 'banner-message']) {
    assert.ok(tags.some(tag => tag.tag === 'label' && tag.for === id), `missing visible label for ${id}`);
  }
  assert.equal(byId.get('admin-status').role, 'status');
  assert.equal(byId.get('admin-status')['aria-live'], 'polite');
  assert.equal(byId.get('admin-gift-error').role, 'alert');
  assert.equal(byId.get('admin-banner-error').role, 'alert');
  assert.equal(byId.get('admin-confirm').tag, 'dialog');
  assert.ok(tags.some(tag => tag.tag === 'a' && tag.href === '#admin-main'), 'keyboard users need a skip link');
});

function luminance(hex) {
  const channels = hex.slice(1).match(/../g).map(channel => parseInt(channel, 16) / 255).map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}
function contrast(a, b) { const values = [luminance(a), luminance(b)].sort((x, y) => y - x); return (values[0] + 0.05) / (values[1] + 0.05); }

test('both admin themes preserve readable text against their main and card surfaces', () => {
  for (const theme of ['dark', 'light']) {
    const match = css.match(new RegExp(`:root\\[data-luma-theme="${theme}"\\]\\{([^}]+)\\}`));
    assert.ok(match, `missing ${theme} tokens`);
    const tokens = Object.fromEntries([...match[1].matchAll(/(--a-[\w-]+):\s*(#[a-f0-9]{6})(?=[;}])/gi)].map(([, name, value]) => [name, value]));
    for (const text of ['--a-ink', '--a-muted', '--a-error', '--a-green']) for (const surface of ['--a-bg', '--a-panel']) {
      assert.ok(tokens[text] && tokens[surface], `${theme}: missing ${text} or ${surface}`);
      const ratio = contrast(tokens[text], tokens[surface]);
      assert.ok(ratio >= 4.5, `${theme}: ${text} on ${surface} contrast ${ratio.toFixed(2)} is below 4.5:1`);
    }
  }
  assert.match(css, /:focus-visible\s*\{/);
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(js, /prefers-reduced-motion:\s*reduce/);
  assert.match(css, /@media\s*\(max-width:\s*640px\)/);
  assert.match(css, /100dvh/);
  assert.match(css, /safe-area-inset-bottom/);
  assert.match(css, /min-height:\s*44px/);
});

const giftWorkflow = js.slice(js.indexOf('let giftCreating = false;'), js.indexOf("$('#admin-copy-new-code')"));
function giftHarness(response = async () => ({code:{code:'QMST-DIAMOND-CONFIRMED'}})) {
  const nodes = new Map();
  const makeNode = () => ({value:'',textContent:'',hidden:true,disabled:false,dataset:{},listeners:{},attributes:{},
    addEventListener(name,handler) {this.listeners[name] = handler;},setAttribute(name,value) {this.attributes[name] = value;},focus() {this.focused = true;}});
  const get = id => {if (!nodes.has(id)) nodes.set(id,makeNode());return nodes.get(id);};
  const form = get('admin-gift-form');
  form.elements = {tier:get('gift-tier'),maxUses:get('gift-uses'),plan:get('gift-plan'),expiresAt:get('gift-expiry'),customCode:get('gift-custom-code')};
  form.elements.tier.value = 'diamond'; form.elements.maxUses.value = '3'; form.elements.plan.value = '1y';
  const controls = [...Object.values(form.elements),get('admin-gift-submit')]; form.querySelectorAll = () => controls;
  const requests = [], reports = [];
  const context = vm.createContext({giftInviteUrl,location:{origin:'https://locketqmst.vercel.app'},$:selector=>get(selector.slice(1)),api:async(path,options)=>{requests.push({path,...options});return await response();},
    status:(...args)=>reports.push(args),errorMessage:error=>error.message,loadCodes:async()=>{},loadOverview:async()=>{}});
  vm.runInContext(giftWorkflow,context);
  return {get,form,requests,reports,submit:()=>form.listeners.submit({preventDefault(){},currentTarget:form})};
}

test('gift creation preserves selected Diamond tier, blocks duplicates and exposes only the confirmed code', async () => {
  let resolve;
  const h = giftHarness(()=>new Promise(yes=>{resolve = yes;}));
  assert.match(h.get('gift-prefix-preview').textContent,/QMST-DIAMOND-/);
  const pending = h.submit(); await h.submit();
  assert.equal(h.requests.length,1);
  assert.equal(h.requests[0].path,'/api/admin/gift-codes');
  assert.equal(h.requests[0].body.tier,'diamond');
  assert.equal(h.requests[0].body.maxUses,3); assert.equal(h.requests[0].body.plan,'1y');
  assert.equal(h.get('admin-new-code').hidden,true);
  assert.equal(h.get('gift-tier').disabled,true);
  resolve({code:{code:'QMST-DIAMOND-ABCDEF123456'}});await pending;
  assert.equal(h.get('admin-new-code-text').textContent,'QMST-DIAMOND-ABCDEF123456');
  assert.equal(h.get('admin-new-code').hidden,false);
  assert.equal(h.get('gift-tier').disabled,false);
  assert.match(h.reports[0][0],/Diamond/);
});

test('gift creation validates before writing and refuses a server code for the wrong tier', async () => {
  const h = giftHarness(async()=>({code:{code:'QMST-GOLD-WRONG-TIER'}}));
  h.form.elements.maxUses.value = '0'; await h.submit();
  assert.equal(h.requests.length,0); assert.equal(h.get('gift-uses').focused,true);
  h.form.elements.maxUses.value = '1'; await h.submit();
  assert.equal(h.requests.length,1);assert.equal(h.get('admin-new-code').hidden,true);
  assert.match(h.get('admin-gift-error').textContent,/đúng hạng/);assert.equal(h.reports.length,0);
});

test('admin membership and gift controls expose all requested tiers with a separate Diamond metric', () => {
  for (const tier of ['free','gold','diamond']) assert.match(html,new RegExp(`name="tier"[^>]*value="${tier}"|value="${tier}"[^>]*name="tier"`));
  for (const id of ['gift-tier','stat-diamondMembers','admin-tier-custom-date','admin-tier-note']) assert.ok(byId.has(id),`missing ${id}`);
  assert.ok(tags.some(tag=>tag.tag === 'label' && tag.for === 'gift-tier'));
  assert.match(js,/\['members','goldMembers','diamondMembers','activeGiftCodes','successfulUploads'\]/);
});


test('admin overview displays login health and clearly identifies unconfigured project traffic metrics', () => {
  for (const id of ['admin-login-health','admin-login-health-title','admin-login-health-detail','admin-login-health-badge']) assert.ok(byId.has(id),'missing ' + id);
  assert.match(html,/Chưa kết nối cảnh báo lưu lượng/);
  assert.match(html,/Vercel Observability/);
  assert.match(js,/renderSystemHealth/);
  assert.match(js,/Việc kiểm tra này không thử thông tin tài khoản thật/);
});

test('campaign gift creation confirms prefixless code, selected tier and three-day plan before sharing', async()=>{
  const h = giftHarness(async()=>({code:{code:'QMSTVIP',tier:'gold',plan:'3d'}}));
  h.form.elements.tier.value='gold'; h.form.elements.plan.value='3d'; h.form.elements.customCode.value=' qmStVip ';
  await h.submit();
  assert.equal(h.requests[0].body.customCode,'QMSTVIP'); assert.equal(h.requests[0].body.plan,'3d');
  assert.equal(h.get('admin-new-code').hidden,false); assert.equal(h.get('admin-new-code-link').href,'https://locketqmst.vercel.app/?gift=QMSTVIP');
  const wrong = giftHarness(async()=>({code:{code:'QMSTVIP',tier:'diamond',plan:'3d'}}));
  wrong.form.elements.tier.value='gold';wrong.form.elements.plan.value='3d';wrong.form.elements.customCode.value='QMSTVIP';await wrong.submit();
  assert.equal(wrong.get('admin-new-code').hidden,true);assert.match(wrong.get('admin-gift-error').textContent,/đúng hạng/);
});
