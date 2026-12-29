// scripts/head.js — puts a page's title, description, address and structured data into index.html

const escape = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Replaces the one place that matches, or stops the build
function swap(html, pattern, text) {
  const found = html.match(new RegExp(pattern, 'g')) || [];
  if (found.length !== 1) throw new Error(`Expected ${pattern} once in index.html, found ${found.length}`);
  return html.replace(pattern, (_, before, after) => before + text + after);
}
const setMeta = (html, name, value) => swap(html, new RegExp(`(<meta (?:name|property)="${name}" content=")[^"]*(")`), escape(value));

function withHead(html, { title, description, keywords, url, type, jsonLd, noindex }) {
  let page = swap(html, /(<title>)[^<]*(<\/title>)/, escape(title));
  page = swap(page, /(<link rel="canonical" href=")[^"]*(")/, escape(url));
  const tags = {
    description, keywords, 'og:type': type,
    'og:url': url, 'og:title': title, 'og:description': description,
    'twitter:url': url, 'twitter:title': title, 'twitter:description': description,
  };
  for (const name in tags) page = setMeta(page, name, tags[name]);
  if (noindex) page = swap(page, /()(<\/head>)/, '<meta name="robots" content="noindex, nofollow">');
  if (!jsonLd) return page;
  const data = JSON.stringify(jsonLd).replace(/</g, '\\u003c');
  return swap(page, /()(<\/head>)/, `<script type="application/ld+json" id="page-ld">${data}</script>`);
}

module.exports = { escape, withHead };
