import test from 'node:test';
import assert from 'node:assert/strict';
import { strFromU8, unzipSync } from 'fflate';
import { buildChronicleDocx, buildTranscriptDocx, chapterHeadings, chronicleFilename } from './chronicleExport.js';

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
