export function chronological(entries) {
  // ISO calendar dates, without timezone conversions. Preserve same-day order.
  return [...entries].sort((a, b) => (a.date || '9999-99-99').localeCompare(b.date || '9999-99-99'));
}

export function today(date = new Date()) {
  return [String(date.getFullYear()).padStart(4, '0'), ...[date.getMonth()+1,date.getDate()].map(n => String(n).padStart(2, '0'))].join('-');
}
