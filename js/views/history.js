// views/history.js
// Screen 3 - all your parking spots, newest first (week 7).
// Every spot is a card with its photo, date and note.
// You can open a card to see the details, or delete it.

import { getAllSpots, deleteSpot } from '../db.js';

// every photo needs a temporary blob: link. I keep them all here
// so I can free the memory when you leave the screen
let photoUrls = [];

/**
 * Draws the History screen.
 * @param {HTMLElement} container - the <main> element
 */
export async function render(container) {
  cleanUp();
  container.innerHTML = `<section class="card center"><p class="muted">Loading…</p></section>`;
  window.addEventListener('hashchange', cleanUp, { once: true });

  let spots = [];
  try {
    spots = await getAllSpots(); // already newest first (see db.js)
  } catch (error) {
    console.error('Could not read the history', error);
  }

  // you might have left the screen while the database was reading
  if (window.location.hash !== '#/history') return;

  if (spots.length === 0) {
    showEmpty(container);
    return;
  }

  container.innerHTML = `
    <div class="history-head">
      <h2>History</h2>
      <p class="muted" id="spot-count"></p>
    </div>
    <div class="spot-grid"></div>

    <!-- <dialog> is a built-in popup. showModal() opens it on top of everything,
         dims the page behind it and the Esc / back key closes it -->
    <dialog id="spot-dialog" class="spot-dialog"></dialog>
  `;

  const grid = container.querySelector('.spot-grid');
  spots.forEach((spot) => grid.append(createSpotCard(container, spot)));
  updateCount(container);
}

/**
 * Frees the memory of all photo links.
 */
function cleanUp() {
  photoUrls.forEach((url) => URL.revokeObjectURL(url));
  photoUrls = [];
}

/**
 * No spots at all (or you deleted the last one).
 * @param {HTMLElement} container
 */
function showEmpty(container) {
  container.innerHTML = `
    <section class="card center">
      <h2>History</h2>
      <div class="empty-icon" aria-hidden="true">🅿️</div>
      <p class="muted">No parking spots yet.</p>
      <!-- normal link, the router catches the # change so no JS needed -->
      <a href="#/save" class="btn btn-primary">Save your first spot</a>
    </section>
  `;
}

/**
 * "3 spots" under the title.
 * @param {HTMLElement} container
 */
function updateCount(container) {
  const count = container.querySelectorAll('.spot-card').length;
  container.querySelector('#spot-count').textContent =
    count === 1 ? '1 spot' : `${count} spots`;
}

/**
 * Makes a blob: link for a photo and remembers it so it gets freed later.
 * @param {Blob|null} blob
 * @returns {string|null}
 */
function makePhotoUrl(blob) {
  if (!blob) return null;
  const url = URL.createObjectURL(blob);
  photoUrls.push(url);
  return url;
}

/**
 * "Mon, 24 Nov, 14:32" in the user's own language and format.
 * @param {number} timestamp
 * @returns {string}
 */
function formatDate(timestamp) {
  return new Date(timestamp).toLocaleString([], {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * "1 h 25 min" from two timestamps.
 * @param {number} from
 * @param {number} to
 * @returns {string}
 */
function formatDuration(from, to) {
  const minutes = Math.max(1, Math.round((to - from) / 60000));
  const hours = Math.floor(minutes / 60);
  if (hours === 0) return `${minutes} min`;
  return `${hours} h ${minutes % 60} min`;
}

/**
 * Builds one card for the grid.
 * @param {HTMLElement} container
 * @param {object} spot
 * @returns {HTMLElement}
 */
function createSpotCard(container, spot) {
  const url = makePhotoUrl(spot.photo);

  const card = document.createElement('article');
  card.className = 'spot-card';

  // loading="lazy": the browser only loads the photo when the card
  // scrolls into view. with a long history that's a big speed win
  card.innerHTML = `
    ${url
      ? `<img class="spot-photo" src="${url}" alt="Photo of the parking spot" loading="lazy">`
      : `<div class="spot-photo spot-photo-empty" aria-hidden="true">🅿️</div>`}
    <div class="spot-body">
      ${spot.active ? '<span class="badge">🚗 Parked now</span>' : ''}
      <p class="spot-date">${formatDate(spot.savedAt)}</p>
      <p class="spot-note muted"></p>
      <div class="btn-row">
        <button class="btn btn-secondary open-btn" type="button">Open</button>
        <button class="btn btn-danger delete-btn" type="button">🗑 Delete</button>
      </div>
    </div>
  `;

  // the note is typed by the user, so textContent, never innerHTML (XSS)
  card.querySelector('.spot-note').textContent = spot.note || 'No note';

  card.querySelector('.open-btn').addEventListener('click', () => {
    openDialog(container, spot, url);
  });

  setUpDelete(container, card, spot);
  return card;
}

/**
 * Delete needs two taps: the first tap asks "Sure?", the second deletes.
 * That's safer than deleting straight away, and nicer than confirm(),
 * which freezes the whole page.
 * @param {HTMLElement} container
 * @param {HTMLElement} card
 * @param {object} spot
 */
function setUpDelete(container, card, spot) {
  const btn = card.querySelector('.delete-btn');
  let timer = null;

  btn.addEventListener('click', async () => {
    // first tap: ask. if you don't tap again in 3 seconds, it goes back
    if (!btn.classList.contains('confirm')) {
      btn.classList.add('confirm');
      btn.textContent = '🗑 Sure?';
      timer = setTimeout(() => {
        btn.classList.remove('confirm');
        btn.textContent = '🗑 Delete';
      }, 3000);
      return;
    }

    // second tap: really delete
    clearTimeout(timer);
    btn.disabled = true;
    try {
      await deleteSpot(spot.id);
    } catch (error) {
      console.error(error);
      btn.disabled = false;
      return;
    }

    card.remove();
    if (container.querySelectorAll('.spot-card').length === 0) {
      showEmpty(container);
    } else {
      updateCount(container);
    }
  });
}

/**
 * The details popup for one spot.
 * @param {HTMLElement} container
 * @param {object} spot
 * @param {string|null} url - the photo link (already made for the card)
 */
function openDialog(container, spot, url) {
  const dialog = container.querySelector('#spot-dialog');

  let status;
  if (spot.active) {
    status = `Parked for ${formatDuration(spot.savedAt, Date.now())} so far`;
  } else if (spot.foundAt) {
    status = `Parked for ${formatDuration(spot.savedAt, spot.foundAt)}`;
  } else {
    status = 'Finished';
  }

  // coordinates with 5 decimals is about 1 meter, more would be fake precision
  const lat = spot.lat.toFixed(5);
  const lng = spot.lng.toFixed(5);

  // everything sits in .dialog-inner, so a click right on the <dialog>
  // itself can only mean the dark area around it
  dialog.innerHTML = `
    <div class="dialog-inner">
    ${url ? `<img class="dialog-photo" src="${url}" alt="Photo of the parking spot">` : ''}
    <h3>${formatDate(spot.savedAt)}</h3>
    <p class="spot-note"></p>
    <ul class="detail-list">
      <li>⏱ ${status}</li>
      <li>📍 ${lat}, ${lng} <span class="muted">(±${spot.accuracy} m)</span></li>
    </ul>
    <!-- opens the spot on the OpenStreetMap website. rel="noopener" so the new
         tab can't control our page -->
    <a class="btn btn-secondary" target="_blank" rel="noopener"
       href="https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=18/${lat}/${lng}">
      🗺 Show on map
    </a>
    <button class="btn btn-primary close-btn" type="button">Close</button>
    </div>
  `;
  dialog.querySelector('.spot-note').textContent = spot.note || '';

  dialog.querySelector('.close-btn').addEventListener('click', () => dialog.close());

  // tapping the dark area outside the popup also closes it
  // (onclick instead of addEventListener, so opening the popup
  // many times doesn't pile up many listeners)
  dialog.onclick = (event) => {
    if (event.target === dialog) dialog.close();
  };

  dialog.showModal();
}
