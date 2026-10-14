import React, { useMemo, useState } from 'react';
import ReactDOM from 'react-dom/client';
import MainApp from './MainApp.jsx';
import './ModernStyles.css';
import { Landing3D } from './components/Landing/Landing3D.jsx';
import { PublicListingScreen } from './screens/PublicListingScreen.jsx';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);

// A shared listing link (/?listing=ID) opens a public page; everything else is the app
const sharedListing = new URLSearchParams(window.location.search).get('listing');

root.render(
  <React.StrictMode>
    {sharedListing ? <PublicListingScreen id={sharedListing} /> : <MainApp />}
  </React.StrictMode>
);
// Offline shell (production builds only, so the dev server is never cached)
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
