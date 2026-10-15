import React from 'react';
import { Users, Clock, Hourglass, IndianRupee, MapPin, LogIn, XCircle, Info } from 'lucide-react';
import { api } from '../../utils/apiClient.js';
import { useApi, useAction } from '../../utils/hooks.js';
import { fmtDate, fmtDateTime, inr, minutesLabel, qty } from '../../utils/format.js';
import { StatusBadge, Timeline, LoadingState, ErrorState } from '../Common/UI.jsx';
import { useToast } from '../Common/Toast.jsx';
import { useI18n } from '../../utils/i18n.jsx';
import { ShareButton } from '../Common/ShareButton.jsx';
import { ReceiptCard } from './ReceiptCard.jsx';

const LIVE = ['WAITING', 'CALLED', 'PROCESSING'];

// Live queue + procurement timeline + payment for one booking (all from the database)
export const BookingDetail = ({ bookingId }) => {
  const toast = useToast();
  const { t } = useI18n();
  const [busy, run] = useAction();
  const { data: b, error, loading, reload } = useApi(() => api(`/procurement/bookings/${bookingId}`), [bookingId], { pollMs: 5000 });

  if (loading && !b) return <LoadingState text={t('bd.loading')} />;
  if (error && !b) return <ErrorState error={error} onRetry={reload} />;

  const act = (path, message) =>
    run(async () => {
      try {
        await api(`/procurement/bookings/${bookingId}/${path}`, { method: 'POST' });
        toast.success(message);
        reload({ quiet: true });
      } catch (err) {
        toast.error(err.message);
      }
    });

  const q = b.queue;
  const live = LIVE.includes(b.queueStatus);
  const r = b.procurement;
  const p = b.payment;

  return (
    <div className="proc-detail">
      <section className={`ui-card proc-queue ${b.queueStatus === 'CALLED' ? 'proc-queue-called' : ''}`} aria-live="polite">
        <div className="proc-queue-head">
          <div>
            <p className="proc-label">{t('bd.procurement', { n: b.bookingNumber })}</p>
            <h2 className="proc-queue-title">
              {b.crop.name} · {qty(b.estimatedQuantity)}
            </h2>
            <p className="proc-hint"><MapPin size={14} /> {b.center.name} · {fmtDate(b.date)}, {b.slot.start}–{b.slot.end}</p>
            {['BOOKED', 'CONFIRMED'].includes(b.status) && <ShareButton text={t('share.booking', { kg: b.estimatedQuantity, crop: b.crop.name, centre: b.center.name, date: b.date, time: b.slot.start, token: b.token })} />}
          </div>
          <StatusBadge status={b.status === 'CONFIRMED' ? b.queueStatus : b.status} />
        </div>

        <div className="proc-queue-grid">
          <div className="proc-queue-tile proc-queue-mine">
            <span>{t('bd.yourToken')}</span>
            <strong>{b.token}</strong>
          </div>
          <div className="proc-queue-tile">
            <span>{t('bd.nowServing')}</span>
            <strong>{q.nowServing || '—'}</strong>
          </div>
          <div className="proc-queue-tile">
            <span><Users size={14} /> {t('bd.ahead')}</span>
            <strong>{b.queueStatus === 'WAITING' ? q.peopleAhead : '—'}</strong>
          </div>
          <div className="proc-queue-tile">
            <span><Hourglass size={14} /> {t('bd.wait')}</span>
            <strong>{b.queueStatus === 'WAITING' ? minutesLabel(q.estimatedWaitMinutes) : '—'}</strong>
          </div>
        </div>

        {b.queueStatus === 'CALLED' && <p className="proc-called-banner">{t('bd.called')}</p>}
        {b.queueStatus === 'NOT_JOINED' && b.status === 'CONFIRMED' && (
          <p className="proc-hint">
            {b.canCheckIn ? t('bd.joinHint') : t('bd.joinLater', { date: fmtDate(b.date) })}
          </p>
        )}
        {live && (
          <p className="proc-explain">
            <Info size={14} /> {t('bd.explain', { ahead: q.peopleAhead, min: q.calculation.averageProcessingMinutes, counters: q.calculation.counters, basis: q.calculation.basis })}
          </p>
        )}

        {(b.canCheckIn || b.canCancel) && (
          <div className="proc-actions">
            {b.canCheckIn && (
              <button type="button" className="ui-btn ui-btn-primary ui-btn-lg" disabled={busy} onClick={() => act('check-in', t('bd.arrivedMsg'))}>
                <LogIn size={18} /> {t('bd.arrived')}
              </button>
            )}
            {b.canCancel && (
              <button
                type="button"
                className="ui-btn ui-btn-danger"
                disabled={busy}
                onClick={() => window.confirm(t('bd.cancelConfirm')) && act('cancel', t('bd.cancelled'))}
              >
                <XCircle size={16} /> {t('bd.cancel')}
              </button>
            )}
          </div>
        )}
      </section>

      <div className="proc-detail-grid">
        <section className="ui-card">
          <h2 className="ui-card-title"><Clock size={20} /> {t('bd.status')}</h2>
          <Timeline steps={b.timeline} />
        </section>

        <div className="proc-detail-side">
          <section className="ui-card">
            <h2 className="ui-card-title">{t('bd.weigh')}</h2>
            {r ? (
              <dl className="proc-kv">
                <div><dt>{t('bd.declared')}</dt><dd>{qty(r.declaredQuantity)}</dd></div>
                <div><dt>{t('bd.weighed')}</dt><dd>{qty(r.weighedQuantity)}</dd></div>
                <div><dt>{t('bd.accepted')}</dt><dd>{qty(r.acceptedQuantity)}</dd></div>
                <div><dt>{t('bd.rejected')}</dt><dd>{qty(r.rejectedQuantity)}</dd></div>
                <div><dt>{t('bd.grade')}</dt><dd>{r.qualityGrade || '—'}</dd></div>
                {r.moisturePct != null && <div><dt>{t('bd.moisture')}</dt><dd>{r.moisturePct}%{r.moistureLimitPct != null ? ` (${t('bd.limit')} ${r.moistureLimitPct}%)` : ''}</dd></div>}
                <div><dt>{t('bd.price')}</dt><dd>{r.pricePerKg != null ? `${inr(r.pricePerKg, { decimals: 2 })}/kg` : '—'}</dd></div>
                {r.qualityNotes && <div className="proc-kv-wide"><dt>{t('bd.notes')}</dt><dd>{r.qualityNotes}</dd></div>}
                <div className="proc-kv-total"><dt>{t('bd.amount')}</dt><dd>{r.totalAmount != null ? inr(r.totalAmount, { decimals: 2 }) : '—'}</dd></div>
              </dl>
            ) : (
              <p className="proc-hint">{t('bd.noDetails')}</p>
            )}
          </section>

          {r && ['ACCEPTED', 'PARTIALLY_ACCEPTED', 'REJECTED', 'COMPLETED'].includes(r.status) && <ReceiptCard bookingId={bookingId} />}

          <section className="ui-card">
            <h2 className="ui-card-title"><IndianRupee size={20} /> {t('bd.payment')}</h2>
            {p ? (
              <dl className="proc-kv">
                <div><dt>{t('bd.status')}</dt><dd><StatusBadge status={p.status} /></dd></div>
                <div><dt>{t('bd.amount')}</dt><dd>{inr(p.amount, { decimals: 2 })}</dd></div>
                <div><dt>{t('bd.method')}</dt><dd>{p.method.replace(/_/g, ' ').toLowerCase()}</dd></div>
                <div><dt>{t('bd.reference')}</dt><dd className="proc-mono">{p.transactionRef || '—'}</dd></div>
                <div><dt>{t('bd.paidOn')}</dt><dd>{p.paidAt ? fmtDateTime(p.paidAt) : '—'}</dd></div>
                {p.failureReason && <div className="proc-kv-wide"><dt>{t('bd.problem')}</dt><dd>{p.failureReason}</dd></div>}
              </dl>
            ) : (
              <p className="proc-hint">{r?.acceptedQuantity === 0 ? t('bd.noAccepted') : t('bd.payStarts')}</p>
            )}
            {p?.provider === 'SIMULATED' && <p className="proc-note">{t('bd.demo')}</p>}
          </section>
        </div>
      </div>
    </div>
  );
};
