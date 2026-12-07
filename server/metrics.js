// Map keeps user-defined labels separate from JavaScript object properties.
export function groupCounts(items, key) {
  const counts = new Map();
  for (const item of items) {
    const label = item[key] || 'Unassigned';
    counts.set(label, (counts.get(label) || 0) + 1);
  }
  return Array.from(counts, ([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count);
}
