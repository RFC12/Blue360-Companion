'use strict';
/* Descargas HTTP(S) sencillas con redirecciones, limite de tiempo y progreso. Solo se usan en el proceso principal. */
const http = require('node:http');
const https = require('node:https');

const UA = 'Blue360-Companion (+https://github.com/RFC12/Blue360-Companion)';

function nodeGet(url, { onProgress, timeout = 20000, redirects = 6, headers = {}, maxBytes = 1024 * 1024 * 1024 } = {}) {
  return new Promise((resolve, reject) => {
    const mod = url.startsWith('https:') ? https : http;
    const req = mod.get(url, { headers: { 'User-Agent': UA, ...headers } }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume();
        if (redirects <= 0) return reject(new Error('Demasiadas redirecciones'));
        const next = new URL(res.headers.location, url).toString();
        return resolve(nodeGet(next, { onProgress, timeout, redirects: redirects - 1, headers, maxBytes }));
      }
      if (res.statusCode !== 200) {
        res.resume();
        const e = new Error(`${new URL(url).host} respondio ${res.statusCode}`);
        e.status = res.statusCode;
        return reject(e);
      }
      const total = Number(res.headers['content-length']) || 0;
      const chunks = [];
      let got = 0;
      res.on('data', (c) => {
        chunks.push(c);
        got += c.length;
        if (got > maxBytes) req.destroy(new Error('La descarga es mas grande de lo esperado'));
        if (onProgress) onProgress(total ? got / total : 0, got, total);
      });
      res.on('end', () => resolve(Buffer.concat(chunks)));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.setTimeout(timeout, () => req.destroy(new Error(`Sin respuesta de ${new URL(url).host}`)));
  });
}

/*
 * Transporte intercambiable: en Windows se usa Node (https); en Android la app pone el suyo (CapacitorHttp,
 * la pila HTTP de Android con sus certificados actualizados) para no depender del Node 18 de nodejs-mobile.
 */
let transport = null;
function setTransport(fn) { transport = fn; }
function getBuffer(url, opts = {}) {
  return transport ? transport(url, { ...opts, headers: { 'User-Agent': UA, ...(opts.headers || {}) } }) : nodeGet(url, opts);
}

async function getJson(url, opts) {
  const buf = await getBuffer(url, { ...opts, headers: { Accept: 'application/json', ...(opts && opts.headers) } });
  return JSON.parse(buf.toString('utf8'));
}

module.exports = { getBuffer, getJson, setTransport, UA };
