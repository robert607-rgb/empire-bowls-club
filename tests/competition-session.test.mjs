import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { build } from 'esbuild';

class TestDatabase {
 constructor(){this.sql=new DatabaseSync(':memory:')}
 prepare(sql){const db=this.sql;let args=[];return {bind(...v){args=v;return this},async all(){return {results:db.prepare(sql).all(...args)}},async first(){return db.prepare(sql).get(...args)??null},async run(){const r=db.prepare(sql).run(...args);return {meta:{changes:Number(r.changes),last_row_id:Number(r.lastInsertRowid)}}}}}
 async batch(statements){this.sql.exec('BEGIN');try{const result=[];for(const s of statements)result.push(await s.run());this.sql.exec('COMMIT');return result}catch(error){this.sql.exec('ROLLBACK');throw error}}
}
const testDb=new TestDatabase();
// Existing deployments have the earlier identity mapping without a credential binding.
testDb.sql.exec('CREATE TABLE empire_session_members (token TEXT PRIMARY KEY, member_id INTEGER NOT NULL)');
globalThis.__empireTestEnv={DB:testDb,EMPIRE_MEMBER_CODE_KEY:'a'.repeat(64)};
const bundle=await build({entryPoints:['app/api/empire/_server.ts'],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'test-workers',setup(build){build.onResolve({filter:/^cloudflare:workers$/},()=>({path:'worker-env',namespace:'test'}));build.onLoad({filter:/.*/,namespace:'test'},()=>({contents:'export const env = globalThis.__empireTestEnv',loader:'js'}))}}]});
const server=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const routeBundle=await build({entryPoints:['app/api/empire/members/route.ts'],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'test-workers',setup(build){build.onResolve({filter:/^cloudflare:workers$/},()=>({path:'worker-env',namespace:'test'}));build.onLoad({filter:/.*/,namespace:'test'},()=>({contents:'export const env = globalThis.__empireTestEnv',loader:'js'}))}}]});
const membersRoute=await import('data:text/javascript;base64,'+Buffer.from(routeBundle.outputFiles[0].text).toString('base64'));

test('individual login binds the correct member, legacy sessions are rejected, and logout revokes identity',async()=>{
 const db=await server.getEmpireDatabase();
 const now=new Date().toISOString();
 for(const [id,name] of [[1,'Alex One'],[2,'Alex Two']]) await db.prepare("INSERT INTO empire_members(id,name,address,phone,email,membership_type,created_at) VALUES (?,?, '', '', '', 'Full member', ?)").bind(id,name,now).run();
 const firstCode=await server.ensureMemberLoginCode(1), secondCode=await server.ensureMemberLoginCode(2);
 assert.notEqual(firstCode,secondCode);
 const login=await server.authenticateEmpireMember(new Request('https://club.test/api/empire/auth'), 'Alex',secondCode);
 assert.equal(login.ok,true);
 const request=new Request('https://club.test/api/empire/competitions',{headers:{cookie:`empire_session=${login.token}`}});
 assert.equal((await server.getEmpireSession(request)).member_id,2);
 const oldToken=crypto.randomUUID();
 await db.prepare("INSERT INTO empire_sessions (token, access, expires_at, created_at) VALUES (?, 'member', ?, ?)").bind(oldToken,new Date(Date.now()+60000).toISOString(),now).run();
 assert.equal(await server.getEmpireSession(new Request('https://club.test/',{headers:{cookie:`empire_session=${oldToken}`}})),null);
 const legacyToken=crypto.randomUUID();
 await db.batch([
  db.prepare("INSERT INTO empire_sessions (token, access, expires_at, created_at) VALUES (?, 'member', ?, ?)").bind(legacyToken,new Date(Date.now()+60000).toISOString(),now),
  db.prepare('INSERT INTO empire_session_members (token,member_id) VALUES (?,?)').bind(legacyToken,1),
 ]);
 assert.equal(await server.getEmpireSession(new Request('https://club.test/',{headers:{cookie:`empire_session=${legacyToken}`}})),null);
 await server.endEmpireSession(request);
 assert.equal(await server.getEmpireSession(request),null);
});

test('issuing a code for a new member persists it and permits sign-in',async()=>{
 const db=await server.getEmpireDatabase();
 await db.prepare("INSERT INTO empire_members(id,name,address,phone,email,membership_type,created_at) VALUES (3,'Jordan Example', '', '', '', 'Full member', ?)").bind(new Date().toISOString()).run();
 const code=await server.issueMemberLoginCode(3);
 const stored=await db.prepare('SELECT member_id FROM empire_member_credentials WHERE member_id = ?').bind(3).first();
 assert.equal(stored.member_id,3);
 const login=await server.authenticateEmpireMember(new Request('https://club.test/api/empire/auth'), 'Jordan',code);
 assert.equal(login.ok,true);
 const oldRequest=new Request('https://club.test/',{headers:{cookie:`empire_session=${login.token}`}});
 const priorHash=(await db.prepare('SELECT code_hash FROM empire_member_credentials WHERE member_id = ?').bind(3).first()).code_hash;
 const reset=await server.issueMemberLoginCode(3);
 assert.equal(await server.getEmpireSession(oldRequest),null);
 // A login begun before a reset cannot create a usable session after it.
 const staleToken=crypto.randomUUID();
 await db.batch([
  db.prepare("INSERT INTO empire_sessions(token,access,expires_at,created_at) VALUES (?,'member',?,?)").bind(staleToken,new Date(Date.now()+60000).toISOString(),new Date().toISOString()),
  db.prepare('INSERT INTO empire_session_members(token,member_id,credential_hash) VALUES (?,?,?)').bind(staleToken,3,priorHash),
 ]);
 assert.equal(await server.getEmpireSession(new Request('https://club.test/',{headers:{cookie:`empire_session=${staleToken}`}})),null);
 const resetLogin=await server.authenticateEmpireMember(new Request('https://club.test/api/empire/auth'), 'Jordan',reset);
 assert.equal(resetLogin.ok,true);
 const resetRequest=new Request('https://club.test/',{headers:{cookie:`empire_session=${resetLogin.token}`}});
 assert.equal((await server.getEmpireSession(resetRequest)).member_id,3);
 await db.prepare('DELETE FROM empire_members WHERE id = ?').bind(3).run();
 assert.equal(await server.getEmpireSession(resetRequest),null);
 // An administrator session is not tied to a member credential.
 const adminToken=crypto.randomUUID();
 await db.prepare("INSERT INTO empire_sessions(token,access,expires_at,created_at) VALUES (?,'admin',?,?)").bind(adminToken,new Date(Date.now()+60000).toISOString(),new Date().toISOString()).run();
 assert.equal((await server.getEmpireSession(new Request('https://club.test/',{headers:{cookie:`empire_session=${adminToken}`}}))).access,'admin');
});

test('deactivation revokes sessions while preserving the member record and its code',async()=>{
 const db=await server.getEmpireDatabase(), now=new Date().toISOString(), adminToken=crypto.randomUUID();
 await db.prepare("INSERT INTO empire_members(id,name,address,phone,email,membership_type,created_at) VALUES (4,'Morgan Example', '', '', '', 'Full member', ?)").bind(now).run();
 await db.prepare("INSERT INTO empire_members(id,name,address,phone,email,membership_type,created_at) VALUES (5,'Taylor Example', '', '', '', 'Full member', ?)").bind(now).run();
 await db.prepare("INSERT INTO empire_sessions(token,access,expires_at,created_at) VALUES (?,'admin',?,?)").bind(adminToken,new Date(Date.now()+60000).toISOString(),now).run();
 const code=await server.issueMemberLoginCode(4);
 const otherCode=await server.issueMemberLoginCode(5);
 const otherLogin=await server.authenticateEmpireMember(new Request('https://club.test/api/empire/auth'),'Taylor',otherCode);
 assert.equal(otherLogin.ok,true);
 const otherRequest=new Request('https://club.test/',{headers:{cookie:`empire_session=${otherLogin.token}`}});
 const login=await server.authenticateEmpireMember(new Request('https://club.test/api/empire/auth'),'Morgan',code);
 assert.equal(login.ok,true);
 const memberRequest=new Request('https://club.test/',{headers:{cookie:`empire_session=${login.token}`}});
 const request=(method,body)=>new Request('https://club.test/api/empire/members',{method,headers:{origin:'https://club.test',cookie:`empire_session=${adminToken}`,'content-type':'application/json'},body:JSON.stringify({id:4,...body})});
 const oldReset=await membersRoute.PATCH(request('PATCH'));
 assert.equal(oldReset.status,400);
 assert.equal((await server.getEmpireSession(memberRequest)).member_id,4);
 const deleteResponse=await membersRoute.DELETE(request('DELETE'));
 assert.equal(deleteResponse.status,200);
 assert.equal((await db.prepare("SELECT id FROM empire_members WHERE id = ?").bind(4).first()).id,4);
 assert.equal((await server.authenticateEmpireMember(new Request('https://club.test/api/empire/auth'),'Morgan',code)).ok,false);
 const reactivated=await membersRoute.PATCH(request('PATCH',{action:'reactivate'}));
 assert.equal(reactivated.status,200);
 assert.equal((await reactivated.json()).loginCode,code);
 assert.equal(await server.getEmpireSession(memberRequest),null);
 assert.equal((await server.authenticateEmpireMember(new Request('https://club.test/api/empire/auth'),'Morgan',code)).ok,true);
 assert.equal((await server.getEmpireSession(otherRequest)).member_id,5);
 assert.equal((await server.getEmpireSession(new Request('https://club.test/',{headers:{cookie:`empire_session=${adminToken}`}}))).access,'admin');
});
const competitionBundle=await build({entryPoints:['app/api/empire/competitions/route.ts'],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'test-workers',setup(build){build.onResolve({filter:/^cloudflare:workers$/},()=>({path:'worker-env',namespace:'test'}));build.onLoad({filter:/.*/,namespace:'test'},()=>({contents:'export const env = globalThis.__empireTestEnv',loader:'js'}))}}]});
const competitionsRoute=await import('data:text/javascript;base64,'+Buffer.from(competitionBundle.outputFiles[0].text).toString('base64'));
test('admin opens a competition and an individually signed-in member sees and enters it',async()=>{const db=await server.getEmpireDatabase(),now=new Date().toISOString();await db.prepare("INSERT INTO empire_members(id,name,address,phone,email,membership_type,created_at) VALUES (6,'Sam Example', '', '', '', 'Full member', ?)").bind(now).run();const code=await server.issueMemberLoginCode(6);const login=await server.authenticateEmpireMember(new Request('https://club.test/api/empire/auth'),'Sam',code);assert.equal(login.ok,true);const token=crypto.randomUUID();await db.prepare("INSERT INTO empire_sessions(token,access,expires_at,created_at) VALUES (?,'admin',?,?)").bind(token,new Date(Date.now()+60000).toISOString(),now).run();const make=(method,body,session)=>new Request('https://club.test/api/empire/competitions',{method,headers:{origin:'https://club.test',cookie:`empire_session=${session}`,'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});for(const format of ['singles','drawn_pairs','drawn_triples','drawn_rinks']){const created=await competitionsRoute.POST(make('POST',{action:'createCompetition',openEntries:true,name:`Open ${format}`,format:'knockout',playingFormat:format},token));assert.equal(created.status,200);const id=(await created.json()).id;const list=await competitionsRoute.GET(make('GET',null,login.token));assert.equal(list.status,200);assert.ok((await list.json()).competitions.some(c=>c.id===id&&c.status==='Entries open'));const entered=await competitionsRoute.POST(make('POST',{action:'competitionEntry',competitionId:id},login.token));assert.equal(entered.status,200);const updated=await competitionsRoute.GET(make('GET',null,login.token));assert.ok((await updated.json()).competitionEntries.some(e=>e.competition_id===id&&e.member_id===6))}});
test('volunteer grants authorise only their section and revoke on every request',async()=>{
 const db=await server.getEmpireDatabase();await db.prepare("INSERT INTO empire_members(id,name,address,phone,email,membership_type,created_at) VALUES(7,'Nora Volunteer','','','nora@example.com','Full member',?)").bind(new Date().toISOString()).run();const code=await server.issueMemberLoginCode(7);const memberLogin=await server.authenticateEmpireMember(new Request('https://club.test/'),'Nora',code);assert.equal(memberLogin.ok,true);const login=await server.authenticateEmpireMember(new Request('https://club.test/'),'Nora',code,true);assert.equal(login.ok,true);
 await db.prepare('CREATE TABLE IF NOT EXISTS empire_admin_access(member_id INTEGER PRIMARY KEY,sections TEXT,updated_at TEXT)').run();await db.prepare("INSERT INTO empire_admin_access VALUES(7,'[\"news\"]','now')").run();
 const req=path=>new Request('https://club.test/api/empire/'+path,{headers:{cookie:`empire_session=${login.token}`,'x-empire-admin':'1'}});
 assert.equal((await server.getEmpireSession(new Request('https://club.test/api/empire/news',{headers:{cookie:`empire_session=${memberLogin.token}`,'x-empire-admin':'1'}}))).access,'member');
 assert.equal((await server.getEmpireSession(new Request('https://club.test/api/empire/news',{headers:{cookie:`empire_session=${login.token}`}}))).access,'member');
 assert.equal((await server.getEmpireSession(req('news'))).access,'admin');assert.equal((await server.getEmpireSession(req('members'))).access,'member');assert.equal((await server.getEmpireSession(req('auth'))).access,'member');
 await db.prepare('DELETE FROM empire_admin_access WHERE member_id=7').run();assert.equal((await server.getEmpireSession(req('news'))).access,'member');
});
test('delegated membership admins cannot read or reset another admin and cannot grant permissions',async()=>{
 const db=await server.getEmpireDatabase(),now=new Date().toISOString(),mainToken=crypto.randomUUID();await db.prepare("INSERT INTO empire_sessions(token,access,expires_at,created_at) VALUES (?,'admin',?,?)").bind(mainToken,new Date(Date.now()+60000).toISOString(),now).run();
 await db.prepare("UPDATE empire_members SET email='sam@example.com' WHERE id=6").run();
 await db.prepare("INSERT OR REPLACE INTO empire_admin_access VALUES(7,'[\"members\"]','now'),(6,'[\"competitions\"]','now')").run();const credential=await server.issueMemberLoginCode(7);const login=await server.authenticateEmpireMember(new Request('https://club.test/'),'Nora',credential,true);assert.equal(login.ok,true);
 const make=(method,body,token=login.token,path='members')=>new Request('https://club.test/api/empire/'+path,{method,headers:{origin:'https://club.test',cookie:`empire_session=${token}`,'x-empire-admin':'1','content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
 const listed=await (await membersRoute.GET(make('GET'))).json();assert.equal(listed.members.find(m=>m.id===6).adminLocked,true);assert.equal(listed.members.find(m=>m.id===6).loginCode,'');
 assert.equal((await membersRoute.PATCH(make('PATCH',{id:6}))).status,403);assert.equal((await membersRoute.DELETE(make('DELETE',{id:6}))).status,403);
 const built=await build({entryPoints:['app/api/empire/admin-access/route.ts'],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'test-workers',setup(b){b.onResolve({filter:/^cloudflare:workers$/},()=>({path:'worker-env',namespace:'test'}));b.onLoad({filter:/.*/,namespace:'test'},()=>({contents:'export const env = globalThis.__empireTestEnv',loader:'js'}))}}]});const route=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
 const own=await (await route.GET(make('GET',null,login.token,'admin-access'))).json();assert.deepEqual(own.sections,['members']);assert.equal(own.members,undefined);
 assert.equal((await route.POST(make('POST',{memberId:7,sections:['news']},login.token,'admin-access'))).status,403);
 assert.equal((await route.POST(make('POST',{memberId:7,sections:[]},mainToken,'admin-access'))).status,200);
 assert.equal((await server.getEmpireSession(make('GET'))).access,'member');
});

async function testRoute(entryPoint) {
 const buildResult = await build({
  entryPoints: [entryPoint], bundle: true, platform: 'node', format: 'esm', write: false,
  plugins: [{ name: 'test-workers', setup(builder) {
   builder.onResolve({ filter: /^cloudflare:workers$/ }, () => ({ path: 'worker-env', namespace: 'test' }));
   builder.onLoad({ filter: /.*/, namespace: 'test' }, () => ({ contents: 'export const env = globalThis.__empireTestEnv', loader: 'js' }));
  } }],
 });
 return import('data:text/javascript;base64,' + Buffer.from(buildResult.outputFiles[0].text).toString('base64'));
}

test('membership lifecycle protects all playing routes and keeps directory records minimal', async () => {
 const db = await server.getEmpireDatabase();
 const now = new Date().toISOString();
 const adminToken = crypto.randomUUID();
 await db.prepare("INSERT INTO empire_sessions(token,access,expires_at,created_at) VALUES (?,'admin',?,?)").bind(adminToken, new Date(Date.now() + 60000).toISOString(), now).run();
 const request = (path, method, token, body, delegated = false) => new Request('https://club.test/api/empire/' + path, {
  method, headers: { origin: 'https://club.test', 'content-type': 'application/json', cookie: 'empire_session=' + token, ...(delegated ? { 'x-empire-admin': '1' } : {}) },
  ...(body ? { body: JSON.stringify(body) } : {}),
 });
 const create = async (name, membershipType, email = '') => {
  const response = await membersRoute.POST(request('members', 'POST', adminToken, {
   name, membershipType, email, address: 'Fake address', phone: '01234567890', dateOfBirth: '2000-01-01',
  }));
  assert.equal(response.status, 201);
  return response.json();
 };
 const junior = await create('Jules Example', 'Junior member');
 const social = await create('Sky Example', 'Social member', 'sky@example.test');
 const departed = await create('Memorial Example', 'RIP');
 assert.match(junior.loginCode, /^\d{4}$/);
 assert.equal(departed.loginCode, '');
 const signIn = (name, code, delegated = false) => server.authenticateEmpireMember(new Request('https://club.test/api/empire/auth'), name, code, delegated);
 const juniorLogin = await signIn('Jules', junior.loginCode);
 const socialLogin = await signIn('Sky', social.loginCode);
 assert.equal(juniorLogin.ok, true);
 assert.equal(socialLogin.ok, true);
 assert.equal((await signIn('Memorial', '0001')).ok, false);

 const directory = await (await membersRoute.GET(request('members', 'GET', socialLogin.token))).json();
 const juniorContact = directory.members.find((member) => member.id === junior.member.id);
 assert.deepEqual(Object.keys(juniorContact).sort(), ['email', 'homePhone', 'id', 'mobilePhone', 'name', 'phone']);
 assert.ok(directory.members.some((member) => member.id === social.member.id));
 assert.ok(!directory.members.some((member) => member.id === departed.member.id));
 assert.equal((await membersRoute.GET(request('members?view=rip', 'GET', socialLogin.token))).status, 401);
 const adminDirectory = await (await membersRoute.GET(request('members', 'GET', adminToken))).json();
 assert.ok(!adminDirectory.members.some((member) => member.id === departed.member.id));
 assert.equal(adminDirectory.members.find((member) => member.id === junior.member.id).loginCode, junior.loginCode);
 const ripDirectory = await (await membersRoute.GET(request('members?view=rip', 'GET', adminToken))).json();
 assert.deepEqual(ripDirectory.members.map((member) => member.id), [departed.member.id]);
 assert.equal((await membersRoute.PATCH(request('members', 'PATCH', adminToken, { id: departed.member.id, action: 'reactivate' }))).status, 409);

 const playerList = await (await membersRoute.GET(request('members?view=players', 'GET', juniorLogin.token))).json();
 assert.deepEqual(playerList.members.find((member) => member.id === junior.member.id), { id: junior.member.id, name: 'Jules Example' });
 assert.ok(!playerList.members.some((member) => member.id === social.member.id));
 assert.equal((await membersRoute.GET(request('members?view=players', 'GET', socialLogin.token))).status, 401);

 const playingPaths = [
  'bookings', 'rink-usage', 'competitions', 'player-requests', 'team-sheets', 'team-sheets/availability', 'team-sheets/recipients',
 ];
 for (const path of playingPaths) {
  for (const method of ['GET', 'POST', 'PUT', 'DELETE']) {
   assert.equal(await server.getEmpireSession(request(path, method, socialLogin.token, null, true)), null, method + ' ' + path);
  }
  assert.equal((await server.getEmpireSession(request(path, 'GET', juniorLogin.token))).playing, true);
 }
 for (const path of ['members', 'uploads', 'news']) {
  assert.equal((await server.getEmpireSession(request(path, 'GET', socialLogin.token))).playing, false);
 }
 assert.equal((await competitionsRoute.GET(request('competitions', 'GET', socialLogin.token))).status, 401);
 assert.equal((await competitionsRoute.POST(request('competitions', 'POST', socialLogin.token, { action: 'anything' }))).status, 401);
 const attemptedPair = await competitionsRoute.POST(request('competitions', 'POST', adminToken, {
  action: 'createCompetition', name: 'Eligibility', format: 'knockout', playingFormat: 'singles', memberIds: [junior.member.id, social.member.id],
 }));
 assert.equal(attemptedPair.status, 400);

 await db.prepare('INSERT INTO empire_admin_access VALUES(?,?,?)').bind(social.member.id, '["bookings"]', now).run();
 const delegated = await signIn('Sky', social.loginCode, true);
 assert.equal((await server.getEmpireSession(request('bookings', 'GET', delegated.token, null, true))).access, 'admin');
 assert.equal(await server.getEmpireSession(request('team-sheets', 'GET', delegated.token, null, true)), null);
 assert.equal((await membersRoute.GET(request('members?view=players', 'GET', delegated.token, null, true))).status, 200);
 const delegatedDirectory = await (await membersRoute.GET(request('members', 'GET', delegated.token, null, true))).json();
 assert.deepEqual(Object.keys(delegatedDirectory.members[0]).sort(), ['email', 'homePhone', 'id', 'mobilePhone', 'name', 'phone']);

 assert.equal((await membersRoute.PUT(request('members', 'PUT', adminToken, { id: social.member.id, name: 'Sky Example', membershipType: 'RIP' }))).status, 200);
 assert.equal(await server.getEmpireSession(request('members', 'GET', socialLogin.token)), null);
 assert.equal(await server.getEmpireSession(request('bookings', 'GET', delegated.token, null, true)), null);
 assert.equal((await signIn('Sky', social.loginCode)).ok, false);
 assert.equal(await db.prepare('SELECT sections FROM empire_admin_access WHERE member_id = ?').bind(social.member.id).first(), null);
 assert.equal((await db.prepare('SELECT member_id FROM empire_member_credentials WHERE member_id = ?').bind(social.member.id).first()).member_id, social.member.id);

 const recovery = await testRoute('app/api/empire/member-recovery/route.ts');
 const recoveryBody = { memberId: junior.member.id, reason: 'lost', confirm: true };
 assert.equal((await recovery.POST(request('member-recovery', 'POST', juniorLogin.token, recoveryBody))).status, 403);
 assert.equal((await recovery.POST(request('member-recovery', 'POST', adminToken, { ...recoveryBody, confirm: false }))).status, 400);
 assert.equal((await recovery.POST(request('member-recovery', 'POST', adminToken, { ...recoveryBody, reason: 'unavailable' }))).status, 409);
 assert.equal((await server.getEmpireSession(request('members', 'GET', juniorLogin.token))).member_id, junior.member.id);
 const replaced = await recovery.POST(request('member-recovery', 'POST', adminToken, recoveryBody));
 assert.equal(replaced.status, 200);
 const replacement = (await replaced.json()).loginCode;
 assert.match(replacement, /^\d{4}$/);
 assert.notEqual(replacement, junior.loginCode);
 assert.equal(await server.getEmpireSession(request('members', 'GET', juniorLogin.token)), null);
 assert.equal((await signIn('Jules', replacement)).ok, true);
 const audit = await db.prepare('SELECT member_id, reason, recovered_at FROM empire_member_code_recoveries WHERE member_id = ?').bind(junior.member.id).first();
 assert.equal(audit.reason, 'lost');
 assert.ok(Number.isFinite(Date.parse(audit.recovered_at)));
});
