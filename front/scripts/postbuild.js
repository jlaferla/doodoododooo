// scripts/postbuild.js — runs by itself after `npm run build` ("postbuild" in package.json)
// Gives every page a copy of index.html with its own title, description, address and structured data, for search
// engines and link previews that don't run JavaScript. Also writes the sitemap. The texts are in src/pageMeta.js.
// Usage: node scripts/postbuild.js [build folder]

const fs    = require('fs');
const path  = require('path');
const babel = require('@babel/core'); // comes with react-scripts
const { escape, withHead } = require('./head');

const FRONT = path.join(__dirname, '..');
const SRC   = path.join(FRONT, 'src') + path.sep;
const BUILD = path.resolve(process.argv[2] || path.join(FRONT, 'build'));

// The files in src/ use import and export, which `require` can't read by itself in every version of Node
const plain = require.extensions['.js'];
require.extensions['.js'] = (module, file) => {
  if (!file.startsWith(SRC)) return plain(module, file);
  return module._compile(babel.transformFileSync(file, {
    babelrc: false, configFile: false, plugins: [require.resolve('@babel/plugin-transform-modules-commonjs')],
  }).code, file);
};
const { SITE, allPages, metaFor } = require('../src/pageMeta');

// Netlify serves /rates from rates.html, and redirects capitals to small letters wherever a file matches.
// Currency addresses have capitals (/currency/GBP), so their files sit in another folder, with a rule for each address.
const currencyCode = page => (page.path.match(/^\/currency\/(\w+)$/) || [])[1];
const fileFor = page => {
  const code = currencyCode(page);
  if (code) return `currency-pages/${code.toLowerCase()}.html`;
  return page.path === '/' ? 'index.html' : `${page.path.slice(1)}.html`;
};

const today = new Date().toISOString().slice(0, 10);
const pages = allPages();
const template = fs.readFileSync(path.join(BUILD, 'index.html'), 'utf8');

for (const page of pages) {
  const file = path.join(BUILD, fileFor(page));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, withHead(template, metaFor(page.path)));
}

const rules = pages.filter(currencyCode).flatMap(page =>
  [page.path, page.path.toLowerCase()].map(address => `${address} /${fileFor(page)} 200`));
fs.writeFileSync(path.join(BUILD, '_redirects'),
  `${rules.join('\n')}\n${fs.readFileSync(path.join(FRONT, 'public/_redirects'), 'utf8')}`);

const listed = pages.filter(page => page.listed);
const entry = ({ path: address, updated }) =>
  `  <url><loc>${escape(SITE + address)}</loc>${updated ? `<lastmod>${updated === 'daily' ? today : updated}</lastmod>` : ''}</url>`;
fs.writeFileSync(path.join(BUILD, 'sitemap.xml'), [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ...listed.map(entry),
  '</urlset>', '',
].join('\n'));

console.log(`Wrote ${pages.length} pages and a sitemap of ${listed.length} addresses.`);
