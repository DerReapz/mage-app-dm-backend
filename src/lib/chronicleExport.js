import { strToU8, zipSync } from 'fflate';

// Builds a Word document of a whole chronicle: title page, contents, then every
// chapter in order. A transcript of a recording works the same way. Keep this file identical in the player and DM apps.
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

const byPosition = (a, b) =>
  (a.position - b.position) ||
  String(a.created_at || '').localeCompare(String(b.created_at || '')) ||
  String(a.id).localeCompare(String(b.id));

// Chapters are numbered by their place in the chronicle, so a "Chapter 7" typed
// into a title cannot contradict the sequence.
export function chapterHeadings(pages) {
  return [...pages].sort(byPosition).map((page, i) => {
    const name = String(page.title || '').trim().replace(/^chapter\s+\d+(?=$|[\s:.–—-])[\s:.–—-]*/i, '');
    return { heading: `Chapter ${i + 1}${name && (name.startsWith('(') ? ` ${name}` : `: ${name}`)}`, content: page.content || '' };
  });
}

const two = (n) => String(n).padStart(2, '0');

export function chronicleFilename(name, now = new Date(), kind = 'Chronicle', type = 'docx') {
  const safe = String(name || '').replace(/[^\p{L}\p{N} _'-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  const date = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
  return `${safe ? `${safe} - ` : ''}${kind} ${date} ${two(now.getHours())}${two(now.getMinutes())}.${type}`;
}

// Drops only what XML cannot hold: control characters and broken surrogates.
const escape = (s) => String(s)
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|\p{Surrogate}/gu, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const run = (s, bold) => `<w:r>${bold ? '<w:rPr><w:b/></w:rPr>' : ''}${escape(s).split('\t')
  .map((part) => (part ? `<w:t xml:space="preserve">${part}</w:t>` : '')).join('<w:tab/>')}</w:r>`;
const para = (inner, style) =>
  `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}${inner}</w:p>`;
const field = (code) => `<w:fldSimple w:instr=" ${code} "><w:r><w:t>1</w:t></w:r></w:fldSimple>`;

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const PKG = 'http://schemas.openxmlformats.org/package/2006';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PART = 'application/vnd.openxmlformats-officedocument.wordprocessingml';

const style = (id, name, pPr, rPr, extra = '') =>
  `<w:style w:type="paragraph" w:styleId="${id}"${id === 'Normal' ? ' w:default="1"' : ''}><w:name w:val="${name}"/>${id === 'Normal' ? '' : '<w:basedOn w:val="Normal"/>'}${extra}<w:qFormat/><w:pPr>${pPr}</w:pPr><w:rPr>${rPr}</w:rPr></w:style>`;
const STYLES = `${XML}<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Georgia" w:hAnsi="Georgia" w:cs="Georgia"/><w:sz w:val="23"/></w:rPr></w:rPrDefault></w:docDefaults>`
  + style('Normal', 'Normal', '<w:spacing w:after="120" w:line="300" w:lineRule="auto"/>', '')
  + style('Title', 'Title', '<w:spacing w:before="3000" w:after="160"/><w:jc w:val="center"/>', '<w:b/><w:color w:val="5A3E00"/><w:sz w:val="56"/>')
  + style('Subtitle', 'Subtitle', '<w:spacing w:after="80"/><w:jc w:val="center"/>', '<w:i/><w:color w:val="666666"/>')
  + style('ContentsHeading', 'Contents Heading', '<w:pageBreakBefore/><w:spacing w:after="200"/>', '<w:b/><w:color w:val="5A3E00"/><w:sz w:val="32"/>')
  + style('Heading1', 'heading 1', '<w:keepNext/><w:pageBreakBefore/><w:spacing w:after="240"/><w:outlineLvl w:val="0"/>', '<w:b/><w:color w:val="5A3E00"/><w:sz w:val="36"/>', '<w:next w:val="Normal"/>')
  + style('Header', 'header', '<w:jc w:val="center"/>', '<w:i/><w:color w:val="666666"/><w:sz w:val="18"/>')
  + '</w:styles>';

export function buildChronicleDocx(name, pages, now = new Date()) {
  const chapters = chapterHeadings(pages);
  const count = `${chapters.length} ${chapters.length === 1 ? 'chapter' : 'chapters'}`;
  return buildDocx(name, ['The Chronicle', `${count} · Exported ${longDate(now)}`], [
    para(run('Contents'), 'ContentsHeading'),
    ...chapters.map((c, i) => para(`<w:hyperlink w:anchor="chapter${i + 1}">${run(c.heading)}</w:hyperlink>`)),
    ...chapters.flatMap((c, i) => [
      para(`<w:bookmarkStart w:id="${i + 1}" w:name="chapter${i + 1}"/>${run(c.heading)}<w:bookmarkEnd w:id="${i + 1}"/>`, 'Heading1'),
      ...(c.content.trim() ? c.content.split(/\r\n|\r|\n/).map((line) => para(run(line))) : [para(run('No text yet'), 'Subtitle')]),
    ]),
  ]);
}

// groups: [{ name, time, text }], in order.
export function buildTranscriptDocx(name, heading, groups, now = new Date()) {
  return buildDocx(name, [`Transcript: ${heading}`, `Exported ${longDate(now)}`], [
    para(run(heading), 'Heading1'),
    ...(groups.length ? groups.map((g) => para(run(g.name, true) + run(`  ${g.time}  `) + run(g.text))) : [para(run('Nothing was said'), 'Subtitle')]),
  ]);
}

const longDate = (now) => now.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });

function buildDocx(name, subtitles, content) {
  const title = String(name || '').trim() || 'The Chronicle';
  const body = [para(run(title), 'Title'), ...subtitles.map((s) => para(run(s), 'Subtitle')), ...content].join('');
  const rel = (id, type, target) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/>`;
  const files = {
    '[Content_Types].xml': `${XML}<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="${PART}.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${PART}.styles+xml"/><Override PartName="/word/header1.xml" ContentType="${PART}.header+xml"/><Override PartName="/word/footer1.xml" ContentType="${PART}.footer+xml"/></Types>`,
    '_rels/.rels': `${XML}<Relationships xmlns="${PKG}/relationships">${rel('rId1', 'officeDocument', 'word/document.xml')}</Relationships>`,
    'word/_rels/document.xml.rels': `${XML}<Relationships xmlns="${PKG}/relationships">${rel('rId1', 'styles', 'styles.xml')}${rel('rId2', 'header', 'header1.xml')}${rel('rId3', 'footer', 'footer1.xml')}</Relationships>`,
    'word/styles.xml': STYLES,
    'word/header1.xml': `${XML}<w:hdr ${W}>${para(run(title), 'Header')}</w:hdr>`,
    'word/footer1.xml': `${XML}<w:ftr ${W}>${para(run('Page ') + field('PAGE') + run(' of ') + field('NUMPAGES'), 'Header')}</w:ftr>`,
    // titlePg keeps the running header and page number off the title page.
    'word/document.xml': `${XML}<w:document ${W}><w:body>${body}<w:sectPr><w:headerReference w:type="default" r:id="rId2"/><w:footerReference w:type="default" r:id="rId3"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1300" w:bottom="1300" w:left="1300" w:header="700" w:footer="600" w:gutter="0"/><w:titlePg/></w:sectPr></w:body></w:document>`,
  };
  return zipSync(Object.fromEntries(Object.entries(files).map(([path, xml]) => [path, strToU8(xml)])));
}

function toBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

// Returns a message for the user.
export async function exportChronicle(name, pages) {
  return saveFile(chronicleFilename(name), buildChronicleDocx(name, pages), 'chronicle');
}

export async function exportTranscript(name, heading, groups) {
  return saveFile(chronicleFilename(name, new Date(), 'Transcript'), buildTranscriptDocx(name, heading, groups), 'transcript');
}

// Puts a file where the user can find it. A browser download does nothing in the
// Android app. Returns a message for the user.
export async function saveFile(file, bytes, noun, type = DOCX) {
  const { Capacitor } = await import('@capacitor/core');
  if (!Capacitor.isNativePlatform()) {
    const url = URL.createObjectURL(new Blob([bytes], { type }));
    const a = Object.assign(document.createElement('a'), { href: url, download: file });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return `Exported ${file}`;
  }
  // Android: keep a copy in Documents, then offer to send it elsewhere.
  const { Filesystem, Directory } = await import('@capacitor/filesystem');
  const { Share } = await import('@capacitor/share');
  const data = toBase64(bytes);
  let kept = true;
  try { await Filesystem.writeFile({ path: file, data, directory: Directory.Documents }); }
  catch { kept = false; }
  try {
    const { uri } = await Filesystem.writeFile({ path: `exports/${file}`, data, directory: Directory.Cache, recursive: true });
    await Share.share({ title: file, files: [uri], dialogTitle: `Save or share the ${noun}` });
  } catch (e) {
    // Closing the share menu also lands here.
    if (!kept) throw new Error(`The ${noun} was not saved. Export again and choose where to keep it.`, { cause: e });
  }
  return kept ? `Saved to Documents: ${file}` : `${noun[0].toUpperCase()}${noun.slice(1)} shared`;
}
