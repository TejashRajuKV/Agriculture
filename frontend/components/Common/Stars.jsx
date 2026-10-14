import React from 'react';
import { Star } from 'lucide-react';
import { useI18n } from '../../utils/i18n.jsx';
import './Stars.css';

// "★ 4.5 (12)" for a seller, or "New seller" before the first rating
export const SellerRating = ({ rating }) => {
  const { t } = useI18n();
  if (!rating || !rating.count) return <span className="stars-new">{t('review.new')}</span>;
  return (
    <span className="stars-avg" title={`${rating.average} / 5`}>
      <Star size={13} fill="currentColor" /> {rating.average} ({rating.count})
    </span>
  );
};

// Five tappable stars. Reads out as "3 of 5" for screen readers.
export const StarInput = ({ value, onChange }) => (
  <div className="stars-input" role="radiogroup" aria-label="Rating">
    {[1, 2, 3, 4, 5].map((n) => (
      <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n} of 5`} className={n <= value ? 'on' : ''} onClick={() => onChange(n)}>
        <Star size={26} fill={n <= value ? 'currentColor' : 'none'} />
      </button>
    ))}
  </div>
);

export const StarsRow = ({ value }) => (
  <span className="stars-row" aria-label={`${value} of 5`}>
    {[1, 2, 3, 4, 5].map((n) => <Star key={n} size={14} fill={n <= value ? 'currentColor' : 'none'} />)}
  </span>
);
