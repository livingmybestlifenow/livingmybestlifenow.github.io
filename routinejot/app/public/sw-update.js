/* Take control of open RoutineJot windows when this worker activates.
   Do not navigate those windows from here. The navigation would wait for
   the new document, and the new document would wait for activate to finish,
   so an installed app stays on the splash screen. A window that was already
   open reloads from sw-client.js when a later worker takes control. */
self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})
