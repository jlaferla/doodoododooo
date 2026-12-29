// src/App.js — routes and the frame every page sits in
import React, { Suspense, lazy, useEffect, useState } from 'react';
import { Routes, Route, Navigate, useLocation, useSearchParams } from 'react-router-dom';
import './App.css';
import { PageViews } from './analytics';
import { load, save } from './storage';
import Header from './Header';
import Footer from './Footer';
import Converter from './pages/Converter';
import Rates from './pages/Rates';
import MarginCalculator from './pages/MarginCalculator';
import CurrencyDetail from './pages/CurrencyDetail';
import Blog from './pages/Blog';
import BlogPost from './pages/BlogPost';
import About from './pages/About';
import PrivacyPolicy from './pages/PrivacyPolicy';
import Terms from './pages/Terms';

const Stats = lazy(() => import('./pages/Stats')); // only the owner opens it

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  return null;
}

function CanonicalUpdater() {
  const { pathname } = useLocation();
  useEffect(() => {
    const tag = document.querySelector('link[rel="canonical"]');
    if (tag) tag.setAttribute('href', `https://fxping.co${pathname}`);
  }, [pathname]);
  return null;
}

function App() {
  const [darkMode, setDarkMode] = useState(() => load('fxping_theme') === 'dark');
  // The currency last converted from, used by the Charts link in the header
  const [params] = useSearchParams();
  const [base, setBase] = useState(() =>
    (params.get('base') || params.get('from') || load('fxping_base') || 'USD').toUpperCase());

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', darkMode ? 'dark' : 'light');
    save('fxping_theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  return (
    <div className="site">
      <ScrollToTop />
      <CanonicalUpdater />
      <PageViews />
      <Header base={base} darkMode={darkMode} onToggleDark={() => setDarkMode(v => !v)} />
      <Routes>
        <Route path="/"               element={<Converter onBase={setBase} />} />
        <Route path="/rates"          element={<Rates onBase={setBase} />} />
        <Route path="/about"          element={<About />} />
        <Route path="/privacy"        element={<PrivacyPolicy />} />
        <Route path="/terms"          element={<Terms />} />
        <Route path="/currency/:code" element={<CurrencyDetail />} />
        <Route path="/blog"           element={<Blog />} />
        <Route path="/blog/:slug"     element={<BlogPost />} />
        <Route path="/fee-checker"    element={<MarginCalculator />} />
        <Route path="/stats"          element={<Suspense fallback={null}><Stats /></Suspense>} />
        <Route path="/margin"         element={<Navigate to="/fee-checker" replace />} />
        <Route path="*"               element={<Navigate to="/" replace />} />
      </Routes>
      <Footer />
    </div>
  );
}

export default App;
