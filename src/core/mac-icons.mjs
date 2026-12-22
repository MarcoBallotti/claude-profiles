import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const palette = {
  terracotta: [202, 91, 59], sage: [68, 131, 89], blue: [61, 116, 174],
  plum: [135, 82, 156], amber: [172, 115, 44], graphite: [76, 81, 94],
};
const clamp = (value, max) => Math.min(max, Math.max(0, value));

export function recolorClaudeBackground(source, color) {
  const result = Buffer.from(source);
  for (let i = 0; i < source.length; i += 4) {
    const alpha = source[i + 3];
    if (!alpha) continue;
    const opacity = alpha / 255;
    const [blue, green, red] = [source[i], source[i + 1], source[i + 2]].map(value => value / opacity);
    // Isolate the warm background. The light Claude mark, shadow and transparency stay intact.
    const weight = clamp((red - blue - 24) / 68, 1) * clamp((red - green - 10) / 52, 1);
    if (!weight) continue;
    const shade = red * 0.2126 + green * 0.7152 + blue * 0.0722 - 150;
    for (let channel = 0; channel < 3; channel++) {
      const tinted = clamp((color[2 - channel] + shade) * opacity, alpha);
      result[i + channel] = Math.round(source[i + channel] * (1 - weight) + tinted * weight);
    }
  }
  return result;
}

function icns(png) {
  const header = Buffer.alloc(16);
  header.write('icns', 0);
  header.writeUInt32BE(png.length + 16, 4);
  header.write('ic09', 8);
  header.writeUInt32BE(png.length + 8, 12);
  return Buffer.concat([header, png]);
}

let cached;
export async function macDockIcons(bundle) {
  const plist = path.join(bundle, 'Contents', 'Info.plist');
  const { stdout } = await exec('/usr/bin/plutil', ['-extract', 'CFBundleIconFile', 'raw', '-o', '-', plist], { timeout: 5000 });
  const file = path.basename(stdout.trim());
  const source = path.join(bundle, 'Contents', 'Resources', path.extname(file) ? file : file + '.icns');
  const info = await fs.stat(source);
  const key = JSON.stringify([source, info.ino, info.mtimeMs, info.size]);
  if (cached?.key === key) return cached.promise;
  const promise = renderIcons(source);
  cached = { key, promise };
  try { return await promise; }
  catch (error) {
    if (cached?.promise === promise) cached = undefined;
    throw error;
  }
}

async function renderIcons(source) {
  const { nativeImage } = await import('electron');
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'claude-profile-icons-'));
  try {
    const png = path.join(folder, 'original.png');
    await exec('/usr/bin/sips', ['-s', 'format', 'png', '-z', '512', '512', source, '--out', png], { timeout: 12000 });
    const original = nativeImage.createFromPath(png);
    if (original.isEmpty()) throw new Error('Could not read the installed Claude icon.');
    const preview = image => image.resize({ width: 84, height: 84 }).toDataURL();
    const bitmap = original.toBitmap();
    const size = original.getSize();
    const icons = { default: { preview: preview(original), file: null } };
    for (const [name, color] of Object.entries(palette)) {
      const image = nativeImage.createFromBitmap(recolorClaudeBackground(bitmap, color), size);
      icons[name] = { preview: preview(image), file: icns(image.toPNG()) };
    }
    return icons;
  } finally {
    await fs.rm(folder, { recursive: true, force: true }).catch(() => {});
  }
}
