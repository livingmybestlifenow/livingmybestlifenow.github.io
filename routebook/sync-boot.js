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
  // Unacked desktop imports live in routebook-link-outbox, not in the trip copy.
  // Keep off may drop the mirrored log, but not changes the phone has not saved.
  var hold = false;
  try {
    var raw = localStorage.getItem("routebook-link-outbox");
    var box = raw ? JSON.parse(raw) : null;
    var pending = box && box.pending;
    hold = !!(pending && ["entries", "vehicles", "purposes"].some(function (name) {
      return pending[name] && typeof pending[name] === "object" && Object.keys(pending[name]).length > 0;
    }));
  } catch (e) { hold = false; }
  if (discard && !keep) {
    if (!hold) {
      try { indexedDB.deleteDatabase(LINK); } catch (e) { /* already gone */ }
    }
    try { localStorage.removeItem("routebook-link-discard"); } catch (e) { /* private mode */ }
    if (!hold) return;
  }
  if (keep || hold) window.routebookDbName = LINK;
})();
