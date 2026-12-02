// views/find.js
// Screen 2 - Find My Car.
// Week 8: it follows your GPS position while you walk and shows
// how far away the car is and in which direction.
// Week 9: the compass. The arrow turns and points at the car.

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
import {
  startCompass,
  compassNeedsPermission,
  requestCompassPermission,
  shortestRotation,
} from '../compass.js';

// closer than this and I just say "you're there"
const NEAR_METERS = 15;

// worse than this and it's not real GPS. laptops have no GPS chip, so the
// browser guesses from Wi-Fi or the internet address (often ±10 km!)
const WEAK_ACCURACY = 100;

// the function that stops the GPS watch, so I can call it when you leave
let stopWatching = null;
let photoUrl = null; // temporary link for the car photo

// week 9: the compass
let stopCompass = null; // stops the compass listener, like stopWatching
let bearing = null; // direction from you to the car (from GPS), 0-360
let heading = null; // direction the phone is facing (from the compass), 0-360
let arrowAngle = 0; // the angle the arrow is turned right now
let isNear = false; // true when you're right next to the car
let weakSignal = false; // true when the location is only a rough guess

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
  if (stopCompass) stopCompass();
  stopCompass = null;
  // reset, so old numbers from the last visit are never used
  bearing = null;
  heading = null;
  arrowAngle = 0;
  isNear = false;
  weakSignal = false;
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

    <!-- week 9: the arrow turns toward the car. it starts faded ("waiting")
         until we know both the GPS position and the compass heading -->
    <div class="compass waiting" aria-hidden="true">
      <svg class="compass-arrow" viewBox="0 0 100 100" width="140" height="140">
        <circle cx="50" cy="50" r="46" class="compass-ring" />
        <path d="M50 12 L74 80 L50 66 L26 80 Z" class="compass-needle" />
      </svg>
    </div>
    <p id="compass-status" class="compass-status"></p>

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

  setUpCompass(card);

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
  bearing = bearingDegrees(me, spot); // saved for the arrow (week 9)

  const directionEl = card.querySelector('#direction');
  directionEl.classList.remove('status-error'); // in case there was an error before

  card.querySelector('#distance').textContent = formatDistance(meters);

  const weak = me.accuracy > WEAK_ACCURACY;

  // GPS is never exact. if the distance is smaller than the error
  // (accuracy), the direction is basically random, so I don't show it.
  // with a weak signal I can't say you're next to the car at all
  isNear = !weak && meters < Math.max(NEAR_METERS, me.accuracy);
  if (weak) {
    directionEl.textContent =
      '📡 Your location is only a rough guess right now. Go outside or try on a phone with GPS.';
  } else if (isNear) {
    directionEl.textContent = "🎉 You're right next to your car. Look around!";
  } else {
    directionEl.textContent = `Your car is to the ${directionName(bearing)} of you.`;
  }

  // formatDistance, so 10000 m shows as "10.0 km"
  const accuracyEl = card.querySelector('#accuracy');
  accuracyEl.textContent = weak
    ? `Weak signal: ±${formatDistance(me.accuracy)}`
    : `GPS accuracy: ±${formatDistance(me.accuracy)}`;
  accuracyEl.classList.toggle('status-error', weak);

  // the arrow isn't trustworthy with a weak signal, so it stays faded
  weakSignal = weak;

  updateArrow(card);
}

/**
 * Week 9: starts the compass.
 * On iPhone (and new Chrome versions) there is DeviceOrientationEvent.requestPermission,
 * and Safari only lets us call it after a tap, so I also show an
 * "Enable compass" button. Android phones send the compass right away,
 * and then the button disappears by itself.
 * @param {HTMLElement} card
 */
function setUpCompass(card) {
  startListening(card, false);

  if (!compassNeedsPermission()) return;

  const status = card.querySelector('#compass-status');
  status.innerHTML = `
    <button id="compass-btn" class="btn btn-secondary" type="button">
      🧭 Enable compass
    </button>
  `;
  status.querySelector('#compass-btn').addEventListener('click', async () => {
    const allowed = await requestCompassPermission();
    if (!allowed) {
      showNoCompass(card, 'Compass access was denied. You can still use the distance and direction.');
      return;
    }
    status.textContent = '';
    // start again, so the 3 second "no compass" timer starts from now
    if (stopCompass) stopCompass();
    startListening(card, true);
  });
}

/**
 * Listens to the compass and turns the arrow on every new heading.
 * @param {HTMLElement} card
 * @param {boolean} asked - true if the user already tapped "Enable compass"
 */
function startListening(card, asked) {
  stopCompass = startCompass(
    (newHeading) => {
      // the compass works, so the "Enable compass" button isn't needed
      if (heading === null) card.querySelector('#compass-status').textContent = '';
      heading = newHeading;
      updateArrow(card);
    },
    () => {
      // nothing came in. if the button is still waiting for a tap,
      // the permission is probably the reason, so I keep the button
      if (compassNeedsPermission() && !asked) return;
      showNoCompass(card, 'This device has no compass. Use the distance and direction below.');
    },
  );
}

/**
 * No compass (most laptops) or no permission: hide the arrow, explain why.
 * @param {HTMLElement} card
 * @param {string} message
 */
function showNoCompass(card, message) {
  card.querySelector('.compass').hidden = true;
  card.querySelector('#compass-status').textContent = `🧭 ${message}`;
}

/**
 * Turns the arrow so it points at the car.
 * Runs on every new GPS position AND on every new compass heading.
 *
 * The bearing says where the car is (from north).
 * The heading says where the phone is facing (from north).
 * So, from the top of the screen, the car is (bearing - heading) degrees away.
 * Example: car is east (90), phone faces east (90) -> 0, arrow points straight up.
 * @param {HTMLElement} card
 */
function updateArrow(card) {
  const compass = card.querySelector('.compass');

  // I need both numbers. until then the arrow stays faded
  const ready = bearing !== null && heading !== null && !weakSignal;
  compass.classList.toggle('waiting', !ready);

  // right next to the car the direction is just GPS noise (week 8)
  compass.classList.toggle('near', isNear);

  if (!ready) return;

  arrowAngle = shortestRotation(arrowAngle, bearing - heading);
  card.querySelector('.compass-arrow').style.transform = `rotate(${arrowAngle}deg)`;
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
