// Adapted for SKLUBOT: injected validation, bounded frames, redacted errors. Apache-2.0; see LICENSE and NOTICE.
import { StringDecoder } from "node:string_decoder";
export type RpcMessage = Record<string, unknown>;
const MAX_LINE = 1024 * 1024;

export class JsonLineDecoder {
  readonly #decoder = new StringDecoder("utf8");
  #buffer = "";
  constructor(private readonly validate: (value: unknown) => value is RpcMessage) {}

  push(chunk: Uint8Array | string): RpcMessage[] {
    this.#buffer += typeof chunk === "string" ? chunk : this.#decoder.write(Buffer.from(chunk));
    const messages = this.#drainCompleteLines();
    if (this.#buffer.length > MAX_LINE) throw new Error("JSONL frame exceeds limit");
    return messages;
  }

  end(chunk?: Uint8Array | string): RpcMessage[] {
    if (chunk) {
      this.#buffer += typeof chunk === "string" ? chunk : this.#decoder.write(Buffer.from(chunk));
    }
    this.#buffer += this.#decoder.end();

    const messages = this.#drainCompleteLines();
    const trailing = this.#buffer.trim();
    this.#buffer = "";

    if (trailing) {
      messages.push(this.#parseLine(trailing));
    }

    return messages;
  }

  #drainCompleteLines(): RpcMessage[] {
    const messages: RpcMessage[] = [];
    let newlineIndex = this.#buffer.indexOf("\n");

    while (newlineIndex >= 0) {
      const line = this.#buffer.slice(0, newlineIndex).trim();
      this.#buffer = this.#buffer.slice(newlineIndex + 1);
      if (line) messages.push(this.#parseLine(line));
      newlineIndex = this.#buffer.indexOf("\n");
    }

    return messages;
  }

  #parseLine(line: string): RpcMessage {
    if (line.length > MAX_LINE) throw new Error("JSONL frame exceeds limit");
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch (error) {
      throw new Error("Invalid JSONL from provider");
    }

    if (!this.validate(parsed)) {
      throw new Error("Invalid JSON-RPC message from Codex App Server.");
    }

    return parsed;
  }
}
