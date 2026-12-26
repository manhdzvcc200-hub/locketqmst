// Run from a full checkout after changes to the website's preset library.
import { writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const source = process.argv[2] ? pathToFileURL(resolve(process.argv[2])) : new URL('../public/caption-library.js', import.meta.url);
const { CAPTION_LIBRARY } = await import(source);
const basic = new Set(['General', 'Daily & Đời thường', 'Tâm trạng', 'Tâm trạng & Bất ổn']);
const items = CAPTION_LIBRARY.map(({id,group,emoji,text,colors,textColor,tool}) => ({id,group,emoji:emoji||'',text,colors,textColor,tool:tool||'',basic:basic.has(group)}));
if (new Set(items.map(o=>o.id)).size !== items.length || !items.length) throw Error('Invalid caption library');
await writeFile(new URL('shared/captions.json', import.meta.url), '[\n'+items.map(o=>JSON.stringify(o)).join(',\n')+'\n]\n');
console.log(items.length,'presets,',items.filter(o=>o.basic).length,'basic');
