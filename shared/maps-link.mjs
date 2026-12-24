export const mapsLinkMessage = 'Enter a Google Maps location link, such as a maps.app.goo.gl share link.';

export function isMapsLink(value) {
  const text = value.trim();
  if (!/^https?:\/\//i.test(text) || /[\s\\]/u.test(text) || text.length > 500) return false;
  let url;
  try {
    url = new URL(text);
  } catch {
    return false;
  }
  if (url.username || url.password || url.port) return false;
  const { hostname, pathname, searchParams } = url;
  if (hostname === 'maps.app.goo.gl') return /^\/[a-z\d_-]+\/?$/i.test(pathname);
  if (hostname === 'goo.gl') return /^\/maps\/[a-z\d_-]+\/?$/i.test(pathname);
  if (!/^(?:(?:www|maps)\.)?google\.(?:com|com\.eg|co\.uk|co\.in|com\.au|ca|de|fr|it|es|ae|com\.sa)$/i.test(hostname)) return false;
  const hasLocation = ['q', 'query', 'destination', 'll', 'cid', 'query_place_id']
    .some(key => searchParams.get(key)?.trim());
  if (hostname.startsWith('maps.') && pathname === '/') return hasLocation;
  if (!/^\/maps(?:\/|$)/.test(pathname)) return false;
  return /^\/maps\/(?:place|search|dir)\/[^/]+/.test(pathname)
    || /^\/maps\/@-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?(?:,|\/|$)/.test(pathname)
    || (/^\/maps(?:\/(?:search|dir|place))?\/?$/.test(pathname) && hasLocation);
}
