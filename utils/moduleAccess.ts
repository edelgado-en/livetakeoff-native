type User = Record<string, any> | null;

// The API owns eligibility, only-mode flags, and coordinator precedence. The
// PM flag limits this native rollout's audience; it does not grant permission.
export const canUseNativeScheduler = (user: User) =>
  user?.isProjectManager === true && user?.access?.can_access_scheduler === true;

export const canUseOperations = (user: User) => !!user && user.access?.can_access_operations !== false;

export function signedInLanding(user: User): '/jobs' | '/scheduler' | '/module-access' {
  if (canUseOperations(user)) return '/jobs';
  return canUseNativeScheduler(user) ? '/scheduler' : '/module-access';
}

