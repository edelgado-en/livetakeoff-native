const {test}=require('node:test');
const assert=require('node:assert/strict');
const {loader}=require('./schedulerHarness.cjs');
const vm=require('node:vm');
const load=loader();
const access=load('utils/moduleAccess.ts'), bridge=load('utils/schedulerBridge.ts');
const user=(flags={},policy={})=>({id:1,isProjectManager:true,access:{can_access_scheduler:true,can_access_operations:true,...policy},...flags});
test('API access and PM audience govern Scheduler; coordinator precedence is retained',()=>{
 assert.equal(access.canUseNativeScheduler(user()),true);
 assert.equal(access.canUseNativeScheduler(user({isInternalCoordinator:true})),true);
 assert.equal(access.canUseNativeScheduler(user({isAdmin:true,isProjectManager:false})),false);
 assert.equal(access.canUseNativeScheduler(user({}, {can_access_scheduler:false})),false);
 assert.equal(access.canUseNativeScheduler({isProjectManager:true}),false);
 assert.equal(access.canUseNativeScheduler(null),false);
});
test('only-mode, review restriction, and normal login land on the right workspace',()=>{
 assert.equal(access.signedInLanding(user()),'/jobs');
 assert.equal(access.signedInLanding(user({}, {can_access_operations:false})),'/scheduler');
 assert.equal(access.signedInLanding(user({}, {can_access_operations:false,can_access_scheduler:false})),'/module-access');
 assert.equal(access.canUseOperations(user({}, {can_access_operations:false})),false);
});
const message=(changes={})=>({channel:'lto.scheduler.v1',kind:'request',id:'test-1',method:'GET',path:'context/',...changes});
test('bridge rejects external URLs, traversal, callbacks, malformed methods and exports',()=>{
 for(const path of ['https://evil.test/context/','../users/','users/','context/?x=1','plan/%2e%2e/users/','notifications/provider-status/','context/#x']) assert.equal(bridge.parseSchedulerMessage(JSON.stringify(message({path}))),null,path);
 for(const data of [message({method:'CONNECT'}),message({id:'x\";alert(1)'}),message({params:{headers:{Authorization:'bad'}}}),message({kind:'export',path:'plan/'}),message({kind:'export',path:'history/export/',params:{export_format:'../../secret'}})]) assert.equal(bridge.parseSchedulerMessage(JSON.stringify(data)),null);
});
test('all coordinator and personal routes retain opaque review data and wall clock strings',()=>{
 const paths=['plan/','plan/preview/','plan/publish/','plan/discard/','plan/clone-preview/','me/schedule/','me/availability/date-options/','entries/42/acknowledgments/','coverage-requests/3/review/','teams/2/coordinators/','employees/12/profile/','shift-definitions/42/roster/','account-reviews/2/reactivation/'];
 for(const path of paths)assert.ok(bridge.parseSchedulerMessage(JSON.stringify(message({path}))),path);
 const data={date:'2026-12-16',start:'09:00',end:'17:00',review_token:'opaque-signed-review',idempotency_key:'stable-id'};
 const result=bridge.parseSchedulerMessage(JSON.stringify(message({method:'POST',path:'plan/publish/',data})));
 assert.equal(JSON.stringify(result.data),JSON.stringify(data));
 assert.equal(bridge.schedulerEndpoint(message({path:'plan/',params:{start:'2026-12-16',team_id:12,search:'x & y'}})),'/scheduler/plan/?start=2026-12-16&team_id=12&search=x%20%26%20y');
});
test('bridge allows the D1 Time Tracking routes and only their supported methods',()=>{
 for(const path of ['time-tracking/v1/me/shifts/','time-tracking/v1/me/settings/','time-tracking/v1/employees/12/settings/']) {
  assert.ok(bridge.parseSchedulerMessage(JSON.stringify(message({path}))),path);
 }
 const path='time-tracking/v1/employees/12/settings/';
 assert.ok(bridge.parseSchedulerMessage(JSON.stringify(message({path,method:'PATCH'}))));
 for(const request of [message({path,method:'DELETE'}),message({path:'time-tracking/v1/me/shifts/',method:'PATCH'}),message({path:'time-tracking/v1/punches/'})]) {
  assert.equal(bridge.parseSchedulerMessage(JSON.stringify(request)),null);
 }
});
test('personal timesheets and fix submissions are narrowly allowlisted', () => {
 const parse = (method, path) => bridge.parseSchedulerMessage(JSON.stringify(message({ method, path })));
 assert.ok(parse('GET', 'time-tracking/v1/me/timesheets/'));
 assert.ok(parse('POST', 'time-tracking/v1/me/punch-corrections/'));
 assert.ok(parse('POST', 'time-tracking/v1/me/punch-fix-requests/'));
 assert.equal(parse('POST', 'time-tracking/v1/me/timesheets/'), null);
 assert.equal(parse('GET', 'time-tracking/v1/me/punch-fix-requests/'), null);
 assert.equal(parse('POST', 'time-tracking/v1/timesheets/1/approvals/'), null);
});
test('origin checks reject alternate domains, arbitrary pages, plaintext and credentials',()=>{
 assert.equal(bridge.isSchedulerPage('https://www.livetakeoff.com/native/scheduler?section=week'),true);
 for(const url of ['https://www.livetakeoff.com.evil.test/native/scheduler','https://evil.test/native/scheduler','https://www.livetakeoff.com/login','http://www.livetakeoff.com/native/scheduler','https://user:pass@www.livetakeoff.com/native/scheduler','javascript:alert(1)'])assert.equal(bridge.isSchedulerPage(url),false,url);
});
test('Android origin-only messages require the exact Scheduler top-level page',()=>{
 const origin='https://time-tracking-d1--livetakeoff-staging.netlify.app';
 const page=origin+'/native/scheduler';
 const accepts=(source,top,platform='android')=>bridge.isSchedulerMessageSource(source,top,platform,page);
 assert.equal(accepts(origin,page),true);
 assert.equal(accepts(origin+'/',page+'?section=week'),true);
 assert.equal(accepts(page,page,'ios'),true);
 for(const top of ['', origin+'/login', 'https://example.test/native/scheduler']) assert.equal(accepts(origin,top),false);
 for(const source of ['', origin+'/login', 'https://example.test', origin+'.example.test']) assert.equal(accepts(source,page),false);
 assert.equal(accepts(origin,page,'ios'),false);
});
test('response injection cannot execute operational text as code',()=>{
 const input={id:'1',ok:true,data:{note:'</script><script>throw 1</script>\u2028";globalThis.hacked=true;'}};
 let event;
 vm.runInNewContext(bridge.schedulerResponseScript(input),{window:{dispatchEvent:e=>event=e},CustomEvent:class{constructor(name,options){this.detail=options.detail;}}});
 assert.equal(event.detail.data.note,input.data.note);
 assert.equal(event.detail.channel,'lto.scheduler.v1');
});
function service(fetch){
 const storage=new Map([['accessToken','access-A'],['refreshToken','refresh-A']]);
 const read=loader({'expo-secure-store':{getItemAsync:async k=>storage.get(k),setItemAsync:async(k,v)=>storage.set(k,v),deleteItemAsync:async k=>storage.delete(k)},'react-native-toast-message':{},'expo-router':{router:{replace(){}}}},{fetch});
 return {...read('services/schedulerService.ts'),storage};
}
const response=(status,data)=>new Response(JSON.stringify(data),{status});
test('native transport refreshes expired access and forwards mutations once after 401',async()=>{
 const calls=[];
 const s=service(async(url,options)=>{
  calls.push({url,options});
  if(url.endsWith('/token/refresh/'))return response(200,{access:'access-B'});
  if(options.headers.Authorization==='JWT access-A')return response(401,{detail:'Expired'});
  return response(200,{acknowledged:true});
 });
 const result=await s.executeSchedulerRequest(message({method:'POST',path:'entries/42/acknowledgments/',data:{revision_id:7}}),{signal:new AbortController().signal,assertActive(){}});
 assert.equal(result.acknowledged,true);
 assert.equal(calls.length,3);
 assert.equal(calls[2].options.headers.Authorization,'JWT access-B');
 assert.deepEqual(JSON.parse(calls[2].options.body),{revision_id:7});
 assert.ok(calls.every(c=>c.url.startsWith('https://api-livetakeoff.herokuapp.com/api/')));
});
test('backend validation and review tokens survive the bridge unchanged',async()=>{
 const data={detail:'Review required',review_token:'signed',warnings:[{key:'w1',message:'Availability conflict'}]};
 const s=service(async()=>response(400,data));
 try{await s.executeSchedulerRequest(message(),{signal:new AbortController().signal,assertActive(){}});assert.fail('expected error');}
 catch(e){assert.equal(JSON.stringify(s.schedulerFailure(e).data),JSON.stringify(data));}
});
test('network failures do not retry writes and server failures never expose HTML',async()=>{
 let count=0;const s=service(async()=>{count++;throw new Error('private connection details');});
 try{await s.executeSchedulerRequest(message({method:'POST'}),{signal:new AbortController().signal,assertActive(){}});}catch(e){assert.ok(!JSON.stringify(s.schedulerFailure(e)).includes('private'));}
 assert.equal(count,1);
 const server=service(async()=>new Response('<html>private traceback</html>',{status:500}));
 try{await server.executeSchedulerRequest(message(),{signal:new AbortController().signal,assertActive(){}});}catch(e){assert.ok(!JSON.stringify(server.schedulerFailure(e)).includes('traceback'));}
});
test('account change stops a request before it uses the new account token',async()=>{
 let calls=0;const s=service(async()=>{calls++;return response(200,{});});
 await assert.rejects(s.executeSchedulerRequest(message(),{signal:new AbortController().signal,assertActive(){throw new Error('Changed');}}),/Changed/);
 assert.equal(calls,0);
});
test('history export preserves CSV bytes for the native share sheet',async()=>{
 const s=service(async()=>new Response('name,date\r\nFictional,2026-12-16\r\n'));
 const text=await s.executeSchedulerRequest(message({kind:'export',path:'history/export/',params:{export_format:'csv'}}),{signal:new AbortController().signal,assertActive(){}});
 assert.equal(text,'name,date\r\nFictional,2026-12-16\r\n');
});

const React=require('react');
const {renderToString}=require('react-dom/server');
function navigation(userValue,rootGate){
 const context=React.createContext({currentUser:userValue,authIsBootstrapping:false,refreshCurrentUser:async()=>userValue});
 const Navigator=({children})=>React.createElement(React.Fragment,null,children);
 Navigator.Protected=({guard,children})=>guard?children:null;
 Navigator.Screen=({name})=>React.createElement('span',null,name+'|');
 const mock={
  'expo-router':{Tabs:Navigator,Stack:Navigator},
  'react-native':{View:'div',Text:'span',StyleSheet:{create:s=>s},Platform:{OS:'ios'},useWindowDimensions:()=>({fontScale:1}),AppState:{addEventListener:()=>({remove(){}})}},
  '@expo/vector-icons':{Ionicons:()=>null,MaterialIcons:()=>null},
  '../../providers/AuthProvider':{AuthContext:context},'../providers/AuthProvider':{AuthContext:context},
  '../providers/PhotoUploadProvider':{},'expo-status-bar':{},'@expo-google-fonts/inter':{},
  'react-native-paper':{},'react-native-safe-area-context':{},'react-native-gesture-handler':{},
  'react-native-screens':{enableScreens(){}},'react-native-toast-message':{},'../toastConfig':{},
  'expo-notifications':{setNotificationHandler(){}},
 };
 const read=loader(mock);const Component=rootGate?read('app/_layout.tsx').AuthGate:read('app/(tabs)/_layout.tsx').default;
 return renderToString(React.createElement(Component));
}
test('actual tab navigator removes operations for Scheduler Only and retains them for full access',()=>{
 const only=navigation(user({}, {can_access_operations:false}),false);
 assert.ok(only.includes('schedule|'));assert.ok(only.includes('more|'));assert.ok(!only.includes('jobs|'));assert.ok(!only.includes('create|'));
 const plus=navigation(user(),false);assert.ok(plus.includes('schedule|'));assert.ok(plus.includes('jobs|'));
 const external=navigation(user({isExternalProjectManager:true},{can_access_scheduler:false}),false);assert.ok(!external.includes('schedule|'));assert.ok(external.includes('jobs|'));
});
test('actual root navigator excludes restricted job deep links and permits profile/sign out',()=>{
 const only=navigation(user({}, {can_access_operations:false}),true);
 assert.ok(only.includes('scheduler|'));assert.ok(only.includes('user-profile|'));
 assert.ok(!only.includes('job-details'));assert.ok(!only.includes('my-airports'));
 const anonymous=navigation(null,true);assert.ok(anonymous.includes('login|'));assert.ok(!anonymous.includes('scheduler|'));
});
