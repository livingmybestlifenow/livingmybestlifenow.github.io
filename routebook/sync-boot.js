// Runs before the app module. A kept desktop copy opens its own database.
// The phone log stays in IndexedDB "routebook".
(function () {
  var LINK = "routebook-desktop-link";
  var keep = false;
  var discard = false;
  try {
    keep = localStorage.getItem("routebook-link-keep") === "1";
    discard = localStorage.getItem("routebook-link-discard") === "1";
  } catch (e) { /* private mode */ }
  if (discard && !keep) {
    try { indexedDB.deleteDatabase(LINK); } catch (e) { /* already gone */ }
    try { localStorage.removeItem("routebook-link-discard"); } catch (e) { /* private mode */ }
    return;
  }
  if (keep) window.routebookDbName = LINK;
})();
