// WebSocket origin of the signaling relay. Leave this empty until that
// Worker is deployed. An empty value hides Link a desktop.
//
// The relay is the existing TripLog one (triplog-relay/). Do not copy it.
// It only forwards SDP and ICE for a one-time room. Receipts never go through it.
//
// To turn the link on:
// 1. From triplog-relay/, deploy: npx wrangler deploy
//    Wrangler prints a host such as triplog-relay.<account>.workers.dev.
// 2. Set RELAY_URL below to the WebSocket form of that host:
//      export const RELAY_URL = "wss://triplog-relay.<account>.workers.dev";
// 3. Allow that host in the page content security policy. In
//    stubjot/app/index.html, extend connect-src (today it is only 'self') with
//    the relay https origin, the relay wss origin, and the public STUN server:
//      connect-src 'self' https://triplog-relay.<account>.workers.dev wss://triplog-relay.<account>.workers.dev stun:stun.l.google.com:19302
//    A workers.dev hostname can use the wildcards instead:
//      connect-src 'self' https://*.workers.dev wss://*.workers.dev stun:stun.l.google.com:19302
//    A custom hostname has to be listed explicitly. Do not add those hosts
//    while RELAY_URL is empty.
// 4. Rebuild StubJot so this file is copied to stubjot/sync-config.js and the
//    policy in stubjot/index.html matches. The app reads this file at runtime.
export const RELAY_URL = "";
