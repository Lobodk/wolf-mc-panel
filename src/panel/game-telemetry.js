'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const moduleName = 'lobodk-network-telemetry-wolfmc-1211.jar';
const packPath = 'mods/' + moduleName;
const configFile = root => path.join(root, 'config', 'wolfmc-panel-telemetry.properties');
const gameTelemetryDirectory = root => path.join(root, '.wolfmc-telemetry');
const supportsGameTelemetry = record => record?.loader === 'neoforge' && record.minecraftVersion === '1.21.1';
const gameTelemetryEnabled = async (record, root) => supportsGameTelemetry(record) && record.playerTelemetry !== false &&
  !(await fs.readFile(configFile(root), 'utf8').catch(() => '')).includes('playerLatency=false');

async function writeIfChanged(file, contents) {
  const previous = await fs.readFile(file).catch(error => { if (error.code !== 'ENOENT') throw error; });
  if (previous?.equals(contents)) return;
  await fs.mkdir(path.dirname(file), {recursive: true});
  const temp = file + '.' + randomUUID() + '.tmp';
  try {
    await fs.writeFile(temp, contents, {flag: 'wx'});
    await fs.rename(temp, file);
  } finally {
    await fs.unlink(temp).catch(error => { if (error.code !== 'ENOENT') throw error; });
  }
}

async function prepareGameTelemetry(record, codeDir, root = record.directory) {
  const jar = path.join(root, 'mods', moduleName);
  if (!supportsGameTelemetry(record)) {
    await fs.unlink(jar).catch(error => { if (error.code !== 'ENOENT') throw error; });
    return false;
  }
  const contents = await fs.readFile(path.join(codeDir, 'tools', moduleName));
  await excludeTelemetryFromPack(root);
  await writeIfChanged(configFile(root), Buffer.from(`playerLatency=${record.playerTelemetry !== false}\n`));
  await writeIfChanged(jar, contents);
  return true;
}

async function excludeTelemetryFromPack(root) {
  const file = path.join(root, 'automodpack', 'server.conf');
  const original = await fs.readFile(file, 'utf8').catch(error => { if (error.code !== 'ENOENT') throw error; });
  if (!original) return;
  const updated = original.replace(/(^[\t ]*exclude\s*[:=]\s*\[)([^\]]*)(\])/gm, (line, start, entries, end) => {
    if (entries.includes(packPath)) return line;
    return start + JSON.stringify(packPath) + (entries.trim() ? ', ' + entries : entries) + end;
  });
  if (updated !== original) await writeIfChanged(file, Buffer.from(updated));
}

module.exports = {prepareGameTelemetry, supportsGameTelemetry, gameTelemetryDirectory, gameTelemetryEnabled, excludeTelemetryFromPack};
