import { Initiator } from '@cmts-dev/carmentis-relay-client';
import type { SessionClosedEvent } from '@cmts-dev/carmentis-relay-client';

export type { SessionClosedEvent };

export type ConnectionStatus = 'unset' | 'ready' | 'connected' | 'reconnecting' | 'disconnected';

export interface CarmentisSessionOptions {
  relayUrl: string;
  /** Called once the session is created on the relay (deep link available). */
  onReady?: () => void;
  /** Called when Carmentis Desk has joined the session. */
  onConnected?: () => void;
  /** Called when the connection to the relay is lost; the client tries to resume it automatically. */
  onReconnecting?: () => void;
  /** Called when the session has been resumed after a connection loss. */
  onReconnected?: () => void;
  /** Called once, when the session is definitively closed. */
  onDisconnected?: (event?: SessionClosedEvent) => void;
  onMessage?: (message: unknown) => void;
  onError?: (error: Error) => void;
}

export class CarmentisSession {
  private initiator: Initiator | null = null;
  private _sessionId: string = '';
  private _symKey: string = '';
  private _connectionStatus: ConnectionStatus = 'unset';
  private _relayUrl: string = '';
  private _messages: unknown[] = [];
  private _peerJoined = false;

  get sessionId(): string { return this._sessionId; }
  get symKey(): string { return this._symKey; }
  get connectionStatus(): ConnectionStatus { return this._connectionStatus; }
  get messages(): unknown[] { return this._messages; }

  async connect(options: CarmentisSessionOptions): Promise<void> {
    this._relayUrl = options.relayUrl;
    const initiator = await Initiator.createSession(options.relayUrl);
    this.initiator = initiator;

    let closedEvent: SessionClosedEvent | undefined;

    // With relay-client v2, handlers must be registered before init():
    // events such as onSessionReady are not buffered.
    initiator
      .onMessage((message: unknown) => {
        this._messages.push(message);
        if (options.onMessage) options.onMessage(message);
      })
      .onSessionReady(() => {
        this._peerJoined = true;
        this._connectionStatus = 'connected';
        if (options.onConnected) options.onConnected();
      })
      .onDisconnected(() => {
        if (this._connectionStatus === 'disconnected') return;
        this._connectionStatus = 'reconnecting';
        if (options.onReconnecting) options.onReconnecting();
      })
      .onReconnected((info) => {
        if (this._connectionStatus === 'disconnected') return;
        if (info.peerJoined) this._peerJoined = true;
        this._connectionStatus = this._peerJoined ? 'connected' : 'ready';
        if (options.onReconnected) options.onReconnected();
      })
      .onSessionClosed((event) => {
        closedEvent = event;
      })
      .onClose(() => {
        // Fired once, when the client is definitively closed (after onSessionClosed, if any).
        if (this._connectionStatus === 'disconnected') return;
        this._connectionStatus = 'disconnected';
        if (options.onDisconnected) options.onDisconnected(closedEvent);
      })
      .onError((error: Error) => {
        if (options.onError) options.onError(error);
      });

    this._sessionId = initiator.getSessionId();
    this._symKey = initiator.getKey();

    await initiator.init();

    // The session may already have been closed or joined during the handshake.
    if (this._connectionStatus === 'unset') this._connectionStatus = 'ready';
    if (options.onReady) options.onReady();
  }

  /**
   * Send a message to Carmentis Desk. Resolves once the relay has queued it
   * (it is delivered even if Desk has not joined yet).
   */
  send(request: unknown): Promise<void> {
    if (!this.initiator) return Promise.reject(new Error('Session not initialized. Call connect() first.'));
    return this.initiator.send(request);
  }

  /** Close the session on the relay, for both peers. */
  async close(reason?: string): Promise<void> {
    if (!this.initiator || this._connectionStatus === 'disconnected') return;
    await this.initiator.close(reason);
  }

  getDeepLink(): string {
    return `cmts://connect/carmentis-relay?relay=${encodeURIComponent(this._relayUrl)}&sessionId=${this._sessionId}&symKey=${this._symKey}`;
  }
}

export function createCarmentisSession(): CarmentisSession {
  return new CarmentisSession();
}
