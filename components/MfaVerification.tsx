import { useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Platform } from 'react-native';
import { TextInput } from 'react-native-paper';
import { MfaChallenge, VerifiedLogin, requestMfa } from '../services/loginService';

type Props = { challenge: MfaChallenge; onComplete: (data: VerifiedLogin) => void; onCancel: () => void };
export default function MfaVerification({ challenge, onComplete, onCancel }: Props) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState(challenge.delivery_error || '');
  const [remaining, setRemaining] = useState(challenge.resend_after || 30);
  const active = useRef(true), submitting = useRef(false);
  useEffect(() => { active.current = true; const timer = setInterval(() => setRemaining(n => Math.max(0, n - 1)), 1000); return () => { active.current = false; clearInterval(timer); }; }, []);
  const perform = async (action: 'verify' | 'resend') => {
    if (submitting.current) return;
    submitting.current = true; setBusy(true); setError('');
    try {
      const data = await requestMfa(challenge.challenge_token, action, code.trim());
      if (!active.current) return;
      if (action === 'resend') setRemaining(data.resend_after || 30);
      else onComplete(data);
    } catch (e) { if (active.current) setError(e instanceof Error ? e.message : 'Please try again.'); }
    finally { submitting.current = false; if (active.current) setBusy(false); }
  };
  return <View style={styles.container}>
    <Text accessibilityRole="header" style={styles.title}>{challenge.enrollment ? 'Set up SMS verification' : 'Check your text messages'}</Text>
    <Text style={styles.body}>{`Enter the six-digit code sent to ${challenge.masked_phone}.`}</Text>
    {challenge.enrollment && <Text style={styles.body}>If this number is incorrect, contact an admin.</Text>}
    {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
    <TextInput mode="outlined" label="Verification code" value={code} onChangeText={setCode} autoCapitalize="none" autoCorrect={false} maxLength={6}
      keyboardType="number-pad" autoComplete={Platform?.OS === 'android' ? 'sms-otp' : 'one-time-code'} textContentType="oneTimeCode" />
    <TouchableOpacity accessibilityRole="button" disabled={busy || !code.trim()} style={[styles.primary, (busy || !code.trim()) && styles.disabled]} onPress={() => perform('verify')}><Text style={styles.primaryText}>{busy ? 'Verifying…' : 'Verify'}</Text></TouchableOpacity>
    <TouchableOpacity accessibilityRole="button" disabled={busy || remaining > 0} style={[styles.secondary, (busy || remaining > 0) && styles.disabled]} onPress={() => perform('resend')}><Text>{remaining ? `Resend in ${remaining}s` : 'Resend text'}</Text></TouchableOpacity>
    <Text style={styles.body}>Contact an admin to reset MFA if you cannot access this phone number.</Text>
    <TouchableOpacity accessibilityRole="button" disabled={busy} style={styles.secondary} onPress={onCancel}><Text>Back to sign in</Text></TouchableOpacity>
  </View>;
}

const styles = StyleSheet.create({
  container: { width: '100%', gap: 12 }, title: { fontSize: 23, fontWeight: '700', color: '#0f172a' },
  body: { fontSize: 16, lineHeight: 24, color: '#475569' }, error: { fontSize: 15, color: '#991b1b', backgroundColor: '#fef2f2', padding: 12, borderRadius: 8 },
  primary: { backgroundColor: '#b91c1c', padding: 15, borderRadius: 8, alignItems: 'center', minHeight: 48 }, primaryText: { color: 'white', fontWeight: '600', fontSize: 16 },
  secondary: { borderColor: '#cbd5e1', borderWidth: 1, padding: 14, borderRadius: 8, minHeight: 48, alignItems: 'center' }, disabled: { opacity: 0.5 },
});
