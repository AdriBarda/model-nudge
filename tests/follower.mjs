// Stands in for a game engine: writes down every view that the app shows it, until the view is taken away.
import { appendFileSync, readFileSync } from 'node:fs';
const [view, record, wrong] = process.argv.slice(2);
if (wrong) { console.error('No graphics card'); process.exit(3); }
let last = '', gone = 0;
setInterval(() => {
  let text;
  try { text = readFileSync(view, 'utf8'); gone = 0; } catch { if (++gone > 5) { appendFileSync(record, '"closed"\n'); process.exit(0); } return; }
  if (text === last) return;
  last = text;
  appendFileSync(record, JSON.stringify(JSON.parse(text)) + '\n');
}, 8);
