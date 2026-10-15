import React from 'react';
import { Layers } from 'lucide-react';
import { api } from '../../utils/apiClient.js';
import { useApi } from '../../utils/hooks.js';
import { inr, qty } from '../../utils/format.js';
import { useI18n } from '../../utils/i18n.jsx';
import './FpoLots.css';

// A member's own view of the lots they put into: their share, and what they have been paid. Nobody else's money.
export const MyFpoLots = () => {
  const { t } = useI18n();
  const { data } = useApi(() => api('/fpo/my-lots'), [], { pollMs: 30000, cacheKey: 'fpo-lots' });
  if (!data?.length) return null;
  return (
    <section className="ui-card" aria-label={t('fl.title')}>
      <h2 className="ui-card-title"><Layers size={20} /> {t('fl.title')}</h2>
      <ul className="fl-mine">
        {data.map((l) => (
          <li key={l.id}>
            <strong>{l.crop.name} · {l.fpoName}</strong>
            <span>{t('fl.line', { kg: l.mine.kg, total: l.totalKg, pct: l.mine.sharePercent })}</span>
            <span className="proc-hint">{l.status === 'LISTED' ? t('fl.listed', { sold: qty(l.soldKg), price: inr(l.pricePerKg, { decimals: 2 }) }) : t('fl.draft')}</span>
            <span className={l.mine.paid ? 'fl-paid' : 'proc-hint'}>{l.mine.paid ? t('fl.paid', { amount: inr(l.mine.paid, { decimals: 2 }) }) : t('fl.notPaid')}</span>
          </li>
        ))}
      </ul>
    </section>
  );
};
