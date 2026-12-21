const lockedFeatures = () => ({ momentViewers: false, photoboothFrames: false, fancyCaptions: false });
const MEMBERSHIP_REFRESH_MS = 5 * 60_000;

// Access follows the server's membership record, independently of badge visibility.
export function createMembershipAccess({ api, getSession, onChange = () => {}, now = Date.now,
  schedule = setTimeout, cancel = clearTimeout } = {}) {
  let key = '', request, timer, expiryTimer, loadedAt = null, expiresAt = null, revision = 0;
  let verifiedFeatures = lockedFeatures();
  const sessionKey = () => {
    const session = getSession();
    return session?.authenticated ? `${session.user?.id || session.user?.uid || ''}|${session.csrfToken || ''}` : '';
  };
  function apply(features, membershipTier) {
    const session = getSession();
    const next = Object.fromEntries(Object.keys(lockedFeatures()).map(name => [name, features?.[name] === true]));
    verifiedFeatures = next;
    const changed = (membershipTier && session.membershipTier !== membershipTier) || Object.keys(next).some(name => session.features?.[name] !== next[name]);
    session.features = next;
    if (membershipTier === 'free' || membershipTier === 'gold' || membershipTier === 'diamond') session.membershipTier = membershipTier;
    if (changed) onChange();
  }
  function armExpiry() {
    cancel(expiryTimer); expiryTimer = undefined;
    if (!key || expiresAt === null) return;
    expiryTimer = schedule(() => {
      if (sessionKey() !== key) return void refresh();
      if (expiresAt !== null && expiresAt <= now()) { expiresAt = null; apply(lockedFeatures(), 'free'); void refresh({ force: true }); }
      else armExpiry();
    }, Math.min(2_147_483_647, Math.max(0, expiresAt - now())));
    expiryTimer?.unref?.();
  }
  function arm() {
    cancel(timer); timer = undefined;
    if (!key) return;
    timer = schedule(() => {
      if (sessionKey() !== key) return void refresh();
      void refresh({ force: true });
    }, MEMBERSHIP_REFRESH_MS);
    timer?.unref?.();
    armExpiry();
  }
  async function refresh({ force = false } = {}) {
    const current = sessionKey();
    if (current !== key) {
      key = current; revision++; request = undefined; loadedAt = null; expiresAt = null;
      verifiedFeatures = lockedFeatures();
      cancel(timer); cancel(expiryTimer); timer = undefined; expiryTimer = undefined;
    }
    if (!key) { apply(lockedFeatures(), 'free'); return; }
    if (expiresAt !== null && expiresAt <= now()) { expiresAt = null; apply(lockedFeatures(), 'free'); }
    apply(verifiedFeatures);
    if (request) return request;
    if (!force && loadedAt !== null && now() - loadedAt < MEMBERSHIP_REFRESH_MS) return;
    const token = revision, selected = key;
    const active = () => revision === token && sessionKey() === selected;
    const pending = (async () => {
      try {
        const result = await api('/api/gold');
        if (!active()) return;
        const expiry = result?.tierExpiresAt ?? result?.goldExpiresAt;
        const parsed = expiry == null ? null : Date.parse(expiry);
        const paid = result?.isGold === true && ['gold', 'diamond'].includes(result.tier)
          && (parsed === null || Number.isFinite(parsed) && parsed > now());
        if (result?.verifiedTier) {
          const session = getSession();
          session.verifiedMembershipTier = result.verifiedTier;
          session.verifiedTierExpiresAt = result.verifiedTierExpiresAt ?? null;
        }
        expiresAt = paid ? parsed : null;
        apply(paid ? result.features : lockedFeatures(), paid ? result.tier : 'free');
      } catch {
        if (!active()) return;
        expiresAt = null; apply(lockedFeatures(), 'free');
      } finally {
        if (active()) { loadedAt = now(); arm(); }
      }
    })();
    request = pending;
    try { return await pending; } finally { if (request === pending) request = undefined; }
  }
  return { refresh };
}
