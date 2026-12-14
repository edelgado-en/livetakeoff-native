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
