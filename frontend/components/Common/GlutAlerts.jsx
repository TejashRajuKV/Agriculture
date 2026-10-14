import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { api } from '../../utils/apiClient.js';
import { useApi } from '../../utils/hooks.js';
import { fmtDate } from '../../utils/format.js';
import { useI18n } from '../../utils/i18n.jsx';

// Warns when many farmers have booked the same crop at the same centre on the same day.
// It is about crowding and waiting, not prices, and says which data it uses.
export const GlutAlerts = () => {
  const { t } = useI18n();
  const { data } = useApi(() => api('/alerts/glut'), [], { pollMs: 60000, cacheKey: 'glut' });
  if (!data?.alerts?.length) return null;
  return (
    <section className="p4-glut" aria-label="Heavy arrival alerts">
      <h2 className="p4-glut-title"><AlertTriangle size={18} /> {t('ga.title')}</h2>
      <ul>
        {data.alerts.slice(0, 4).map((a) => {
          const quieter = [...a.lighterDays.map((d) => fmtDate(d)), ...a.otherCentres.map((c) => t('ga.thatDay', { name: c.name }))];
          return (
            <li key={`${a.centerId}-${a.cropId}-${a.date}`} className={a.severity === 'HIGH' ? 'high' : ''}>
              {t('ga.line', { crop: a.crop, centre: a.centerName, date: fmtDate(a.date), kg: a.bookedKg, ratio: a.ratio, usual: a.usualDailyKg })}
              {quieter.length > 0 && <span className="p4-glut-tip"> {t('ga.quieter', { list: quieter.join(', ') })}</span>}
            </li>
          );
        })}
      </ul>
      <p className="proc-hint">{t('ga.basis')}</p>
    </section>
  );
};
