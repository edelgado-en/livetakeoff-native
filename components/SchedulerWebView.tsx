import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, BackHandler, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { WebView, WebViewMessageEvent } from 'react-native-webview';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { useAuth } from '../hooks/useAuth';
import { canUseNativeScheduler } from '../utils/moduleAccess';
import { isSchedulerMessageSource, isSchedulerPage, parseSchedulerMessage, schedulerRecoveryUrl, schedulerResponseScript, SCHEDULER_CHANNEL, SCHEDULER_WEB_URL } from '../utils/schedulerBridge';
import { executeSchedulerRequest, schedulerFailure } from '../services/schedulerService';
import { executeLocationPermissionRequest, executeOwnCorrection, executePunchRequest, LOCATION_PERMISSION_PATH, OWN_CORRECTION_PATH, PUNCH_PATH } from '../services/scheduler-punch';
import { ApiError } from '../services/httpService';

export default function SchedulerWebView() {
  const { currentUser, refreshCurrentUser, logout } = useAuth();
  const web = useRef<WebView>(null);
  const topLevelUrl = useRef('');
  const lastPage = useRef(SCHEDULER_WEB_URL);
  const lastView = useRef<{ owner: unknown; url: string } | null>(null);
  const canHandleBack = useRef(false);
  const reasonPromptOpen = useRef(false);
  const [retryUrl, setRetryUrl] = useState(SCHEDULER_WEB_URL);
  const [attempt, setAttempt] = useState(0), [error, setError] = useState('');
  const [verified, setVerified] = useState(false), [ready, setReady] = useState(false);
  const current = useRef(currentUser);
  current.current = currentUser;
  const run = useRef(newGeneration());

  useEffect(() => {
    const generation = newGeneration();
    run.current = generation;
    topLevelUrl.current = '';
    canHandleBack.current = false;
    setError(''); setVerified(false); setReady(false);
    refreshCurrentUser().then(user => {
      if (!generation.active) return;
      if (canUseNativeScheduler(user)) setVerified(true);
      else setError('Scheduler access is unavailable. Ask an administrator to review your access.');
    }).catch(() => { if (generation.active) setError('Unable to check your access. Check your connection and retry.'); });
    return () => { generation.active = false; generation.controllers.forEach(controller => controller.abort()); };
  }, [currentUser?.id, attempt, refreshCurrentUser]);

  useEffect(() => {
    if (!verified || ready || error) return;
    const timer = setTimeout(() => setError('Scheduler could not load. Check your connection and retry.'), 25000);
    return () => clearTimeout(timer);
  }, [verified, ready, error]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active' && ready) {
        void refreshCurrentUser().then(user => {
          if (canUseNativeScheduler(user)) web.current?.injectJavaScript("window.dispatchEvent(new Event('focus'));true;");
        }).catch(() => {});
      }
    });
    return () => subscription.remove();
  }, [ready, refreshCurrentUser]);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!canHandleBack.current || !web.current || !isSchedulerPage(topLevelUrl.current)) return false;
      web.current.injectJavaScript("window.dispatchEvent(new Event('lto-scheduler-back')); true;");
      return true;
    });
    return () => subscription.remove();
  }, []);

  const onMessage = useCallback(async (event: WebViewMessageEvent) => {
    if (!isSchedulerMessageSource(event.nativeEvent.url, topLevelUrl.current, Platform.OS) || !canUseNativeScheduler(current.current) || event.nativeEvent.data.length > 512000) return;
    let raw;
    try { raw = JSON.parse(event.nativeEvent.data); } catch { return; }
    if (raw?.channel === SCHEDULER_CHANNEL && raw.kind === 'ready') {
      setReady(true);
      web.current?.injectJavaScript(`window.ltoSchedulerPunchReady = true; window.ltoSchedulerTimesheetsReady = true; window.ltoSchedulerLocationPermissionReady = true; window.ltoSchedulerNativeReasonReady = ${Platform.OS === 'ios'}; window.dispatchEvent(new Event('lto-scheduler-punch-ready')); true;`);
      return;
    }
    if (raw?.channel === SCHEDULER_CHANNEL && raw.kind === 'view-state') {
      const url = schedulerRecoveryUrl(raw.section, raw.panel, raw.timesheetWeek);
      if (url) lastView.current = { owner: current.current?.id, url };
      return;
    }
    if (raw?.channel === SCHEDULER_CHANNEL && raw.kind === 'back-state') {
      canHandleBack.current = raw.canHandleBack === true;
      return;
    }
    if (raw?.channel === SCHEDULER_CHANNEL && raw.kind === 'reason-prompt') {
      if (Platform.OS !== 'ios' || current.current?.can_access_time_tracking !== true ||
          typeof raw.id !== 'string' || !/^[\w-]{1,100}$/.test(raw.id)) return;
      const generation = run.current;
      if (!generation.active || generation.ids.has(raw.id)) return;
      if (reasonPromptOpen.current) {
        web.current?.injectJavaScript(schedulerResponseScript({ id: raw.id, ok: false, status: 409,
          data: { detail: 'Finish the open reason prompt first.' } }));
        return;
      }
      generation.ids.add(raw.id);
      if (generation.ids.size > 2000) generation.ids.delete(generation.ids.values().next().value!);
      reasonPromptOpen.current = true;
      const owner = current.current?.id;
      const finish = (reason: string | null) => {
        reasonPromptOpen.current = false;
        if (generation.active && current.current?.id === owner && current.current?.can_access_time_tracking === true) {
          web.current?.injectJavaScript(schedulerResponseScript({ id: raw.id, ok: true, data: reason?.slice(0, 280) ?? null }));
        }
      };
      Alert.prompt('Reason for punch change', 'Enter up to 280 characters.', [
        { text: 'Cancel', style: 'cancel', onPress: () => finish(null) },
        { text: 'Done', onPress: (value?: string) => finish(value ?? '') },
      ], 'plain-text', typeof raw.data === 'string' ? raw.data.slice(0, 280) : '');
      return;
    }
    const message = parseSchedulerMessage(event.nativeEvent.data);
    const generation = run.current;
    if (!message || !generation.active || generation.ids.has(message.id)) return;
    const owner = current.current?.id;
    const assertActive = () => {
      if (!generation.active || current.current?.id !== owner || !canUseNativeScheduler(current.current)) throw new Error('Scheduler session changed');
    };
    if (generation.controllers.size >= 20) {
      web.current?.injectJavaScript(schedulerResponseScript({ id: message.id, ok: false, status: 429, data: { detail: 'Please wait for the current requests to finish.' } }));
      return;
    }
    generation.ids.add(message.id);
    // Retain a bounded replay window; a page always generates fresh request IDs.
    if (generation.ids.size > 2000) generation.ids.delete(generation.ids.values().next().value!);
    const controller = new AbortController();
    generation.controllers.add(controller);
    const timeout = setTimeout(() => controller.abort(), 40000);
    let exportedFile: string | null = null;
    let shared = false;
    try {
      const punch = message.path === PUNCH_PATH;
      const locationPermission = message.path === LOCATION_PERMISSION_PATH;
      if ((punch || locationPermission || message.path === OWN_CORRECTION_PATH || [
        'time-tracking/v1/me/location-notice/', 'time-tracking/v1/me/timesheets/', 'time-tracking/v1/me/punch-fix-requests/',
      ].includes(message.path)) && current.current?.can_access_time_tracking !== true) {
        throw new ApiError('Time Tracking unavailable', 403, { detail: 'Time Tracking is unavailable for this account.' });
      }
      const options = { signal: controller.signal, assertActive };
      let data;
      if (punch) data = await executePunchRequest(message, options, generation.punch);
      else if (locationPermission) data = await executeLocationPermissionRequest(options);
      else if (message.path === OWN_CORRECTION_PATH) data = await executeOwnCorrection(message, options);
      else data = await executeSchedulerRequest(message, options);
      clearTimeout(timeout);
      assertActive();
      if (message.kind === 'export') {
        const format = message.params!.export_format;
        if (!FileSystem.cacheDirectory || !await Sharing.isAvailableAsync()) throw new Error('Sharing unavailable');
        assertActive();
        const directory = `${FileSystem.cacheDirectory}scheduler-exports/`;
        await FileSystem.makeDirectoryAsync(directory, { intermediates: true });
        // Do not delete a just-shared file while the receiving app is reading it.
        // Expire our own older cache files on the next export instead.
        const staleBefore = Date.now() / 1000 - 86400;
        for (const name of await FileSystem.readDirectoryAsync(directory)) {
          if (!/^scheduler-history-[\w-]+\.(csv|json)$/.test(name)) continue;
          const info = await FileSystem.getInfoAsync(directory + name);
          if (info.exists && info.modificationTime < staleBefore) await FileSystem.deleteAsync(directory + name, { idempotent: true });
        }
        exportedFile = `${directory}scheduler-history-${message.id}.${format}`;
        await FileSystem.writeAsStringAsync(exportedFile, String(data));
        assertActive();
        await Sharing.shareAsync(exportedFile, { mimeType: format === 'csv' ? 'text/csv' : 'application/json', dialogTitle: 'Scheduler history', UTI: format === 'csv' ? 'public.comma-separated-values-text' : 'public.json' });
        shared = true;
        data = null;
      }
      assertActive();
      web.current?.injectJavaScript(schedulerResponseScript({ id: message.id, ok: true, data }));
    } catch (failure) {
      if (!generation.active || current.current?.id !== owner) return;
      const result = schedulerFailure(failure);
      web.current?.injectJavaScript(schedulerResponseScript({ id: message.id, ok: false, ...result }));
      if (result.status === 401) void logout();
      else if (result.status === 403) void refreshCurrentUser().catch(() => {});
    } finally {
      clearTimeout(timeout); generation.controllers.delete(controller);
      if (exportedFile && !shared) void FileSystem.deleteAsync(exportedFile, { idempotent: true }).catch(() => {});
    }
  }, [logout, refreshCurrentUser]);

  return <View style={styles.container}>
    {verified && !error && <WebView key={`${currentUser?.id}-${attempt}`} ref={web} source={{ uri: retryUrl }}
      style={styles.container} onMessage={onMessage} incognito sharedCookiesEnabled={false} thirdPartyCookiesEnabled={false}
      originWhitelist={['*']} onShouldStartLoadWithRequest={navigation => isSchedulerPage(navigation.url)}
      onLoadStart={({ nativeEvent }) => {
        // Android can report a same-document history change as a load start.
        topLevelUrl.current = isSchedulerPage(nativeEvent.url) ? nativeEvent.url : '';
      }}
      onNavigationStateChange={({ url }) => {
        if (isSchedulerPage(url)) topLevelUrl.current = lastPage.current = url;
        else {
          topLevelUrl.current = '';
          setError('Scheduler opened an unexpected page. Please retry.');
        }
      }}
      onError={() => setError('Scheduler could not load. Check your connection and retry.')}
      onHttpError={event => { if (isSchedulerPage(event.nativeEvent.url)) setError('Scheduler is temporarily unavailable. Please retry.'); }}
      onContentProcessDidTerminate={() => setError('Scheduler was interrupted. Reload to see the latest saved information.')}
      onRenderProcessGone={() => setError('Scheduler was interrupted. Reload to see the latest saved information.')}
      javaScriptEnabled domStorageEnabled setSupportMultipleWindows={false} allowFileAccess={false}
      allowFileAccessFromFileURLs={false} allowUniversalAccessFromFileURLs={false} mixedContentMode="never"
      allowsBackForwardNavigationGestures={false} webviewDebuggingEnabled={__DEV__} />}
    {(!ready || !!error) && <View style={styles.notice}>
      {error ? <><Text accessibilityRole="alert" style={styles.message}>{error}</Text>
        <TouchableOpacity accessibilityRole="button" style={styles.button} onPress={() => {
          const remembered = lastView.current;
          setRetryUrl(remembered && remembered.owner === current.current?.id ? remembered.url : lastPage.current);
          setAttempt(value => value + 1);
        }}><Text style={styles.buttonText}>Retry</Text></TouchableOpacity></>
        : <><ActivityIndicator color="#EF4444" /><Text style={styles.message}>Loading Scheduler…</Text></>}
    </View>}
  </View>;
}

function newGeneration() {
  return {
    active: true, controllers: new Set<AbortController>(), ids: new Set<string>(),
    punch: { pending: null, submitting: false },
  };
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F1F5F9' },
  notice: { ...StyleSheet.absoluteFillObject, backgroundColor: '#F1F5F9', justifyContent: 'center', alignItems: 'center', padding: 24, gap: 20 },
  message: { color: '#334155', fontSize: 16, lineHeight: 24, textAlign: 'center' },
  button: { backgroundColor: '#EF4444', paddingVertical: 14, paddingHorizontal: 28, borderRadius: 8 },
  buttonText: { color: 'white', fontWeight: '600', fontSize: 16 },
});
