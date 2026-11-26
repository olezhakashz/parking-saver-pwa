// views/find.js
// Screen 2 - Find My Car.
// Week 8: it follows your GPS position while you walk and shows
// how far away the car is and in which direction.
// The arrow itself starts turning next week (compass).

import { navigate } from '../router.js';
import { getActiveSpot, updateSpot } from '../db.js';
import {
  watchPosition,
  distanceMeters,
  bearingDegrees,
  directionName,
  formatDistance,
  geoErrorMessage,
} from '../geo.js';

// closer than this and I just say "you're there"
const NEAR_METERS = 15;

// the function that stops the GPS watch, so I can call it when you leave
let stopWatching = null;
let photoUrl = null; // temporary link for the car photo

/**
 * Draws the Find My Car screen.
 * @param {HTMLElement} container - the <main> element
 */
export async function render(container) {
  cleanUp();
  container.innerHTML = `<section class="card center"><p class="muted">Loading…</p></section>`;

  // when you leave this screen, stop the GPS. watchPosition keeps the GPS
  // chip busy and that drains the battery really fast
  window.addEventListener('hashchange', cleanUp, { once: true });

  const spot = await getActiveSpot();

  // same trick as on the Save screen: if you already left, don't draw
  if (window.location.hash !== '#/find') return;

  const card = container.querySelector('.card');
  if (spot) {
    showCar(card, spot);
  } else {
    showNoCar(card);
  }
}

/**
 * Stops the GPS and frees the photo memory.
 */
function cleanUp() {
  if (stopWatching) stopWatching();
  stopWatching = null;
  if (photoUrl) URL.revokeObjectURL(photoUrl);
  photoUrl = null;
}

/**
 * Nothing to find: no car is saved right now.
 * @param {HTMLElement} card
 */
function showNoCar(card) {
  card.innerHTML = `
    <h2>Find my car</h2>
    <div class="empty-icon" aria-hidden="true">🚗</div>
    <p class="muted">You haven't saved a parking spot yet.</p>
    <a href="#/save" class="btn btn-primary">Save my spot</a>
  `;
}

/**
 * The main view: distance, direction and the "I found my car" button.
 * @param {HTMLElement} card
 * @param {object} spot - the active spot from the database
 */
function showCar(card, spot) {
  const time = new Date(spot.savedAt).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
  if (spot.photo) photoUrl = URL.createObjectURL(spot.photo);

  card.innerHTML = `
    <h2>Find my car</h2>

    <!-- this arrow will turn toward the car once the compass works (week 9) -->
    <div class="compass" aria-hidden="true">⬆️</div>

    <!-- aria-live: screen readers read the new distance when it changes.
         "polite" waits until they finish talking, so it doesn't spam -->
    <p id="distance" class="distance" aria-live="polite">… m</p>
    <p id="direction" class="muted">📡 Finding your location…</p>
    <p id="accuracy" class="accuracy"></p>

    <div class="car-info">
      ${photoUrl ? `<img class="car-thumb" src="${photoUrl}" alt="Photo of the parking spot">` : ''}
      <div>
        <p class="car-info-time">Parked at ${time}</p>
        <p class="spot-note"></p>
      </div>
    </div>

    <button id="found-btn" class="btn btn-primary btn-big" type="button">
      ✅ I found my car
    </button>
  `;

  // textContent again, so the note can never run as code
  card.querySelector('.spot-note').textContent = spot.note || '';

  card.querySelector('#found-btn').addEventListener('click', () => handleFound(card, spot));

  // start following you. every new position updates the numbers
  stopWatching = watchPosition(
    (me) => updateDistance(card, me, spot),
    (error) => {
      card.querySelector('#direction').textContent = geoErrorMessage(error);
      card.querySelector('#direction').classList.add('status-error');
    },
  );
}

/**
 * Runs every time the GPS gives a new position.
 * @param {HTMLElement} card
 * @param {{lat: number, lng: number, accuracy: number}} me - where you are
 * @param {object} spot - where the car is
 */
function updateDistance(card, me, spot) {
  const meters = distanceMeters(me, spot);
  const bearing = bearingDegrees(me, spot);

  const directionEl = card.querySelector('#direction');
  directionEl.classList.remove('status-error'); // in case there was an error before

  card.querySelector('#distance').textContent = formatDistance(meters);

  // GPS is never exact. if the distance is smaller than the error
  // (accuracy), the direction is basically random, so I don't show it
  if (meters < Math.max(NEAR_METERS, me.accuracy)) {
    directionEl.textContent = "🎉 You're right next to your car. Look around!";
  } else {
    directionEl.textContent = `Your car is to the ${directionName(bearing)} of you.`;
  }

  card.querySelector('#accuracy').textContent = `GPS accuracy: ±${me.accuracy} m`;
}

/**
 * "I found my car": the spot stops being active and goes to History.
 * @param {HTMLElement} card
 * @param {object} spot
 */
async function handleFound(card, spot) {
  card.querySelector('#found-btn').disabled = true;

  spot.active = false;
  spot.foundAt = Date.now(); // History uses this to show how long you were parked

  try {
    await updateSpot(spot);
  } catch (error) {
    console.error(error);
    card.querySelector('#found-btn').disabled = false;
    return;
  }

  navigator.vibrate?.(100);
  navigate('/history');
}
