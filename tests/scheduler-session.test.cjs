const {test}=require('node:test');
const assert=require('node:assert/strict');
const React=require('react');
const {create,act}=require('react-test-renderer');
const {loader}=require('./schedulerHarness.cjs');
global.IS_REACT_ACT_ENVIRONMENT=true;
const response=(status,data)=>new Response(JSON.stringify(data),{status});
const pm={id:31,isProjectManager:true,access:{can_access_scheduler:true,can_access_operations:false}};
async function mount(fetch,initial={}){
 const stored=new Map(Object.entries(initial)),owners=[];
 const load=loader({'expo-secure-store':{getItemAsync:async k=>stored.get(k)||null,setItemAsync:async(k,v)=>stored.set(k,v),deleteItemAsync:async k=>stored.delete(k)},'../utils/photoUploadQueue':{photoUploadQueue:{setOwner:async id=>owners.push(id)}},'react-native-toast-message':{},'expo-router':{router:{replace(){}}}},{fetch});
 const {AuthContext,AuthProvider}=load('providers/AuthProvider.tsx');
 let auth,tree;
 function Capture(){auth=React.useContext(AuthContext);return null;}
 await act(async()=>{tree=create(React.createElement(AuthProvider,null,React.createElement(Capture)));});
 return {get auth(){return auth;},stored,owners,close:()=>act(async()=>tree.unmount())};
}
test('cold session restoration refreshes an expired token and obtains Scheduler Only access',async()=>{
 const e=await mount(async(url,options)=>{
  if(url.endsWith('/token/refresh/'))return response(200,{access:'renewed'});
  return options.headers.Authorization==='JWT old'?response(401,{detail:'expired'}):response(200,pm);
 },{accessToken:'old',refreshToken:'refresh'});
 assert.equal(e.auth.authIsBootstrapping,false);assert.equal(e.auth.currentUser.id,31);
 assert.equal(e.auth.currentUser.access.can_access_operations,false);assert.equal(e.stored.get('accessToken'),'renewed');
 await e.close();
});
test('refreshing permissions updates access without changing account or photo ownership',async()=>{
 let data=pm;
 const e=await mount(async()=>response(200,data),{accessToken:'valid'});
 data={...pm,access:{can_access_scheduler:false,can_access_operations:false,scheduler_reactivation_review_required:true}};
 await act(async()=>{await e.auth.refreshCurrentUser();});
 assert.equal(e.auth.currentUser.access.can_access_scheduler,false);assert.equal(e.auth.currentUser.id,31);
 assert.deepEqual(e.owners,[]);await e.close();
});
test('late profile response after sign-out cannot restore the previous user',async()=>{
 let resolve;
 let defer=false;
 const e=await mount(async()=>defer?new Promise(r=>{resolve=r;}):response(200,pm),{accessToken:'valid'});
 defer=true;let pending;
 await act(async()=>{pending=e.auth.refreshCurrentUser().catch(error=>error);await Promise.resolve();});
 await act(async()=>{await e.auth.logout();});
 await act(async()=>{resolve(response(200,pm));await pending;});
 assert.equal(e.auth.currentUser,null);assert.equal(e.auth.token,null);assert.equal(e.stored.size,0);
 await e.close();
});
test('sign-out and login to another user do not reuse previous Scheduler policy',async()=>{
 let current=pm;
 const e=await mount(async url=>url.endsWith('/token/web/')?response(200,{access:'next',refresh:'next-refresh'}):response(200,current),{accessToken:'valid'});
 await act(async()=>{await e.auth.logout();});
 current={id:32,isCustomer:true,isProjectManager:false,access:{can_access_scheduler:false,can_access_operations:true}};
 await act(async()=>{await e.auth.login('fictional-customer','test');});
 assert.equal(e.auth.currentUser.id,32);assert.equal(e.auth.currentUser.access.can_access_scheduler,false);
 assert.equal(e.stored.get('accessToken'),'next');assert.deepEqual(e.owners,[null,null]);await e.close();
});

test('retry returns to the last permitted Scheduler section after either WebView process stops', async () => {
 const employee = {...pm, can_access_time_tracking: true};
 const auth = {currentUser: employee, refreshCurrentUser: async () => employee, logout: async () => {}};
 const scripts = [];
 const questions = [];
 const MockWebView = React.forwardRef((props, ref) => {
  React.useImperativeHandle(ref, () => ({injectJavaScript: value => scripts.push(value)}));
  return React.createElement('WebView', props);
 });
 const load = loader({
  'react-native': {
   ActivityIndicator: 'ActivityIndicator', AppState: {addEventListener: () => ({remove() {}})},
   Alert: {prompt: (...args) => questions.push(args)},
   Platform: {OS: 'ios'}, StyleSheet: {create: styles => styles}, Text: 'Text',
   TouchableOpacity: 'TouchableOpacity', View: 'View',
  },
  'react-native-webview': {WebView: MockWebView},
  'expo-file-system/legacy': {},
  'expo-sharing': {},
  '../hooks/useAuth': {useAuth: () => auth},
  '../services/schedulerService': {},
  '../services/scheduler-punch': {},
  '../services/httpService': {},
 });
 const {SCHEDULER_WEB_URL} = load('utils/schedulerBridge.ts');
 const {default: SchedulerWebView} = load('components/SchedulerWebView.tsx');
 let tree;
 await act(async () => { tree = create(React.createElement(SchedulerWebView)); });
 try {
  for (const [event, section] of [
   ['onContentProcessDidTerminate', 'my-coverage'],
   ['onRenderProcessGone', 'my-availability'],
  ]) {
   const url = new URL(SCHEDULER_WEB_URL);
   url.searchParams.set('section', section);
   const view = tree.root.findByType('WebView');
   await act(async () => {
    view.props.onNavigationStateChange({url: url.href});
    view.props[event]();
   });
   assert.equal(tree.root.findAllByType('WebView').length, 0);
   const retry = tree.root.findByType('TouchableOpacity');
   assert.equal(retry.findByType('Text').props.children, 'Retry');
   await act(async () => retry.props.onPress());
   assert.equal(tree.root.findByType('WebView').props.source.uri, url.href);
  }
  const send = (view, message) => view.props.onMessage({
   nativeEvent: {url: SCHEDULER_WEB_URL, data: JSON.stringify({channel: 'lto.scheduler.v1', ...message})},
  });
  const current = tree.root.findByType('WebView');
  await act(async () => {
   await send(current, {kind: 'reason-prompt', id: 'reason-1', data: 'Initial reason'});
   await send(current, {kind: 'reason-prompt', id: 'reason-1', data: 'Ignored repeat'});
  });
  assert.equal(questions.length, 1);
  assert.equal(questions[0][4], 'Initial reason');
  await act(async () => questions[0][2][1].onPress('Synthetic correction'));
  assert.ok(scripts.some(script => script.includes('Synthetic correction')));
  await act(async () => {
   await send(current, {kind: 'view-state', section: 'my-schedule', panel: 'my-timesheets', timesheetWeek: '2026-12-07'});
   current.props.onContentProcessDidTerminate();
  });
  await act(async () => tree.root.findByType('TouchableOpacity').props.onPress());
  const restored = new URL(tree.root.findByType('WebView').props.source.uri);
  assert.equal(restored.searchParams.get('section'), 'my-schedule');
  assert.equal(restored.searchParams.get('panel'), 'my-timesheets');
  assert.equal(restored.searchParams.get('timesheetWeek'), '2026-12-07');
 } finally {
  await act(async () => tree.unmount());
 }
});

test('Android Back stays in Scheduler while the authorized web view can handle it', async () => {
 const auth = {currentUser: pm, refreshCurrentUser: async () => pm};
 const scripts = [];
 let pressBack;
 const MockWebView = React.forwardRef((props, ref) => {
  React.useImperativeHandle(ref, () => ({injectJavaScript: value => scripts.push(value)}));
  return React.createElement('WebView', props);
 });
 const load = loader({
  'react-native': {
   ActivityIndicator: 'ActivityIndicator', AppState: {addEventListener: () => ({remove() {}})},
   BackHandler: {addEventListener: (event, handler) => {
    assert.equal(event, 'hardwareBackPress');
    pressBack = handler;
    return {remove: () => { pressBack = undefined; }};
   }},
   Platform: {OS: 'android'}, StyleSheet: {create: styles => styles}, Text: 'Text',
   TouchableOpacity: 'TouchableOpacity', View: 'View',
  },
  'react-native-webview': {WebView: MockWebView},
  'expo-file-system/legacy': {},
  'expo-sharing': {},
  '../hooks/useAuth': {useAuth: () => auth},
  '../services/schedulerService': {},
  '../services/scheduler-punch': {},
  '../services/httpService': {},
 });
 const {SCHEDULER_WEB_URL} = load('utils/schedulerBridge.ts');
 const {default: SchedulerWebView} = load('components/SchedulerWebView.tsx');
 let tree;
 await act(async () => { tree = create(React.createElement(SchedulerWebView)); });
 try {
  const view = tree.root.findByType('WebView');
  const state = (url, canHandleBack) => view.props.onMessage({nativeEvent: {
   url, data: JSON.stringify({channel: 'lto.scheduler.v1', kind: 'back-state', canHandleBack}),
  }});
  view.props.onLoadStart({nativeEvent: {url: SCHEDULER_WEB_URL}});
  assert.equal(pressBack(), false);
  await state('https://example.invalid/', true);
  assert.equal(pressBack(), false);
  await state(SCHEDULER_WEB_URL, true);
  view.props.onLoadStart({nativeEvent: {url: `${SCHEDULER_WEB_URL}?panel=my-timesheets`}});
  assert.equal(pressBack(), true);
  assert.equal(scripts.filter(script => script.includes('lto-scheduler-back')).length, 1);
  assert.equal(tree.root.findByType('WebView').props.source.uri, SCHEDULER_WEB_URL);
  await state(SCHEDULER_WEB_URL, false);
  assert.equal(pressBack(), false);
 } finally {
  await act(async () => tree.unmount());
 }
 assert.equal(pressBack, undefined);
});
