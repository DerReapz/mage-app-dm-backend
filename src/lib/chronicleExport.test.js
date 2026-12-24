import test from 'node:test';
import assert from 'node:assert/strict';
import { strFromU8, unzipSync } from 'fflate';
import { buildChronicleDocx, buildTranscriptDocx, chapterHeadings, chronicleFilename, saveOnPhone } from './chronicleExport.js';

const when = new Date(2026, 11, 22, 9, 5);
const page = (id, position, title, content, created_at = '') => ({ id, position, title, content, created_at });
const text = (xml) => xml.replace(/<w:tab\/>/g, '\t').replace(/<\/w:p>/g, '\n').replace(/<[^>]+>/g, '');

test('chapters are numbered in reading order', () => {
  const pages = [page('c', 2, 'The Hunt', ''), page('a', 0, 'Chapter 1', ''), page('b', 1, 'Chapter 7: Ash', ''),
    page('e', 3, '', '', '2026-02'), page('d', 3, 'Dawn', '', '2026-01')];
  assert.deepEqual(chapterHeadings(pages).map((c) => c.heading),
    ['Chapter 1', 'Chapter 2: Ash', 'Chapter 3: The Hunt', 'Chapter 4: Dawn', 'Chapter 5']);
});

test('a recovered chapter reads naturally', () => {
  assert.equal(chapterHeadings([page('a', 0, 'Chapter 4 (recovered)', '')])[0].heading, 'Chapter 1 (recovered)');
});

test('the document has headings, contents, and every character of every chapter', () => {
  const body = 'She said “run” — <now> & fast…\n\n\tТихо 夜 🌙\nlast\u0000 line';
  const files = unzipSync(buildChronicleDocx('Ash & Bone', [page('b', 1, 'Two', 'second'), page('a', 0, 'One', body)], when));
  const xml = strFromU8(files['word/document.xml']);
  const plain = text(xml);
  assert.ok(plain.includes('She said “run” — &lt;now&gt; &amp; fast…\n\n\tТихо 夜 🌙\nlast line\n'), plain);
  assert.equal(xml.match(/w:val="Heading1"/g).length, 2);
  assert.ok(plain.indexOf('second') > plain.indexOf('last line'));
  assert.equal(plain.split('Chapter 1: One').length - 1, 2, 'in the contents and as a heading');
  assert.ok(strFromU8(files['word/header1.xml']).includes('Ash &amp; Bone'));
});

test('an empty chapter is still listed', () => {
  const xml = strFromU8(unzipSync(buildChronicleDocx('X', [page('a', 0, 'One', '')], when))['word/document.xml']);
  assert.ok(xml.includes('No text yet'));
});

test('file names are safe and dated', () => {
  assert.equal(chronicleFilename('Ash/Bone: "Ночь"?', when), 'Ash Bone Ночь - Chronicle 2026-12-22 0905.docx');
  assert.equal(chronicleFilename('///', when), 'Chronicle 2026-12-22 0905.docx');
  assert.equal(chronicleFilename('Zoë’s “Night”', when), 'Zoë’s Night - Chronicle 2026-12-22 0905.docx');
});

test('a transcript names every speaker', () => {
  const groups = [{ name: 'Storyteller', time: '20:14', text: 'The door <creaks> open.' }, { name: 'Alex (Mara)', time: '20:15', text: 'I run.' }];
  const files = unzipSync(buildTranscriptDocx('Ash', 'First night', groups, when));
  const xml = strFromU8(files['word/document.xml']);
  assert.ok(text(xml).includes('Storyteller  20:14  The door &lt;creaks&gt; open.\nAlex (Mara)  20:15  I run.\n'), text(xml));
  assert.equal(xml.match(/<w:b\/>/g).length, 2);
  assert.ok(text(strFromU8(unzipSync(buildTranscriptDocx('', 'X', [], when))['word/document.xml'])).includes('Nothing was said'));
  assert.equal(chronicleFilename('Ash', when, 'Transcript'), 'Ash - Transcript 2026-12-22 0905.docx');
  assert.equal(chronicleFilename('Ash', when, 'Backup', 'json'), 'Ash - Backup 2026-12-22 0905.json');
});

// Behaves like Capacitor's file plugin on Android. `space` is how much each folder holds.
function phone({ space = Infinity, documents = space, closed = false } = {}) {
  const files = new Map(), sent = [], shared = [];
  const put = (path, bytes) => {
    const limit = path.startsWith('DOCUMENTS/') ? documents : space;
    files.set(path, bytes.subarray(0, limit)); // a full phone keeps what still fits
    if (bytes.length > limit) throw new Error('FILE_NOTCREATED');
    return { uri: `file:///${path}` };
  };
  const at = ({ directory, path }) => `${directory}/${path}`;
  return {
    files, sent, shared,
    Directory: { Documents: 'DOCUMENTS', Cache: 'CACHE' },
    Filesystem: {
      writeFile: async (o) => { sent.push(o.data.length); return put(at(o), Buffer.from(o.data, 'base64')); },
      // On Android, appending to a file that is gone starts a new one.
      appendFile: async (o) => { sent.push(o.data.length); put(at(o), Buffer.concat([files.get(at(o)) || Buffer.alloc(0), Buffer.from(o.data, 'base64')])); },
      // On Android, a copy that runs out of space halfway ends early without an error.
      copy: async (o) => {
        const all = files.get(at({ directory: o.directory, path: o.from })), some = all.subarray(0, documents);
        files.set(`${o.toDirectory}/${o.to}`, some);
        if (!some.length && all.length) throw new Error('No space left on device');
      },
      stat: async (o) => {
        if (!files.has(at(o))) throw new Error('File does not exist');
        return { type: 'file', size: files.get(at(o)).length };
      },
      deleteFile: async (o) => { if (!files.delete(at(o))) throw new Error('File does not exist'); },
      readdir: async (o) => {
        const names = [...files.keys()].filter((path) => path.startsWith(`${at(o)}/`)).map((path) => path.slice(at(o).length + 1).split('/')[0]);
        if (!names.length) throw new Error('Directory does not exist');
        return { files: [...new Set(names)].map((name) => ({ name })) };
      },
      rmdir: async (o) => { for (const path of files.keys()) if (path === at(o) || path.startsWith(`${at(o)}/`)) files.delete(path); },
    },
    Share: { share: async (o) => { shared.push(...o.files); if (closed) throw new Error('Share canceled'); } },
  };
}
const noise = (size) => Uint8Array.from({ length: size }, (_, i) => (i * 7919) >> 5);
async function* later(...parts) { for (const part of parts) yield part; }

test('a large file reaches the phone complete, in pieces it has room for', async () => {
  const p = phone(), parts = [noise(5), noise(3500000), noise(1048576)];
  assert.equal(await saveOnPhone(p, 'Ash.zip', later(...parts), 'backup'), 'Saved to Documents: Ash.zip');
  const whole = Buffer.concat(parts);
  assert.ok(p.files.get('DOCUMENTS/Ash.zip').equals(whole));
  assert.equal(p.shared.length, 1);
  assert.match(p.shared[0], /^file:\/\/\/CACHE\/exports\/\d+\/Ash\.zip$/);
  assert.ok(p.files.get(p.shared[0].slice(8)).equals(whole));
  assert.ok(Math.max(...p.sent) <= 1400000, `${Math.max(...p.sent)} letters at once`);
});

test('a file that cannot stay in Documents can still be shared', async () => {
  assert.equal(await saveOnPhone(phone({ documents: 0 }), 'Ash.docx', [noise(9)], 'chronicle'), 'Chronicle shared');
  await assert.rejects(saveOnPhone(phone({ documents: 0, closed: true }), 'Ash.docx', [noise(9)], 'chronicle'), /The chronicle was not saved/);
  assert.equal(await saveOnPhone(phone({ closed: true }), 'Ash.docx', [noise(9)], 'chronicle'), 'Saved to Documents: Ash.docx');
});

test('a full phone keeps no half file in Documents', async () => {
  const small = phone({ documents: 2000000 });
  assert.equal(await saveOnPhone(small, 'Ash.zip', [noise(3000000)], 'backup'), 'Backup shared');
  assert.deepEqual([...small.files.keys()], small.shared.map((uri) => uri.slice(8)));
  const full = phone({ space: 2000000 });
  await assert.rejects(saveOnPhone(full, 'Ash.zip', [noise(3000000)], 'backup'), /The backup was not saved.*space/);
  assert.deepEqual([...full.files.keys()], [], 'the phone gets its space back');
  assert.deepEqual(full.shared, []);
});

test('a file that cannot be made leaves nothing behind', async () => {
  const p = phone();
  await saveOnPhone(p, 'Yesterday.zip', [noise(9)], 'backup');
  const before = [...p.files.keys()];
  async function* broken() { yield noise(9); throw new Error('Out of ink'); }
  await new Promise((r) => setTimeout(r, 5)); // folders are named by the time
  await assert.rejects(saveOnPhone(p, 'Ash.zip', broken(), 'backup'), /Out of ink/);
  assert.deepEqual([...p.files.keys()], before);
});

test('a file that Android cleared from the cache halfway is not reported as saved', async () => {
  const p = phone();
  async function* cleared() { yield noise(9); p.files.clear(); yield noise(5); }
  await assert.rejects(saveOnPhone(p, 'Ash.zip', cleared(), 'backup'), /The backup was not saved.*space/);
  assert.deepEqual([...p.files.keys()], []);
  assert.deepEqual(p.shared, []);
});

test('the phone does not collect old exports', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: when });
  const p = phone(), kept = () => [...p.files.keys()].filter((path) => path.startsWith('CACHE/')).map((path) => path.split('/').at(-1));
  p.files.set('CACHE/exports/From 2.4.1.json', noise(9));
  await saveOnPhone(p, 'One.zip', [noise(9)], 'backup');
  assert.deepEqual(kept(), ['One.zip']);
  // A mail app may still be reading it.
  t.mock.timers.tick(3600000);
  await saveOnPhone(p, 'Two.zip', [noise(9)], 'backup');
  assert.deepEqual(kept(), ['One.zip', 'Two.zip']);
  t.mock.timers.tick(24 * 3600000 - 60000);
  await saveOnPhone(p, 'Three.zip', [noise(9)], 'backup');
  assert.deepEqual(kept(), ['Two.zip', 'Three.zip']);
  assert.ok(['One', 'Two', 'Three'].every((name) => p.files.has(`DOCUMENTS/${name}.zip`)));
});

test('an export during a backup harms neither', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: when });
  const p = phone(), parts = [noise(9), noise(2000000)];
  async function* slow() {
    yield parts[0];
    t.mock.timers.tick(4000);
    await saveOnPhone(p, 'Ash.docx', [noise(5)], 'chronicle');
    t.mock.timers.tick(4000);
    await saveOnPhone(p, 'Ash.zip', [noise(7)], 'backup');
    yield parts[1];
  }
  await saveOnPhone(p, 'Ash.zip', slow(), 'backup');
  assert.ok(p.files.get('DOCUMENTS/Ash.zip').equals(Buffer.concat(parts)));
  assert.equal(p.files.get('DOCUMENTS/Ash.docx').length, 5);
});
