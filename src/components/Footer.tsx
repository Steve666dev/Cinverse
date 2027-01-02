import React from 'react';
import './Footer.css';
import { ContactUsButtons } from './ContactUsButtons';
import { getScrollBehavior } from '../utils/motionPrefs';

const Footer: React.FC = () => {
  return (
    <footer id="about">
      {/* Brand logo and contact icons */}
      <div className="footer-upside-bar">
        <button
          type="button"
          className="footer-brand-logo-wrap"
          onClick={() => window.scrollTo({ top: 0, behavior: getScrollBehavior() })}
          title="Back to top"
          aria-label="Movies Gallery - Back to top"
        >
          <img
            src="/movies-gallery-logo.webp"
            alt=""
            width={40}
            height={40}
            loading="lazy"
            decoding="async"
            className="footer-brand-logo-img"
          />
          <span className="footer-brand-text">MOVIES GALLERY</span>
        </button>
        <ContactUsButtons size={22} iconOnly showTitle={false} />
      </div>

      <div className="footer-bottom">
        <span>© {new Date().getFullYear()} CINEVERSE. All rights reserved.</span>
        <span>Recommendations engineered for movie lovers.</span>
      </div>
    </footer>
  );
};

export default Footer;
