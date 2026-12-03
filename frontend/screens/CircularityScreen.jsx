import React, { useState } from 'react';
import { api } from '../utils/apiClient.js';
import { useApi, useAction } from '../utils/hooks.js';
import { qty } from '../utils/format.js';
import { EmptyState, ErrorState, LoadingState, Stat } from '../components/Common/UI.jsx';

export const CircularityScreen = () => {
  const report = useApi(() => api('/pools/circularity'));
  const [busy, run] = useAction();
  const [error, setError] = useState('');
  const download = () => run(async () => {
    setError('');
    try {
      const csv = await api('/pools/circularity?format=csv', { responseType: 'text' });
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'agriloop-circularity.csv';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) { setError(err.message); }
  });
  const total = (field) => report.data?.reduce((sum, row) => sum + row[field], 0) || 0;
  return <div className="expansion-page">
    <h1 className="ui-page-title">Circularity dashboard</h1>
    <p className="ui-page-sub">Confirmed residue weights and pickup progress. Wallet payments in the demo are simulated.</p>
    {report.loading && <LoadingState />}
    {report.error && <ErrorState error={report.error} onRetry={report.reload} />}
    {report.data?.length === 0 && <EmptyState title="No scheduled pickups to report" />}
    {report.data?.length > 0 && <>
      <div className="ui-form-grid">
        <Stat label="Confirmed collection" value={qty(total('confirmedKg'))} />
        <Stat label="Overdue pickups" value={total('overdue')} />
        <Stat label="Payments recorded" value={total('paid')} />
        <Stat label="Confirmed, awaiting payment" value={total('pendingPayment')} />
      </div>
      <div className="ui-card expansion-scroll"><table className="fl-table">
        <thead><tr><th>District</th><th>Residue</th><th>Destination</th><th>Confirmed</th><th>Overdue</th><th>Paid</th><th>Awaiting payment</th></tr></thead>
        <tbody>{report.data.map((row) => <tr key={JSON.stringify([row.district, row.residue, row.destination])}><td>{row.district}</td><td>{row.residue}</td><td>{row.destination}</td><td>{qty(row.confirmedKg)}</td><td>{row.overdue}</td><td>{row.paid}</td><td>{row.pendingPayment}</td></tr>)}</tbody>
      </table></div>
      <button type="button" className="ui-btn ui-btn-primary" disabled={busy} onClick={download}>Export aggregate CSV</button>
      {error && <p role="alert">{error}</p>}
    </>}
  </div>;
};
