import { API_BASE_URL } from './apiConfig';

export type ReactivationNotice = {
  code: "customer_reactivation_required";
  title: string;
  message: string;
  primary_email: string | null;
  delivery: "sent" | "missing_email" | "unavailable";
};

export type LoginResponse =
  | { kind: "authenticated"; access: string; refresh: string }
  | { kind: "mfa"; challenge: MfaChallenge }
  | { kind: "reactivation"; notice: ReactivationNotice };

export type MfaChallenge = { mfa_required: true; challenge_token: string; masked_phone: string; enrollment: boolean; resend_after: number; delivery_error?: string };
export type VerifiedLogin = { access: string; refresh: string };
export class MfaLoginError extends Error {}

export async function requestLogin(username: string, password: string): Promise<LoginResponse> {
  // Web and mobile share recovery and MFA decisions from this endpoint.
  // The API also enforces MFA on legacy login so older clients cannot bypass it.
  const response = await fetch(`${API_BASE_URL}/token/web/`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  // Never display raw HTML/server errors on the login screen.
  const data = await response.json().catch(() => null);
  if (response.status === 429 && data?.code === 'mfa_error' && typeof data.detail === 'string') throw new MfaLoginError(data.detail);
  if (response.ok && data?.mfa_required === true && typeof data.challenge_token === 'string' && typeof data.masked_phone === 'string' && typeof data.enrollment === 'boolean') {
    return { kind: 'mfa', challenge: data };
  }
  if (
    response.status === 403 &&
    data?.code === "customer_reactivation_required" &&
    typeof data.title === "string" &&
    typeof data.message === "string" &&
    (data.primary_email === null || typeof data.primary_email === "string") &&
    ["sent", "missing_email", "unavailable"].includes(data.delivery)
  ) {
    return { kind: "reactivation", notice: data };
  }
  if (!response.ok || typeof data?.access !== "string" || !data.access ||
      typeof data?.refresh !== "string" || !data.refresh) {
    throw new Error("Login failed");
  }
  return { kind: "authenticated", access: data.access, refresh: data.refresh };
}

export async function requestMfa(challenge: string, action: 'verify' | 'resend', code = ''): Promise<any> {
  const response = await fetch(`${API_BASE_URL}/token/mfa/`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, challenge_token: challenge, ...(action === 'verify' ? { code } : {}) }),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(typeof data?.detail === 'string' ? data.detail : 'Verification is unavailable. Please try again.');
  if (action === 'verify' && (typeof data?.access !== 'string' || !data.access || typeof data?.refresh !== 'string' || !data.refresh)) throw new Error('Unable to complete verification.');
  return data;
}
