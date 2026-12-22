import { removeStagingDirectory } from './bundle-files.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const dockEntitlements = fileURLToPath(new URL('../../assets/entitlements.mac.plist', import.meta.url));
const applicationFolder = (root, id) => path.join(root, 'Dock Apps', id);

export async function macDesktopProcesses() {
  const { stdout } = await exec('/bin/ps', ['-axww', '-o', 'pid=', '-o', 'args='], { timeout: 6000, maxBuffer: 4 * 1024 * 1024 });
  return stdout.split('\n').flatMap(line => {
    const match = /^\s*(\d+)\s+(.+?\.app)\/Contents\/MacOS\/Claude(?:\s+(.*))?$/.exec(line);
    if (!match || match[3]?.includes('--type=')) return [];
    return [{ pid: Number(match[1]), bundle: match[2], args: match[3] || '' }];
  });
}

export function macProcessForProfile(processes, profile, root, source) {
  return processes.find(item => {
    if (item.bundle.startsWith(applicationFolder(root, profile.id) + path.sep)) return true;
    if (item.bundle !== source && path.basename(item.bundle) !== 'Claude.app') return false;
    if (profile.original) return !item.args.includes('--user-data-dir');
    const escaped = profile.desktopPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?:^|\\s)--user-data-dir(?:=| )"?${escaped}(?=$|[\\s"])`).test(item.args);
  });
}

export async function activateMacDesktop(pid) {
  const script = 'function run(argv) { ObjC.import("AppKit"); const target = $.NSRunningApplication.runningApplicationWithProcessIdentifier(Number(argv[0])); return target.activateWithOptions(0); }';
  const { stdout } = await exec('/usr/bin/osascript', ['-l', 'JavaScript', '-e', script, String(pid)], { timeout: 7000 });
  return stdout.trim() === 'true';
}

async function dockLayout(profile, source, root, iconData) {
  const location = applicationFolder(root, profile.id);
  const appName = profile.dockName || profile.name;
  const safeName = appName.replace(/[/:]/g, '∕').replace(/^\.+/, '·');
  const filename = (Buffer.byteLength(safeName.normalize('NFD')) <= 240 ? safeName : 'Claude Desktop') + '.app';
  const { stderr } = await exec('/usr/bin/codesign', ['-d', '--verbose=4', source], { timeout: 10000 });
  const sourceHash = /^CDHash=([a-f0-9]+)$/m.exec(stderr)?.[1];
  if (!sourceHash) throw new Error('Could not read the installed Claude Desktop signature.');
  const entitlementsData = await fs.readFile(dockEntitlements);
  const key = createHash('sha256').update(JSON.stringify([entitlementsData.toString('utf8'), source, sourceHash, appName,
    iconData?.toString('base64') || ''])).digest('hex');
  // Launch Services caches icons by bundle URL. Each appearance gets its own path.
  const prefix = `appearance-${key}-`;
  const folders = await fs.readdir(location).catch(error => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  return { location, appName, filename, entitlementsData, prefix, folders };
}

export async function desktopVersion(bundle) {
  const { stdout } = await exec('/usr/bin/plutil', ['-extract', 'CFBundleShortVersionString', 'raw', '-o', '-',
    path.join(bundle, 'Contents', 'Info.plist')], { timeout: 5000 });
  return stdout.trim();
}

export async function dockStatus(profile, source, root, iconData, running) {
  const { location, filename, prefix, folders } = await dockLayout(profile, source, root, iconData);
  const match = folders.find(name => name.startsWith(prefix));
  const expected = match && path.join(location, match, filename);
  // A running copy takes precedence over any newer generation on disk.
  let bundle = running?.bundle || expected;
  if (!bundle) {
    const old = folders.find(name => /^appearance-[a-f0-9]{64}-[A-Za-z0-9]+$/.test(name)) || 'current';
    const dir = path.join(location, old);
    const file = (await fs.readdir(dir).catch(() => [])).find(name => name.endsWith('.app'));
    if (file) bundle = path.join(dir, file);
  }
  const version = bundle ? await desktopVersion(bundle).catch(() => null) : null;
  return { id: profile.id, version, running: !!running, pending: !version || bundle !== expected };
}

export async function quitDockCopy(item, root, id) {
  if (!item.bundle.startsWith(applicationFolder(root, id) + path.sep)) {
    throw new Error('Quit the original Claude app first, then update this profile.');
  }
  const script = `function run(argv) {
    ObjC.import('AppKit');
    const target = $.NSRunningApplication.runningApplicationWithProcessIdentifier(Number(argv[0]));
    return ObjC.unwrap(target.bundleURL.path) === argv[1] && target.terminate;
  }`;
  const { stdout } = await exec('/usr/bin/osascript', ['-l', 'JavaScript', '-e', script, String(item.pid), item.bundle], { timeout: 6000 });
  if (stdout.trim() !== 'true') throw new Error('Quit this profile and retry the update.');
  for (let attempt = 0; attempt < 30; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 500));
    if (!(await macDesktopProcesses()).some(process => process.pid === item.pid)) return;
  }
  throw new Error('Claude is still open. Finish quitting it and retry.');
}

export async function prepareMacDockApp(profile, source, root, iconData) {
  const { location, appName, filename, entitlementsData, prefix, folders } = await dockLayout(profile, source, root, iconData);
  for (const folder of folders.filter(name => name.startsWith(prefix))) {
    const target = path.join(location, folder, filename);
    try {
      await exec('/usr/bin/codesign', ['--verify', '--deep', '--strict', target], { timeout: 60000 });
      return target;
    } catch { /* Leave the invalid generation out of the launch path. */ }
  }

  await fs.mkdir(location, { recursive: true, mode: 0o700 });
  const staging = await fs.mkdtemp(path.join(location, '.prepare-'));
  const bundle = path.join(staging, filename);
  try {
    // Keep the vendor's nested signatures when intact. Some installed copies
    // already have local modifications and require signing nested code again.
    const nestedSignaturesValid = await exec('/usr/bin/codesign',
      ['--verify', '--deep', '--strict', source], { timeout: 60000 }).then(() => true, () => false);
    await exec('/usr/bin/ditto', [source, bundle], { timeout: 180000 });
    const plist = path.join(bundle, 'Contents', 'Info.plist');
    const set = (key, value) => exec('/usr/bin/plutil', ['-replace', key, '-string', value, plist]);
    // Electron uses CFBundleName to locate its bundled helper apps.
    await set('CFBundleDisplayName', appName);
    if (iconData) {
      await fs.writeFile(path.join(bundle, 'Contents', 'Resources', 'ClaudeProfilesDock.icns'), iconData);
      await set('CFBundleIconFile', 'ClaudeProfilesDock.icns');
      const { stdout } = await exec('/usr/bin/plutil', ['-type', 'CFBundleIconName', plist], { timeout: 5000 }).catch(() => ({}));
      if (stdout) await exec('/usr/bin/plutil', ['-remove', 'CFBundleIconName', plist]);
    }
    // An ad-hoc signature cannot claim the vendor's Team ID or Keychain groups.
    // Write the Electron entitlements outside the ASAR for the signing tool.
    const entitlements = path.join(staging, 'dock-entitlements.plist');
    await fs.writeFile(entitlements, entitlementsData);
    await exec('/usr/bin/codesign', ['--force', ...(nestedSignaturesValid ? [] : ['--deep']), '--sign', '-',
      '--entitlements', entitlements, bundle], { timeout: 60000 });
    await fs.unlink(entitlements);
    await exec('/usr/bin/codesign', ['--verify', '--deep', '--strict', bundle], { timeout: 60000 });
    const destination = path.join(location, prefix + path.basename(staging).slice('.prepare-'.length));
    await fs.rename(staging, destination);
    // Best-effort cleanup never touches the newly published bundle or blocks launch.
    for (const folder of folders.filter(name => name === 'current' || /^appearance-[a-f0-9]{64}-[A-Za-z0-9]+$/.test(name))) {
      const retired = path.join(location, '.retired-' + folder);
      try {
        await fs.rename(path.join(location, folder), retired);
        void removeStagingDirectory(retired).catch(() => {});
      } catch { /* A stale bundle is harmless at its separate path. */ }
    }
    return path.join(destination, filename);
  } catch (error) {
    throw new Error(`Could not prepare the custom Dock app. ${error.stderr?.trim().split('\n').at(-1) || error.message}`);
  } finally {
    await removeStagingDirectory(staging).catch(() => {});
  }
}
