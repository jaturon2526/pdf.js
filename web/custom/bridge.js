/* Copyright 2026 Mozilla Foundation
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

const PROTOCOL_SOURCE = "pdfjs-custom-viewer";

class IframeBridge {
  #allowedOrigin = "*";

  #targetOrigin = "*";

  #handlers = null;

  #boundOnMessage = null;

  constructor({ allowedOrigin = "*", handlers = {} } = {}) {
    this.#allowedOrigin = allowedOrigin || "*";
    this.#targetOrigin = allowedOrigin || "*";
    this.#handlers = handlers;

    this.#boundOnMessage = this.#onMessage.bind(this);
    window.addEventListener("message", this.#boundOnMessage);
  }

  get isEmbedded() {
    try {
      return window.parent && window.parent !== window;
    } catch {
      return true;
    }
  }

  postToHost(type, payload = {}, transfer = []) {
    if (!this.isEmbedded) {
      return;
    }
    try {
      window.parent.postMessage(
        {
          source: PROTOCOL_SOURCE,
          type,
          payload,
        },
        this.#targetOrigin,
        transfer
      );
    } catch (err) {
      console.warn(`CustomViewer: Failed to postMessage "${type}":`, err);
    }
  }

  #isOriginAllowed(origin) {
    if (this.#allowedOrigin === "*") {
      return true;
    }
    return Array.isArray(this.#allowedOrigin)
      ? this.#allowedOrigin.includes(origin)
      : origin === this.#allowedOrigin;
  }

  async #onMessage(event) {
    if (!this.#isOriginAllowed(event.origin)) {
      return;
    }

    const message = event.data;
    if (!message || typeof message !== "object" || !message.type) {
      return;
    }
    // Ignore our own outbound messages.
    if (message.source === PROTOCOL_SOURCE) {
      return;
    }

    // Lock targetOrigin to the verified parent origin when possible.
    if (this.#targetOrigin === "*" && event.origin && event.origin !== "null") {
      this.#targetOrigin = event.origin;
    }

    const handler = this.#handlers[message.type];
    if (typeof handler !== "function") {
      return;
    }

    try {
      const result = await handler(message.payload || {}, message);
      if (message.requestId) {
        this.postToHost("COMMAND_RESULT", {
          requestId: message.requestId,
          ok: true,
          result: result ?? null,
        });
      }
    } catch (err) {
      const errorMessage = err?.message || String(err);
      this.postToHost("ERROR", {
        requestId: message.requestId || null,
        command: message.type,
        message: errorMessage,
      });
      if (message.requestId) {
        this.postToHost("COMMAND_RESULT", {
          requestId: message.requestId,
          ok: false,
          error: errorMessage,
        });
      }
    }
  }
}

export { IframeBridge, PROTOCOL_SOURCE };
