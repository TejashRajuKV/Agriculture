import React, { useEffect, useState } from 'react';
import { MapPin, CalendarDays, Sprout } from 'lucide-react';
import { inr, qty, fmtDate } from '../utils/format.js';
import { LanguageProvider, LanguageSelect } from '../utils/i18n.jsx';
import { SellerRating } from '../components/Common/Stars.jsx';
import './PublicListingScreen.css';

// What someone sees when they open a shared listing link, before they have an account.
// It shows only what a shop window would: no contact details. Ordering needs a login.
export const PublicListingScreen = ({ id }) => {
  const [state, setState] = useState({ loading: true, listing: null });
  useEffect(() => {
    let live = true;
    fetch(`/api/public/listings/${encodeURIComponent(id)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((listing) => live && setState({ loading: false, listing }))
      .catch(() => live && setState({ loading: false, listing: null }));
    return () => { live = false; };
  }, [id]);

  const l = state.listing;
  return (
    <LanguageProvider>
      <main className="pub">
        <header className="pub-head">
          <a href="/" className="pub-logo"><Sprout size={22} /> AgriLoop</a>
          <LanguageSelect />
        </header>
        {state.loading && <p className="pub-note">Loading…</p>}
        {!state.loading && !l && (
          <section className="pub-card">
            <h1>This listing is no longer available</h1>
            <p>It may have sold out or been removed by the farmer.</p>
            <a className="pub-btn" href="/">Open AgriLoop</a>
          </section>
        )}
        {l && (
          <section className="pub-card">
            {l.image && <img className="pub-img" src={l.image} alt={l.title} />}
            <h1>{l.title}</h1>
            <p className="pub-price">{inr(l.pricePerUnit, { decimals: 2 })} <span>per {l.unit}</span></p>
            <ul className="pub-facts">
              <li><strong>{qty(l.quantityAvailable, l.unit)}</strong> available · minimum order {qty(l.minOrderQuantity, l.unit)}</li>
              {l.qualityGrade && l.qualityGrade !== 'UNGRADED' && <li>Grade {l.qualityGrade}</li>}
              {l.place && <li><MapPin size={14} /> {l.place}</li>}
              {l.harvestDate && <li><CalendarDays size={14} /> Harvested {fmtDate(l.harvestDate)}</li>}
              <li>Sold by {l.seller.firstName}{l.seller.type === 'FPO' ? ' (farmer producer organisation)' : ''} <SellerRating rating={l.seller.rating} /></li>
            </ul>
            {l.description && <p>{l.description}</p>}
            <a className="pub-btn" href="/" onClick={() => { try { sessionStorage.setItem('agriloop_open_listing', l.id); } catch { /* the app still opens, just not on this listing */ } }}>Log in or sign up as a buyer to order</a>
            <p className="pub-note">Payment is on delivery. Contact details stay private until an order is placed.</p>
          </section>
        )}
      </main>
    </LanguageProvider>
  );
};
