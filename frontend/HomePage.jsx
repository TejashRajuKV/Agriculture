import React, { useMemo, useState } from 'react';
import ReactDOM from 'react-dom/client';
import MainApp from './MainApp.jsx';
import './ModernStyles.css';
import { Landing3D } from './components/Landing/Landing3D.jsx';
import { PublicListingScreen } from './screens/PublicListingScreen.jsx';
import { PublicReceiptScreen } from './screens/PublicReceiptScreen.jsx';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);

// A shared listing link (/?listing=ID) opens a public page; everything else is the app
const params = new URLSearchParams(window.location.search);
const sharedListing = params.get('listing');
const sharedReceipt = params.get('receipt');

root.render(
  <React.StrictMode>
    {sharedReceipt ? <PublicReceiptScreen token={sharedReceipt} /> : sharedListing ? <PublicListingScreen id={sharedListing} /> : <MainApp />}
  </React.StrictMode>
);
// Offline shell (production builds only, so the dev server is never cached)
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
