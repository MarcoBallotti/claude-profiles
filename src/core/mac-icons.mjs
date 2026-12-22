import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const palette = {
  terracotta: [223, 91, 48], sage: [26, 155, 101], blue: [47, 116, 227],
  plum: [138, 82, 204], amber: [209, 137, 24], graphite: [65, 74, 91],
};
const clamp = (value, max) => Math.min(max, Math.max(0, value));

export function recolorClaudeBackground(source, color, width = Math.sqrt(source.length / 4)) {
  const result = Buffer.from(source);
  // Electron returns premultiplied BGRA. Use the orange layer's chroma as
  // coverage so even partially covered edge pixels lose their orange fringe.
  for (let i = 0; i < source.length; i += 4) {
    const alpha = source[i + 3];
    if (!alpha) continue;
    const opacity = alpha / 255;
    const blue = source[i] / opacity;
    const green = source[i + 1] / opacity;
    const red = source[i + 2] / opacity;
    const chroma = red - blue;
    if (chroma <= 18 || red <= green + 8) {
      if (blue > 200 && green > 210 && red > 230) result.fill(alpha, i, i + 3);
      continue;
    }
    const coverage = clamp((chroma - 18) / 88, 1);
    const y = Math.floor(i / 4 / width) / width;
    const light = (0.5 - y) * 38;
    for (let channel = 0; channel < 3; channel++) {
      const base = color[2 - channel];
      const tinted = clamp(base + light, 255);
      result[i + channel] = Math.round((255 * (1 - coverage) + tinted * coverage) * opacity);
    }
  }
  return result;
}

function icns(image) {
  const entries = [[128, 'ic07'], [256, 'ic08'], [512, 'ic09'], [1024, 'ic10']].map(([width, type]) => {
    const png = image.resize({ width, height: width, quality: 'best' }).toPNG();
    const header = Buffer.alloc(8);
    header.write(type);
    header.writeUInt32BE(png.length + 8, 4);
    return Buffer.concat([header, png]);
  });
  const header = Buffer.alloc(8);
  header.write('icns');
  header.writeUInt32BE(entries.reduce((sum, entry) => sum + entry.length, 8), 4);
  return Buffer.concat([header, ...entries]);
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
    await exec('/usr/bin/sips', ['-s', 'format', 'png', '-z', '1024', '1024', source, '--out', png], { timeout: 12000 });
    const original = nativeImage.createFromPath(png);
    if (original.isEmpty()) throw new Error('Could not read the installed Claude icon.');
    const small = original.resize({ width: 128, height: 128 });
    const fullBitmap = original.toBitmap();
    const smallBitmap = small.toBitmap();
    const files = new Map();
    function tint(color, full = false) {
      const size = (full ? original : small).getSize();
      const data = recolorClaudeBackground(full ? fullBitmap : smallBitmap, color, size.width);
      return nativeImage.createFromBitmap(data, size);
    }
    const previews = { default: small.toDataURL() };
    for (const [name, color] of Object.entries(palette)) previews[name] = tint(color).toDataURL();
    return {
      previews,
      preview: hex => tint(rgb(hex)).toDataURL(),
      file(key) {
        if (!files.has(key)) {
          const color = Object.hasOwn(palette, key) ? palette[key] : rgb(key);
          if (files.size >= 16) files.delete(files.keys().next().value);
          files.set(key, icns(tint(color, true)));
        }
        return files.get(key);
      },
    };
  } finally {
    await fs.rm(folder, { recursive: true, force: true }).catch(() => {});
  }
}

function rgb(hex) {
  if (typeof hex !== 'string' || !/^#[a-f0-9]{6}$/i.test(hex)) throw new Error('Invalid Dock background.');
  return [...Buffer.from(hex.slice(1), 'hex')];
}
