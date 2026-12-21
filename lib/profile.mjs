export function profile(value = "") {
  const handle = value
    .trim()
    .match(/^(?:https:\/\/(?:www\.)?x\.com\/|@)?([a-z0-9_]{1,15})\/?$/i)?.[1];
  return handle ? "https://x.com/" + handle : null;
}
