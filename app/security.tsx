import { useEffect, useRef, useState } from 'react';
import { ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { TextInput } from 'react-native-paper';
import { useRouter } from 'expo-router';
import { request } from '../services/httpService';
import MfaUserSettings, { securityError } from '../components/MfaUserSettings';
import { securityStyles as styles } from '../components/securityStyles';

type SearchUser = { id: number; name: string; username: string; required: boolean };
export default function SecurityScreen() {
  const router = useRouter();
  const [status, setStatus] = useState<any>(null), [error, setError] = useState('');
  const [query, setQuery] = useState(''), [results, setResults] = useState<SearchUser[]>([]), [selected, setSelected] = useState<SearchUser | null>(null);
  const [busy, setBusy] = useState(false), [searched, setSearched] = useState(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    request('/mfa/me/').then(data => { if (active.current) setStatus(data); }).catch(e => { if (active.current) setError(securityError(e)); });
    return () => { active.current = false; };
  }, []);
  const search = async () => {
    if (busy || query.trim().length < 2) return;
    setBusy(true); setError('');
    try { const data = await request(`/mfa/users/?q=${encodeURIComponent(query.trim())}`); if (active.current) { setResults(data.results); setSearched(true); } }
    catch (e) { if (active.current) setError(securityError(e)); }
    finally { if (active.current) setBusy(false); }
  };
  return <SafeAreaView style={styles.screen}><ScrollView automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
    <TouchableOpacity accessibilityRole="button" style={styles.secondary} onPress={() => router.back()}><Text>Back</Text></TouchableOpacity>
    <Text accessibilityRole="header" style={styles.title}>Security</Text>
    {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
    {!status ? <Text>Loading security settings…</Text> : <>
      <View style={styles.card}><Text style={styles.heading}>Your SMS verification</Text>
        <Text style={styles.body}>{status.required ? `Required · ${status.masked_phone}` : 'Not required for your account.'}</Text>
        {status.required && <Text style={styles.body}>Contact an admin to reset MFA if you lose access to your phone or need to change this number.</Text>}
      </View>
      {status.can_manage && (selected ? <MfaUserSettings key={selected.id} userId={selected.id} name={selected.name} onClose={() => { setSelected(null); setResults([]); setSearched(false); }} /> : <View style={styles.card}>
        <Text accessibilityRole="header" style={styles.heading}>Manage user MFA</Text><Text style={styles.body}>Search for an admin, account manager, internal coordinator, or anyone who already has MFA required.</Text>
        <TextInput mode="outlined" label="Name or username" value={query} onChangeText={setQuery} autoCapitalize="none" onSubmitEditing={search} />
        <TouchableOpacity accessibilityRole="button" style={styles.primary} disabled={busy || query.trim().length < 2} onPress={search}><Text style={styles.primaryText}>{busy ? 'Searching…' : 'Search users'}</Text></TouchableOpacity>
        {searched && !results.length && <Text>No matching users.</Text>}
        {results.map(user => <TouchableOpacity key={user.id} accessibilityRole="button" style={styles.secondary} onPress={() => setSelected(user)}><Text style={styles.label}>{user.name}</Text><Text>{user.username}</Text><Text>MFA {user.required ? 'required' : 'not required'}</Text></TouchableOpacity>)}
      </View>)}
    </>}
  </ScrollView></SafeAreaView>;
}
