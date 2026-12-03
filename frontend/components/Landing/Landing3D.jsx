import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import {
  Sprout, TrendingUp, Users, Globe, ArrowRight, ArrowDown, CalendarClock, Store, Wheat, Users2,
  Truck, BookOpen, FileText
} from 'lucide-react';
import { UserRole } from '../../utils/types.js';
import { LanguageSelect, useI18n } from '../../utils/i18n.jsx';
import './Landing3D.css';

// three.js is only downloaded when the 3D field is going to be shown
const LandingScene = lazy(() => import('./LandingScene.jsx'));

// The seven real features told in the pinned story. Text lives in locales/landing.js.
const FEATURES = [
  { id: 'f1', icon: CalendarClock },
  { id: 'f2', icon: Store },
  { id: 'f3', icon: Wheat },
  { id: 'f4', icon: Users2 },
  { id: 'f5', icon: Truck },
  { id: 'f6', icon: BookOpen },
  { id: 'f7', icon: FileText }
];

// Same role ids as before: MainApp sends them to the login screen unchanged
const ROLES = [
  { key: 'farmer', id: UserRole.FARMER, image: '/role_farmer.png' },
  { key: 'buyer', id: UserRole.BUYER, image: '/role_buyer.png' },
  { key: 'fpo', id: 'FPO', image: '/feature_farm.png' },
  { key: 'staff', id: 'STAFF', image: '/feature_tractor.png' },
  { key: 'biogas', id: UserRole.BIOGAS, image: '/role_biogas.png' },
  { key: 'household', id: UserRole.HOUSEHOLD, image: '/role_household.png' },
  { key: 'learner', id: UserRole.LEARNER, image: '/role_learner.png' },
  { key: 'market', id: 'MARKET', image: '/role_market.png' },
  { key: 'weather', id: UserRole.FARMER, image: '/role_weather.png' },
  { key: 'planner', id: UserRole.FARMER, image: '/role_planner.png' },
  { key: 'guide', id: UserRole.LEARNER, image: '/role_guide.png' }
];

const prefersReducedMotion = () => {
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
};

const hasWebGL = () => {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch { return false; }
};

// Very small or data-saving devices get the lighter page: same content, no 3D field
const isLiteDevice = () => {
  const conn = navigator.connection || {};
  return !!conn.saveData || (navigator.deviceMemory && navigator.deviceMemory <= 2) || (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 2);
};

const scrollToId = (id, reduced) => {
  const el = document.getElementById(id);
  if (el) el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
};

export const Landing3D = ({ onGetStarted }) => {
  const { t } = useI18n();
  const rootRef = useRef(null);
  const zoneRef = useRef(null);
  const heroRef = useRef(null);
  const storyRef = useRef(null);
  const rolesRef = useRef(null);
  const sentinelRef = useRef(null);
  const progress = useRef(0);

  const [stats, setStats] = useState(null);
  const [reduced, setReduced] = useState(prefersReducedMotion);
  const [motionFailed, setMotionFailed] = useState(false);
  const [sceneArmed, setSceneArmed] = useState(false);
  const [sceneReady, setSceneReady] = useState(false);
  const [sceneFailed, setSceneFailed] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [active, setActive] = useState(0);

  const motion = !reduced && !motionFailed;
  const wantScene = motion && !sceneFailed && !isLiteDevice() && hasWebGL();

  // Real, aggregate numbers from the platform (hidden if the server is not reachable)
  useEffect(() => {
    let live = true;
    fetch('/api/public/stats')
      .then((r) => (r.ok ? r.json() : null))
      .then((s) => { if (live) setStats(s); })
      .catch(() => {});
    return () => { live = false; };
  }, []);

  // Follow the OS setting if it changes while the page is open
  useEffect(() => {
    let mq;
    try { mq = window.matchMedia('(prefers-reduced-motion: reduce)'); } catch { return undefined; }
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener ? mq.addEventListener('change', onChange) : mq.addListener(onChange);
    return () => { mq.removeEventListener ? mq.removeEventListener('change', onChange) : mq.removeListener(onChange); };
  }, []);

  // Solid header once the page has moved
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !('IntersectionObserver' in window)) return undefined;
    const io = new IntersectionObserver(([e]) => setScrolled(!e.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // Start the 3D field after the first paint so the headline is never held up by it
  useEffect(() => {
    if (!wantScene) { setSceneArmed(false); setSceneReady(false); return undefined; }
    const arm = () => setSceneArmed(true);
    const id = 'requestIdleCallback' in window ? window.requestIdleCallback(arm, { timeout: 1200 }) : window.setTimeout(arm, 400);
    return () => {
      if ('cancelIdleCallback' in window && 'requestIdleCallback' in window) window.cancelIdleCallback(id); else window.clearTimeout(id);
    };
  }, [wantScene]);

  // Scroll-driven motion (GSAP + ScrollTrigger, loaded on demand)
  useEffect(() => {
    if (!motion) return undefined;
    let cancelled = false;
    let ctx = null;
    let ScrollTriggerRef = null;

    Promise.all([import('gsap'), import('gsap/ScrollTrigger')])
      .then(([g, st]) => {
        if (cancelled) return;
        const gsap = g.gsap || g.default;
        const ScrollTrigger = st.ScrollTrigger || st.default;
        ScrollTriggerRef = ScrollTrigger;
        gsap.registerPlugin(ScrollTrigger);
        ScrollTrigger.config({ ignoreMobileResize: true });

        ctx = gsap.context(() => {
          const panels = gsap.utils.toArray('.l3-panel');
          const n = panels.length;

          // Hero: the headline tips back into the distance as you scroll away
          gsap.timeline({ scrollTrigger: { trigger: heroRef.current, start: 'top top', end: 'bottom top', scrub: 0.6 } })
            .to('.l3-hero-copy', { y: -90, rotateX: -16, scale: 0.9, opacity: 0, transformPerspective: 900, transformOrigin: '50% 100%', ease: 'none' }, 0)
            .to('.l3-hero-photo', { yPercent: 10, scale: 1.08, ease: 'none' }, 0)
            .to('.l3-leaves', { y: -160, ease: 'none' }, 0)
            .to('.l3-hero-hint', { opacity: 0, ease: 'none', duration: 0.3 }, 0);

          // Stats card rises into place
          gsap.fromTo('.l3-stats', { rotateX: 32, y: 70, opacity: 0, transformPerspective: 800 }, {
            rotateX: 0, y: 0, opacity: 1, duration: 0.9, ease: 'power3.out',
            scrollTrigger: { trigger: '.l3-stats', start: 'top 92%', toggleActions: 'play none none none' }
          });

          // Pinned story: panels fly in and out in 3D while the camera moves on
          const tl = gsap.timeline({
            scrollTrigger: {
              trigger: storyRef.current,
              start: 'top top',
              end: () => `+=${Math.round(window.innerHeight * n * 0.9)}`,
              pin: true,
              scrub: 0.7,
              anticipatePin: 1,
              invalidateOnRefresh: true,
              onUpdate: (self) => setActive(Math.min(n - 1, Math.floor(self.progress * n + 0.0001)))
            }
          });
          gsap.set(panels, { transformPerspective: 1100, transformOrigin: '50% 60%' });
          panels.forEach((panel, i) => {
            const steps = panel.querySelectorAll('.l3-step');
            if (i > 0) {
              tl.fromTo(panel, { opacity: 0, rotateY: 55, z: -420, x: 90, pointerEvents: 'none' },
                { opacity: 1, rotateY: 0, z: 0, x: 0, pointerEvents: 'auto', duration: 0.4, ease: 'power2.out', immediateRender: false }, i);
              tl.fromTo(steps, { y: 26, opacity: 0 }, { y: 0, opacity: 1, stagger: 0.06, duration: 0.25, ease: 'power2.out', immediateRender: false }, i + 0.15);
            }
            if (i < n - 1) {
              tl.to(panel, { opacity: 0, rotateY: -55, z: -420, x: -90, pointerEvents: 'none', duration: 0.35, ease: 'power2.in' }, i + 0.65);
            }
          });
          // Panels after the first start hidden
          gsap.set(panels.slice(1), { opacity: 0, rotateY: 55, z: -420, x: 90, pointerEvents: 'none' });
          tl.set({}, {}, n); // timeline length equals the number of panels

          // Role cards tip up out of the page, a few at a time
          const cards = gsap.utils.toArray('.l3-role');
          gsap.set(cards, { opacity: 0 });
          ScrollTrigger.batch(cards, {
            start: 'top 92%',
            once: true,
            onEnter: (batch) => gsap.fromTo(batch,
              { opacity: 0, rotateX: 26, y: 56, transformPerspective: 800, transformOrigin: '50% 100%' },
              { opacity: 1, rotateX: 0, y: 0, stagger: 0.07, duration: 0.7, ease: 'power3.out', overwrite: true })
          });

          // The 3D field follows the page
          ScrollTrigger.create({
            trigger: zoneRef.current,
            start: 'top top',
            end: 'bottom bottom',
            onUpdate: (self) => { progress.current = self.progress; }
          });
        }, rootRef);

        const refresh = () => ScrollTrigger.refresh();
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(refresh);
        window.addEventListener('load', refresh, { once: true });
      })
      .catch(() => { if (!cancelled) setMotionFailed(true); });

    return () => {
      cancelled = true;
      if (ctx) ctx.revert();
      if (ScrollTriggerRef) ScrollTriggerRef.getAll().forEach((s) => s.kill());
      progress.current = 0;
    };
  }, [motion]);

  const onSceneReady = useCallback(() => setSceneReady(true), []);
  const onSceneFail = useCallback(() => { setSceneFailed(true); setSceneReady(false); }, []);

  const goRoles = () => scrollToId('roles-section', reduced);
  const goHow = (e) => { e.preventDefault(); scrollToId('features', reduced); };
  const goRolesLink = (e) => { e.preventDefault(); goRoles(); };

  return (
    <div
      ref={rootRef}
      className="l3"
      data-motion={motion ? 'on' : 'off'}
      data-scene={sceneReady ? 'on' : 'off'}
    >
      <a className="l3-skip" href="#roles-section" onClick={goRolesLink}>{t('l3.skip')}</a>
      <div ref={sentinelRef} className="l3-sentinel" aria-hidden="true" />

      <header className={`l3-header ${scrolled ? 'is-solid' : ''}`}>
        <div className="l3-header-inner">
          <div className="l3-logo"><Sprout size={26} aria-hidden="true" /> AgriLoop</div>
          <nav className="l3-nav" aria-label="Main">
            <a href="#features" onClick={goHow}>{t('l3.nav.how')}</a>
            <a href="#roles-section" onClick={goRolesLink}>{t('l3.nav.roles')}</a>
          </nav>
          <div className="l3-header-actions">
            <LanguageSelect className="l3-lang" />
            <button type="button" className="l3-btn l3-btn-ghost" onClick={() => onGetStarted('LOGIN')}>{t('l3.login')}</button>
            <button type="button" className="l3-btn l3-btn-solid l3-hide-sm" onClick={goRoles}>{t('l3.getStarted')}</button>
          </div>
        </div>
      </header>

      <main>
        {/* Hero, stats and the pinned story share one zone so the 3D field can stay behind all three */}
        <div ref={zoneRef} className="l3-zone">
          <div className="l3-scene" aria-hidden="true">
            {wantScene && sceneArmed && (
              <Suspense fallback={null}>
                <LandingScene progress={progress} onReady={onSceneReady} onFail={onSceneFail} />
              </Suspense>
            )}
          </div>

          <section ref={heroRef} className="l3-hero" aria-labelledby="l3-hero-title">
            <img
              className="l3-hero-photo"
              src="/premium_landscape.webp"
              alt={t('l3.hero.imgAlt')}
              fetchpriority="high"
              decoding="async"
            />
            <div className="l3-leaves" aria-hidden="true">
              {[
                ['6%', '0s', '13s', '34px'], ['18%', '5s', '16s', '-26px'], ['34%', '9s', '12s', '22px'],
                ['66%', '3s', '15s', '-30px'], ['82%', '7s', '14s', '28px'], ['92%', '1s', '17s', '-20px']
              ].map(([left, delay, dur, sway], i) => (
                <span key={i} className={`l3-leaf ${i > 2 ? 'l3-leaf-lg' : ''}`} style={{ left, '--delay': delay, '--dur': dur, '--sway': sway }} />
              ))}
            </div>
            <div className="l3-hero-copy">
              <h1 id="l3-hero-title">{t('l3.hero.title')}</h1>
              <p>{t('l3.hero.sub')}</p>
              <button type="button" className="l3-btn l3-btn-solid l3-btn-lg" onClick={goRoles}>
                {t('l3.hero.cta')} <ArrowRight size={20} aria-hidden="true" />
              </button>
            </div>
            <div className="l3-hero-hint" aria-hidden="true"><ArrowDown size={18} /> {t('l3.hero.scroll')}</div>
          </section>

          {stats && (
            <section className="l3-stats-wrap" aria-label={t('l3.stats.label')}>
              <div className="l3-stats">
                <div className="l3-stat">
                  <div className="l3-stat-val">{stats.farmers.toLocaleString('en-IN')}</div>
                  <div className="l3-stat-label"><Users size={16} aria-hidden="true" /> {t('l3.stats.farmers')}</div>
                </div>
                <div className="l3-stat">
                  <div className="l3-stat-val">{stats.procurementCenters}</div>
                  <div className="l3-stat-label"><Globe size={16} aria-hidden="true" /> {t('l3.stats.centres')}</div>
                </div>
                <div className="l3-stat">
                  <div className="l3-stat-val">{stats.tonnesProcured.toLocaleString('en-IN')} t</div>
                  <div className="l3-stat-label"><TrendingUp size={16} aria-hidden="true" /> {t('l3.stats.tonnes')}</div>
                </div>
              </div>
            </section>
          )}

          <section id="features" className="l3-story-wrap" aria-labelledby="l3-story-title">
            <div ref={storyRef} className="l3-story">
            <div className="l3-story-head">
              <h2 id="l3-story-title">{t('l3.story.title')}</h2>
              <p>{t('l3.story.sub')}</p>
            </div>
            <div className="l3-panels">
              {FEATURES.map((f, i) => {
                const Icon = f.icon;
                return (
                  <article key={f.id} className={`l3-panel ${i === active ? 'is-active' : ''}`}>
                    <div className="l3-panel-icon" aria-hidden="true"><Icon size={34} /></div>
                    <div className="l3-panel-text">
                      <span className="l3-tag">{t(`l3.${f.id}.tag`)}</span>
                      <h3>{t(`l3.${f.id}.title`)}</h3>
                      <p>{t(`l3.${f.id}.body`)}</p>
                      <ol className="l3-steps">
                        {[1, 2, 3].map((s) => (
                          <li key={s} className="l3-step"><span className="l3-step-n" aria-hidden="true">{s}</span>{t(`l3.${f.id}.s${s}`)}</li>
                        ))}
                      </ol>
                    </div>
                  </article>
                );
              })}
            </div>
            <div className="l3-dots" role="img" aria-label={t('l3.story.progress', { n: active + 1, total: FEATURES.length })}>
              {FEATURES.map((f, i) => <span key={f.id} className={`l3-dot ${i === active ? 'is-active' : ''} ${i < active ? 'is-done' : ''}`} />)}
            </div>
            </div>
          </section>
        </div>

        <section id="roles-section" ref={rolesRef} className="l3-roles" aria-labelledby="l3-roles-title">
          <div className="l3-roles-head">
            <h2 id="l3-roles-title">{t('l3.roles.title')}</h2>
            <p>{t('l3.roles.sub')}</p>
          </div>
          <ul className="l3-roles-grid">
            {ROLES.map((r) => (
              <li key={r.key} className="l3-role">
                <button type="button" className="l3-role-card" onClick={() => onGetStarted(r.id)}>
                  <span className="l3-role-img">
                    <img src={r.image} alt="" loading="lazy" decoding="async" width="400" height="400" />
                  </span>
                  <span className="l3-role-title">{t(`l3.role.${r.key}.t`)}</span>
                  <span className="l3-role-desc">{t(`l3.role.${r.key}.d`)}</span>
                  <span className="l3-btn l3-btn-solid l3-role-btn">{t(`l3.role.${r.key}.b`)} <ArrowRight size={18} aria-hidden="true" /></span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      </main>

      <footer className="l3-footer">
        <div className="l3-footer-top">
          <div className="l3-footer-brand">
            <div className="l3-logo"><Sprout size={26} aria-hidden="true" /> AgriLoop</div>
            <p>{t('l3.footer.blurb')}</p>
            <button type="button" className="l3-btn l3-btn-solid" onClick={goRoles}>{t('l3.getStarted')}</button>
          </div>
          <div className="l3-footer-links">
            <h2>{t('l3.footer.explore')}</h2>
            <ul>
              <li><a href="#features" onClick={goHow}>{t('l3.nav.how')}</a></li>
              <li><a href="#roles-section" onClick={goRolesLink}>{t('l3.nav.roles')}</a></li>
            </ul>
          </div>
          <div className="l3-footer-links">
            <h2>{t('l3.footer.helplines')}</h2>
            <ul>
              <li>{t('l3.footer.kcc')}: <a href="tel:18001801551">1800-180-1551</a></li>
              <li>{t('l3.footer.kvk')}</li>
            </ul>
          </div>
        </div>
        <div className="l3-footer-copy">{t('l3.footer.copy')}</div>
        <div className="l3-footer-image">
          <img src="/footer_landscape_hd.webp" alt={t('l3.footer.imgAlt')} loading="lazy" decoding="async" />
        </div>
      </footer>
    </div>
  );
};
