import test from 'node:test';
import assert from 'node:assert/strict';
import { buildZipArchive, computeCrc32 } from './zipBuilder';

test('buildZipArchive produces a valid PKZIP 2.0 archive with matching headers, CRC-32, and CRLF content', () => {
  const entries = [
    { path: 'ThermSwitch-DellG15-5511/Install-ThermSwitchG15.bat', content: '@echo off\necho hi\n' },
    { path: 'ThermSwitch-DellG15-5511/apps.json', content: '{\n  "hardware": "Dell G15 5511"\n}\n' },
  ];

  const zip = buildZipArchive(entries, new Date('2026-12-12T10:00:00Z'));
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const decoder = new TextDecoder();

  // Verify EOCD signature at end of archive
  const eocdOffset = zip.length - 22;
  assert.equal(view.getUint32(eocdOffset, true), 0x06054b50);
  assert.equal(view.getUint16(eocdOffset + 8, true), 2);
  assert.equal(view.getUint16(eocdOffset + 10, true), 2);

  // Parse local headers and verify every file byte-for-byte
  let offset = 0;
  const parsed = new Map<string, string>();
  for (let i = 0; i < entries.length; i++) {
    assert.equal(view.getUint32(offset, true), 0x04034b50);
    const method = view.getUint16(offset + 8, true);
    const expectedCrc = view.getUint32(offset + 14, true);
    const compSize = view.getUint32(offset + 18, true);
    const uncompSize = view.getUint32(offset + 22, true);
    const nameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);

    assert.equal(method, 0);
    assert.equal(compSize, uncompSize);

    const name = decoder.decode(zip.subarray(offset + 30, offset + 30 + nameLen));
    const dataStart = offset + 30 + nameLen + extraLen;
    const dataBytes = zip.subarray(dataStart, dataStart + compSize);
    assert.equal(computeCrc32(dataBytes), expectedCrc);

    const text = decoder.decode(dataBytes);
    assert.ok(text.includes('\r\n'), 'Windows ZIP entries should use CRLF');
    assert.equal(/(?<!\r)\n/.test(text), false, 'Should not contain lone LF');
    parsed.set(name, text);

    offset = dataStart + compSize;
  }

  // Central directory starts immediately after local records
  assert.equal(view.getUint32(offset, true), 0x02014b50);
  assert.equal(view.getUint32(eocdOffset + 16, true), offset);

  assert.equal(
    parsed.get('ThermSwitch-DellG15-5511/Install-ThermSwitchG15.bat'),
    '@echo off\r\necho hi\r\n'
  );
  assert.equal(
    parsed.get('ThermSwitch-DellG15-5511/apps.json'),
    '{\r\n  "hardware": "Dell G15 5511"\r\n}\r\n'
  );
});
