import React from 'react';
import { Link } from 'react-router-dom';

function Footer() {
  return (
    <footer className="site-footer">
      <div>
        <p>Mid-market rates, updated once a day.</p>
        <p className="footer-sources">
          Rates:{' '}
          <a href="https://www.exchangerate-api.com/product/our-exchange-rate-data" target="_blank" rel="noopener noreferrer">ExchangeRate-API</a>, with Frankfurter as backup
          {' · '}Charts and older rates:{' '}
          <a href="https://frankfurter.dev" target="_blank" rel="noopener noreferrer">Frankfurter</a>
          {' '}(central banks and other official sources)
        </p>
      </div>
      <nav aria-label="About this site">
        <Link to="/about">About</Link>
        <Link to="/privacy">Privacy</Link>
        <Link to="/terms">Terms</Link>
      </nav>
    </footer>
  );
}

export default Footer;
