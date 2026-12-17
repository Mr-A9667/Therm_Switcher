import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const [source, compiler] = process.argv.slice(2);
if (!source) throw new Error('Usage: node installer/build.mjs <extracted folder> [path to ISCC.exe]');
const cwd = fileURLToPath(new URL('.', import.meta.url));
const iscc = compiler ? resolve(compiler) : [process.env.LOCALAPPDATA, join(homedir(), 'AppData', 'Local')]
  .filter(Boolean).map(root => join(root, 'Programs', 'Inno Setup 7', 'ISCC.exe')).find(existsSync);
if (!iscc || !existsSync(iscc)) throw new Error('Pass the full path to ISCC.exe as the second argument.');
const csc = join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
const data = readFileSync(resolve(source, 'apps.json'));
if (data.length > 131072) throw new Error('apps.json exceeds 128 KiB.');
const config = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data));
if (!Array.isArray(config.apps) || typeof config.settings?.autoStartAtLogin !== 'boolean') {
  throw new Error('Invalid inputs. Export a new build package.');
}

mkdirSync(join(cwd, 'build'), { recursive: true });
const options = { cwd, stdio: 'inherit' };
execFileSync(csc, [
  '/nologo', '/noconfig', '/langversion:5', '/platform:x64', '/target:winexe', '/optimize+', '/codepage:65001',
  '/out:build/ThermSwitchG15.exe', '/win32manifest:ThermSwitchG15.manifest', '/win32icon:ThermSwitch.ico',
  '/resource:' + resolve(source, 'apps.json') + ',ThermSwitch.defaults.json',
  '/reference:System.dll', '/reference:System.Core.dll', '/reference:System.Windows.Forms.dll',
  '/reference:System.Drawing.dll', '/reference:System.Management.dll', '/reference:System.Web.Extensions.dll',
  resolve(source, 'ThermSwitchG15.cs'),
], options);
execFileSync(iscc, ['/DStartup=' + Number(config.settings.autoStartAtLogin), 'ThermSwitch.iss'], options);
