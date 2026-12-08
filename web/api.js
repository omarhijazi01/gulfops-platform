export async function request(path, body, { signal } = {}) {
  const response = await fetch('/api/' + path, {
    ...(body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    credentials: 'same-origin', signal,
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    const error = new Error(payload.error || 'The request could not be completed.');
    error.status = response.status;
    error.requestId = payload.requestId;
    throw error;
  }
  if (response.headers.get('content-type')?.includes('application/json')) return response.json();
  return response.blob();
}
export function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url; link.download = filename; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function when(value) {
  return value ? new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—';
}
export function human(value) { return String(value || '').replaceAll('_', ' '); }
