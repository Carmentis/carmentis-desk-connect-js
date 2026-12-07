# @cmts-dev/carmentis-desk-connect-js

Framework-agnostic JavaScript/TypeScript SDK for connecting web applications to [Carmentis Desk](https://carmentis.io).

It wraps [`@cmts-dev/carmentis-relay-client`](https://www.npmjs.com/package/@cmts-dev/carmentis-relay-client) to provide a simple API for creating relay sessions and communicating with the Carmentis Desk mobile application.

> **Compatibility:** since version 2.0, this SDK relies on `@cmts-dev/carmentis-relay-client` v2. It requires a relay supporting session resumption and message acknowledgements, and a Carmentis Desk version using relay-client v2. It cannot be used with an outdated relay.

## How it works

```
Your Web App
    │
    ├─ Creates a session via the relay server
    ├─ Generates a deep link → user opens Carmentis Desk
    │
Relay Server (WebSocket bridge)
    │
Carmentis Desk (mobile app)
    │
    └─ Sends back signed responses (auth, approval, …)
```

## Installation

```bash
npm install @cmts-dev/carmentis-desk-connect-js
# or
pnpm add @cmts-dev/carmentis-desk-connect-js
```

### Claude Code skill

The package ships a [Claude Code skill](https://docs.claude.com/en/docs/claude-code/skills) that teaches coding agents how to integrate the SDK correctly: choosing the right popup, closing sessions, error handling, SSR pitfalls, verifying responses on the server, and so on. To enable it in your project:

```bash
mkdir -p .claude/skills
cp -r node_modules/@cmts-dev/carmentis-desk-connect-js/skills/carmentis-desk-connect-js .claude/skills/
```

## Usage

### JSON-RPC popup (recommended)

The simplest way to integrate — `createCarmentisJsonRpcPopup` injects a modal overlay directly into the DOM, handles the connection lifecycle, automatically sends your JSON-RPC 2.0 request when Carmentis Desk connects, and resolves with a typed response.

```ts
import { createCarmentisJsonRpcPopup } from '@cmts-dev/carmentis-desk-connect-js';

const popup = createCarmentisJsonRpcPopup({
  relayUrl: 'https://relay.testnet.carmentis.io',
  title: 'Authenticate with Carmentis Desk', // optional
  request: {
    jsonrpc: '2.0',
    id: 1,
    method: 'wr-auth-pk',
    params: { base64EncodedChallenge: 'dGVzdA==' },
  },

  onResponse(response) {
    console.log('Success:', response.result);
    popup.close();
  },

  onError(err) {
    console.error('JSON-RPC error:', err.message);
    popup.close();
  },

  onClose() {
    console.log('Popup dismissed');
  },
});

await popup.open();
```

### Authentication and approval popups

Ready-made popups for the common Carmentis Desk requests:

```ts
import { createCarmentisAuthPopup, createCarmentisApprovalPopup } from '@cmts-dev/carmentis-desk-connect-js';

// Authentication by public key (`wr-auth-pk`)
const auth = createCarmentisAuthPopup({
  relayUrl: 'https://relay.testnet.carmentis.io',
  challenge: 'dGVzdA==', // base64-encoded challenge
  onResponse: (response) => console.log(response.result),
  onError: (err) => console.error(err),
});
await auth.open();

// Data approval (`wr-data-approval`), displays a "Request Details" panel
const approval = createCarmentisApprovalPopup({
  relayUrl: 'https://relay.testnet.carmentis.io',
  anchorRequestId: '...',
  serverUrl: 'https://my-server.example.com',
  showTechnicalDetails: true, // optional: show the deep link
  onResponse: (response) => console.log(response.result),
});
await approval.open();
```

Both accept the same options as `createCarmentisJsonRpcPopup` (except `request`) and return a `CarmentisJsonRpcPopup`.

### Low-level popup

If you need full control over what is sent (e.g. for non-JSON-RPC messages), use `createCarmentisPopup` directly:

```ts
import { createCarmentisPopup } from '@cmts-dev/carmentis-desk-connect-js';

const popup = createCarmentisPopup({
  relayUrl: 'https://relay.testnet.carmentis.io',
  title: 'Authenticate with Carmentis Desk', // optional

  onConnected() {
    // Carmentis Desk has joined — send your request
    popup.send({
      jsonrpc: '2.0',
      id: 1,
      method: 'wr-auth-pk',
      params: { base64EncodedChallenge: 'dGVzdA==' },
    });
  },

  onMessage(message) {
    console.log('Response:', message);
    popup.close();
  },

  onClose() {
    console.log('Popup dismissed');
  },
});

await popup.open();
```

The popup goes through five visual states automatically:

| State | Indicator | Info text |
|-------|-----------|-----------|
| Initializing | Grey pulsing dot | — |
| Ready | Pulsing amber dot | Open Carmentis Desk via the button or scan the QR code |
| Connected | Green dot | Connection established, check Carmentis Desk |
| Reconnecting | Fast-pulsing yellow dot | Connection to the relay lost, resuming automatically |
| Disconnected | Red dot | Connection closed |

Closing the popup also closes the relay session for both peers.

While the session is `ready`, a QR code of the deep link is displayed. Set `showTechnicalDetails: true` to also display the deep link as text, and use `extraContent` to inject your own element (an `HTMLElement` or a function returning one) above the action button.

You can also access the underlying session at any time:

```ts
const session = popup.getSession();
console.log(session.connectionStatus);
console.log(session.getDeepLink());
```

---

### Basic session

```ts
import { createCarmentisSession } from '@cmts-dev/carmentis-desk-connect-js';

const session = createCarmentisSession();

await session.connect({
  relayUrl: 'https://relay.testnet.carmentis.io',

  onReady() {
    // Session created on the relay — show the deep link / QR code to the user
    const deepLink = session.getDeepLink();
    console.log('Open in Carmentis Desk:', deepLink);
  },

  onConnected() {
    // Carmentis Desk has joined the session — send your request
    session.send({
      jsonrpc: '2.0',
      id: 1,
      method: 'wr-auth-pk',
      params: { base64EncodedChallenge: 'dGVzdA==' },
    }).catch((error) => console.error('Send failed:', error));
  },

  onMessage(message) {
    console.log('Response from Carmentis Desk:', message);
  },

  onReconnecting() {
    console.log('Connection lost, reconnecting...');
  },

  onDisconnected(event) {
    console.log('Session closed', event?.reason); // 'closed' | 'peer-closed' | 'timeout'
  },

  onError(error) {
    console.error('Relay error:', error);
  },
});

// Later, to end the session for both peers:
await session.close();
```

Connection losses are handled automatically: the client reconnects and resumes the session, and messages are queued by the relay until they are acknowledged, so nothing is lost.

### Deep link / QR code

Once the session is `ready`, call `getDeepLink()` to obtain the URL to share with the user (e.g. as a QR code):

```ts
const deepLink = session.getDeepLink();
// cmts://connect/carmentis-relay?relay=...&sessionId=...&symKey=...
```

### Sending a request

After the session reaches the `connected` state (Carmentis Desk has scanned the QR code), send a JSON-RPC 2.0 request. `send()` resolves once the relay has queued the message, and rejects if it could not be delivered to the relay (e.g. `RelayError` with code `queue-full` or `ack-timeout`):

```ts
await session.send({
  jsonrpc: '2.0',
  id: 1,
  method: 'wr-data-approval',
  params: {
    anchorRequestId: '1234',
    serverUrl: 'https://server.testnet.carmentis.io',
  },
});
```

### Connection status

The `connectionStatus` property reflects the current state:

| Value          | Meaning                                      |
|----------------|----------------------------------------------|
| `'unset'`      | `connect()` has not been called yet          |
| `'ready'`      | Session created on the relay, waiting for Desk |
| `'connected'`  | Carmentis Desk has joined                    |
| `'reconnecting'` | Connection to the relay lost, resuming automatically |
| `'disconnected'` | Session closed                             |

```ts
console.log(session.connectionStatus); // 'ready' | 'connected' | …
```

## API

### `createCarmentisJsonRpcPopup(options): CarmentisJsonRpcPopup`

Factory function returning a new `CarmentisJsonRpcPopup` instance. Sends the JSON-RPC request automatically when Carmentis Desk connects and handles response parsing. `options`:

| Property        | Type                                    | Description                                      |
|-----------------|-----------------------------------------|--------------------------------------------------|
| `relayUrl`      | `string`                                | URL of the Carmentis relay server                |
| `request`       | `JsonRpcRequest`                        | JSON-RPC 2.0 request to send on connect          |
| `title`         | `string?`                               | Modal title (optional)                           |
| `showTechnicalDetails` | `boolean?`                       | Display the deep link as text                    |
| `extraContent`  | `HTMLElement \| () => HTMLElement`       | Custom content above the action button           |
| `onReady`       | `() => void`                            | Called when the session is ready                 |
| `onConnected`   | `() => void`                            | Called when Desk joins the session               |
| `onReconnecting`| `() => void`                            | Called when the relay connection is lost         |
| `onReconnected` | `() => void`                            | Called when the session has been resumed         |
| `onDisconnected`| `() => void`                            | Called when the session closes                   |
| `onResponse`    | `(response: JsonRpcSuccessResponse) => void` | Called on a successful JSON-RPC response    |
| `onError`       | `(error: Error) => void`                | Called on a JSON-RPC error, invalid response or relay error |
| `onClose`       | `() => void`                            | Called when the modal is closed                  |

### `jsonRpcPopup.open(): Promise<void>`

Injects the modal into `document.body` and starts the relay session.

### `jsonRpcPopup.close(): void`

Removes the modal from the DOM, closes the relay session and calls `onClose`.

### `jsonRpcPopup.getSession(): CarmentisSession`

Returns the underlying `CarmentisSession` instance.

---

### `createCarmentisAuthPopup(options): CarmentisJsonRpcPopup`

Same options as `createCarmentisJsonRpcPopup`, without `request`, plus `challenge: string` (base64-encoded). Sends a `wr-auth-pk` request.

### `createCarmentisApprovalPopup(options): CarmentisJsonRpcPopup`

Same options as `createCarmentisJsonRpcPopup`, without `request`, plus `anchorRequestId: string` and `serverUrl: string`. Sends a `wr-data-approval` request and shows a "Request Details" panel (override with `extraContent`).

---

### `createCarmentisPopup(options): CarmentisPopup`

Factory function returning a new `CarmentisPopup` instance. `options`:

| Property        | Type                        | Description                          |
|-----------------|-----------------------------|--------------------------------------|
| `relayUrl`      | `string`                    | URL of the Carmentis relay server    |
| `title`         | `string?`                   | Modal title (optional)               |
| `showTechnicalDetails` | `boolean?`           | Display the deep link as text        |
| `extraContent`  | `HTMLElement \| () => HTMLElement` | Custom content above the action button |
| `onReady`       | `() => void`                | Called when the session is ready     |
| `onConnected`   | `() => void`                | Called when Desk joins the session   |
| `onReconnecting`| `() => void`                | Called when the relay connection is lost |
| `onReconnected` | `() => void`                | Called when the session has been resumed |
| `onDisconnected`| `() => void`                | Called when the session closes       |
| `onMessage`     | `(message: unknown) => void`| Called on each message from Desk     |
| `onError`       | `(error: Error) => void`    | Called on relay errors               |
| `onClose`       | `() => void`                | Called when the modal is closed      |

### `popup.open(): Promise<void>`

Injects the modal into `document.body` and starts the relay session.

### `popup.close(): void`

Removes the modal from the DOM, closes the relay session and calls `onClose`.

### `popup.send(request: unknown): Promise<void>`

Sends a request to Carmentis Desk. Resolves once the relay has queued the message.

### `popup.getSession(): CarmentisSession`

Returns the underlying `CarmentisSession` instance.

---

### `createCarmentisSession(): CarmentisSession`

Factory function returning a new `CarmentisSession` instance.

### `session.connect(options): Promise<void>`

Opens a relay session. `options`:

| Property        | Type                        | Description                          |
|-----------------|-----------------------------|--------------------------------------|
| `relayUrl`      | `string`                    | URL of the Carmentis relay server    |
| `onReady`       | `() => void`                | Called when the session is ready     |
| `onConnected`   | `() => void`                | Called when Desk joins the session   |
| `onReconnecting`| `() => void`                | Called when the relay connection is lost (resumed automatically) |
| `onReconnected` | `() => void`                | Called when the session has been resumed |
| `onDisconnected`| `(event?: SessionClosedEvent) => void` | Called once, when the session is definitively closed (`reason`: `'closed' \| 'peer-closed' \| 'timeout'`) |
| `onMessage`     | `(message: unknown) => void`| Called on each message from Desk     |
| `onError`       | `(error: Error) => void`    | Called on relay errors               |

### `session.send(request: unknown): Promise<void>`

Sends a request to Carmentis Desk. Resolves once the relay has queued the message (it is delivered even if Desk has not joined yet). Rejects on relay errors.

### `session.close(reason?: string): Promise<void>`

Closes the relay session for both peers.

### `session.getDeepLink(): string`

Returns the deep link URL to open in Carmentis Desk. Available after `onReady`.

### `session.sessionId: string`

Relay session identifier.

### `session.symKey: string`

Symmetric encryption key for the session.

### `session.connectionStatus: ConnectionStatus`

Current connection state: `'unset' | 'ready' | 'connected' | 'reconnecting' | 'disconnected'`.

### `session.messages: unknown[]`

All messages received from Carmentis Desk during the session.

## License

Apache-2.0
