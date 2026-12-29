// src/pages/Blog.js — list of guides and news posts
import React from 'react';
import { Link } from 'react-router-dom';
import { blogPosts } from '../blogPosts';
import { formatDate } from '../fx';
import { Band, BigLine } from '../ui';
import './Blog.css';

const news   = blogPosts.filter(p => p.category === 'FX News');
const guides = blogPosts.filter(p => p.category !== 'FX News');

export default function Blog() {
  return (
    <>
      <Band big={<BigLine as="h1" parts={['Exchange', 'rates', 'in', 'plain', 'English']} />}>
        <p className="band-lead">Short guides to what moves rates and where the fees hide.</p>
      </Band>
      <main className="page">
        <div className="guides">
          <section className="guides-main">
            <h2>FX Explained</h2>
            {guides.map(post => (
              <Link key={post.slug} to={`/blog/${post.slug}`} className="guide">
                <h3>{post.title}</h3>
                <span className="muted">{post.subtitle || post.excerpt}</span>
                <span className="muted small">{post.readTime}</span>
              </Link>
            ))}
          </section>
          {news.length > 0 && (
            <section className="card guides-news">
              <h2>FX News</h2>
              {news.map(post => (
                <Link key={post.slug} to={`/blog/${post.slug}`} className="news">
                  <h3>{post.title}</h3>
                  <span className="muted small">{formatDate(post.date)}</span>
                </Link>
              ))}
            </section>
          )}
        </div>
      </main>
    </>
  );
}
