import {test} from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {build} from 'esbuild';
class DB{
 constructor(){this.sql=new DatabaseSync(':memory:');this.sql.exec(`
 CREATE TABLE empire_members(id INTEGER PRIMARY KEY,name TEXT,email TEXT,membership_type TEXT);
 INSERT INTO empire_members VALUES(1,'Alice Example','alice@example.test','Full member'),(2,'Bob Example','bob@example.test','Full member'),(3,'Reserve Member','reserve@example.test','Full member');
 CREATE TABLE empire_member_credentials(member_id INTEGER PRIMARY KEY);INSERT INTO empire_member_credentials VALUES(1),(2),(3);
 CREATE TABLE empire_admin_access(member_id INTEGER PRIMARY KEY,sections TEXT,updated_at TEXT);INSERT INTO empire_admin_access VALUES(1,'["fixtures"]','now');
 CREATE TABLE empire_inactive_members(member_id INTEGER PRIMARY KEY);
 CREATE TABLE empire_player_requests(id INTEGER PRIMARY KEY AUTOINCREMENT,match_name TEXT NOT NULL,match_date TEXT NOT NULL,players_required INTEGER NOT NULL,names_json TEXT NOT NULL DEFAULT '[]',created_at TEXT NOT NULL);
 CREATE TABLE empire_team_sheets(id INTEGER PRIMARY KEY,opponent TEXT,competition TEXT,match_date TEXT,rinks_json TEXT,rink_count INTEGER DEFAULT 1,created_at TEXT DEFAULT '');
 CREATE TABLE empire_team_sheet_archives(sheet_id INTEGER PRIMARY KEY,archived_at TEXT NOT NULL);
 INSERT INTO empire_team_sheets(id,opponent,competition,match_date,rinks_json) VALUES(1,'Future','League','2099-12-01','{"rinks":[{"format":"Singles","memberIds":[1]}],"reserveIds":[3]}'),(2,'Past','League','2020-01-01','[{"format":"Singles","memberIds":[1]}]'),(3,'Other member','League','2099-12-02','[{"format":"Singles","memberIds":[2]}]');
 CREATE TABLE empire_fixtures(id INTEGER PRIMARY KEY,fixture_date TEXT,start_time TEXT,opponent TEXT,competition TEXT,rink_count INTEGER,rinks_json TEXT,time_slot TEXT,booking_key TEXT,result_text TEXT,created_at TEXT);
 CREATE TABLE empire_bookings(id INTEGER PRIMARY KEY,booking_date TEXT,rink_number INTEGER,time_slot TEXT,booking_name TEXT,fixture_key TEXT,created_at TEXT,UNIQUE(booking_date,rink_number,time_slot));
 CREATE TABLE empire_sponsors(id INTEGER PRIMARY KEY,title TEXT,description TEXT,website TEXT,logo_object_key TEXT,logo_file_name TEXT,logo_content_type TEXT,created_at TEXT);
 INSERT INTO empire_sponsors VALUES(5,'Added sponsor','Sponsor text','https://example.test','image-key','logo.webp','image/webp','now');`)}
 prepare(query){let args=[];const db=this.sql;return{bind(...v){args=v;return this},async first(){return db.prepare(query).get(...args)||null},async all(){return{results:db.prepare(query).all(...args)}},run(){const r=db.prepare(query).run(...args);return{meta:{changes:Number(r.changes),last_row_id:Number(r.lastInsertRowid)}}}}}
 async batch(statements){this.sql.exec('BEGIN');try{const result=[];for(const item of statements)result.push(item.run());this.sql.exec('COMMIT');return result}catch(e){this.sql.exec('ROLLBACK');throw e}}
}
const db=new DB(),sessions=new Map(),removed=[];
const session=req=>{const role=req.headers.get('role');if(role==='admin')return{access:'admin',member_id:null};if(role==='alice')return{access:'member',member_id:1};if(role==='bob')return{access:'member',member_id:2};if(role==='social')return{access:'member',member_id:2,playing:false};if(role==='reserve')return{access:'member',member_id:3};return sessions.get(req.headers.get('cookie')?.split('=')[1])||null};
globalThis.__workflowDeps={getEmpireDatabase:async()=>db,getEmpireSession:async req=>session(req),getEmpireAccess:async req=>session(req)?.access||null,hasEmpireAccess:async(req,admin)=>!!session(req)&&(!admin||session(req).access==='admin'),sameOrigin:req=>req.headers.get('origin')===new URL(req.url).origin,readJson:async req=>req.json(),cleanText:(v,n)=>typeof v==='string'?v.trim().slice(0,n):'',apiError:e=>Response.json({error:String(e)},{status:500}),unauthorized:()=>Response.json({error:'Unauthorised'},{status:401}),getRuntimeEnv:async()=>({BUCKET:{delete:async key=>removed.push(key)}}),assertRequestSize:()=>{},MULTIPART_BODY_LIMIT_BYTES:5e6,authenticateEmpireMember:async(_req,name,code)=>{if(code!=='0042')return{ok:false};const token=crypto.randomUUID();sessions.set(token,{access:'member',member_id:name==='Alice'?1:2});return{ok:true,token,expiresAt:'2099-01-01'}},authenticateEmpireAccess:async()=>({ok:false}),endEmpireSession:async req=>sessions.delete(req.headers.get('cookie')?.split('=')[1]),rotateEmpireAccess:async()=>{},sessionCookie:token=>'empire_session='+token,expiredSessionCookie:'empire_session='};
async function load(path){const result=await build({entryPoints:[path],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'deps',setup(b){b.onResolve({filter:/\/\_server$/},()=>({path:'server',namespace:'test'}));b.onLoad({filter:/.*/,namespace:'test'},()=>({contents:'export const {'+Object.keys(globalThis.__workflowDeps).join(',')+'}=globalThis.__workflowDeps;',loader:'js'}))}}]});return import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'))}
const home=await load('app/api/empire/member-home/route.ts'),fixtures=await load('app/api/empire/fixtures/route.ts'),champions=await load('app/api/empire/champions/route.ts'),sponsors=await load('app/api/empire/sponsors/route.ts'),auth=await load('app/api/empire/auth/route.ts');
const req=(role,method='GET',body)=>new Request('https://club.test/api',{method,headers:{role,'x-empire-admin':role==='admin'?'1':'0',origin:'https://club.test','content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
test('team sheets can be archived at any time and past published teams stay readable',async()=>{
 const team=await load('app/api/empire/team-sheets/route.ts');
 assert.equal((await team.PATCH(req('alice','PATCH',{id:2}))).status,401);
 assert.equal((await team.PATCH(req('admin','PATCH',{id:1}))).status,200);
 const current = await(await team.GET(req('alice'))).json();assert.equal(current.sheets.some(sheet=>sheet.id===1),false);
 assert.equal((await team.PATCH(req('admin','PATCH',{id:1,restore:true}))).status,200);
 assert.equal((await team.PATCH(req('admin','PATCH',{id:2}))).status,200);
 assert.equal(db.sql.prepare('SELECT COUNT(*) n FROM empire_team_sheets WHERE id=2').get().n,1);
 assert.equal(db.sql.prepare('SELECT COUNT(*) n FROM empire_team_sheet_archives WHERE sheet_id=2').get().n,1);
 const members=await(await team.GET(req('alice'))).json();assert.equal(members.sheets.find(sheet=>sheet.id===2).expired,true);
 const admin=await(await team.GET(req('admin'))).json();assert.equal(admin.sheets.find(sheet=>sheet.id===2).archived,true);
 assert.equal((await team.PATCH(req('admin','PATCH',{id:2,restore:true}))).status,200);
});
test('personal welcome and selected/reserve alerts use the authenticated ID and exclude past or deleted matches',async()=>{
 assert.equal((await home.GET(req('guest'))).status,401);const alice=await(await home.GET(req('alice'))).json();assert.equal(alice.member.name,'Alice Example');assert.deepEqual(alice.alerts.map(a=>[a.id,a.role]),[[1,'player']]);assert.deepEqual((await(await home.GET(req('reserve'))).json()).alerts.map(a=>a.role),['reserve']);db.sql.exec('DELETE FROM empire_team_sheets WHERE id=1');assert.equal((await(await home.GET(req('alice'))).json()).alerts.length,0)
});
test('manual fixtures use the durable public list, reserve exact rinks atomically, and publish corrected results',async()=>{
 const fixture={date:'2099-12-01',time:'14:00',opponent:'Visitors',competition:'Friendly',rinks:[2,4]};assert.equal((await fixtures.POST(req('alice','POST',{fixtures:[fixture]}))).status,401);assert.equal((await fixtures.POST(req('admin','POST',{fixtures:[fixture]}))).status,201);let list=(await(await fixtures.GET()).json()).fixtures;assert.equal(list.length,1);assert.deepEqual(list[0].rinks,[2,4]);assert.equal(db.sql.prepare('SELECT COUNT(*) AS n FROM empire_bookings').get().n,2);assert.equal((await fixtures.POST(req('admin','POST',{fixtures:[{...fixture,opponent:'Conflict',rinks:[1,2]}]}))).status,409);assert.equal(db.sql.prepare('SELECT COUNT(*) AS n FROM empire_fixtures').get().n,1);
 const id=list[0].id;for(const result of ['Won 60–40','Won 61–40']){assert.equal((await fixtures.PUT(req('admin','PUT',{id,result}))).status,200);list=(await(await fixtures.GET()).json()).fixtures;assert.equal(list[0].result,result)}assert.equal((await fixtures.DELETE(req('admin','DELETE',{id}))).status,200);assert.equal(db.sql.prepare('SELECT COUNT(*) AS n FROM empire_bookings').get().n,0)
});
test('all original and uploaded sponsors share the admin/public list and support deletion',async()=>{
 let list=(await(await sponsors.GET()).json()).sponsors;assert.equal(list.length,5);assert.ok(list.some(s=>s.id===5));assert.ok(list.some(s=>s.title==='NH Heating Services'));assert.equal((await sponsors.DELETE(req('alice','DELETE',{id:-1}))).status,401);assert.equal((await sponsors.DELETE(req('admin','DELETE',{id:-1}))).status,200);list=(await(await sponsors.GET()).json()).sponsors;assert.equal(list.length,4);assert.ok(!list.some(s=>s.id===-1));assert.equal((await sponsors.DELETE(req('admin','DELETE',{id:5}))).status,200);assert.deepEqual(removed,['image-key'])
});
test('champion year and records round-trip; non-admin and malformed writes are rejected',async()=>{
 assert.equal((await(await champions.GET()).json()).champions.year,2025);const data={year:2027,entries:[{competition:'Singles',winner:'New Winner',runnerUp:'Runner Up'}]};assert.equal((await champions.PUT(req('alice','PUT',data))).status,401);assert.equal((await champions.PUT(req('admin','PUT',{...data,year:0}))).status,400);assert.equal((await champions.PUT(req('admin','PUT',data))).status,200);assert.deepEqual((await(await champions.GET()).json()).champions,data)
});
test('separate volunteer login rejects accounts without grants and returns only granted sections',async()=>{
 const before=sessions.size;assert.equal((await auth.POST(req('guest','POST',{access:'member',firstName:'Bob',code:'0042',adminMember:true}))).status,403);assert.equal(sessions.size,before);const response=await auth.POST(req('guest','POST',{access:'member',firstName:'Alice',code:'0042',adminMember:true}));assert.equal(response.status,200);assert.deepEqual((await response.json()).sections,['fixtures','player-signups']);assert.ok(response.headers.get('set-cookie'));db.sql.exec('DELETE FROM empire_admin_access WHERE member_id=1');assert.equal((await auth.POST(req('guest','POST',{access:'member',firstName:'Alice',code:'0042',adminMember:true}))).status,403)
});
const dateBundle=await build({entryPoints:['lib/club-date.ts'],bundle:true,platform:'node',format:'esm',write:false});const {clubToday,millisecondsUntilNextClubDay}=await import('data:text/javascript;base64,'+Buffer.from(dateBundle.outputFiles[0].text).toString('base64'));
test('match alerts expire according to the club date including British Summer Time',()=>{assert.equal(clubToday(new Date('2027-06-01T22:59:59Z')),'2027-06-01');assert.equal(clubToday(new Date('2027-06-01T23:00:00Z')),'2027-06-02');assert.equal(clubToday(new Date('2027-12-01T23:00:00Z')),'2027-12-01')});
test('the alert expiry timer reaches local midnight across summer and winter',()=>{assert.equal(millisecondsUntilNextClubDay(new Date('2027-06-01T22:59:50Z')),10000);assert.equal(millisecondsUntilNextClubDay(new Date('2027-12-01T23:59:50Z')),10000)});


test("unlimited and large sign-up sheets survive edits, enforce concurrent capacity and archive names privately", async () => {
  const signups = await load("app/api/empire/player-requests/route.ts");
  const create = body => signups.POST(req("admin", "POST", body));
  const update = (role, id, body) => signups.PUT(req(role, "PUT", { id, ...body }));
  const list = async role => (await (await signups.GET(req(role))).json()).requests;

  const made = await create({ match: "President’s Day", date: "2099-06-10", time: "14:00", playersRequired: "", instructions: "Bring a packed lunch." });
  assert.equal(made.status, 201, await made.clone().text());
  const { request: { id, playersRequired } } = await made.json();
  assert.equal(playersRequired, null);
  assert.equal((await signups.GET(req("social"))).status, 401);
  assert.equal((await update("social", id, { action: "join" })).status, 401);
  assert.equal((await update("admin", id, { action: "archive" })).status, 409);
  assert.equal((await update("admin", id, { playersRequired: 73 })).status, 200);
  assert.equal((await list("alice")).find(row => row.id === id).playersRequired, 73);
  assert.equal((await update("admin", id, { playersRequired: 1 })).status, 200);
  const concurrent = await Promise.all(["alice", "bob"].map(role => update(role, id, { action: "join" })));
  assert.deepEqual(concurrent.map(result => result.status).sort(), [200, 409]);
  assert.equal((await update("admin", id, { playersRequired: "" })).status, 200);
  const remaining = concurrent[0].status === 409 ? "alice" : "bob";
  assert.equal((await update(remaining, id, { action: "join" })).status, 200);
  assert.equal((await update("admin", id, { playersRequired: 1 })).status, 409);
  assert.equal((await update("admin", id, { playersRequired: 1.5 })).status, 400);
  assert.equal((await update("admin", id, { action: "close" })).status, 200);
  assert.equal((await update("alice", id, { action: "leave" })).status, 409);
  assert.equal((await update("admin", id, { action: "open" })).status, 200);
  assert.equal((await update("alice", id, { action: "leave" })).status, 200);
  assert.equal((await update("admin", id, { date: "2020-01-02" })).status, 200);
  assert.equal((await update("bob", id, { action: "leave" })).status, 409);
  assert.equal((await update("bob", id, { action: "archive" })).status, 403);
  assert.equal((await update("admin", id, { action: "archive" })).status, 200);
  const archived = (await list("admin")).find(row => row.id === id);
  assert.equal(archived.archived, true);
  assert.equal(archived.closed, true);
  assert.deepEqual(archived.names, ["Bob Example"]);
  assert.equal(archived.instructions, "Bring a packed lunch.");
  assert.equal((await list("bob")).some(row => row.id === id), false);
});

test("fixture edits move reservations and refresh linked sign-ups and selections atomically", async () => {
  const signups = await load("app/api/empire/player-requests/route.ts");
  const teams = await load("app/api/empire/team-sheets/route.ts");
  const original = { date: "2099-06-01", time: "14:00", opponent: "Fixture visitors", competition: "Friendly", rinks: [2, 4], venue: "Home", result: "Won 61–40" };
  const post = await fixtures.POST(req("admin", "POST", { fixtures: [original, { ...original, date: "2099-06-02", opponent: "League visitors", result: "" }] }));
  assert.equal(post.status, 201, await post.clone().text());
  const list = async () => (await (await fixtures.GET(req("admin"))).json()).fixtures;
  const initial = (await list()).find(row => row.opponent === original.opponent);
  const id = initial.id;
  const apply = (fields, revision) => fixtures.PUT(req("admin", "PUT", { id, revision, ...fields }));
  const open = () => signups.POST(req("admin", "POST", { fixtureId: id }));
  const opened = await open();
  assert.equal(opened.status, 201, await opened.clone().text());
  const signId = (await opened.json()).request.id;
  assert.equal((await open()).status, 409);
  assert.equal((await signups.PUT(req("alice", "PUT", { id: signId, action: "join" }))).status, 200);
  const teamInput = { fixtureId: id, rinkCount: 1, rinks: [{ format: "Pairs", memberIds: [1, 2] }], reserveIds: [3] };
  const published = await teams.POST(req("admin", "POST", teamInput));
  assert.equal(published.status, 201, await published.clone().text());
  const sheetId = (await published.json()).sheet.id;
  const alerts = async role => (await (await home.GET(req(role))).json()).alerts.filter(alert => alert.id === sheetId);
  assert.equal((await alerts("alice"))[0].opponent, "Fixture visitors");
  assert.equal((await alerts("reserve"))[0].role, "reserve");
  assert.deepEqual((await home.GET(req("social")).then(response => response.json())).alerts, []);

  const conflict = await apply({ date: "2099-06-02" }, initial.revision);
  assert.equal(conflict.status, 409, await conflict.clone().text());
  assert.equal((await list()).find(row => row.id === id).date, original.date);
  assert.equal(db.sql.prepare("SELECT COUNT(*) AS n FROM empire_bookings WHERE booking_date = ?").get(original.date).n, 2);

  const changed = await apply({ date: "2099-06-03", time: "16:30", opponent: "New visitors", rinks: [1, 3] }, initial.revision);
  assert.equal(changed.status, 200, await changed.clone().text());
  const saved = (await changed.json()).fixture;
  assert.equal(saved.result, "Won 61–40");
  assert.equal(db.sql.prepare("SELECT COUNT(*) AS n FROM empire_bookings WHERE booking_date = ?").get(original.date).n, 0);
  assert.deepEqual(db.sql.prepare("SELECT rink_number FROM empire_bookings WHERE booking_date = ? ORDER BY rink_number").all(saved.date).map(row => row.rink_number), [1, 3]);
  const after = (await (await signups.GET(req("alice"))).json()).requests.find(row => row.id === signId);
  assert.deepEqual([after.fixtureId, after.match, after.time, after.names[0]], [id, "Empire v New visitors", "16:30", "Alice Example"]);
  assert.equal((await alerts("reserve"))[0].date, "2099-06-03");
  assert.equal((await alerts("reserve"))[0].startTime, "16:30");
  assert.equal((await apply({ opponent: "Obsolete name" }, initial.revision)).status, 409);
  assert.equal((await fixtures.DELETE(req("admin", "DELETE", { id, revision: initial.revision }))).status, 409);

  const cancelled = (await (await apply({ cancelled: true }, saved.revision)).json()).fixture;
  assert.equal(cancelled.cancelled, true);
  assert.deepEqual(await alerts("alice"), []);
  assert.equal(db.sql.prepare("SELECT COUNT(*) AS n FROM empire_bookings WHERE booking_date = ?").get(saved.date).n, 0);
  assert.equal((await signups.PUT(req("alice", "PUT", { id: signId, action: "leave" }))).status, 409);
  assert.equal((await signups.PUT(req("admin", "PUT", { id: signId, action: "open" }))).status, 409);
  const reopened = (await (await apply({ cancelled: false }, cancelled.revision)).json()).fixture;
  const sheet = (await (await teams.GET(req("admin"))).json()).sheets.find(row => row.id === sheetId);
  assert.equal((await teams.PATCH(req("admin", "PATCH", { id: sheetId, action: "unpublish", revision: sheet.revision }))).status, 200);
  assert.deepEqual(await alerts("alice"), []);
  const draft = (await (await teams.GET(req("admin"))).json()).sheets.find(row => row.id === sheetId);
  const next = await teams.POST(req("admin", "POST", { ...teamInput, id: sheetId, revision: draft.revision, rinks: [{ format: "Singles", memberIds: [2] }] }));
  assert.equal(next.status, 200, await next.clone().text());
  assert.deepEqual(await alerts("alice"), []);
  assert.equal((await alerts("bob"))[0].role, "player");

  const deleted = await fixtures.DELETE(req("admin", "DELETE", { id, revision: reopened.revision }));
  assert.equal(deleted.status, 200, await deleted.clone().text());
  assert.equal((await list()).some(row => row.id === id), false);
  assert.deepEqual(await alerts("bob"), []);
  assert.equal((await (await signups.GET(req("admin"))).json()).requests.some(row => row.id === signId), false);
  const history = (await (await teams.GET(req("admin"))).json()).sheets.find(row => row.id === sheetId);
  assert.equal(history.archived, true);
  assert.equal(history.fixtureRemoved, true);
  assert.equal(history.opponent, "New visitors");
  assert.deepEqual(history.reserves.map(person => person.name), ["Reserve Member"]);
  assert.equal((await teams.PATCH(req("admin", "PATCH", { id: sheetId, restore: true }))).status, 409);
  assert.equal((await teams.DELETE(req("admin", "DELETE", { id: sheetId }))).status, 200);
});

test("deleting a past fixture retains its linked availability names in the administrator archive", async () => {
  const signups = await load("app/api/empire/player-requests/route.ts");
  const details = { date: "2099-06-04", time: "14:00", opponent: "Historical visitors", competition: "Friendly", rinks: [5], result: "Won 53–41" };
  assert.equal((await fixtures.POST(req("admin", "POST", { fixtures: [details] }))).status, 201);
  const fixture = (await (await fixtures.GET(req("admin"))).json()).fixtures.find(row => row.opponent === details.opponent);
  const opened = await signups.POST(req("admin", "POST", { fixtureId: fixture.id, playersRequired: "75" }));
  assert.equal(opened.status, 201);
  const id = (await opened.json()).request.id;
  assert.equal((await signups.PUT(req("bob", "PUT", { id, action: "join" }))).status, 200);
  const moved = await fixtures.PUT(req("admin", "PUT", { id: fixture.id, revision: fixture.revision, date: "2020-12-01" }));
  assert.equal(moved.status, 200);
  assert.equal((await moved.json()).fixture.result, "Won 53–41");
  assert.equal((await signups.PUT(req("bob", "PUT", { id, action: "leave" }))).status, 409);
  assert.equal((await fixtures.DELETE(req("admin", "DELETE", { id: fixture.id }))).status, 200);
  const archived = (await (await signups.GET(req("admin"))).json()).requests.find(row => row.id === id);
  assert.equal(archived.archived, true);
  assert.equal(archived.fixtureId, null);
  assert.deepEqual(archived.names, ["Bob Example"]);
});
