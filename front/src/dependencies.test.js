// src/dependencies.test.js — every package listed in package.json is used somewhere
import fs from 'fs';
import path from 'path';

const FRONT = path.join(__dirname, '..');
const { dependencies, devDependencies, scripts } = JSON.parse(fs.readFileSync(path.join(FRONT, 'package.json'), 'utf8'));

// Used without being imported or run by name
const ALLOWED = [
  '@testing-library/dom', // needed by @testing-library/react and @testing-library/user-event
];

const codeIn = folder => fs.readdirSync(folder, { withFileTypes: true }).flatMap(entry => {
  const file = path.join(folder, entry.name);
  if (entry.isDirectory()) return ['node_modules', 'build', 'public'].includes(entry.name) ? [] : codeIn(file);
  return /\.jsx?$/.test(entry.name) ? [fs.readFileSync(file, 'utf8')] : [];
});

const code = codeIn(FRONT).join('\n');
// The package in: import x from 'package', import 'package/file', import('package') and require('package')
const imported = new Set([...code.matchAll(/(?:\bfrom|\bimport|\brequire)\s*\(?\s*['"]((?:@[\w.-]+\/)?[\w.-]+)/g)].map(m => m[1]));
const commands = new Set(Object.values(scripts).flatMap(script => script.split(/\s+/)));

test.each(Object.keys({ ...dependencies, ...devDependencies }))('%s is used', name => {
  expect(imported.has(name) || commands.has(name) || ALLOWED.includes(name)).toBe(true);
});
