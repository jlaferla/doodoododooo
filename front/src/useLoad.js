// src/useLoad.js — loads data for a page, with loading, error and retry states
import { useEffect, useState } from 'react';

export const API = 'https://fxping-d496a549fbaa.herokuapp.com';

export async function getJSON(url) {
  const res = await fetch(url);
  if (!res.ok) {
    const error = new Error(`Request failed (${res.status})`);
    error.status = res.status;
    throw error;
  }
  return res.json();
}

// Our rates source has these wrong, so they are left out everywhere. ZWG (Zimbabwe Gold): on 30 December 2026 it
// gave 2.0 per US dollar, when Zimbabwe's published rate was about 26. Remove it here once the two agree.
const WRONG = ['ZWG'];

// Rejects when the reply has no usable rates, and leaves out any currency without one
export async function getRates(path = '/rates') {
  const json = await getJSON(`${API}${path}`);
  const rates = Object.fromEntries(
    Object.entries(json?.conversion_rates || {}).filter(([code, rate]) => typeof rate === 'number' && rate > 0 && !WRONG.includes(code))
  );
  if (!Object.keys(rates).length) throw new Error('No rates in the reply');
  return { ...json, conversion_rates: rates };
}

// Results are kept with the key they were asked for, so a late reply or old figures
// can never appear under a new date, currency or period. A null key loads nothing.
export function useLoad(key, load) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState({});
  const id = `${key}#${attempt}`;

  useEffect(() => {
    if (key === null) return undefined;
    let current = true;
    load().then(
      data => { if (current) setResult({ id, status: 'ready', data }); },
      error => { if (current) setResult({ id, status: 'error', error }); }
    );
    return () => { current = false; };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const now = result.id === id ? result : { status: 'loading' };
  return { status: now.status, data: now.data, error: now.error, retry: () => setAttempt(n => n + 1) };
}

export const useRates = () => useLoad('rates', () => getRates());
