import { copy } from './pack/index.js';

// Editorial changes belong to the reading layer. Original wording remains in
// question recipes and saved transcripts so an update cannot change an answer.
const editedText = new Map(copy);

export function lessonText(value) {
  return typeof value === 'string' ? editedText.get(value) ?? value : value;
}
