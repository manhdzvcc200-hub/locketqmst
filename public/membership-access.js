const lockedFeatures = () => ({ momentViewers: false, photoboothFrames: false, fancyCaptions: false });
const MEMBERSHIP_REFRESH_MS = 5 * 60_000;
const isGold = tier => tier === 'gold' || tier === 'diamond';

// Access follows the server's membership record, independently of badge visibility.
export function createMembershipAccess({ api, getSession, onChange = () => {}, now = Date.now,
  schedule = setTimeout, cancel = clearTimeout } = {}) {
  let key = '', request, timer, expiryTimer, loadedAt = null, expiresAt = null, revision = 0;
  let verifiedFeatures = lockedFeatures(), verifiedTier = 'free';
  const sessionKey = () => {
    const session = getSession();
    const id = session?.user?.id || session?.user?.uid;
    return session?.authenticated === true && id && session.csrfToken ? `${id}|${session.csrfToken}` : '';
  };
  function apply(features, membershipTier = verifiedTier) {
    const session = getSession();
    const next = Object.fromEntries(Object.keys(lockedFeatures()).map(name => [name, features?.[name] === true]));
    verifiedFeatures = next;
    verifiedTier = membershipTier;
    const expiry = expiresAt === null ? null : new Date(expiresAt).toISOString();
    const changed = session.membershipTier !== membershipTier || session.verifiedMembershipTier !== membershipTier
      || session.verifiedTierExpiresAt !== expiry || Object.keys(next).some(name => session.features?.[name] !== next[name]);
    session.features = { ...next };
    session.membershipTier = membershipTier;
    session.verifiedMembershipTier = membershipTier;
    session.verifiedTierExpiresAt = expiry;
    if (changed) onChange();
  }
  function armExpiry() {
    cancel(expiryTimer); expiryTimer = undefined;
    if (!key || expiresAt === null) return;
    expiryTimer = schedule(() => {
      if (sessionKey() !== key) return void refresh();
      if (expiresAt !== null && expiresAt <= now()) { expiresAt = null; apply(lockedFeatures(), 'free'); checkWhenVisible(); }
      else armExpiry();
    }, Math.min(2_147_483_647, Math.max(0, expiresAt - now())));
    expiryTimer?.unref?.();
  }
  // Expiration is enforced locally even when browser timers are throttled.
  // Only the automatic server check waits for the tab to become visible.
  function checkWhenVisible() {
    if (globalThis.document?.visibilityState === 'hidden') {
      loadedAt = null;
      document.addEventListener('visibilitychange', checkWhenVisible);
      return;
    }
    void refresh({ force: true });
  }
  function arm() {
    cancel(timer); timer = undefined;
    if (!key) return;
    timer = schedule(() => {
      if (sessionKey() !== key) return void refresh();
      checkWhenVisible();
    }, MEMBERSHIP_REFRESH_MS);
    timer?.unref?.();
    armExpiry();
  }
  async function refresh({ force = false } = {}) {
    globalThis.document?.removeEventListener?.('visibilitychange', checkWhenVisible);
    const current = sessionKey();
    if (current !== key) {
      key = current; revision++; request = undefined; loadedAt = null; expiresAt = null;
      verifiedFeatures = lockedFeatures(); verifiedTier = 'free';
      cancel(timer); cancel(expiryTimer); timer = undefined; expiryTimer = undefined;
    }
    if (!key) { apply(lockedFeatures(), 'free'); return; }
    if (expiresAt !== null && expiresAt <= now()) { loadedAt = null; expiresAt = null; apply(lockedFeatures(), 'free'); }
    apply(verifiedFeatures);
    if (request) return request;
    if (!force && loadedAt !== null && now() - loadedAt < MEMBERSHIP_REFRESH_MS) return;
    const token = revision, selected = key;
    const active = () => revision === token && sessionKey() === selected;
    const pending = (async () => {
      try {
        const result = await api('/api/gold');
        if (!active()) return;
        // During the upgrade both legacy and current expiry fields may be present.
        // Use the earliest deadline and reject malformed or unverified grants.
        const deadlines = [result?.tierExpiresAt, result?.goldExpiresAt, result?.verifiedTierExpiresAt]
          .filter(value => value != null).map(value => typeof value === 'string' ? Date.parse(value) : NaN);
        const deadline = deadlines.length ? Math.min(...deadlines) : null;
        const paid = result?.isGold === true && result.isBlocked !== true && isGold(result.tier)
          && (!Object.hasOwn(result, 'verifiedTier') || isGold(result.verifiedTier))
          && (deadline === null || deadline > now());
        expiresAt = paid ? deadline : null;
        apply(paid ? result.features : lockedFeatures(), paid ? 'gold' : 'free');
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
