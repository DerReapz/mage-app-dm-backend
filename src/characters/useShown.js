import { useMemo } from 'react';
import { standing } from '../command/QuickCard.jsx';
import { describeCharacter } from '../lib/characterEdition.js';
import { withValues } from './characters.js';
import { printed } from './SheetPage.jsx';

// What is shown of a character: the sheet with the DM's changes on it, and its page, if it has one.
export function useShown(row, editor) {
  const { supported } = describeCharacter(row);
  const values = supported ? editor?.chart() : undefined, now = JSON.stringify(values);
  const sheet = useMemo(() => withValues(row, values), [row, now]);
  const state = standing(row, editor);
  // The DM's own changes could not be read or saved.
  const late = !!editor?.state().error;
  return { sheet, values, late, state: state || 'View only', hurt: !!state && state !== 'Unhurt',
    Page: supported && Object.hasOwn(printed, row.edition_id) ? printed[row.edition_id] : null };
}
