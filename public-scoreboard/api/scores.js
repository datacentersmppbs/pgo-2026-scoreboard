'use strict';

/**
 * Vercel Serverless Function: GET /api/scores
 * Membaca 1 node JSON dari Firebase Realtime Database (terkunci)
 * dan menyajikannya melalui Vercel Edge Cache (s-maxage=10).
 *
 * Environment Variables wajib di Vercel Project Settings:
 *   - FIREBASE_DB_URL     : https://nama-project-default-rtdb.asia-southeast1.firebasedatabase.app
 *   - FIREBASE_DB_SECRET  : Database Secret / Auth Token dari Firebase Console
 * Opsional:
 *   - FIREBASE_DB_NODE    : default "live_scores"
 */

function normalizeFirebaseUrl(raw) {
  let url = String(raw || '').trim().replace(/\/+$/, '');
  url = url.replace(/\.json$/i, '').replace(/\/+$/, '');
  return url;
}

function isValidFirebaseUrl(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return host.endsWith('.firebasedatabase.app') || host.endsWith('.firebaseio.com');
  } catch (_) {
    return false;
  }
}

function sanitizeNode(raw) {
  const clean = String(raw || 'live_scores').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  return clean || 'live_scores';
}

function defaultEmptyPayload() {
  return {
    version: 1,
    event_title: 'Projhis Grand Olympic 2026',
    poll_seconds: 30,
    updated_at: null,
    updated_label: 'Menunggu data pertama...',
    grades: [
      { level: 7, name: 'Kelas 7', active: false, branches: [] },
      { level: 8, name: 'Kelas 8', active: false, branches: [] },
      { level: 9, name: 'Kelas 9', active: false, branches: [] }
    ]
  };
}

module.exports = async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  const dbUrl = normalizeFirebaseUrl(process.env.FIREBASE_DB_URL);
  const dbSecret = String(process.env.FIREBASE_DB_SECRET || '').trim();
  const dbNode = sanitizeNode(process.env.FIREBASE_DB_NODE);

  if (!isValidFirebaseUrl(dbUrl) || !dbSecret) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(503).json({
      error: 'Konfigurasi server belum lengkap (FIREBASE_DB_URL / FIREBASE_DB_SECRET).'
    });
    return;
  }

  const endpoint = `${dbUrl}/${dbNode}.json?auth=${encodeURIComponent(dbSecret)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);

  try {
    const upstream = await fetch(endpoint, {
      method: 'GET',
      signal: controller.signal,
      headers: { Accept: 'application/json' }
    });

    if (!upstream.ok) {
      res.setHeader('Cache-Control', 'public, s-maxage=5, stale-while-revalidate=15');
      res.status(502).json({
        error: `Gagal mengambil data skor (HTTP ${upstream.status}).`
      });
      return;
    }

    const data = await upstream.json();
    // Cache bersama di CDN Vercel selama 10 detik: 200+ penonton hanya memukul Firebase 1x per 10 detik.
    res.setHeader('Cache-Control', 'public, s-maxage=10, stale-while-revalidate=20');

    if (!data || typeof data !== 'object') {
      res.status(200).json(defaultEmptyPayload());
      return;
    }

    res.status(200).json(data);
  } catch (err) {
    res.setHeader('Cache-Control', 'public, s-maxage=5, stale-while-revalidate=10');
    res.status(502).json({
      error: 'Koneksi ke server skor sedang sibuk. Mencoba ulang otomatis.'
    });
  } finally {
    clearTimeout(timer);
  }
};
