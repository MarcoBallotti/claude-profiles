import { checkMacUpdate } from '../src/core/updates.mjs';
import { setTimeout as delay } from 'node:timers/promises';
import { readFileSync } from 'node:fs';

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)));
const build = process.argv[2];
if (!/^\d+\.\d+$/.test(build)) throw new Error('Provide the expected run.attempt build number.');
for (const arch of ['arm64', 'x64']) {
  for (let attempt = 1; ; attempt++) {
    try {
      const { update } = await checkMacUpdate(arch, version, '');
      if (!update || update.build !== build || update.version !== version) {
        throw new Error(`Expected ${version} build ${build} for ${arch}, received ${update?.name}`);
      }
      console.log(`Verified public update metadata for ${update.name}`);
      break;
    } catch (error) {
      if (attempt >= 6) throw error;
      await delay(10000);
    }
  }
}
