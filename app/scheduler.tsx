import { Redirect } from 'expo-router';
// Keep a stable deep-link entry; the tab owns navigation history on both OSes.
export default function SchedulerEntry() { return <Redirect href="/schedule" />; }
