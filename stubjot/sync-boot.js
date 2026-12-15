// Runs before the app module. A kept desktop copy opens its own database.
// The phone receipts stay in IndexedDB "stubjot". This script never deletes
// that database and never changes its version.
(function () {
  var LINK = "stubjot-desktop-link";
  var keep = false;
  var discard = false;
  try {
    keep = localStorage.getItem("stubjot-link-keep") === "1";
    discard = localStorage.getItem("stubjot-link-discard") === "1";
  } catch (e) { /* private mode */ }
  if (discard && !keep) {
    try { indexedDB.deleteDatabase(LINK); } catch (e) { /* already gone */ }
    try { localStorage.removeItem("stubjot-link-discard"); } catch (e) { /* private mode */ }
    return;
  }
  if (keep) window.stubjotDbName = LINK;
})();
