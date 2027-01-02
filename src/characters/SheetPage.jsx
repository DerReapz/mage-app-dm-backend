import { lazy, useLayoutEffect, useRef } from 'react';
import { asText } from './characters.js';

// One printed page of a character, only to look at. The pages and what is written on them are
// those of Mage Player. Loaded when the first one is shown, because their pictures are large.
const sheetPage = (load, describe) => lazy(() => load().then((paper) => {
  const book = describe(paper);
  return { default: (props) => <Page book={book} {...props} /> };
}));
const plain = ({ paint, paper, width, height, sketch }) => ({ paint, width, sketch, height: () => height, picture: (page) => paper[page] });

export const printed = {
  'mage-ascension-2e': sheetPage(() => import('../editions/mage-ascension-2e/paper.js'), ({ paint, paper, inventoryPaper, pageHeight }) =>
    ({ paint, width: 612, height: pageHeight, picture: (page) => (page === 2 ? inventoryPaper : paper[page]), sketch: [312, 590, 247, 162] })),
  'mummy-the-resurrection': sheetPage(() => import('../editions/mummy-the-resurrection/paper.js'), plain),
  'werewolf-the-apocalypse-2e': sheetPage(() => import('../editions/werewolf-the-apocalypse-2e/paper.js'), plain),
  'changeling-the-dreaming-2e': sheetPage(() => import('../editions/changeling-the-dreaming-2e/paper.js'), plain),
};

// `detail` is how many dots are drawn for each point of the page. `onLeft` receives the text that
// did not fit, as [field, text], and `onFail` is called for a sheet that cannot be drawn.
function Page({ book, sheet, page, detail = 2, onLeft, onFail }) {
  const ink = useRef(null);
  const { width } = book, height = book.height(page), picture = book.picture(page);
  useLayoutEffect(() => {
    const left = [];
    try { book.paint(ink.current, sheet, page, left); } catch (error) { console.error(error); onFail?.(); return; }
    onLeft?.(page, asText(left));
  }, [book, sheet, page, detail, onLeft]);
  const { sketch } = sheet.page4 || {}, [x, y, w, h] = book.sketch;
  return <span className="ch-paper" style={{ aspectRatio: `${width}/${height}`, '--ratio': width / height, backgroundImage: picture && `url(${picture})` }}>
    <canvas ref={ink} width={width * detail} height={height * detail} aria-hidden="true" />
    {page === 3 && typeof sketch === 'string' && sketch.startsWith('data:image/jpeg;base64,') && <img src={sketch} alt="Character sketch"
      style={{ left: `${x / width * 100}%`, top: `${y / height * 100}%`, width: `${w / width * 100}%`, height: `${h / height * 100}%` }} />}
  </span>;
}
