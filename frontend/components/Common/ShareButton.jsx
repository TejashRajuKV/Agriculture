import React from 'react';
import { Share2 } from 'lucide-react';
import { useI18n } from '../../utils/i18n.jsx';

// Opens WhatsApp with a ready message. Nothing is sent from AgriLoop: the person picks who gets it and presses send.
export const ShareButton = ({ text, className = '' }) => {
  const { t } = useI18n();
  if (!text) return null;
  const open = () => window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
  return (
    <button type="button" className={`ui-btn ui-btn-ghost ui-btn-sm share-btn ${className}`} onClick={open} title={t('share.button')}>
      <Share2 size={14} /> {t('share.button')}
    </button>
  );
};
