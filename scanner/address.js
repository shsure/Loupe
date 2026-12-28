export function isWebAddress(address) {
  return URL.canParse(address) && ['http:', 'https:'].includes(new URL(address).protocol);
}

// Reports and baselines are shared, so a user name or password in an address must not reach them.
export const hideLogin = (text) => text.replace(/(https?:\/\/)[^/\s?#]*@/gi, '$1');

export const withoutHash = (address) => new URL(address).href.replace(/#.*$/, '');

const toPath = (address) => new URL(address).pathname.replace(/\/+$/, '');

// True when a redirect led to another page, such as a sign-in form, and not just to another
// host, protocol or trailing slash.
export const landedElsewhere = ({ page, redirectedTo }) =>
  redirectedTo !== undefined && toPath(redirectedTo) !== toPath(page);
