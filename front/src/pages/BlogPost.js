// src/pages/BlogPost.js
import React, { useEffect } from 'react';
import { Link, useParams, Navigate } from 'react-router-dom';
import { blogPosts, getPost } from '../blogPosts';
import { formatDate } from '../fx';
import { VISUALS } from '../GuideVisuals';
import { Band } from '../ui';
import './Blog.css';

// Simple markdown-lite renderer: ## headings, **bold**, bullet and numbered lists, [[pictures]], blank lines → paragraphs
const visualIn = line => line.match(/^\[\[([a-z-]+)\]\]$/)?.[1];
const NUMBERED = /^\d{1,2}\. /;

function renderContent(text) {
  const lines = text.trim().split('\n');
  const elements = [];
  let i = 0;
  let keyIdx = 0;

  while (i < lines.length) {
    const line = lines[i].trim();

    if (!line) { i++; continue; }

    // H2
    if (line.startsWith('## ')) {
      elements.push(
        <h2 key={keyIdx++}>{line.slice(3)}</h2>
      );
      i++;
      continue;
    }

    // A picture from GuideVisuals.js, on a line of its own
    if (visualIn(line)) {
      const Visual = VISUALS[visualIn(line)];
      if (Visual) elements.push(<Visual key={keyIdx++} />);
      i++;
      continue;
    }

    // Bullet list block
    if (line.startsWith('- ') || line.startsWith('* ')) {
      const items = [];
      while (i < lines.length && (lines[i].trim().startsWith('- ') || lines[i].trim().startsWith('* '))) {
        items.push(lines[i].trim().slice(2));
        i++;
      }
      elements.push(
        <ul key={keyIdx++}>
          {items.map((item, j) => (
            <li key={j}>{renderInline(item)}</li>
          ))}
        </ul>
      );
      continue;
    }

    // Numbered list
    if (NUMBERED.test(line)) {
      const items = [];
      while (i < lines.length && NUMBERED.test(lines[i].trim())) items.push(lines[i++].trim().replace(NUMBERED, ''));
      elements.push(<ol key={keyIdx++}>{items.map((item, j) => <li key={j}>{renderInline(item)}</li>)}</ol>);
      continue;
    }

    // Paragraph — collect consecutive non-empty, non-heading, non-list lines
    const paraLines = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trim().startsWith('## ') &&
      !visualIn(lines[i].trim()) &&
      !NUMBERED.test(lines[i].trim()) &&
      !lines[i].trim().startsWith('- ') &&
      !lines[i].trim().startsWith('* ')
    ) {
      paraLines.push(lines[i].trim());
      i++;
    }
    if (paraLines.length > 0) {
      const text = paraLines.join(' ');
      elements.push(
        <p key={keyIdx++}>{renderInline(text)}</p>
      );
    }
  }

  return elements;
}

function renderInline(text) {
  // Handle **bold**, *italic* and [links](https://…), or [links](/fee-checker) to our own pages
  const parts = text.split(/(\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\((?:https:\/)?\/[^)\s]*\))/g);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={i}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('*') && part.endsWith('*')) {
      return <em key={i}>{part.slice(1, -1)}</em>;
    }
    const link = part.match(/^\[([^\]]+)\]\(((?:https:\/)?\/[^)\s]*)\)$/);
    if (link?.[2].startsWith('/')) return <Link key={i} to={link[2]}>{link[1]}</Link>;
    if (link) return <a key={i} href={link[2]}>{link[1]}</a>;
    return part;
  });
}

export default function BlogPost() {
  const { slug } = useParams();
  const post = getPost(slug);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [slug]);

  if (!post) return <Navigate to="/blog" replace />;

  const currentIdx = blogPosts.findIndex(p => p.slug === slug);
  const prevPost = currentIdx > 0 ? blogPosts[currentIdx - 1] : null;
  const nextPost = currentIdx < blogPosts.length - 1 ? blogPosts[currentIdx + 1] : null;

  return (
    <>
      <Band>
        <Link to="/blog" className="post-back">← All articles</Link>
        <h1 className="post-title">{post.title}</h1>
        {post.subtitle && <p className="band-lead">{post.subtitle}</p>}
        <p className="band-note">{post.category} · {formatDate(post.date)}{post.updated && ` (updated ${formatDate(post.updated)})`} · {post.readTime}</p>
      </Band>

      <main className="page">
        <article className="prose">{renderContent(post.content)}</article>

        <div className="card post-cta">
          <div>
            <strong>See it in action</strong>
            <span className="muted">Check today’s mid-market rates, add a margin and see past charts. Free, no sign-up.</span>
          </div>
          <Link to="/" className="btn">Open FX Ping</Link>
        </div>

        <nav className="post-nav" aria-label="Continue reading">
          <h2>Continue reading</h2>
          {prevPost && (
            <Link to={`/blog/${prevPost.slug}`}><span className="muted small">Previous</span>{prevPost.title}</Link>
          )}
          {nextPost && (
            <Link to={`/blog/${nextPost.slug}`} className="next"><span className="muted small">Next</span>{nextPost.title}</Link>
          )}
        </nav>

        <nav className="post-all" aria-label="All articles">
          <h2>All articles</h2>
          {blogPosts.map(p => (
            <Link key={p.slug} to={`/blog/${p.slug}`} aria-current={p.slug === slug ? 'page' : undefined}>{p.title}</Link>
          ))}
        </nav>
      </main>
    </>
  );
}
