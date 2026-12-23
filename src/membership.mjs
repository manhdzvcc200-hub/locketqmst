// Existing subscriptions keep their original expiry while sharing Gold access.
export const isGoldTier = tier => tier === 'gold' || tier === 'diamond';
export const shieldAllowance = tier => isGoldTier(tier) ? 2 : 0;

/** Paid features depend only on membership verified by the server. */
export function membershipFeatures(member, now = Date.now()) {
  const tier = member?.tier ?? (member?.isGold === true ? 'gold' : 'free');
  const expiresAt = member?.tierExpiresAt ?? member?.goldExpiresAt ?? null;
  const paid = member?.isGold === true && member?.isBlocked !== true
    && isGoldTier(tier)
    && (expiresAt === null || (typeof expiresAt === 'string' && Date.parse(expiresAt) > now));
  return { momentViewers: paid, photoboothFrames: paid, fancyCaptions: paid };
}

export function momentActivityView(result, canViewPeople) {
  if (canViewPeople) return { ...result, viewersLocked: false };
  // Only this explicit public shape leaves the server. In particular, do not
  // retain provider aliases or nested data containing the same viewer records.
  const count = result?.viewCount ?? result?.count;
  return {
    ...(typeof result?.momentId === 'string' ? { momentId: result.momentId } : {}),
    ...(Number.isInteger(count) && count >= 0 ? { count, viewCount: count } : {}),
    viewers: [], views: [], viewersLocked: true,
    reactions: Array.isArray(result?.reactions) ? result.reactions : [],
    ...(Array.isArray(result?.warnings) ? { warnings: result.warnings } : {}),
  };
}
