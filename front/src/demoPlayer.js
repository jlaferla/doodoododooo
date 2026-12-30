// src/demoPlayer.js - what the animated pictures in the guides share: a clock that starts once when the picture
// scrolls into view, then captions, buttons and the steps as text. Styles are in GuideVisuals.css.
import React, { useEffect, useRef, useState } from 'react';

const TICK = 100;
const noMotion = () => !window.IntersectionObserver || Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

// `steps` are { name, text, ms }, and the last one stays. The whole picture follows from the time, in ms.
export function useDemo(steps) {
  const starts = steps.map((_, i) => steps.slice(0, i).reduce((sum, { ms }) => sum + ms, 0));
  const last   = steps.length - 1;
  const end    = starts[last] + steps[last].ms;
  const endOf  = i => starts[i] + steps[i].ms - TICK; // everything in the step is done, the next hasn't begun

  const [still] = useState(noMotion);           // no motion: the last step, and the others by button
  const [time, setTime]       = useState(still ? endOf(last) : 0);
  const [playing, setPlaying] = useState(false);
  const touched  = useRef(still);               // it starts by itself at most once
  const frameRef = useRef(null);                // the part that has to be in view

  const step  = starts.filter(start => time >= start).length - 1;
  const ended = time >= endOf(last);

  useEffect(() => {
    if (still) return undefined;
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      if (!touched.current) { touched.current = true; setPlaying(true); }
    }, { threshold: 0.6 });
    observer.observe(frameRef.current);
    return () => observer.disconnect();
  }, [still]);

  useEffect(() => {
    if (!playing) return undefined;
    const timer = setInterval(() => setTime(t => Math.min(t + TICK, end)), TICK);
    return () => clearInterval(timer);
  }, [playing, end]);
  useEffect(() => { if (ended) setPlaying(false); }, [ended]);

  const go   = i => { touched.current = true; setPlaying(false); setTime(endOf(i)); };
  const play = () => { touched.current = true; if (ended) setTime(0); setPlaying(v => !v); };
  return { frameRef, step, at: i => time - starts[i], still, playing, ended, go, play };
}

export function DemoSteps({ steps, demo: { step, still, playing, ended, go, play } }) {
  return (
    <>
      <div className="demo-captions">
        {steps.map(({ name, text }, i) => (
          <p key={name} className={i === step ? 'is-on' : undefined}><span className="demo-count">{i + 1} of {steps.length}</span> {text}</p>
        ))}
      </div>
      <div className="demo-controls">
        {!still && <button type="button" className="btn-line" onClick={play}>{playing ? 'Pause' : ended ? 'Replay' : 'Play'}</button>}
        <div role="group" aria-label="Steps">
          {steps.map(({ name }, i) => (
            <button key={name} type="button" aria-label={`Step ${i + 1}: ${name}`} aria-current={i === step ? 'step' : undefined}
              onClick={() => go(i)}><span>{i + 1}</span></button>
          ))}
        </div>
      </div>
      <details>
        <summary>Read the steps as text</summary>
        <ol>{steps.map(({ name, text }) => <li key={name}>{text}</li>)}</ol>
      </details>
    </>
  );
}
