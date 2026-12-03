import React from 'react';
import { api } from '../../utils/apiClient.js';
import { useApi } from '../../utils/hooks.js';
import { fmtDate, qty } from '../../utils/format.js';
import { EmptyState, ErrorState, LoadingState } from '../Common/UI.jsx';

export const SupplyBoard = ({ openDemand }) => {
  const { data, error, loading, reload } = useApi(() => api('/fpo/supply-board'));
  return <section className="ui-card">
    <h2 className="ui-card-title">Supply and buyer demand</h2>
    <p className="ui-page-sub">Confirmed lot stock appears in the current week. Buyer demand is grouped by delivery week.</p>
    {loading && <LoadingState />}
    {error && <ErrorState error={error} onRetry={reload} />}
    {data?.length === 0 && <EmptyState title="No open demand or collective stock" />}
    {data?.length > 0 && <div className="expansion-scroll"><table className="fl-table">
      <thead><tr><th>Week of</th><th>Crop</th><th>Supply</th><th>Demand</th><th>To source</th></tr></thead>
      <tbody>{data.map((row) => <tr key={row.cropId + row.week}><td>{fmtDate(row.week)}</td><td>{row.crop}</td><td>{qty(row.supplyKg)}</td><td>{qty(row.demandKg)}</td><td>{qty(row.remainingKg)}</td></tr>)}</tbody>
    </table></div>}
    <button type="button" className="ui-btn ui-btn-outline" onClick={openDemand}>Open buyer requests</button>
  </section>;
};
