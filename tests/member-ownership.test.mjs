import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { build } from 'esbuild';
class TestDatabase {
  constructor() { this.sql = new DatabaseSync(':memory:'); this.sql.exec(`CREATE TABLE empire_members (id INTEGER PRIMARY KEY, name TEXT NOT NULL, membership_type TEXT DEFAULT 'Full member');
  INSERT INTO empire_members(id,name) VALUES (1,'Alice Example'),(2,'Bob Example');
  CREATE TABLE empire_inactive_members (member_id INTEGER PRIMARY KEY);
  CREATE TABLE empire_member_credentials (member_id INTEGER PRIMARY KEY);
  INSERT INTO empire_member_credentials VALUES (1),(2),(3);
  CREATE TABLE empire_fixtures (id INTEGER PRIMARY KEY,opponent TEXT, fixture_date TEXT, start_time TEXT); CREATE TABLE empire_bookings (id INTEGER PRIMARY KEY AUTOINCREMENT,booking_date TEXT NOT NULL,rink_number INTEGER NOT NULL,time_slot TEXT NOT NULL,booking_name TEXT NOT NULL,created_at TEXT NOT NULL,fixture_key TEXT,notes TEXT NOT NULL DEFAULT '',UNIQUE(booking_date,rink_number,time_slot)); CREATE TABLE empire_maintenance_slots (booking_date TEXT NOT NULL,rink_number INTEGER NOT NULL,time_slot TEXT NOT NULL,closed INTEGER NOT NULL,PRIMARY KEY(booking_date,rink_number,time_slot)); CREATE TABLE empire_player_requests (id INTEGER PRIMARY KEY,match_name TEXT,match_date TEXT,players_required INTEGER,names_json TEXT,created_at TEXT); INSERT INTO empire_player_requests VALUES (1,'Match','2099-10-29',3,'["Earlier Name"]','2026-01-01');`); }
  prepare(sql) {
    const db = this.sql;
    let args = [];
    return {
      bind(...v) { args = v; return this; },
      async all() { return { results: db.prepare(sql).all(...args) }; },
      async first() { return db.prepare(sql).get(...args) ?? null; },
      execute() {
        const statement = db.prepare(sql);
        if (statement.columns().length) return { results: statement.all(...args), meta: { changes: 0 } };
        const result = statement.run(...args);
        return { meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) } };
      },
      async run() { return this.execute(); },
    };
  }
  async batch(statements) {
    this.sql.exec('BEGIN');
    try {
      const results = statements.map(statement => statement.execute());
      this.sql.exec('COMMIT');
      return results;
    } catch (error) {
      this.sql.exec('ROLLBACK');
      throw error;
    }
  }
}
const db=new TestDatabase();
globalThis.__ownershipDeps={
 apiError:e=>Response.json({error:String(e)},{status:500}), cleanText:(v,max)=>typeof v==='string'?v.trim().slice(0,max):'',
 getEmpireDatabase:async()=>db, getEmpireSession:async request=>{const role=request.headers.get('x-test-role');return role==='admin'?{access:'admin',member_id:null}:role==='alice'?{access:'member',member_id:1}:role==='bob'?{access:'member',member_id:2}:role==='charlie'?{access:'member',member_id:3}:role==='legacy'?{access:'member',member_id:null}:null;},
 hasEmpireAccess:async(request,adminOnly=false)=>{const role=request.headers.get('x-test-role');return role==='admin'||(!adminOnly&&['alice','bob','legacy'].includes(role));},
 readJson:async request=>request.json(), sameOrigin:request=>request.headers.get('origin')===new URL(request.url).origin, unauthorized:()=>Response.json({error:'Unauthorized'},{status:401})
};
async function load(path){const bundle=await build({entryPoints:[path],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'mock-server',setup(build){build.onResolve({filter:/^\.\.\/_server$/},()=>({path:'server',namespace:'test'}));build.onLoad({filter:/.*/,namespace:'test'},()=>({contents:'export const {apiError,cleanText,getEmpireDatabase,getEmpireSession,hasEmpireAccess,readJson,sameOrigin,unauthorized}=globalThis.__ownershipDeps;',loader:'js'}))}}]});return import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'))}
const bookings=await load('app/api/empire/bookings/route.ts');
const signups=await load('app/api/empire/player-requests/route.ts');
const usage=await load('app/api/empire/rink-usage/route.ts');
function req(role,method='GET',body,params=''){return new Request('https://club.test/api'+params,{method,headers:{'x-test-role':role,'origin':'https://club.test','content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})})}

test('a reopening affects one Friday rink and booking notes belong to the authorised account',async()=>{
 const date='2099-11-06',timeSlot='10:00–12:00',rinkNumber=1;
 assert.equal(new Date(date+'T12:00:00Z').getUTCDay(),5);
 const read=async role=>(await (await bookings.GET(req(role,'GET',undefined,'?date='+date))).json()).bookings;
 assert.equal((await read('alice')).filter(row=>row.bookingType==='Maintenance').length,6);
 const change={action:'maintenance',date,timeSlot,rinkNumber,closed:false};
 assert.equal((await bookings.PUT(req('alice','PUT',change))).status,403);
 assert.equal((await bookings.PUT(req('admin','PUT',change))).status,200);
 assert.equal((await read('alice')).filter(row=>row.bookingType==='Maintenance').length,5);
 assert.equal((await bookings.POST(req('alice','POST',{bookingDate:date,rinkNumber,timeSlot,bookingType:'Roll Up'}))).status,201);
 assert.equal((await bookings.PUT(req('admin','PUT',{...change,closed:true}))).status,409);
 const id=(await read('alice')).find(row=>row.rinkNumber===rinkNumber&&row.timeSlot===timeSlot).id;
 assert.equal((await bookings.PATCH(req('alice','PATCH',{id,notes:'Saved by owner',previous:''}))).status,200);
 assert.equal((await bookings.PATCH(req('bob','PATCH',{id,notes:'Unauthorised',previous:'Saved by owner'}))).status,409);
 assert.equal((await read('bob')).find(row=>row.id===id).notes,undefined);
 assert.equal((await bookings.PATCH(req('admin','PATCH',{id,notes:'',previous:'Saved by owner'}))).status,200);
 assert.equal((await read('alice')).find(row=>row.id===id).notes,'');
});

test('booking ownership is server-derived; only owner or admin can remove it',async()=>{
 let response=await bookings.POST(req('alice','POST',{bookingDate:'2026-10-29',rinkNumber:1,timeSlot:'10:00–12:00',bookingType:'Roll Up',bookingName:'Bob'}));assert.equal(response.status,201);
 let view=await (await bookings.GET(req('alice','GET',undefined,'?date=2026-10-29'))).json();const own=view.bookings[0];assert.equal(own.bookingName,'Alice Example · Roll Up');assert.equal(own.canCancel,true);
 view=await (await bookings.GET(req('bob','GET',undefined,'?date=2026-10-29'))).json();assert.equal(view.bookings[0].canCancel,false);
 assert.equal((await bookings.DELETE(req('bob','DELETE',{id:own.id}))).status,403);assert.equal((await bookings.DELETE(req('alice','DELETE',{id:own.id}))).status,200);
 await db.prepare("INSERT INTO empire_bookings (booking_date,rink_number,time_slot,booking_name,created_at) VALUES ('2026-10-29',2,'10:00–12:00','Legacy','2026-01-01')").run();
 view=await (await bookings.GET(req('bob','GET',undefined,'?date=2026-10-29'))).json();const old=view.bookings[0];assert.equal(old.canCancel,false);assert.equal((await bookings.DELETE(req('bob','DELETE',{id:old.id}))).status,403);assert.equal((await bookings.DELETE(req('admin','DELETE',{id:old.id}))).status,200);
 await db.prepare("INSERT INTO empire_bookings (booking_date,rink_number,time_slot,booking_name,created_at,fixture_key) VALUES ('2026-10-29',3,'10:00–12:00','Fixture','2026-01-01','fixture')").run();
 view=await (await bookings.GET(req('admin','GET',undefined,'?date=2026-10-29'))).json();assert.equal((await bookings.DELETE(req('admin','DELETE',{id:view.bookings[0].id}))).status,409);
 assert.equal((await bookings.POST(req('admin','POST',{bookingDate:'2026-10-29',rinkNumber:4,timeSlot:'10:00–12:00',bookingName:'Guest booking'}))).status,201);
 assert.equal((await bookings.POST(req('legacy','POST',{bookingDate:'2026-10-29',rinkNumber:5,timeSlot:'10:00–12:00',bookingName:'Example',bookingType:'Roll Up'}))).status,403);
});

test('members can change only their own signup; legacy names and capacity are preserved',async()=>{
 assert.equal((await signups.PUT(req('alice','PUT',{id:1,names:[]}))).status,403);
 assert.equal((await signups.PUT(req('alice','PUT',{id:1,action:'join',memberId:2}))).status,200);
 let body=await (await signups.GET(req('alice'))).json();assert.deepEqual(body.requests[0].names,['Earlier Name','Alice Example']);assert.equal(body.requests[0].joined,true);
 assert.equal((await signups.PUT(req('alice','PUT',{id:1,action:'join'}))).status,409);
 assert.equal((await signups.PUT(req('bob','PUT',{id:1,action:'join'}))).status,200);
 await db.prepare("INSERT INTO empire_members(id,name) VALUES (3,'Charlie Example')").run();
 assert.equal((await signups.PUT(req('charlie','PUT',{id:1,action:'join'}))).status,409);
 assert.equal((await signups.PUT(new Request('https://club.test/api',{method:'PUT',headers:{'x-test-role':'bob','origin':'https://other.test','content-type':'application/json'},body:JSON.stringify({id:1,action:'leave'})}))).status,403);
 assert.equal((await signups.PUT(req('alice','PUT',{id:1,action:'leave',memberId:2}))).status,200);
 body=await (await signups.GET(req('bob'))).json();assert.deepEqual(body.requests[0].names,['Earlier Name','Bob Example']);assert.equal(body.requests[0].joined,true);
 assert.equal((await signups.PUT(req('legacy','PUT',{id:1,action:'join'}))).status,403);
 body=await (await signups.GET(req('admin'))).json();assert.deepEqual(body.requests[0].legacyNames,['Earlier Name']);assert.equal(body.requests[0].registered[0].memberId,2);
 assert.equal((await signups.PUT(req('admin','PUT',{id:1,action:'removeLegacy',index:0,name:'Wrong'}))).status,409);
 assert.equal((await signups.PUT(req('admin','PUT',{id:1,action:'removeLegacy',index:0,name:'Earlier Name'}))).status,200);
 assert.equal((await signups.PUT(req('admin','PUT',{id:1,action:'removeSignup',memberId:2}))).status,200);
 body=await (await signups.GET(req('alice'))).json();assert.deepEqual(body.requests[0].names,[]);
});

test('reading sign-ups preserves legacy duplicate rows and saved names',async()=>{
 await db.prepare("INSERT INTO empire_player_requests (id,match_name,match_date,players_required,names_json,created_at) VALUES (10,'Duplicate','2099-10-31',4,'[]','2026-01-01'),(11,'Duplicate','2099-10-31',4,'[]','2026-01-01')").run();
 assert.equal((await signups.PUT(req('alice','PUT',{id:11,action:'join'}))).status,200);
 const result=await (await signups.GET(req('admin'))).json();
 assert.ok(result.requests.some(request=>request.id===11 && request.names.includes('Alice Example')));
 assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM empire_player_signups WHERE request_id = ?').bind(11).first()).count,1);
 assert.ok(result.requests.some(request=>request.id===10));
});

test('multiple sessions save atomically and reject a conflict without partial bookings',async()=>{
 const date='2026-11-02';
 let res=await bookings.POST(req('alice','POST',{bookingDate:date,rinkNumber:1,timeSlots:['10:00–12:00','14:00–16:00'],bookingType:'Roll Up',bookingName:'Alice'}));
 assert.equal(res.status,201);
 let items=(await (await bookings.GET(req('alice','GET',undefined,'?date='+date))).json()).bookings;
 assert.equal(items.length,2);assert.ok(items.every(x=>x.canCancel));
 res=await bookings.POST(req('bob','POST',{bookingDate:date,rinkNumber:1,timeSlots:['12:00–14:00','14:00–16:00'],bookingType:'Roll Up',bookingName:'Bob'}));
 assert.equal(res.status,409);
 items=(await (await bookings.GET(req('bob','GET',undefined,'?date='+date))).json()).bookings;
 assert.equal(items.length,2);assert.ok(!items.some(x=>x.timeSlot==='12:00–14:00'));
});
test('admin can book several sessions on a member’s behalf with member ownership',async()=>{
 const date='2026-11-03';const response=await bookings.POST(req('admin','POST',{bookingDate:date,rinkNumber:2,timeSlots:['10:00–12:00','12:00–14:00'],memberId:1,bookingType:'Roll Up',bookingName:'Ignored'}));assert.equal(response.status,201);
 const list=(await (await bookings.GET(req('alice','GET',undefined,'?date='+date))).json()).bookings;assert.equal(list.length,2);assert.ok(list.every(b=>b.canCancel&&b.bookingName.startsWith('Alice Example')));
 assert.equal((await bookings.POST(req('admin','POST',{bookingDate:date,rinkNumber:3,timeSlots:['10:00–12:00'],memberId:999,bookingName:'Unknown'}))).status,400);
});

test('admin can reserve on behalf of an active Junior member and rejects ineligible member IDs', async () => {
  await db.prepare(`INSERT INTO empire_members (id,name,membership_type) VALUES
    (4,'Social Example','Social member'),(5,'Inactive Example','Full member'),(6,'Memorial Example','RIP'),
    (7,'No Credential Example','Full member'),(8,'Junior Example','Junior member')`).run();
  await db.prepare('INSERT INTO empire_member_credentials VALUES (4),(5),(6),(8)').run();
  await db.prepare('INSERT INTO empire_inactive_members VALUES (5)').run();
  const details = { bookingDate: '2030-02-11', rinkNumber: 2, timeSlot: '16:00–18:00', bookingType: 'Roll Up' };
  for (const memberId of [4, 5, 6, 7, true]) {
    assert.equal((await bookings.POST(req('admin', 'POST', { ...details, memberId }))).status, 400);
  }
  const response = await bookings.POST(req('admin', 'POST', { ...details, memberId: 8, bookingName: 'Ignored' }));
  assert.equal(response.status, 201);
  const view = await (await bookings.GET(req('admin', 'GET', undefined, '?date=2030-02-11'))).json();
  assert.equal(view.bookings[0].bookingLabel, 'Junior Example');
});

test('a member can book independent rink and time pairs and a conflict saves none of the batch', async () => {
  const bookingDate = '2030-02-04';
  const selections = [
    { rinkNumber: 1, timeSlot: '10:00–12:00' },
    { rinkNumber: 5, timeSlot: '18:00–21:00' },
    { rinkNumber: 1, timeSlot: '14:00–16:00' },
  ];
  const saved = await bookings.POST(req('alice', 'POST', { bookingDate, selections, bookingType: 'Roll Up' }));
  assert.equal(saved.status, 201);
  const conflict = await bookings.POST(req('bob', 'POST', {
    bookingDate,
    selections: [selections[2], { rinkNumber: 2, timeSlot: '12:00–14:00' }, selections[1]],
  }));
  assert.equal(conflict.status, 409);
  assert.deepEqual((await conflict.json()).conflicts, [selections[2], selections[1]].map(selection => ({ ...selection, reason: 'booked' })));
  const view = await (await bookings.GET(req('alice', 'GET', undefined, `?date=${bookingDate}`))).json();
  assert.equal(view.bookings.length, 3);
  assert.ok(view.bookings.every(booking => booking.canCancel));
});

test('only one overlapping batch commits when two people reserve concurrently', async () => {
  const bookingDate = '2030-02-06';
  const shared = { rinkNumber: 2, timeSlot: '10:00–12:00' };
  const batches = [
    [shared, { rinkNumber: 3, timeSlot: '18:00–21:00' }],
    [shared, { rinkNumber: 4, timeSlot: '16:00–18:00' }],
  ];
  const replies = await Promise.all(['alice', 'bob'].map((role, index) =>
    bookings.POST(req(role, 'POST', { bookingDate, selections: batches[index] }))
  ));
  assert.deepEqual(replies.map(response => response.status).sort(), [201, 409]);
  const winner = replies.findIndex(response => response.status === 201);
  const conflict = await replies[1 - winner].json();
  assert.deepEqual(conflict.conflicts, [{ ...shared, reason: 'booked' }]);
  const view = await (await bookings.GET(req(winner ? 'bob' : 'alice', 'GET', undefined, `?date=${bookingDate}`))).json();
  assert.deepEqual(view.bookings.map(({ rinkNumber, timeSlot }) => ({ rinkNumber, timeSlot })), batches[winner]);
  assert.ok(view.bookings.every(booking => booking.canCancel));
});

test('Bookings administrators can persist a validated palette for both booking views', async () => {
  const onDate = '?date=2030-02-04';
  const initial = await (await bookings.GET(req('alice', 'GET', undefined, onDate))).json();
  assert.equal(initial.colours['Roll Up'], '#fbe4e7');
  assert.ok(initial.bookings.every(booking => booking.bookingType === 'Roll Up' && booking.bookingLabel === 'Alice Example'));
  const colours = { ...initial.colours, League: '#e0e9fc' };
  assert.equal((await bookings.PUT(req('alice', 'PUT', { colours }))).status, 403);
  for (const League of ['#000000', 'url(bad)', colours.Competition]) {
    assert.equal((await bookings.PUT(req('admin', 'PUT', { colours: { ...colours, League } }))).status, 400);
  }
  assert.equal((await bookings.PUT(req('admin', 'PUT', { colours }))).status, 200);
  for (const role of ['alice', 'admin']) {
    const response = await bookings.GET(req(role, 'GET', undefined, onDate));
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.match(response.headers.get('vary'), /Cookie/);
    assert.deepEqual((await response.json()).colours, colours);
  }
});

test('invalid pairs and maintenance reject the full batch', async () => {
  const bookingDate = '2030-02-08';
  const maintenance = { rinkNumber: 6, timeSlot: '10:00–12:00' };
  const available = { rinkNumber: 2, timeSlot: '12:00–14:00' };
  for (const selections of [[available, available], [available, { ...available, rinkNumber: 7 }], [available, { ...available, timeSlot: '09:00–11:00' }]]) {
    assert.equal((await bookings.POST(req('alice', 'POST', { bookingDate, selections }))).status, 400);
  }
  const response = await bookings.POST(req('admin', 'POST', { bookingDate, selections: [available, maintenance], memberId: 1 }));
  assert.equal(response.status, 409);
  assert.deepEqual((await response.json()).conflicts, [{ ...maintenance, reason: 'maintenance' }]);
  const view = await (await bookings.GET(req('admin', 'GET', undefined, `?date=${bookingDate}`))).json();
  assert.equal(view.bookings.filter(booking => booking.id !== null).length, 0);
});

test('only a Bookings administrator can read selected-period usage and its detail rows', async () => {
  const period = '?period=week&date=2030-02-07';
  assert.equal((await usage.GET(req('unknown', 'GET', undefined, period))).status, 401);
  assert.equal((await usage.GET(req('alice', 'GET', undefined, period))).status, 403);
  assert.equal((await usage.GET(req('admin', 'GET', undefined, '?period=nonsense'))).status, 400);
  await db.prepare(`INSERT INTO empire_bookings (booking_date, rink_number, time_slot, booking_name, created_at, fixture_key) VALUES
    ('2030-02-08', 6, '10:00–12:00', 'Old closure conflict', '2026-11-01', NULL),
    ('2030-02-10', 1, '18:00–21:00', 'League fixture', '2026-11-01', 'fixture')`).run();
  const response = await usage.GET(req('admin', 'GET', undefined, period));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.match(response.headers.get('vary'), /Cookie/);
  const result = await response.json();
  assert.equal(result.start, '2030-02-04');
  assert.equal(result.end, '2030-02-10');
  assert.equal(result.total.availableMinutes, 27000);
  assert.equal(result.rinks.length, 6);
  assert.ok(result.details.some(row => ['Alice Example', 'Bob Example'].includes(row.bookingLabel) && row.date === '2030-02-04' && row.bookingType === 'Roll Up'));
  assert.ok(result.details.some(row => row.bookingLabel === 'League fixture' && row.rink === 1 &&
    row.date === '2030-02-10' && row.startTime === '18:00' && row.endTime === '21:00' && row.bookingType === 'Fixture'));
  assert.ok(result.details.every(row => row.bookingLabel !== 'Old closure conflict'));
});

test('sign-up match time and venue persist, members cannot alter them, and expired sheets close',async()=>{
 const made=await signups.POST(req('admin','POST',{match:'New match',date:'2099-12-01',playersRequired:40,time:'14:30',venue:'Away'}));assert.equal(made.status,201);const id=(await made.json()).request.id;
 let listed=(await(await signups.GET(req('alice'))).json()).requests.find(r=>r.id===id);assert.equal(listed.time,'14:30');assert.equal(listed.venue,'Away');
 assert.equal((await signups.PUT(req('alice','PUT',{id,action:'join',venue:'Home'}))).status,403);
 assert.equal((await signups.PUT(req('alice','PUT',{id,action:'join'}))).status,200);
 assert.equal((await signups.PUT(req('admin','PUT',{id,match:'Updated match',date:'2099-12-01',playersRequired:40,time:'15:00',venue:'Home'}))).status,200);
 listed=(await(await signups.GET(req('alice'))).json()).requests.find(r=>r.id===id);assert.equal(listed.time,'15:00');assert.equal(listed.venue,'Home');assert.equal(listed.joined,true);assert.ok(listed.names.includes('Alice Example'));
 await db.prepare("UPDATE empire_player_requests SET match_date='2020-01-01' WHERE id=?").bind(id).run();
 assert.equal((await signups.PUT(req('bob','PUT',{id,action:'join'}))).status,409);
 assert.equal((await signups.PUT(req('alice','PUT',{id,action:'leave'}))).status,409);
 assert.equal((await(await signups.GET(req('alice'))).json()).requests.find(r=>r.id===id),undefined);
 assert.equal((await(await signups.GET(req('admin'))).json()).requests.find(r=>r.id===id).expired,true);
 assert.equal((await signups.POST(req('admin','POST',{match:'Invalid time',date:'2099-12-01',playersRequired:40,time:'29:30',venue:'Away'}))).status,400);
});
