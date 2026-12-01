import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {build} from 'esbuild';
const db=new DatabaseSync(':memory:');db.exec("CREATE TABLE empire_gallery_albums(id INTEGER PRIMARY KEY,title TEXT,description TEXT,created_at TEXT);CREATE TABLE empire_gallery_photos(id INTEGER PRIMARY KEY,album_id INTEGER,object_key TEXT,file_name TEXT,content_type TEXT,sort_order INTEGER,created_at TEXT);INSERT INTO empire_gallery_albums VALUES(1,'First','','2026'),(2,'Second','','2026');INSERT INTO empire_gallery_photos VALUES(1,1,'a','a.webp','image/webp',1,'2026'),(2,1,'b','b.webp','image/webp',2,'2026'),(3,2,'c','c.webp','image/webp',1,'2026');");
function prepare(sql,values=[]){return {bind(...v){return prepare(sql,v)},async first(){return db.prepare(sql).get(...values)??null},async all(){return {results:db.prepare(sql).all(...values)}},async run(){let r=db.prepare(sql).run(...values);return {meta:{changes:Number(r.changes),last_row_id:Number(r.lastInsertRowid)}}}}}globalThis.__galleryDb={prepare,async batch(list){db.exec('BEGIN');try{const results=[];for(const item of list)results.push(await item.run());db.exec('COMMIT');return results}catch(e){db.exec('ROLLBACK');throw e}}};globalThis.__galleryAuth=true;
const stub=`export const getEmpireDatabase=async()=>globalThis.__galleryDb;export const getRuntimeEnv=async()=>({BUCKET:{put:async()=>{},delete:async()=>{}}});export const hasEmpireAccess=async()=>globalThis.__galleryAuth;export const sameOrigin=()=>true;export const unauthorized=()=>Response.json({error:'Unauthorized'},{status:401});export const readJson=async r=>r.json();export const cleanText=(v,n)=>String(v||'').trim().slice(0,n);export const apiError=()=>Response.json({error:'Failed'},{status:500});export const assertRequestSize=()=>{};export const MULTIPART_BODY_LIMIT_BYTES=100000;`;
const result=await build({entryPoints:['app/api/empire/gallery/route.ts'],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'db',setup(build){build.onResolve({filter:/^\.\.\/_server$/},()=>({path:'server',namespace:'test'}));build.onLoad({filter:/.*/,namespace:'test'},()=>({contents:stub,loader:'js'}));}}]});const route=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));const patch=data=>route.PATCH(new Request('https://club.example/api/empire/gallery',{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify(data)}));
test('gallery admin can select the cover and rename albums without changing other albums',async()=>{assert.equal((await patch({action:'cover',albumId:1,photoId:3})).status,400);assert.equal((await patch({action:'cover',albumId:1,photoId:2})).status,200);let list=await(await route.GET()).json();assert.equal(list.albums.find(a=>a.id===1).photos[0].id,2);assert.equal((await patch({action:'edit',albumId:1,title:'Renamed',description:'New description'})).status,200);assert.equal(db.prepare('SELECT title FROM empire_gallery_albums WHERE id=1').get().title,'Renamed');globalThis.__galleryAuth=false;assert.equal((await patch({action:'cover',albumId:1,photoId:1})).status,401)});

test('gallery admins can append photos beyond 24 in multiple uploads',async()=>{globalThis.__galleryAuth=true;const form=new FormData();form.set('albumId','1');for(let i=0;i<24;i++)form.append('photos',new File(['test'],'photo'+i+'.webp',{type:'image/webp'}));const result=await route.POST(new Request('https://club.example/api/empire/gallery',{method:'POST',body:form}));assert.equal(result.status,201);assert.equal(db.prepare('SELECT COUNT(*) AS n FROM empire_gallery_photos WHERE album_id=1').get().n,26)});

test('gallery photo order persists and rejects incomplete and cross-album lists',async()=>{
 globalThis.__galleryAuth=true;const ids=db.prepare('SELECT id FROM empire_gallery_photos WHERE album_id=1 ORDER BY sort_order,id').all().map(p=>p.id);const reordered=[...ids].reverse();
 assert.equal((await patch({action:'order',albumId:1,photoIds:ids.slice(1)})).status,409);
 assert.equal((await patch({action:'order',albumId:1,photoIds:[...ids.slice(0,-1),3]})).status,409);
 assert.equal((await patch({action:'order',albumId:1,photoIds:reordered})).status,200);
 const list=await(await route.GET()).json();assert.deepEqual(list.albums.find(a=>a.id===1).photos.map(p=>p.id),reordered);
 globalThis.__galleryAuth=false;assert.equal((await patch({action:'order',albumId:1,photoIds:ids})).status,401);
});

test('gallery persists album order and event date without modifying photo order',async()=>{
 globalThis.__galleryAuth=true;
 assert.equal((await patch({action:'album-order',albumIds:[1]})).status,409);
 assert.equal((await patch({action:'album-order',albumIds:[1,2]})).status,200);
 assert.equal((await patch({action:'edit',albumId:1,title:'First',description:'',eventDate:'2026-02-29'})).status,400);
 assert.equal((await patch({action:'edit',albumId:1,title:'First',description:'',eventDate:'2026-06-21'})).status,200);
 const list=await(await route.GET()).json();
 assert.deepEqual(list.albums.map(album=>album.id),[1,2]);
 assert.equal(list.albums[0].eventDate,'2026-06-21');
 globalThis.__galleryAuth=false;
 assert.equal((await patch({action:'album-order',albumIds:[2,1]})).status,401);
});
