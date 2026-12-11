import React from 'react';
import { Loader2 } from 'lucide-react';

interface GoogleSignInButtonProps {
  onClick: () => void;
  loading?: boolean;
  label?: string;
  compact?: boolean;
}

export const GoogleSignInButton: React.FC<GoogleSignInButtonProps> = ({
  onClick,
  loading = false,
  label = 'Sign in with Google',
  compact = false,
}) => {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={loading}
      className={`inline-flex items-center justify-center gap-2.5 rounded-xl border border-[#dadce0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#1f1f1f] dark:text-slate-100 hover:bg-[#f8f9fa] dark:hover:bg-slate-800 active:bg-[#f1f3f4] font-medium shadow-xs transition-colors disabled:opacity-60 disabled:cursor-not-allowed whitespace-nowrap shrink-0 ${
        compact ? 'px-3.5 py-2 min-h-[40px] text-xs' : 'px-5 py-2.5 min-h-[44px] text-sm'
      }`}
    >
      {loading ? (
        <Loader2 className="w-4 h-4 animate-spin text-slate-600 dark:text-slate-300 shrink-0" />
      ) : (
        <svg
          width="18"
          height="18"
          viewBox="0 0 18 18"
          aria-hidden="true"
          className="shrink-0"
        >
          <path
            fill="#4285F4"
            d="M17.64 9.205c0-.639-.057-1.252-.164-1.841H9v3.481h4.844a4.14 4.14 0 0 1-1.796 2.716v2.259h2.908c1.702-1.567 2.684-3.875 2.684-6.615Z"
          />
          <path
            fill="#34A853"
            d="M9 18c2.43 0 4.467-.806 5.956-2.18l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 0 0 9 18Z"
          />
          <path
            fill="#FBBC05"
            d="M3.964 10.71A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.71V4.958H.957A8.996 8.996 0 0 0 0 9c0 1.452.348 2.827.957 4.042l3.007-2.332Z"
          />
          <path
            fill="#EA4335"
            d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.958L3.964 7.29C4.672 5.163 6.656 3.58 9 3.58Z"
          />
        </svg>
      )}
      <span>{label}</span>
    </button>
  );
};
