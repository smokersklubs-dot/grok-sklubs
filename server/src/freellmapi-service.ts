import { listenFreeLlmBridge } from "./freellmapi-bridge.js";

const socketPath = process.env.FREELLMAPI_SOCKET;
if (!socketPath) throw new Error("FREELLMAPI_SOCKET is required for the FreeLLMAPI service");
await listenFreeLlmBridge(socketPath);
