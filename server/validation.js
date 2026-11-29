export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export function fail(status, message) { throw new HttpError(status, message); }
export function text(value, min = 1, max = 240) {
  if (typeof value !== 'string' || value.trim().length < min || value.trim().length > max) {
    fail(400, 'Check the required fields and their lengths.');
  }
  return value.trim();
}
export function choice(value, options) {
  if (!options.includes(value)) fail(400, 'Invalid selection.');
  return value;
}
export function identifier(value) {
  if (!/^[1-9]\d{0,9}$/.test(String(value)) || Number(value) > 2147483647) fail(400, 'Invalid record identifier.');
  return Number(value);
}
export function permit(user, ...roles) {
  if (!roles.includes(user.role)) fail(403, 'Permission denied.');
}
export function boolean(value, fallback = false) {
  if (value === undefined) return fallback;
  if (typeof value !== 'boolean') fail(400, 'Use a boolean value.');
  return value;
}
