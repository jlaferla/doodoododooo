// The fonts are our own files: a stylesheet from another site would hold back all text until that site answers
import { existsSync, readFileSync, readdirSync } from 'fs';
import path from 'path';

const filesIn = folder => readdirSync(folder, { withFileTypes: true }).flatMap(item =>
  item.isDirectory() ? filesIn(path.join(folder, item.name)) : path.join(folder, item.name));
const read = file => readFileSync(file, 'utf8');
const sources = [...filesIn('public'), ...filesIn('src')].filter(file => /\.(html|css|js)$/.test(file) && !/\.test\.js$/.test(file));

test('no page asks another site for fonts or styles', () => {
  const SERVICE = /fonts\.(googleapis|gstatic|bunny)\.|use\.typekit|fonts\.com|@import|url\(\s*['"]?(https?:)?\/\//i;
  expect(sources.filter(file => SERVICE.test(read(file)))).toEqual([]);
  const page = new DOMParser().parseFromString(read('public/index.html'), 'text/html');
  expect([...page.querySelectorAll('link[rel~="stylesheet"], link[as="font"]')]).toEqual([]);
  expect(read('src/pages/PrivacyPolicy.js')).not.toMatch(/fonts/i); // it lists the outside services
});

test('every weight the site uses has a font file, shown as soon as it arrives, and the licences are served', () => {
  const faces = read('src/fonts.css').match(/@font-face \{[^}]*\}/g);
  faces.forEach(face => {
    expect(face).toContain('font-display: swap;');
    expect(existsSync(path.join('src', face.match(/url\((.*?)\)/)[1]))).toBe(true);
  });
  const weights = family => [...new Set(faces.filter(face => face.includes(`'${family}'`)).map(face => face.match(/font-weight: (.*?);/)[1]))];
  expect(weights('Inter')).toEqual(['400 500', '600 700']);
  expect(weights('Barlow Condensed')).toEqual(['500', '600']);
  ['Inter', 'Barlow-Condensed'].forEach(name => expect(read(`public/fonts/OFL-${name}.txt`)).toContain('SIL OPEN FONT LICENSE Version 1.1'));
});
