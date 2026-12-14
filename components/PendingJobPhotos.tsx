import React, { useState } from 'react';
import { Alert, FlatList, Image, Text, TouchableOpacity, View } from 'react-native';
import ImageViewing from 'react-native-image-viewing';
import { usePhotoUploads } from '../providers/PhotoUploadProvider';

export default function PendingJobPhotos({ jobId }: { jobId: string }) {
  const queue = usePhotoUploads();
  const [preview, setPreview] = useState<string | null>(null);
  const selections = queue.selections.filter(s => s.jobId === jobId && s.state !== 'done');
  const action = (promise: Promise<void>) => promise.catch(() => Alert.alert('Could not update upload', 'Your photos remain saved. Please try again.'));
  return <View>
    {queue.error ? <Text style={{ color: '#B91C1C', marginVertical: 8 }}>{queue.error}</Text> : null}
    {selections.map(selection => {
      const saved = selection.entries.filter(e => e.done).length;
      const failed = selection.state === 'failed' || selection.batches.some(b => b.state === 'failed' || b.state === 'waiting');
      return <View key={selection.id} style={{ paddingVertical: 12 }}>
        <Text accessibilityLiveRegion="polite" style={{ fontWeight: '600', color: '#334155' }}>
          {selection.state === 'saving' ? 'Saving photos on this phone…' : selection.state === 'preparing' ? 'Preparing photos…' : `${saved}/${selection.entries.length} photos uploaded`}
        </Text>
        <Text style={{ color: '#64748B', marginVertical: 6 }}>
          {selection.error || (selection.state === 'saving' || selection.state === 'preparing'
            ? 'You can continue using LiveTakeoff. Keep the app open while photos are prepared.'
            : queue.backgroundAvailable ? 'Uploads can continue while you use other apps. Reopen LiveTakeoff to check completion.'
            : 'Keep LiveTakeoff open to upload. You can navigate to other jobs.')}
        </Text>
        <FlatList horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}
          initialNumToRender={4} maxToRenderPerBatch={4} windowSize={3}
          data={selection.entries.filter(e => !e.done)} keyExtractor={entry => entry.id}
          renderItem={({ item: entry }) => {
            const batch = selection.batches.find(b => b.photoIds.includes(entry.id));
            const label = batch?.state === 'uploading' ? 'Uploading' : batch?.state === 'failed' ? 'Needs attention' : batch?.state === 'waiting' ? 'Will retry' : entry.prepared ? 'Queued' : 'Preparing';
            return <TouchableOpacity key={entry.id} accessibilityLabel={`Photo ${label}`} onPress={() => setPreview(entry.prepared?.uri || entry.original.uri)}>
              <Image source={{ uri: entry.prepared?.uri || entry.original.uri }} resizeMethod="resize" style={{ width: 130, height: 110, borderRadius: 6 }} />
              <Text style={{ color: '#475569', paddingTop: 4 }}>{label}</Text>
            </TouchableOpacity>;
          }} />
        {selection.state !== 'saving' ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16, paddingTop: 10 }}>
          {failed ? <TouchableOpacity onPress={() => { void action(queue.retry(selection.id)); }}><Text style={{ color: '#2563EB' }}>Retry</Text></TouchableOpacity> : null}
          {failed && queue.backgroundAvailable ? <TouchableOpacity onPress={() => { void action(queue.retry(selection.id, true)); }}><Text style={{ color: '#2563EB' }}>Upload with app open</Text></TouchableOpacity> : null}
          <TouchableOpacity onPress={() => Alert.alert('Remove pending photos?', 'Photos already received by the server stay in the job. Only unfinished uploads will be removed from this phone.', [
            { text: 'Keep photos', style: 'cancel' },
            { text: 'Remove pending', style: 'destructive', onPress: () => { void action(queue.discard(selection.id)); } },
          ])}><Text style={{ color: '#B91C1C' }}>Remove pending</Text></TouchableOpacity>
        </View> : null}
      </View>;
    })}
    <ImageViewing images={preview ? [{ uri: preview }] : []} imageIndex={0} visible={!!preview} onRequestClose={() => setPreview(null)} />
  </View>;
}
