// The desktop tests never call getHTML(). Remove this package and its dependency
// once a cheerio release depends on domutils 4.1 or later.
export function load() {
  throw new Error(
    "getHTML() needs cheerio, which this repository replaces. See scripts/cheerio-stub/index.js.",
  );
}
