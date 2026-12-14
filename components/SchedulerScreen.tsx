import { Text, TouchableOpacity, View, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, useRouter } from 'expo-router';
import { useIsFocused } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../hooks/useAuth';
import { canUseNativeScheduler, canUseOperations, signedInLanding } from '../utils/moduleAccess';
import SchedulerWebView from './SchedulerWebView';
import { isStaging } from '../services/apiConfig';

export default function SchedulerScreen() {
  const { currentUser } = useAuth();
  const router = useRouter();
  const focused = useIsFocused();
  if (!currentUser) return <Redirect href="/login" />;
  if (!canUseNativeScheduler(currentUser)) return <Redirect href={signedInLanding(currentUser)} />;
  if (!focused) return null;
  return <SafeAreaView style={styles.screen}>
    <View style={styles.header}>
      {canUseOperations(currentUser) && <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back to jobs" style={styles.action} onPress={() => router.replace('/jobs')}>
        <Ionicons name="chevron-back" size={25} color="white" />
      </TouchableOpacity>}
      <Text accessibilityRole="header" style={styles.title}>{isStaging ? 'Scheduler · Staging' : 'Scheduler'}</Text>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Account and sign out" style={styles.action} onPress={() => router.replace('/more')}>
        <Ionicons name="ellipsis-horizontal" size={25} color="white" />
      </TouchableOpacity>
    </View>
    <SchedulerWebView key={currentUser.id} />
  </SafeAreaView>;
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#EF4444' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, minHeight: 54 },
  title: { flex: 1, fontSize: 20, color: 'white', fontWeight: '700', paddingHorizontal: 8 },
  action: { minWidth: 44, minHeight: 44, justifyContent: 'center', alignItems: 'center' },
});
