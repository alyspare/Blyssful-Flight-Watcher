// Frontier search links. Shared by the scraper; the board builds the same links in the browser.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// 2026-12-15 -> "Dec 15, 2026", the date format Frontier's search links use.
export function frontierDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return `${MONTHS[m - 1]} ${String(d).padStart(2, '0')}, ${y}`;
}

export function searchUrl(origin, destination, iso) {
  const params = new URLSearchParams({ o1: origin, d1: destination, dd1: frontierDate(iso), ADT: '1', mon: 'true', promo: '' });
  return `https://booking.flyfrontier.com/Flight/InternalSelect?${params.toString()}`;
}
