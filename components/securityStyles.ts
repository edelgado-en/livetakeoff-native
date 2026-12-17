import { StyleSheet } from 'react-native';

export const securityStyles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#f3f4f6' }, content: { padding: 20, gap: 20, paddingBottom: 40 },
  title: { fontSize: 26, fontWeight: '700', color: '#111827' }, heading: { fontSize: 20, fontWeight: '600', color: '#111827' },
  card: { backgroundColor: 'white', borderRadius: 12, borderWidth: 1, borderColor: '#d1d5db', padding: 16, gap: 14 },
  body: { fontSize: 16, lineHeight: 24, color: '#475569' }, error: { color: '#991b1b', fontSize: 16, lineHeight: 24 },
  primary: { backgroundColor: '#b91c1c', padding: 15, minHeight: 48, borderRadius: 8, alignItems: 'center' }, primaryText: { color: 'white', fontSize: 16, fontWeight: '600' },
  secondary: { borderColor: '#cbd5e1', borderWidth: 1, padding: 14, minHeight: 48, borderRadius: 8, alignItems: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 }, label: { flex: 1, fontSize: 16, color: '#111827' },
});
