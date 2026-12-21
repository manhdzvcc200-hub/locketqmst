const $ = selector => document.querySelector(selector);
const state = { configured: false, csrfToken: '' };
const access = $('#admin-access'), form = $('#admin-access-form');
async function api(path, options = {}) {
  const headers = { Accept: 'application/json' };
  if (options.body !== undefined) { headers['Content-Type'] = 'application/json'; headers['X-CSRF-Token'] = state.csrfToken; }
  const response = await fetch(path, { method: options.method || 'GET', credentials: 'same-origin', headers,
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error?.message || 'Máy chủ chưa hoàn tất thao tác.');
  return data;
}
function setAccess(configured, setupAllowed = false) {
  state.configured = configured;
  state.setupAllowed = setupAllowed;
  const localSetup = !configured && ['localhost', '127.0.0.1', '[::1]', '::1'].includes(location.hostname);
  const canAccessForm = configured || setupAllowed || localSetup;
  $('#access-heading').textContent = configured ? 'Chào mừng trở lại.' : setupAllowed ? 'Thiết lập quản trị.' : 'Quản trị chưa sẵn sàng.';
  $('#admin-access-copy').textContent = configured ? 'Đăng nhập để quản lý tài khoản và thư viện sáng tạo.' : canAccessForm ? 'Tạo mật khẩu quản trị riêng để bắt đầu.' : 'Máy chủ chưa bật trang quản trị. Hãy thử kiểm tra lại sau.';
  $('#admin-password-label').textContent = configured ? 'Mật khẩu quản trị' : 'Mật khẩu mới';
  $('#admin-password-help').textContent = configured ? 'Mật khẩu quản trị riêng. Không dùng mật khẩu Locket.' : 'Chọn mật khẩu quản trị dài ít nhất 12 ký tự.';
  $('#admin-access-submit').textContent = configured ? 'Đăng nhập' : 'Tạo mật khẩu';
  $('#admin-password').autocomplete = configured ? 'current-password' : 'new-password';
  $('#admin-password').minLength = configured ? 1 : 12;
  access.hidden = false; $('#admin-logout').hidden = true;
  form.hidden = !canAccessForm; $('#admin-unavailable').hidden = canAccessForm;
  if (!canAccessForm) {
    $('#admin-unavailable-title').textContent = 'Quản trị chưa được bật';
    $('#admin-unavailable-copy').textContent = 'Đơn vị vận hành cần hoàn tất cấu hình trước khi đăng nhập.';
  }
}
async function loadSession() {
  const retry = $('#admin-access-retry'); retry.disabled = true;
  try {
    const session = await api('/api/admin/session');
    if (session.authenticated) { location.replace('/admin'); return; }
    state.csrfToken = session.csrfToken;
    setAccess(session.configured, session.setupAllowed === true);
  } catch {
    form.hidden = true; $('#admin-unavailable').hidden = false;
    $('#admin-unavailable-copy').textContent = 'Chưa kết nối được quản trị. Hãy thử lại.';
  } finally { retry.disabled = false; }
}
form.addEventListener('submit', async event => {
  event.preventDefault();
  const button = $('#admin-access-submit'); button.disabled = true;
  $('#admin-access-error').textContent = '';
  try {
    await api(state.configured ? '/api/admin/login' : '/api/admin/setup', {
      method: 'POST', body: { password: $('#admin-password').value },
    });
    $('#admin-password').value = '';
    location.replace('/admin');
  } catch (error) {
    $('#admin-password').value = '';
    $('#admin-access-error').textContent = error.message;
  } finally { button.disabled = false; }
});
$('#admin-access-retry').addEventListener('click', loadSession);
await loadSession();
