'use strict';
const $ = (s) => document.querySelector(s),
  app = $('#app'),
  body = document.body;
const esc = (v) =>
  String(v)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('"', '&quot;')
    .replaceAll('>', '&gt;');
const I = (k, w = 18) =>
  `<svg class="icon" aria-hidden="true" width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">${icons[k] || icons.file}</svg>`;
const b = (act, ic, label, show = false, cl = '', attrs = '') =>
  `<button data-a="${act}" title="${esc(label)}" aria-label="${esc(label)}" class="${cl}" ${attrs}>${ic ? I(ic) : ''}${show ? '<span>' + esc(label) + '</span>' : ''}</button>`;
let serial = 0;
function printableFolder(ic) {
  let uid = 'fold' + ++serial,
    t = true;
  return `<span class="folder real" aria-hidden="true"><svg class="backplate" viewBox="0 0 96 80" fill="none">
 <defs>
 <linearGradient id="${uid}a" x1="0" x2="0.28" y1="0" y2="1"><stop stop-color="${t ? '#fff' : '#3db4f8'}" stop-opacity="${t ? 0.47 : 1}"/><stop offset="1" stop-color="${t ? '#e7f2ff' : '#0779d1'}" stop-opacity="${t ? 0.08 : 1}"/></linearGradient>
 <linearGradient id="${uid}b" x1=".1" x2=".95" y1="0" y2=".5"><stop stop-color="#fff" stop-opacity=".85"/><stop offset=".46" stop-color="#fff" stop-opacity=".42"/><stop offset="1" stop-color="#fff" stop-opacity=".74"/></linearGradient>
 </defs>
 <path d="M3 66V12Q3 4 11 4H31Q36 4 39 7L44 11Q46 13 51 13H85Q93 13 93 21V66Q93 74 85 74H11Q3 74 3 66Z" stroke="${t ? 'url(#' + uid + 'b)' : '#137ecc'}" stroke-width="1.25" fill="url(#${uid}a)"/>
 <rect x="9" y="18" width="78" height="43" rx="4" fill="white" opacity="${t ? 0.29 : 0.65}"/>
 <rect x="7" y="21" width="82" height="44" rx="4" fill="white" opacity="${t ? 0.28 : 1}"/>
 </svg><em>${ic}</em></span>`;
}
