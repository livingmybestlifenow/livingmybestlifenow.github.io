# TripLog desktop link relay

This Worker only introduces a phone and a desktop browser. It forwards session descriptions, ICE candidates, and the SPAKE2 pairing messages (`pake` and `mac`) for one room, then forgets them. It does not log message bodies. Trip records never go through it. The sync key is derived in the browsers and is not in the QR code.

**Redeploy required for short pairing codes.** The running worker closes the socket on a `pake` or `mac` message. From this folder, after `npx wrangler login`:

```bash
npx wrangler deploy
```

The file that changed is `triplog-relay/src/protocol.js`. `src/index.js` already forwards whatever `signalAllowed` accepts, and it still stores only the room start time.

A room accepts two WebSocket connections and lives for four minutes. Nothing is written to a log.

## What you deploy

1. Install Wrangler and sign in to the Cloudflare account that should own the Worker:

   ```bash
   npx wrangler login
   ```

2. From this folder, deploy:

   ```bash
   cd triplog-relay
   npx wrangler deploy
   ```

   The free Workers plan covers this. A room is one Durable Object. It stores only the time the room started, and an alarm deletes that after four minutes. There is no TURN server. If the phone and the computer cannot connect directly, TripLog asks them to use the same Wi-Fi.

   The free plan rejects `new_classes` with error 10097. `wrangler.toml` uses `new_sqlite_classes` instead, so the room is a SQLite-backed Durable Object. That store still holds only the time the room started.

3. Wrangler prints a host such as `triplog-relay.<account>.workers.dev`. Put the WebSocket form in `routebook/sync-config.js`:

   ```js
   export const RELAY_URL = "wss://triplog-relay.<account>.workers.dev";
   ```

   Leave it as `""` until that host exists. An empty value hides Link a desktop.

4. The app's content security policy already allows `https://*.workers.dev`, `wss://*.workers.dev`, and `stun:`. A custom hostname has to be added to `connect-src` in both `routebook/index.html` and `routebook/200.html`.

5. Ship the site with the new `RELAY_URL`. Open TripLog on the computer. It shows a QR code. On the phone, use More → Link a computer and scan that code.
