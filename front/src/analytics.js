// src/analytics.js — page views and events for Google Analytics, set up in public/index.html, and for our own
// counts in usage.js.
// Send only what is listed here: never amounts, margins, rates, dates or anything typed.
import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { countAction, countPage } from './usage';

// Silent on other hosts and when the tag is missing or blocked. Never throws.
function send(...args) {
  try {
    if (/^(www\.)?fxping\.co$/.test(window.location.hostname)) window.gtag?.(...args);
  } catch { /* counting must never break the page */ }
}

export const track = (event, params) => {
  send('event', event, params);
  countAction(event, params);
};

// For effects: runs `fn` after `ms`, unless the effect is cleaned up first
export const later = (fn, ms = 0) => {
  const timer = setTimeout(fn, ms);
  return () => clearTimeout(timer);
};

// window.fxpingPage starts as the landing address, already cleaned by public/index.html
function trackPage() {
  if (!window.fxpingPage) return;
  const here = window.location.origin + window.location.pathname;
  const page = {
    page_location: here + new URL(window.fxpingPage.page_location).search, // campaign parameters, first view only
    page_referrer: window.fxpingPage.page_referrer,
  };
  window.fxpingPage = { page_location: here, page_referrer: here };
  send('set', page); // for the hits Google's tag sends by itself
  track('page_view', { ...page, page_title: document.title });
}

// One page view per path. It waits until the new page has set its title, and skips an address that only redirects.
export function PageViews() {
  const { pathname } = useLocation();
  useEffect(() => later(() => {
    if (window.location.pathname !== pathname) return;
    countPage(pathname); // first, as it reads the landing address that trackPage replaces
    if (pathname !== '/stats') trackPage(); // the owner's dashboard
  }), [pathname]);
  return null;
}

// Sends an event once the visitor has changed something and paused for 2 seconds, one per `once` per visit.
// `input` is what they can change: it is only compared, never sent. `params` is null until there is a result.
const sent = new Set();
export function useTrackResult(event, params, once, input) {
  const initial = useRef(input);
  const changed = useRef(false);
  const id = params && `${event} ${once}`;
  useEffect(() => {
    if (input !== initial.current) changed.current = true;
    if (!id || !changed.current || sent.has(id)) return undefined;
    return later(() => { sent.add(id); track(event, params); }, 2000);
  }, [id, input]); // eslint-disable-line react-hooks/exhaustive-deps
}
