import React from 'react';
import { api } from '../utils/apiClient.js';
import { useApi } from '../utils/hooks.js';
import { fmtDateTime } from '../utils/format.js';
import { EmptyState, ErrorState, LoadingState } from '../components/Common/UI.jsx';
import './PublicReceiptScreen.css';

export const LotTraceScreen = ({ token }) => {
  const { data, error, loading, reload } = useApi(() => api(`/public/lots/${encodeURIComponent(token)}`, { anonymous: true }), [token]);
  return <main className="rcpt">
    <header className="rcpt-head no-print"><a href="/" className="rcpt-logo">AgriLoop</a>{data && <button className="rcpt-print" onClick={() => window.print()}>Print lot record</button>}</header>
    {loading && <LoadingState />}
    {error?.status === 404 ? <EmptyState title="Lot trace unavailable" /> : error && <ErrorState error={error} onRetry={reload} />}
    {data && <section className="rcpt-card">
      <p className="rcpt-kicker">Produce lot trace</p>
      <h1>{data.crop}</h1>
      <p>Lot ID {data.lotId}</p>
      <p>Grade {data.grade}{data.district && ` · ${data.district}`}</p>
      <ol>{data.events.map((event, index) => <li key={`${event.at}-${index}`}>{event.label} · {fmtDateTime(event.at)}</li>)}</ol>
    </section>}
  </main>;
};
