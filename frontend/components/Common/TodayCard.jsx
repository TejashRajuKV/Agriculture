import React from 'react';
import { CalendarCheck, ChevronRight, CheckCircle2 } from 'lucide-react';
import { api } from '../../utils/apiClient.js';
import { useApi } from '../../utils/hooks.js';
import { fmtDate } from '../../utils/format.js';
import { SavedNote } from './OfflineBanner.jsx';
import { ReadAloud } from './Voice.jsx';
import { useI18n } from '../../utils/i18n.jsx';
import './TodayCard.css';

// "What needs me today?" in one list, most urgent first. Each line opens the screen where it is handled.
export const TodayCard = ({ onNavigate }) => {
  const { t } = useI18n();
  const { data, savedAt } = useApi(() => api('/dashboard/today'), [], { pollMs: 30000, cacheKey: 'today' });
  if (!data) return null;

  // Items carry a code and values. Translate when we have text for the code; otherwise show the server's English.
  const has = (key) => t(key) !== key;
  const titleOf = (i) => (has(`today.${i.code}.title`) ? t(`today.${i.code}.title`, i.params) : i.title);
  const detailOf = (i) => {
    if (i.code === 'slotToday' || i.code === 'slotLater') return `${t('today.slotDetail', i.params)}${i.params.hint ? ` ${t('today.slotHint')}` : ''}`;
    if (i.code === 'payHeld' && i.params.reasonCode && has(`delay.${i.params.reasonCode}.action`)) return `${t(`delay.${i.params.reasonCode}.label`)}. ${t(`delay.${i.params.reasonCode}.action`)}`;
    if (i.code === 'glut') return `${t('today.glut.detail', i.params)}${i.params.quieter ? ` ${t('today.glut.quieter', i.params)}` : ''}`;
    return has(`today.${i.code}.detail`) ? t(`today.${i.code}.detail`, i.params) : i.detail;
  };
  const spoken = data.items.length ? data.items.map((i) => `${titleOf(i)}. ${detailOf(i)}`).join(' ') : t('today.clear');
  return (
    <section className="today-card" aria-label="Today">
      <div className="today-head">
        <h2><CalendarCheck size={20} /> {t('today.title')} · {fmtDate(data.date)}</h2>
        <ReadAloud text={spoken} />
      </div>
      <SavedNote savedAt={savedAt} />
      {data.items.length === 0 ? (
        <p className="today-clear"><CheckCircle2 size={16} /> {t('today.clear')}</p>
      ) : (
        <ul>
          {data.items.map((i) => (
            <li key={i.id}>
              <button type="button" className={`today-item ${i.severity.toLowerCase()}`} onClick={() => onNavigate(i.tab, i.link || {})}>
                <span className="today-dot" aria-hidden="true" />
                <span className="today-text"><strong>{titleOf(i)}</strong>{detailOf(i) && <small>{detailOf(i)}</small>}</span>
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {data.total > data.items.length && <p className="proc-hint">{t('today.more', { n: data.total - data.items.length })}</p>}
    </section>
  );
};
