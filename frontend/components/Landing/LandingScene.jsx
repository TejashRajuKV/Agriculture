import React, { useEffect, useRef } from 'react';
import {
  WebGLRenderer, Scene, PerspectiveCamera, Color, Fog, HemisphereLight, DirectionalLight,
  PlaneGeometry, BoxGeometry, CylinderGeometry, SphereGeometry, BufferGeometry, Float32BufferAttribute,
  MeshLambertMaterial, MeshBasicMaterial, PointsMaterial, InstancedMesh, Mesh, Points, Object3D
} from 'three';

// The 3D field behind the landing page. It is loaded lazily (see Landing3D.jsx), so the three.js code
// is never downloaded by people who are logged in, by phones without WebGL, or by anyone who asked
// for reduced motion. `progress.current` (0 to 1) is written by the page's scroll code and drives the
// camera, which flies down the farm track as you scroll.

const SKY = [new Color('#f7e9cc'), new Color('#cfe8ee'), new Color('#f4d3a0')]; // dawn, day, evening
const GROUND_A = new Color('#8dbb64');
const GROUND_B = new Color('#a89a4d');
const mixSky = (p, out) => {
  const k = Math.min(Math.max(p, 0), 1) * (SKY.length - 1);
  const i = Math.min(Math.floor(k), SKY.length - 2);
  return out.copy(SKY[i]).lerp(SKY[i + 1], k - i);
};

// Small seeded random so the field looks the same on every visit
const rng = (seed) => () => {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
};

const LandingScene = ({ progress, onReady, onFail }) => {
  const mountRef = useRef(null);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return undefined;

    const coarse = window.matchMedia('(pointer: coarse)').matches;
    const small = window.innerWidth < 700;
    const lowEnd = coarse || (navigator.hardwareConcurrency || 8) <= 4;

    let renderer;
    try {
      renderer = new WebGLRenderer({ antialias: !lowEnd, alpha: false, powerPreference: 'low-power' });
    } catch {
      onFail && onFail();
      return undefined;
    }
    // A high pixel ratio is the most common reason a 3D page is slow on a cheap phone
    const maxRatio = lowEnd ? 1.25 : 1.5;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxRatio));
    renderer.domElement.setAttribute('aria-hidden', 'true');
    mount.appendChild(renderer.domElement);

    const scene = new Scene();
    const sky = new Color();
    scene.background = sky;
    scene.fog = new Fog('#f7e9cc', 18, small ? 70 : 100);

    const camera = new PerspectiveCamera(small ? 68 : 54, 1, 0.1, 220);

    scene.add(new HemisphereLight('#fff3d6', '#5d7f3a', 1.35));
    const sun = new DirectionalLight('#ffe2a8', 1.6);
    sun.position.set(-30, 40, -20);
    scene.add(sun);

    const disposables = [];
    const track = (o) => { disposables.push(o); return o; };
    const rand = rng(7);
    const dummy = new Object3D();

    // Ground
    const ground = new Mesh(track(new PlaneGeometry(240, 360)), track(new MeshLambertMaterial({ color: '#8dbb64' })));
    ground.rotation.x = -Math.PI / 2;
    ground.position.z = -120;
    scene.add(ground);

    // Crop rows either side of a central farm track
    const rowCount = small ? 26 : 44;
    const rows = new InstancedMesh(track(new BoxGeometry(0.55, 0.35, 300)), track(new MeshLambertMaterial({ color: '#ffffff' })), rowCount);
    const greens = ['#6aa64e', '#78b459', '#5d9a47', '#97bb55', '#bfb25a'].map((c) => new Color(c));
    for (let i = 0; i < rowCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const n = Math.floor(i / 2);
      dummy.position.set(side * (3.2 + n * 1.35), 0.15, -110);
      dummy.updateMatrix();
      rows.setMatrixAt(i, dummy.matrix);
      rows.setColorAt(i, greens[Math.floor(rand() * greens.length)]);
    }
    scene.add(rows);

    // The track the camera follows
    const lane = new Mesh(track(new PlaneGeometry(4.2, 300)), track(new MeshLambertMaterial({ color: '#d9c28e' })));
    lane.rotation.x = -Math.PI / 2;
    lane.position.set(0, 0.03, -110);
    scene.add(lane);

    // Straw bales: the thing AgriLoop is about
    const baleCount = small ? 26 : 46;
    const bales = new InstancedMesh(track(new CylinderGeometry(0.95, 0.95, 1.4, 14)), track(new MeshLambertMaterial({ color: '#e6bf5c' })), baleCount);
    const baleSpin = [];
    for (let i = 0; i < baleCount; i++) {
      const side = rand() < 0.5 ? -1 : 1;
      const x = side * (3 + rand() * 24);
      const z = 6 - (i / baleCount) * 150 - rand() * 4;
      const ry = rand() * Math.PI;
      baleSpin.push({ x, z, ry, ph: rand() * 6.28 });
      dummy.position.set(x, 0.95, z);
      dummy.rotation.set(0, ry, Math.PI / 2);
      dummy.updateMatrix();
      bales.setMatrixAt(i, dummy.matrix);
    }
    scene.add(bales);

    // Distant hills give the scene depth
    const hillMat = track(new MeshLambertMaterial({ color: '#6c9a58' }));
    const hillGeo = track(new SphereGeometry(1, 20, 12));
    for (let i = 0; i < 9; i++) {
      const hill = new Mesh(hillGeo, hillMat);
      const w = 30 + rand() * 40;
      hill.scale.set(w, 8 + rand() * 12, 18 + rand() * 14);
      hill.position.set(-110 + i * 28 + rand() * 10, -2, -170 - rand() * 25);
      scene.add(hill);
    }

    // Sun
    const sunBall = new Mesh(track(new SphereGeometry(7, 20, 14)), track(new MeshBasicMaterial({ color: '#ffd98a', fog: false })));
    sunBall.position.set(-34, 26, -190);
    scene.add(sunBall);

    // Drifting pollen and straw dust for parallax
    const dustCount = small ? 90 : 180;
    const dustPos = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      dustPos[i * 3] = (rand() - 0.5) * 50;
      dustPos[i * 3 + 1] = 0.5 + rand() * 12;
      dustPos[i * 3 + 2] = 10 - rand() * 150;
    }
    const dustGeo = track(new BufferGeometry());
    dustGeo.setAttribute('position', new Float32BufferAttribute(dustPos, 3));
    const dust = new Points(dustGeo, track(new PointsMaterial({ color: '#fff6d8', size: 0.22, transparent: true, opacity: 0.8, depthWrite: false })));
    scene.add(dust);

    // Sizing follows the container, never the window, so nothing shifts when a phone toolbar hides
    const resize = () => {
      const w = mount.clientWidth || 1;
      const h = mount.clientHeight || 1;
      renderer.setSize(w, h, false);
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(mount);

    // Mouse parallax on desktop only
    const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
    const onMove = (e) => {
      pointer.tx = (e.clientX / window.innerWidth - 0.5) * 2;
      pointer.ty = (e.clientY / window.innerHeight - 0.5) * 2;
    };
    if (!coarse) window.addEventListener('pointermove', onMove, { passive: true });

    // Render loop: paused while the tab is hidden or the scene is scrolled off screen
    let raf = 0;
    let running = false;
    let visible = true;
    let last = 0;
    let smooth = progress.current || 0;
    const frameGap = lowEnd ? 1000 / 30 : 1000 / 60;
    const tmp = new Color();

    const frame = (now) => {
      raf = requestAnimationFrame(frame);
      if (now - last < frameGap - 2) return;
      const dt = Math.min((now - last) / 1000, 0.1);
      last = now;
      const t = now / 1000;

      smooth += (progress.current - smooth) * Math.min(1, dt * 5);
      pointer.x += (pointer.tx - pointer.x) * Math.min(1, dt * 3);
      pointer.y += (pointer.ty - pointer.y) * Math.min(1, dt * 3);

      const p = smooth;
      const z = 14 - p * 118;
      camera.position.set(Math.sin(p * 6.28) * 1.6 + pointer.x * 0.9, 3.4 - p * 1.1 - pointer.y * 0.35, z);
      camera.lookAt(Math.sin(p * 6.28 + 0.6) * 2.5, 3.9 + pointer.y * -0.3, z - 24);
      camera.rotation.z += Math.sin(p * 9) * 0.03; // a little roll while flying

      mixSky(p, sky);
      scene.fog.color.copy(sky);
      sunBall.position.y = 26 + p * -8;
      sun.intensity = 1.6 - p * 0.35;
      tmp.copy(GROUND_A).lerp(GROUND_B, p * 0.55);
      ground.material.color.copy(tmp);

      // Bales bob gently, as if on a breeze
      for (let i = 0; i < baleCount; i += 1) {
        const b = baleSpin[i];
        dummy.position.set(b.x, 0.95 + Math.sin(t * 0.9 + b.ph) * 0.12, b.z);
        dummy.rotation.set(0, b.ry + Math.sin(t * 0.4 + b.ph) * 0.1, Math.PI / 2);
        dummy.updateMatrix();
        bales.setMatrixAt(i, dummy.matrix);
      }
      bales.instanceMatrix.needsUpdate = true;
      dust.rotation.y = t * 0.02;
      dust.position.y = Math.sin(t * 0.3) * 0.4;

      renderer.render(scene, camera);
    };

    const start = () => {
      if (running || !visible || document.hidden) return;
      running = true;
      last = 0;
      raf = requestAnimationFrame(frame);
    };
    const stop = () => {
      running = false;
      cancelAnimationFrame(raf);
    };
    const onVisibility = () => (document.hidden ? stop() : start());
    document.addEventListener('visibilitychange', onVisibility);

    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) start(); else stop();
    });
    io.observe(mount);

    const onLost = (e) => { e.preventDefault(); stop(); onFail && onFail(); };
    renderer.domElement.addEventListener('webglcontextlost', onLost);

    // First frame, then tell the page so it can fade the canvas in
    renderer.render(scene, camera);
    start();
    onReady && onReady();

    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pointermove', onMove);
      renderer.domElement.removeEventListener('webglcontextlost', onLost);
      io.disconnect();
      ro.disconnect();
      disposables.forEach((d) => d.dispose && d.dispose());
      rows.dispose();
      bales.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      if (renderer.domElement.parentNode === mount) mount.removeChild(renderer.domElement);
    };
  }, [progress, onReady, onFail]);

  return <div ref={mountRef} className="l3-scene-mount" />;
};

export default LandingScene;
