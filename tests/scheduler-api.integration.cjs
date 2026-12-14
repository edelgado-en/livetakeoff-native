// Read-only verification of the dedicated fictional acceptance fixtures.
// SCHEDULER_QA_API=http://127.0.0.1:9016 node --test tests/scheduler-api.integration.cjs
const {test}=require('node:test');const assert=require('node:assert/strict');
const base=process.env.SCHEDULER_QA_API;
if(base&&!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(base))throw new Error('Only an isolated localhost API is permitted.');
async function client(role){
 const r=await fetch(base+'/api/token/web/',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'qa-scheduler-'+role,password:'Scheduler-Local-47!'})});
 assert.equal(r.status,200);const {access}=await r.json();
 return async path=>{const response=await fetch(base+'/api/'+path,{headers:{Authorization:'JWT '+access}});return {status:response.status,data:await response.json()};};
}
const options={skip:!base};
test('real API provides native access policy for each supported and excluded role',options,async()=>{
 for(const [role,enabled,operations,contextRole] of [['only',true,false,'employee'],['plus',true,true,'employee'],['mixed',true,true,'coordinator'],['coordinator',true,false,'coordinator'],['external',false,true,null],['disabled',false,true,null]]){
  const get=await client(role),me=await get('users/me');assert.equal(me.status,200);
  assert.equal(me.data.access.can_access_scheduler,enabled,role);assert.equal(me.data.access.can_access_operations,operations,role);
  const context=await get('scheduler/context/');assert.equal(context.status,enabled?200:403,role);
  if(enabled)assert.equal(context.data.role,contextRole,role);
  if(!operations)assert.equal((await get('jobs')).status,403,role);
 }
});
test('approved availability, coverage transfer and published draft persist',options,async()=>{
 const get=await client('only'),ctx=(await get('scheduler/context/')).data;
 const start=ctx.today,day=new Date(start+'T12:00:00Z');day.setUTCDate(day.getUTCDate()+6);const end=day.toISOString().slice(0,10);
 const schedule=await get(`scheduler/me/schedule/?start=${start}&end=${end}`);assert.equal(schedule.status,200);
 assert.ok(schedule.data.entries.some(e=>e.current.state==='start_pending'));
 assert.ok(schedule.data.entries.some(e=>e.current.coverage_role==='released'));
 assert.equal(schedule.data.availability.weekly_request.status,'approved');
 assert.equal(schedule.data.availability.weekdays['4'].length,0);
 assert.ok(schedule.data.availability.exceptions.some(e=>e.windows.length===0));
 const coverage=(await get('scheduler/coverage-requests/?status=all&page_size=50')).data;
 assert.ok(coverage.results.some(r=>r.status==='approved'));
 const replacement=await client('plus');const other=(await replacement(`scheduler/me/schedule/?start=${start}&end=${end}`)).data;
 assert.ok(other.entries.some(e=>e.current.state==='work'&&e.current.coverage_request_id));
 assert.equal((await get('scheduler/teams/')).status,403);
 const coord=await client('coordinator');const history=(await coord(`scheduler/history/?start=${start}&end=${end}&page_size=50`)).data;
 assert.ok(history.count>0,'coordinator history is limited to management period and persists');
});
test('missing Schedule Profile returns a recoverable message, not a blank screen',options,async()=>{
 const get=await client('missing');const r=await get('scheduler/me/schedule/');assert.equal(r.status,404);assert.match(r.data.detail,/Contact your coordinator/);
});
