// geo.js
// Everything about GPS lives here.
// Week 5: get your current position once (when you save the spot).
// Week 8: follow your position while you walk, and work out
// how far away the car is and in which direction.

/**
 * Asks the phone where we are right now.
 * The browser shows a "allow location?" popup the first time.
 * The original API uses callbacks, so I wrap it in a promise to use await.
 * @returns {Promise<{lat: number, lng: number, accuracy: number}>}
 */
export function getCurrentPosition() {
  return new Promise((resolve, reject) => {
    // super old browsers don't have geolocation at all
    if (!('geolocation' in navigator)) {
      reject(new Error('Your browser does not support location.'));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (position) => resolve(toSimplePosition(position)),
      (error) => reject(error),
      {
        enableHighAccuracy: true, // use real GPS, not just wifi. slower but way more exact
        timeout: 15000, // give up after 15 seconds (in garages it can take forever)
        maximumAge: 0, // don't give me an old cached position, I want where I am now
      },
    );
  });
}

/**
 * Keeps telling me where you are while you walk (week 8).
 * Unlike getCurrentPosition it doesn't stop after one answer:
 * the browser calls onUpdate again every time you move.
 * @param {(pos: {lat: number, lng: number, accuracy: number}) => void} onUpdate
 * @param {(error: GeolocationPositionError|Error) => void} onError
 * @returns {() => void} call this to stop watching (saves battery!)
 */
export function watchPosition(onUpdate, onError) {
  if (!('geolocation' in navigator)) {
    onError(new Error('Your browser does not support location.'));
    return () => {}; // nothing to stop
  }

  const watchId = navigator.geolocation.watchPosition(
    (position) => onUpdate(toSimplePosition(position)),
    onError,
    {
      enableHighAccuracy: true,
      timeout: 20000,
      maximumAge: 2000, // a position up to 2 seconds old is fine while walking
    },
  );

  // the caller doesn't need to know about watchId, it just calls stop()
  return () => navigator.geolocation.clearWatch(watchId);
}

/**
 * I only keep the 3 numbers I actually need from the browser's position.
 * @param {GeolocationPosition} position
 * @returns {{lat: number, lng: number, accuracy: number}}
 */
function toSimplePosition(position) {
  return {
    lat: position.coords.latitude,
    lng: position.coords.longitude,
    accuracy: Math.round(position.coords.accuracy), // in meters
  };
}

// helpers for the math below: the formulas work with radians, GPS gives degrees
const toRad = (deg) => (deg * Math.PI) / 180;
const toDeg = (rad) => (rad * 180) / Math.PI;

const EARTH_RADIUS = 6371000; // in meters

/**
 * Distance between two points on Earth in meters (Haversine formula).
 * The Earth is round, so I can't just use Pythagoras on lat/lng,
 * Haversine measures along the curve of the Earth.
 * @param {{lat: number, lng: number}} a
 * @param {{lat: number, lng: number}} b
 * @returns {number} meters
 */
export function distanceMeters(a, b) {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);

  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;

  return 2 * EARTH_RADIUS * Math.asin(Math.sqrt(h));
}

/**
 * Direction from point a to point b in degrees (the "bearing").
 * 0 = north, 90 = east, 180 = south, 270 = west.
 * Next week the compass arrow will use this number.
 * @param {{lat: number, lng: number}} a - you
 * @param {{lat: number, lng: number}} b - the car
 * @returns {number} 0-360
 */
export function bearingDegrees(a, b) {
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const dLng = toRad(b.lng - a.lng);

  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);

  // atan2 gives -180..180, I want 0..360
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/**
 * Turns a bearing into a word like "north-east",
 * so the direction is useful even before the compass works.
 * @param {number} bearing - 0-360
 * @returns {string}
 */
export function directionName(bearing) {
  const names = [
    'north', 'north-east', 'east', 'south-east',
    'south', 'south-west', 'west', 'north-west',
  ];
  // every name covers 45 degrees. Math.round picks the closest one,
  // so "north" is everything from 337.5 to 22.5
  const index = Math.round(bearing / 45) % 8;
  return names[index];
}

/**
 * Makes the distance easy to read: "35 m" or "1.4 km".
 * @param {number} meters
 * @returns {string}
 */
export function formatDistance(meters) {
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

/**
 * Turns a geolocation error into a sentence a normal person understands.
 * The error codes come from the Geolocation API: 1, 2 or 3.
 * @param {GeolocationPositionError|Error} error
 * @returns {string}
 */
export function geoErrorMessage(error) {
  switch (error.code) {
    case 1: // PERMISSION_DENIED
      return 'Location is blocked. Allow it in your browser settings and try again.';
    case 2: // POSITION_UNAVAILABLE
      return "Couldn't find your location. Try moving closer to the exit or a window.";
    case 3: // TIMEOUT
      return 'Finding your location took too long. Please try again.';
    default:
      return error.message || 'Something went wrong with the location.';
  }
}
