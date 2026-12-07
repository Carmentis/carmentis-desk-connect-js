---
name: carmentis-desk-connect-js
description: Integrate @cmts-dev/carmentis-desk-connect-js into a web application to connect it to the Carmentis Desk mobile wallet (authentication by public key, data approval, or custom JSON-RPC requests) through a Carmentis relay. Use when adding, debugging or reviewing code that imports @cmts-dev/carmentis-desk-connect-js, or when the user wants a "Connect with Carmentis Desk" / QR code login or approval flow.
---

# Integrating Carmentis Desk Connect

This SDK connects a **browser** web app to **Carmentis Desk**, the Carmentis mobile wallet.
The web app creates an end-to-end encrypted session on a Carmentis relay and shows a deep
link and a QR code. Desk scans it and joins the session. The app sends a JSON-RPC 2.0
request, and Desk returns the response once the user has approved it on their phone.

It wraps `@cmts-dev/carmentis-relay-client` v2. Requirements:
- a relay supporting session resumption and message acknowledgements (e.g.
  `https://relay.testnet.carmentis.io`, or a current `ghcr.io/carmentis/relay` image);
- a Carmentis Desk version using relay-client v2. Older relays or Desk versions do not work.

## Install

```bash
npm install @cmts-dev/carmentis-desk-connect-js   # or pnpm add / yarn add
```

## Pick the right level

Prefer the highest level that fits:

| Need | Use |
| --- | --- |
| Authenticate a user (sign a challenge) | `createCarmentisAuthPopup` |
| Ask Desk to approve a data anchoring request | `createCarmentisApprovalPopup` |
| Any other single JSON-RPC request, with a ready-made UI | `createCarmentisJsonRpcPopup` |
| Non-JSON-RPC messages or several exchanges, with the ready-made UI | `createCarmentisPopup` |
| Your own UI (custom QR code, React/Vue component…) | `createCarmentisSession` |

The popups inject their own modal and styles into `document.body`. You do not need any CSS
or a framework.

## Core recipe: authentication

```ts
import { createCarmentisAuthPopup } from '@cmts-dev/carmentis-desk-connect-js';

async function loginWithDesk() {
  // The challenge must come from YOUR backend, which will verify the signature.
  const { challenge } = await fetch('/api/auth/challenge').then((r) => r.json());

  const popup = createCarmentisAuthPopup({
    relayUrl: 'https://relay.testnet.carmentis.io',
    challenge, // base64-encoded
    onResponse: async (response) => {
      popup.close();
      await fetch('/api/auth/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ challenge, result: response.result }),
      });
    },
    onError: (error) => {
      console.error(error);
      popup.close();
    },
    onClose: () => { /* user dismissed or flow ended: re-enable the login button */ },
  });

  await popup.open();
}
```

Data approval works the same way:

```ts
const popup = createCarmentisApprovalPopup({
  relayUrl,
  anchorRequestId,           // from your Carmentis operator / server
  serverUrl,                 // URL of the server holding the anchor request
  onResponse: (response) => { popup.close(); /* … */ },
  onError: (error) => { popup.close(); /* … */ },
});
await popup.open();
```

For any other method, use `createCarmentisJsonRpcPopup({ relayUrl, request: { jsonrpc: '2.0', id: 1, method, params }, … })`.
The request is sent automatically once Desk joins.

## Rules to follow

1. **Browser only.** The popups use `document`, and the bundled build uses the Web Crypto
   API. In SSR frameworks (Next.js, Nuxt, SvelteKit…), import and call the SDK only on the
   client: inside an event handler, `onMounted`/`useEffect`, or a dynamic `import()`.
   Do not run it in Node or in a server component.
2. **One popup per request, created on user action.** Create and `open()` the popup when the
   user clicks. Do not create it at page load and keep it around: the relay session has a
   limited lifetime. To retry, create a new popup.
3. **Always close the popup when the flow is over.** `onResponse` and `onError` do not close
   it. Call `popup.close()` yourself. `close()` removes the modal, **closes the relay session
   for both peers**, then calls `onClose`. `onClose` also fires when the user dismisses the
   modal (✕ button or click outside), so use it to reset your UI state.
4. **`onError` receives every kind of failure:** JSON-RPC error responses from Desk (for
   example, the user refused), invalid responses, relay errors, and failures to send the
   request. Always provide it.
5. **Verify responses on the server.** A signature returned by Desk proves nothing until
   your backend has checked it against a challenge it issued (single use, short-lived).
   Never trust the client for authentication.
6. **Connection losses are handled for you.** The client reconnects and resumes the session
   automatically (status `reconnecting`, then back to `ready`/`connected`), and messages
   are queued by the relay, so nothing is lost. `onDisconnected` fires only once, when the
   session is **definitively** closed. Do not treat it as "network lost", and do not
   re-send the request on reconnection.
7. **`send()` is asynchronous.** On `CarmentisPopup` and `CarmentisSession`, `send()` returns
   a `Promise` that resolves once the relay has queued the message. Await it or add a
   `.catch()`. Never fire and forget. It is safe to call from `onConnected`.
8. **Keep secrets secret.** The deep link (and `session.symKey`) contains the session's
   encryption key. Do not log it, send it to analytics, or store it. Use
   `showTechnicalDetails: true` only for debugging.

## Custom UI with `CarmentisSession`

```ts
import { createCarmentisSession } from '@cmts-dev/carmentis-desk-connect-js';

const session = createCarmentisSession();
await session.connect({
  relayUrl,
  onReady: () => renderQrCode(session.getDeepLink()), // also use it as a link on mobile
  onConnected: () => {
    session.send({ jsonrpc: '2.0', id: 1, method: 'wr-auth-pk', params: { base64EncodedChallenge: challenge } })
      .catch(showError);
  },
  onMessage: (message) => { /* raw message from Desk: validate it (see JsonRpc below) */ },
  onReconnecting: () => showBanner('Reconnecting…'),
  onReconnected: () => hideBanner(),
  onDisconnected: (event) => { /* event?.reason: 'closed' | 'peer-closed' | 'timeout' */ },
  onError: showError,
});

// When done (or when your component unmounts):
await session.close();
```

- Show the QR code only while `session.connectionStatus === 'ready'`. Hide it once
  `connected`, because the link is single use.
- On mobile, render the deep link (`cmts://connect/carmentis-relay?...`) as a button that
  opens Desk directly. On desktop, show the QR code.
- Validate raw messages with `JsonRpc.isSuccessResponse(msg)` /
  `JsonRpc.isErrorResponse(msg)` from `@cmts-dev/carmentis-sdk-json-rpc`.
- In a component framework, call `session.close()` (or `popup.close()`) on unmount.

## API cheat sheet

| Member | Notes |
| --- | --- |
| `createCarmentisAuthPopup({ relayUrl, challenge, … })` | `wr-auth-pk` request, `challenge` is base64. |
| `createCarmentisApprovalPopup({ relayUrl, anchorRequestId, serverUrl, … })` | `wr-data-approval` request, shows a "Request Details" panel. |
| `createCarmentisJsonRpcPopup({ relayUrl, request, … })` | Sends `request` when Desk joins. Calls `onResponse(JsonRpcSuccessResponse)` or `onError(Error)`. |
| `createCarmentisPopup({ relayUrl, onMessage, … })` | Raw messages. Call `popup.send()` yourself in `onConnected`. |
| Common popup options | `title`, `showTechnicalDetails`, `extraContent` (`HTMLElement` or `() => HTMLElement`), `onReady`, `onConnected`, `onReconnecting`, `onReconnected`, `onDisconnected`, `onError`, `onClose`. |
| `popup.open(): Promise<void>` | Injects the modal and creates the relay session. |
| `popup.close(): void` | Removes the modal, closes the relay session, calls `onClose`. |
| `popup.getSession()` | Underlying `CarmentisSession`. |
| `createCarmentisSession()` then `session.connect(options)` | Options: `relayUrl`, `onReady`, `onConnected`, `onReconnecting`, `onReconnected`, `onDisconnected(event?)`, `onMessage`, `onError`. |
| `session.send(msg): Promise<void>` / `session.close(reason?): Promise<void>` | Async. `close` ends the session for both peers. |
| `session.getDeepLink()`, `sessionId`, `symKey`, `messages`, `connectionStatus` | Status: `'unset' \| 'ready' \| 'connected' \| 'reconnecting' \| 'disconnected'`. |

## Troubleshooting

- **`Relay did not provide a resume token`**: the relay is too old for relay-client v2.
  Use a current relay or pull the latest `ghcr.io/carmentis/relay` image.
- **Desk scans the QR code but nothing happens**: Desk is probably using an older relay
  client. Both peers must use relay-client v2.
- **`document is not defined` / `window is not defined`**: the SDK runs during SSR. Move
  the call to the client (rule 1).
- **Local testing**: `docker run -p 3000:3000 ghcr.io/carmentis/relay:latest`, then use
  `relayUrl: 'http://localhost:3000'`. Desk must be able to reach that URL (same network,
  machine IP rather than `localhost`).
