import { useState } from 'react';
import { View, Text, Button } from 'react-native';
import { Redirect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../hooks/useAuth';
import { signedInLanding } from '../utils/moduleAccess';

export default function ModuleAccessScreen() {
  const { currentUser, logout, refreshCurrentUser } = useAuth();
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  if (!currentUser) return <Redirect href="/login" />;
  if (signedInLanding(currentUser) !== '/module-access') return <Redirect href={signedInLanding(currentUser)} />;
  return <SafeAreaView style={{ flex: 1, backgroundColor: '#F3F4F6', justifyContent: 'center', padding: 24 }}>
    <View style={{ gap: 20 }}>
      <Text accessibilityRole="header" style={{ fontSize: 24, fontWeight: '700' }}>Access needs review</Text>
      <Text style={{ fontSize: 16, lineHeight: 24 }}>{currentUser.access?.scheduler_reactivation_review_required
        ? 'An administrator needs to review your Scheduler access after reactivation.'
        : 'Your assigned workspace is not available in this app. Ask an administrator to review your access.'}</Text>
      {!!error && <Text accessibilityRole="alert">{error}</Text>}
      <Button title={busy ? 'Checking…' : 'Check access again'} disabled={busy} onPress={async () => {
        setBusy(true); setError(''); try { await refreshCurrentUser(); } catch { setError('Check your connection and try again.'); } finally { setBusy(false); }
      }} /><Button title="Sign out" onPress={() => void logout()} />
    </View>
  </SafeAreaView>;
}
