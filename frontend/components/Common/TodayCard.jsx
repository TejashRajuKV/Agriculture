import React from 'react';
import { CalendarCheck, ChevronRight, CheckCircle2 } from 'lucide-react';
import { api } from '../../utils/apiClient.js';
import { useApi } from '../../utils/hooks.js';
import { fmtDate } from '../../utils/format.js';
import { SavedNote } from './OfflineBanner.jsx';
import { ReadAloud } from './Voice.jsx';
import './TodayCard.css';

// "What needs me today?" in one list, most urgent first. Each line opens the screen where it is handled.
export const TodayCard = ({ onNavigate }) => {
  const { data, savedAt } = useApi(() => api('/dashboard/today'), [], { pollMs: 30000, cacheKey: 'today' });
  if (!data) return null;
  const spoken = data.items.length ? data.items.map((i) => `${i.title}. ${i.detail}`).join(' ') : 'Nothing needs you today.';
  return (
    <section className="today-card" aria-label="Today">
      <div className="today-head">
        <h2><CalendarCheck size={20} /> Today · {fmtDate(data.date)}</h2>
        <ReadAloud text={spoken} />
      </div>
      <SavedNote savedAt={savedAt} />
      {data.items.length === 0 ? (
        <p className="today-clear"><CheckCircle2 size={16} /> Nothing needs you today. Bookings, payments and orders are all on track.</p>
      ) : (
        <ul>
          {data.items.map((i) => (
            <li key={i.id}>
              <button type="button" className={`today-item ${i.severity.toLowerCase()}`} onClick={() => onNavigate(i.tab, i.link || {})}>
                <span className="today-dot" aria-hidden="true" />
                <span className="today-text"><strong>{i.title}</strong>{i.detail && <small>{i.detail}</small>}</span>
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {data.total > data.items.length && <p className="proc-hint">{data.total - data.items.length} more not shown.</p>}
    </section>
  );
};
