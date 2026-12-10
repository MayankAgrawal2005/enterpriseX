import React from 'react';

export function EnterpriseLogo({ className = 'h-8 w-8' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="EnterpriseX Logo"
    >
      <rect width="40" height="40" rx="10" fill="#24465F" />
      <path d="M10 12L20 7L30 12V28L20 33L10 28V12Z" stroke="#C5A46D" strokeWidth="2" />
      <path d="M14 15L26 25M26 15L14 25" stroke="#E4F1E9" strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="20" cy="20" r="2.5" fill="#287D64" />
    </svg>
  );
}
