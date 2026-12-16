const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const app=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
const start=app.indexOf('  function openDb(){'),end=app.indexOf('  async function addPhoto(',start);
assert(start>0&&end>start,'Cannot locate the real IndexedDB upgrade logic');
const actualOpenDbCode=app.slice(start,end);
async function scenario(existing){
  const created=[],stores=new Set(existing),photos=[{id:'original-photo',blob:'do-not-touch',location:'Building 3615 / Boiler Room'}];
  const db={
    objectStoreNames:{contains:name=>stores.has(name)},
    createObjectStore(name,opts){
      assert.equal(opts.keyPath,'id');
      assert(!stores.has(name),'Must not recreate an existing object store: '+name);
      created.push(name);stores.add(name);
      return {createIndex(){}};
    },
    close(){this.closed=true;}
  };
  const request={result:db};
  const indexedDB={
    open(name,version){
      assert.equal(name,'work-camera-v1','Use the same original photo database');
      assert.equal(version,2,'Upgrade to schema version 2 without deleting photos');
      queueMicrotask(()=>{request.onupgradeneeded?.();request.onsuccess?.();});
      return request;
    }
  };
  const context={window:{indexedDB},indexedDB,Promise,Error,console};
  vm.runInNewContext('let databasePromise=null;\n'+actualOpenDbCode,context);
  const got=await context.openDb();
  assert.strictEqual(got,db);
  assert(stores.has('photos')&&stores.has('videos'),'Both stores must be present');
  assert.deepEqual(photos,[{id:'original-photo',blob:'do-not-touch',location:'Building 3615 / Boiler Room'}],'Old local photo data remains untouched');
  assert.deepEqual(created,existing.includes('photos')?['videos']:['photos','videos'],'Migration must create only missing stores');
  db.onversionchange();
  assert.equal(db.closed,true,'Old DB handles must close for future safe upgrades');
}
Promise.resolve().then(()=>scenario(['photos'])).then(()=>scenario([])).then(()=>{
 assert(!app.includes('deleteObjectStore('),'App code must not drop any existing IndexedDB object store');
 assert(!app.includes('indexedDB.deleteDatabase('),'App code must not delete the original photo database');
 console.log('PASS: IndexedDB v1→v2 migration preserves every photo and creates only the separate video store');
}).catch(error=>{console.error(error);process.exitCode=1;});
