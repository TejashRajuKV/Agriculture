import React, { useState } from 'react';
import { FileText, Link2, Copy } from 'lucide-react';
import { api } from '../../utils/apiClient.js';
import { useApi, useAction } from '../../utils/hooks.js';
import { inr } from '../../utils/format.js';
import { useI18n } from '../../utils/i18n.jsx';
import { useToast } from '../Common/Toast.jsx';
import { ShareButton } from '../Common/ShareButton.jsx';

// The farmer's receipt for one lot. Sharing is off until they switch it on, and can be switched off again.
export const ReceiptCard = ({ bookingId }) => {
  const { t } = useI18n();
  const toast = useToast();
  const [busy, run] = useAction();
  const [link, setLink] = useState(null);
  const { data, reload } = useApi(() => api(`/procurement/bookings/${bookingId}/receipt`), [bookingId]);
  if (!data) return null;

  const url = (token) => `${window.location.origin}/?receipt=${token}`;
  const create = () => run(async () => {
    try { const r = await api(`/procurement/bookings/${bookingId}/receipt-link`, { method: 'POST' }); setLink(url(r.token)); reload({ quiet: true }); } catch (err) { toast.error(err.message); }
  });
  const stop = () => run(async () => {
    try { await api(`/procurement/bookings/${bookingId}/receipt-link`, { method: 'DELETE' }); setLink(null); toast.success(t('rc.stopped')); reload({ quiet: true }); } catch (err) { toast.error(err.message); }
  });
  const copy = async () => {
    try { await navigator.clipboard.writeText(link); toast.success(t('rc.copied')); } catch { toast.info(link); }
  };

  return (
    <section className="ui-card">
      <h2 className="ui-card-title"><FileText size={20} /> {t('rc.title')}</h2>
      <p className="proc-hint">{t('rc.sub')}</p>
      {!data.shared && !link && <button type="button" className="ui-btn ui-btn-outline ui-btn-sm" disabled={busy} onClick={create}><Link2 size={14} /> {t('rc.share')}</button>}
      {(data.shared || link) && (
        <>
          <p className="proc-note">{t('rc.shared')}</p>
          <div className="p4-actions">
            {link ? (
              <>
                <ShareButton text={t('share.receipt', { record: data.recordNumber, kg: data.acceptedKg ?? 0, crop: data.crop, grade: data.grade || '—', amount: inr(data.totalAmount || 0), link })} />
                <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" onClick={copy}><Copy size={14} /> {t('rc.copy')}</button>
                <a className="ui-btn ui-btn-ghost ui-btn-sm" href={link} target="_blank" rel="noopener noreferrer">{t('rc.view')}</a>
              </>
            ) : (
              <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" disabled={busy} onClick={create}>{t('rc.share')}</button>
            )}
            <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" disabled={busy} onClick={stop}>{t('rc.stop')}</button>
          </div>
        </>
      )}
    </section>
  );
};
