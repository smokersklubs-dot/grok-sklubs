/** Actual Expo app configuration: a previous native preview must be revoked by the next default/store prebuild. */
const keys = ["SKLUBOT_VARIANT", "SKLUBOT_IOS_VOICE_PREVIEW", "SKLUBOT_LIVE_ACTIVITY", "SKLUBOT_NATIVE_FCM"];
const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]));

beforeEach(() => {
  jest.resetModules();
  for (const key of keys) delete process.env[key];
});
afterEach(() => {
  for (const key of keys) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});

it.each(["store", "complet"])("writes an explicit false for %s builds when preview is not requested", (variant) => {
  process.env.SKLUBOT_VARIANT = variant;
  const config = require("../app.config").default({ config: {} });
  expect(config.ios.infoPlist).toHaveProperty("SKLUBOTVoicePreview", false);
});

it("writes true only for the explicit non-store native qualification build", () => {
  process.env.SKLUBOT_VARIANT = "complet";
  process.env.SKLUBOT_IOS_VOICE_PREVIEW = "1";
  const config = require("../app.config").default({ config: {} });
  expect(config.ios.infoPlist.SKLUBOTVoicePreview).toBe(true);
});

it("rejects store plus native voice preview before building an app", () => {
  process.env.SKLUBOT_VARIANT = "store";
  process.env.SKLUBOT_IOS_VOICE_PREVIEW = "1";
  expect(() => require("../app.config")).toThrow("only available in non-store qualification builds");
});
