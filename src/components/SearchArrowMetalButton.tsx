import React from 'react';

interface SearchArrowMetalButtonProps {
  active?: boolean;
}

export const SearchArrowMetalButton: React.FC<SearchArrowMetalButtonProps> = ({ active = true }) => (
  <button
    type="submit"
    className={`search-pill-submit search-pill-submit-metal${active ? ' is-active' : ''}`}
    aria-label="Submit search"
  >
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 12h14" />
      <path d="m12 5 7 7-7 7" />
    </svg>
  </button>
);
