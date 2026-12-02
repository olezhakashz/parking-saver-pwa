// compass.js
// Week 9: which way is the phone facing? (the "heading")
//
// heading = 0 means the top of the screen points north, 90 = east, and so on.
// The Find screen already knows the bearing to the car (week 8),
// so the arrow just has to turn by (bearing - heading).
//
// Getting the heading is different on Android and iPhone:
// - Android (Chrome): the "deviceorientationabsolute" event, its alpha is
//   measured against real north. alpha goes counter-clockwise, so
//   heading = 360 - alpha.
// - iPhone (Safari): the normal "deviceorientation" event has an extra
//   webkitCompassHeading that is already a normal clockwise heading.
//   But iPhone asks for permission first, and only after a button tap.

// if no real compass value comes in this time, I say "no compass"
const NO_COMPASS_TIMEOUT = 3000;

/**
 * Does this browser want us to ask for permission first? (iPhone/iPad, iOS 13+)
 * @returns {boolean}
 */
export function compassNeedsPermission() {
  return (
    typeof DeviceOrientationEvent !== 'undefined' &&
    typeof DeviceOrientationEvent.requestPermission === 'function'
  );
}

/**
 * Asks for permission to use the compass (iPhone only).
 * IMPORTANT: Safari only allows this inside a tap handler (a "user gesture").
 * @returns {Promise<boolean>} true if allowed
 */
export async function requestCompassPermission() {
  if (!compassNeedsPermission()) return true; // Android and others don't ask
  try {
    const answer = await DeviceOrientationEvent.requestPermission();
    return answer === 'granted';
  } catch (error) {
    console.error(error);
    return false;
  }
}

/**
 * How much the screen is turned: 0 in portrait, 90 or 270 in landscape.
 * The sensor measures where the TOP OF THE PHONE points. When you hold the
 * phone sideways, the top of the screen is a different side of the phone,
 * so without this the arrow would be 90 degrees off in landscape.
 * @returns {number}
 */
function screenAngle() {
  if (screen.orientation && typeof screen.orientation.angle === 'number') {
    return screen.orientation.angle;
  }
  // older iPhones don't have screen.orientation, only window.orientation
  return window.orientation || 0;
}

/**
 * Keeps a number between 0 and 360 (for example -10 becomes 350).
 * @param {number} deg
 * @returns {number}
 */
function normalize(deg) {
  return ((deg % 360) + 360) % 360;
}

/**
 * Starts listening to the compass.
 * @param {(heading: number) => void} onHeading - called on every new heading (0-360)
 * @param {() => void} onUnavailable - called once if this device has no compass
 * @returns {() => void} call this to stop listening (saves battery, like the GPS)
 */
export function startCompass(onHeading, onUnavailable) {
  // no orientation events at all (some desktop browsers)
  if (typeof DeviceOrientationEvent === 'undefined') {
    onUnavailable();
    return () => {};
  }

  // Android Chrome has a special event that is always relative to north.
  // everything else (iPhone) uses the normal one
  const eventName =
    'ondeviceorientationabsolute' in window
      ? 'deviceorientationabsolute'
      : 'deviceorientation';

  let gotValue = false;

  /**
   * Runs many times per second while the phone moves.
   * @param {DeviceOrientationEvent} event
   */
  function handleOrientation(event) {
    let heading = null;

    if (typeof event.webkitCompassHeading === 'number') {
      // iPhone: already a clockwise heading from north
      heading = event.webkitCompassHeading;
    } else if (event.absolute && typeof event.alpha === 'number') {
      // Android: alpha is counter-clockwise, so I flip it
      heading = 360 - event.alpha;
    }

    // laptops often send one event with alpha = null. that's not a compass
    if (heading === null) return;

    gotValue = true;
    onHeading(normalize(heading + screenAngle()));
  }

  window.addEventListener(eventName, handleOrientation);

  // if nothing useful came in after 3 seconds, there's no compass
  const timer = setTimeout(() => {
    if (!gotValue) onUnavailable();
  }, NO_COMPASS_TIMEOUT);

  return () => {
    clearTimeout(timer);
    window.removeEventListener(eventName, handleOrientation);
  };
}

/**
 * Makes the arrow turn the short way.
 * Problem: going from 350 to 10 degrees, CSS would spin the arrow 340 degrees
 * backwards. So I keep adding the smallest change (-180..180) to the old angle.
 * The result can be bigger than 360, CSS doesn't care.
 * @param {number} oldAngle - the angle the arrow has now
 * @param {number} target - where it should point (0-360)
 * @returns {number} the new angle to use in rotate()
 */
export function shortestRotation(oldAngle, target) {
  const diff = normalize(target - oldAngle + 180) - 180; // -180..180
  return oldAngle + diff;
}
