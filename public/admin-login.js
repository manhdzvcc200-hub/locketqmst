// The app and the admin screen share one Locket session. Only the server can
// authorize the dashboard, including after an account switch in another tab.
const byId = id => document.getElementById(id);
const form = byId('admin-access-form'), submit = byId('admin-access-submit');
const password = byId('admin-password'), reveal = byId('admin-reveal');
const retry = byId('admin-access-retry'), change = byId('admin-switch-account');
const status = byId('admin-access-status'), error = byId('admin-access-error');
let csrfToken, busy = false, sessionCheckedAt = 0;

async function request(path, body) {
  const response = await fetch(path, {
    cache: 'no-store', credentials: 'same-origin',
    signal: globalThis.AbortSignal?.timeout?.(30_000),
    ...(body ? {
      method: 'POST', headers: {'Content-Type':'application/json', 'X-CSRF-Token':csrfToken},
      body: JSON.stringify(body),
    } : {}),
  });
  const data = await response.json().catch(() => null);
  if (path === '/api/session' && response.status === 403 && data?.error?.code === 'ACCOUNT_BLOCKED' && data.csrfToken) {
    return { authenticated: true, blocked: true, csrfToken: data.csrfToken };
  }
  if (!response.ok || !data) {
    throw Object.assign(new Error(data?.error?.message || 'Chưa kết nối được máy chủ.'), { code: data?.error?.code });
  }
  return data;
}

function showSession(session) {
  if (session.authenticated && session.isAdmin) { location.replace('/admin'); return; }
  if (!session.csrfToken) throw new Error('Chưa xác nhận được phiên đăng nhập.');
  csrfToken = session.csrfToken;
  sessionCheckedAt = Date.now();
  form.hidden = session.authenticated;
  change.hidden = !session.authenticated;
  status.textContent = session.blocked ? 'Tài khoản hiện tại đã bị khóa truy cập.'
    : session.authenticated ? 'Tài khoản hiện tại không có quyền quản trị.' : '';
}

async function run(action) {
  if (busy) return;
  busy = true;
  error.textContent = '';
  retry.hidden = true;
  for (const button of [submit, change, reveal]) button.disabled = true;
  try { await action(); }
  catch (reason) {
    error.textContent = reason.code ? reason.message : 'Không thể kết nối. Vui lòng thử lại.';
    if (reason.code === 'CSRF_REJECTED' || !reason.code) form.hidden = true;
    if (form.hidden) { status.textContent = ''; retry.hidden = false; }
  } finally {
    busy = false;
    for (const button of [submit, change, reveal]) button.disabled = false;
  }
}
async function checkSession() {
  status.textContent = 'Đang kiểm tra phiên đăng nhập…';
  change.hidden = form.hidden = true;
  showSession(await request('/api/session'));
}
function showPassword(visible) {
  password.type = visible ? 'text' : 'password';
  reveal.setAttribute('aria-pressed', String(visible));
}
reveal.addEventListener('click', () => showPassword(password.type === 'password'));
retry.addEventListener('click', () => run(checkSession));
change.addEventListener('click', () => run(async () => {
  await request('/api/logout', {});
  form.reset();
  await checkSession();
  byId('admin-identifier').focus();
}));
form.addEventListener('submit', event => {
  event.preventDefault();
  if (!csrfToken || form.hidden) return;
  run(async () => {
    const buttonText = submit.firstChild;
    buttonText.textContent = 'Đang đăng nhập…';
    try {
      // A tab left open overnight can outlive the 24-hour guest cookie.
      // Recheck before sending credentials and never replay a login POST.
      if (Date.now() - sessionCheckedAt >= 23 * 3600_000) {
        const current = await request('/api/session');
        showSession(current);
        if (current.authenticated) return;
      }
      const session = await request('/api/login', {identifier:byId('admin-identifier').value.trim(), password:password.value});
      showSession(session);
    } finally {
      password.value = '';
      showPassword(false);
      buttonText.textContent = 'Đăng nhập ';
    }
  });
});
if (document.body.dataset.adminAvailable !== 'false') await run(checkSession);
