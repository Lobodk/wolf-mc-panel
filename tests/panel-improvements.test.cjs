const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const {start} = require('../src/main.cjs');
const {actionCommand} = require('../src/panel/player-tools');
const {prepareGameTelemetry, gameTelemetryEnabled} = require('../src/panel/game-telemetry');

test('signed XP adjustments are independent of setting a nonnegative total', () => {
  assert.equal(actionCommand({action:'xp-add', amount:-6}, 'Test'), 'experience add Test -6 levels');
  assert.throws(() => actionCommand({action:'xp-set', amount:-6}, 'Test'));
});

test('NeoForge servers receive their own module, an optional ping setting and a client pack exclusion', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'wolfmc-module-'));
  t.after(() => fs.rm(root, {recursive:true, force:true}));
  const code = path.resolve(__dirname, '../src/panel');
  const record = {directory:root, loader:'neoforge', minecraftVersion:'1.21.1', playerTelemetry:false};
  await fs.mkdir(path.join(root, 'automodpack'));
  const packConfig = path.join(root, 'automodpack/server.conf');
  await fs.writeFile(packConfig, 'exclude: [example]\n');
  assert.equal(await prepareGameTelemetry(record, code), true);
  assert.equal(await prepareGameTelemetry(record, code), true);
  assert.equal(await gameTelemetryEnabled(record, root), false);
  assert.match(await fs.readFile(packConfig,'utf8'), /^exclude: \["mods\/lobodk-network-telemetry-wolfmc-1211\.jar", example\]\n$/);
  assert.equal(await prepareGameTelemetry({...record, loader:'fabric'}, code), false);
  assert.deepEqual(await fs.readdir(path.join(root,'mods')), []);
});

test('authenticated backup download is scoped to the selected server and returns the original ZIP', async t => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'wolfmc-download-'));
  t.after(() => fs.rm(dataDir, {recursive:true, force:true}));
  const id = randomUUID(), otherId = randomUUID();
  const records = [id,otherId].map((id,index) => ({id, name:'Test', directory:path.join(dataDir,'servers',id), loader:'vanilla', minecraftVersion:'1.21.1', serverPort:29444+index, status:'ready'}));
  for (const record of records) {
    await fs.mkdir(path.join(record.directory,'mods'),{recursive:true});
    await fs.writeFile(path.join(record.directory,'server.properties'),'server-port='+record.serverPort+'\n');
  }
  await fs.writeFile(path.join(dataDir,'servers.json'),JSON.stringify(records));
  const folder = path.join(dataDir, 'backups', 'Test-'+id.slice(0,8), 'Automáticas');
  const name = 'lobodk-servidor_automatica.zip';
  const bytes = Buffer.from('504b0506000000000000000000000000000000000000','hex');
  await fs.mkdir(folder,{recursive:true});
  await fs.writeFile(path.join(folder,name),bytes);

  const app = await start({dataDir,port:0});
  try {
    const url = new URL('/api/backups/download',app.address.url);
    url.search = new URLSearchParams({server:id, name:'Automáticas\\'+name});
    assert.equal((await fetch(url)).status,401);
    const {panelToken} = JSON.parse(await fs.readFile(path.join(dataDir,'control/panel/panel-config.json'),'utf8'));
    const login = await fetch(new URL('/api/login',app.address.url),{method:'POST',body:JSON.stringify({token:panelToken})});
    const headers = {cookie:login.headers.get('set-cookie').split(';')[0]};
    const download = await fetch(url,{headers});
    assert.equal(download.status,200);
    assert.match(download.headers.get('content-disposition'),/^attachment;/);
    assert.deepEqual(Buffer.from(await download.arrayBuffer()),bytes);
    url.searchParams.set('server',otherId);
    assert.equal((await fetch(url,{headers})).status,404);
    url.searchParams.set('name','../'+name);
    assert.equal((await fetch(url,{headers})).status,400);
  } finally { await app.close(); }
});
