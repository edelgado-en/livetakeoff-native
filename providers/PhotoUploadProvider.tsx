import React, { createContext, useContext, useEffect, useReducer } from 'react';
import { AppState, Text, TouchableOpacity, View } from 'react-native';
import { usePathname, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AuthContext } from './AuthProvider';
import { photoUploadQueue } from '../utils/photoUploadQueue';
import { canUseOperations } from '../utils/moduleAccess';

const PhotoContext = createContext({ queue: photoUploadQueue, revision: 0 });
export const usePhotoUploads = () => useContext(PhotoContext).queue;

export function PhotoUploadProvider({ children }: { children: React.ReactNode }) {
  const { currentUser, authIsBootstrapping } = useContext(AuthContext);
  const [revision, refresh] = useReducer(value => value + 1, 0);
  const pathname = usePathname();
  const router = useRouter();
  const owner = !canUseOperations(currentUser) || currentUser?.id == null ? null : String(currentUser.id);
  useEffect(() => photoUploadQueue.subscribe(refresh), []);
  useEffect(() => {
    if (!authIsBootstrapping) void photoUploadQueue.setOwner(owner).then(() => photoUploadQueue.pump()).catch(() => {
      photoUploadQueue.error = 'Unable to restore your saved uploads. Your photos have not been removed.';
      refresh();
    });
  }, [owner, authIsBootstrapping]);
  useEffect(() => {
    const tick = () => { if (AppState.currentState === 'active') void photoUploadQueue.pump(); };
    const timer = setInterval(tick, 2000);
    const listener = AppState.addEventListener('change', state => { if (state === 'active') tick(); });
    return () => { clearInterval(timer); listener.remove(); };
  }, []);
  const pending = owner === photoUploadQueue.owner ? photoUploadQueue.selections.filter(s => s.state !== 'done') : [];
  const first = pending[0];
  return <PhotoContext.Provider value={{ queue: photoUploadQueue, revision }}>
    <View style={{ flex: 1 }}>
      {children}
      {first && !pathname.startsWith(`/job-details/${first.jobId}`) ? <SafeAreaView edges={['bottom']} style={{ backgroundColor: '#EFF6FF' }}>
        <TouchableOpacity accessibilityRole="button" onPress={() => router.push(`/job-details/${first.jobId}` as any)} style={{ padding: 12 }}>
          <Text style={{ color: '#1E40AF', fontWeight: '600' }}>{pending.reduce((n, s) => n + s.entries.filter(e => !e.done).length, 0)} job photos pending</Text>
          <Text style={{ color: '#334155', marginTop: 3 }}>View photos and upload status in {first.label || 'the job'}.</Text>
        </TouchableOpacity>
      </SafeAreaView> : null}
    </View>
  </PhotoContext.Provider>;
}
