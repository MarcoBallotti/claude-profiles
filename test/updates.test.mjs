import test from 'node:test';
import assert from 'node:assert/strict';
import { selectMacUpdate, checkMacUpdate } from '../src/core/updates.mjs';
import { macProcessForProfile } from '../src/core/mac-dock.mjs';
import { recolorClaudeBackground } from '../src/core/mac-icons.mjs';
import path from 'node:path';

function asset(build, arch = 'arm64', version = '0.2.5') {
  return { name: `Claude-Profiles-${version}-main-${build}-mac-${arch}.zip`,
    state: 'uploaded', size: 1024, digest: 'sha256:' + 'a'.repeat(64) };
}

test('a local 0.2.4 installation can upgrade on the correct architecture without a tag', () => {
  const assets = [asset('99.1', 'x64'), asset('10.1'), asset('9.9'), asset('10.2'), asset('13.1', 'arm64', '0.2.2')];
  assert.equal(selectMacUpdate(assets, 'arm64', '0.2.4', '').build, '10.2');
  assert.equal(selectMacUpdate(assets, 'arm64', '0.2.5', '10.2'), null);
  assert.equal(selectMacUpdate(assets, 'arm64', '0.2.5', '10.1').build, '10.2');
});

test('reject incomplete, oversized, unverified and incorrectly named archives', () => {
  const assets = [{ digest: null }, { size: 0 }, { size: 2 ** 30 }, { state: 'open' }, { name: '../update.zip' }]
    .map(change => ({ ...asset('15.1'), ...change }));
  assert.equal(selectMacUpdate(assets, 'arm64', '0.2.4', ''), null);
});

test('show the latest published version even when the installed version is ahead', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ assets: [asset('13.1', 'arm64', '0.2.2')] }));
  const result = await checkMacUpdate('arm64', '0.2.4', '');
  assert.equal(result.latest.version, '0.2.2');
  assert.equal(result.update, null);
});

test('missing publication does not masquerade as an up-to-date app', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 404 }));
  await assert.rejects(checkMacUpdate('arm64', '0.2.4', ''), /unavailable/);
});

test('a custom copy matches only its own profile folder', () => {
  const root = path.resolve('profiles');
  const processes = [{ bundle: path.join(root, 'Dock Apps', 'work', 'current', 'Work.app'), args: '' }];
  assert.equal(macProcessForProfile(processes, { id: 'work' }, root), processes[0]);
  assert.equal(macProcessForProfile(processes, { id: 'other' }, root), undefined);
});

test('the icon tint preserves the light Claude mark and transparent pixels', () => {
  const original = Buffer.from([255, 255, 255, 255, 0, 0, 0, 0, 70, 100, 220, 255]);
  const tinted = recolorClaudeBackground(original, [61, 116, 174]);
  assert.deepEqual(tinted.subarray(0, 8), original.subarray(0, 8));
  assert.notDeepEqual(tinted.subarray(8), original.subarray(8));
});

test('download reports are throttled, show a measured ETA and always finish', async () => {
  const { downloadMeter } = await import('../src/core/progress.mjs');
  const reports = [];
  let now = 0;
  const meter = downloadMeter(10000, event => reports.push(event), () => now);
  meter(0);
  now = 50; meter(50);
  assert.equal(reports.length, 1);
  now = 500; meter(500);
  now = 1000; meter(1000);
  assert.equal(reports.at(-1).seconds, null);
  now = 2000; meter(2000);
  assert.equal(reports.at(-1).seconds, 8);
  now = 9000; meter(2200);
  assert.equal(reports.at(-1).seconds, null);
  meter(10000);
  assert.equal(reports.at(-1).received, 10000);
  meter(10000, 'verifying');
  meter(10000, 'installing');
  assert.deepEqual(reports.slice(-2).map(item => item.phase), ['verifying', 'installing']);
});
