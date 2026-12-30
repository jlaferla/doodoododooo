// src/Head.js — keeps the title, description and share tags in step with the address
import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { metaFor } from './pageMeta';

const set = (selector, attribute, value) => document.head.querySelector(selector)?.setAttribute(attribute, value);

export default function Head() {
  const { pathname, state } = useLocation();
  useEffect(() => {
    const { title, description, keywords, url, type, jsonLd, noindex } = metaFor(pathname, state);
    document.title = title;
    set('meta[name="description"]', 'content', description);
    set('meta[name="keywords"]', 'content', keywords);
    set('link[rel="canonical"]', 'href', url);
    set('meta[property="og:type"]', 'content', type);
    ['meta[property="og:', 'meta[name="twitter:'].forEach(tag => {
      set(`${tag}url"]`, 'content', url);
      set(`${tag}title"]`, 'content', title);
      set(`${tag}description"]`, 'content', description);
    });

    // The page may have arrived with either of these
    document.head.querySelector('meta[name="robots"]')?.remove();
    if (noindex) {
      const robots = document.createElement('meta');
      robots.name = 'robots';
      robots.content = 'noindex, nofollow';
      document.head.appendChild(robots);
    }
    document.getElementById('page-ld')?.remove();
    if (jsonLd) {
      const script = document.createElement('script');
      script.type = 'application/ld+json';
      script.id = 'page-ld';
      script.text = JSON.stringify(jsonLd);
      document.head.appendChild(script);
    }
  }, [pathname, state]);
  return null;
}
