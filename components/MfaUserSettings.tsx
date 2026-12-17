import { useEffect, useRef, useState } from 'react';
import { Alert, Switch, Text, TouchableOpacity, View } from 'react-native';
import { TextInput } from 'react-native-paper';
import { useAuth } from '../hooks/useAuth';
import { request, ApiError } from '../services/httpService';
import { securityStyles as styles } from './securityStyles';

export function securityError(error: unknown) {
  if (error instanceof ApiError) {
    const data = error.data as { detail?: string } | string[] | null;
    if (Array.isArray(data)) return data[0];
    if (typeof data?.detail === 'string') return data.detail;
  }
  return 'Unable to update security settings. Please try again.';
}

export default function MfaUserSettings({ userId, name, onClose }: { userId: number; name: string; onClose: () => void }) {
  const { currentUser, logout } = useAuth();
  const [status, setStatus] = useState<any>(null), [required, setRequired] = useState(false), [phone, setPhone] = useState('');
  const [error, setError] = useState(''), [message, setMessage] = useState(''), [busy, setBusy] = useState(false);
  const active = useRef(true), submitting = useRef(false);
  useEffect(() => {
    active.current = true;
    request(`/mfa/users/${userId}/`).then(data => {
      if (active.current) { setStatus(data); setRequired(data.required); setPhone(data.phone_number || ''); }
    }).catch(e => { if (active.current) setError(securityError(e)); });
    return () => { active.current = false; };
  }, [userId]);

  const save = async (payload: Record<string, unknown>) => {
    if (submitting.current) return;
    submitting.current = true; setBusy(true); setError(''); setMessage('');
    try {
      const result = await request(`/mfa/users/${userId}/`, { method: 'PATCH', body: JSON.stringify(payload) });
      if (!active.current) return;
      setStatus(result); setRequired(result.required); setPhone(result.phone_number || '');
      setMessage('MFA settings saved. This user must sign in again.');
      if (String(userId) === String(currentUser?.id)) {
        Alert.alert('Security settings saved', 'Please sign in again with your updated security settings.');
        await logout();
      }
    } catch (e) { if (active.current) setError(securityError(e)); }
    finally { submitting.current = false; if (active.current) setBusy(false); }
  };
  return <View style={styles.card}>
    <Text accessibilityRole="header" style={styles.heading}>{name}</Text>
    {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
    {!!message && <Text accessibilityRole="alert" style={styles.body}>{message}</Text>}
    {!status ? <Text>Loading security settings…</Text> : (status.manageable ?? status.eligible) ? <>
      <View style={styles.row}><Text style={styles.label}>Require SMS verification</Text><Switch accessibilityLabel="Require SMS verification" value={required} disabled={busy} onValueChange={setRequired} /></View>
      <Text style={styles.body}>Changing this setting signs the user out of existing sessions.</Text>
      {required && <><TextInput label="MFA phone number (+country code)" mode="outlined" value={phone} onChangeText={setPhone} disabled={busy} keyboardType="phone-pad" autoComplete="off" placeholder="+12025550123" /><Text style={styles.body}>Start with + and the country code: +1 for the U.S. and Canada. Example: +12025550123. Spaces and dashes are allowed. This security number is separate from the profile contact number.</Text></>}
      <Text style={styles.body}>Status: {status.required ? status.enrolled ? 'Enabled and verified' : 'Required · awaiting first verification' : 'Not required'}</Text>
      <TouchableOpacity accessibilityRole="button" style={styles.primary} disabled={busy || (required && !phone.trim())} onPress={() => save({ required, phone_number: phone })}><Text style={styles.primaryText}>{busy ? 'Saving…' : 'Save MFA settings'}</Text></TouchableOpacity>
      {status.required && <TouchableOpacity accessibilityRole="button" style={styles.secondary} disabled={busy} onPress={() => save({ required: true, phone_number: phone, reset: true })}><Text>Reset MFA</Text></TouchableOpacity>}
      <Text style={styles.body}>After a reset, the user verifies their number again. Confirm their identity before resetting access.</Text>
    </> : <Text style={styles.body}>This user is not eligible for MFA.</Text>}
    <TouchableOpacity accessibilityRole="button" style={styles.secondary} disabled={busy} onPress={onClose}><Text>Back to user search</Text></TouchableOpacity>
  </View>;
}
