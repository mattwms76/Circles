// Bundled ONLY by run-oauth-multi-instance-pg17.mjs, never shipped in the API.
import assert from "node:assert/strict";
import express from "express";
import { sdk, createOAuthHttpClient } from "../../server/_core/sdk.ts";
import { registerOAuthRoutes } from "../../server/_core/oauth.ts";
import { closePostgresPool, getDb } from "../../server/db.ts";
assert.equal(process.env.CIRCLES_OAUTH_LOCAL_PG17, "1");
assert(process.send);
// Keep the real SDK provider parser, exchange payload, signing, session store,
// actor lookup and logout. Only Axios's network adapter is mocked.
const client = createOAuthHttpClient();
const providerCalls = { exchange: 0, user: 0 };
client.defaults.adapter = async (config) => {
  assert.equal(config.baseURL, "https://oauth.synthetic.invalid");
  const body = JSON.parse(config.data);
  let data;
  if (config.url === "/webdev.v1.WebDevAuthPublicService/ExchangeToken") {
    assert.equal(body.code, "synthetic-code");
    assert.equal(body.clientId, "oauth-multi-instance-fixture");
    assert.equal(body.grantType, "authorization_code");
    providerCalls.exchange++;
    data = { accessToken: "synthetic-provider-token" };
  } else if (config.url === "/webdev.v1.WebDevAuthPublicService/GetUserInfo") {
    assert.equal(body.accessToken, "synthetic-provider-token");
    providerCalls.user++;
    data = {
      openId: "fixture-oauth-actor",
      name: "Synthetic OAuth actor",
      email: "oauth@example.test",
      platform: "email",
    };
  } else throw new Error("UnexpectedProviderRequest");
  return { data, status: 200, statusText: "OK", headers: {}, config };
};
// The real singleton already owns a real durable ApplicationSessionStore.
// Delegate just the provider calls to an SDK instance with the mocked adapter.
const { SDKServer } = await import("../../server/_core/sdk.ts");
const providerSdk = new SDKServer(client);
sdk.exchangeCodeForToken = providerSdk.exchangeCodeForToken.bind(providerSdk);
sdk.getUserInfo = providerSdk.getUserInfo.bind(providerSdk);
const database = await getDb();
assert(database);
const role = await database.$client.query(
  "SELECT current_user AS role LIMIT 1",
);
assert.equal(role.rows[0].role, "circles_app_runtime");
const originalQuery = database.$client.query.bind(database.$client);
database.$client.query = async (...args) => {
  try {
    return await originalQuery(...args);
  } catch (error) {
    if (/^[0-9A-Z]{5}$/.test(error?.code ?? ""))
      process.send({ sqlstate: error.code });
    throw error;
  }
};
const app = express();
// Match production's JSON parsing (server/_core/index.ts) so routes receive the same request
// shape. Without it the native exchange sees no body and refuses every handoff.
app.use(express.json({ limit: 1 * 1024 * 1024 }));
registerOAuthRoutes(app);
const server = app.listen(0, "127.0.0.1", () => {
  const port = server.address().port;
  assert(![3000, 8081].includes(port));
  process.send({
    ready: true,
    port,
    pid: process.pid,
    role: role.rows[0].role,
  });
});
let closing = false;
async function shutdown() {
  if (closing) return;
  closing = true;
  await new Promise((resolve) => server.close(resolve));
  await closePostgresPool();
  process.send?.({ stopped: true, providerCalls });
  process.disconnect?.();
}
process.on("SIGTERM", shutdown);
process.on("disconnect", shutdown);
// Independent finite lifetime protects orphaned fixtures if the parent crashes.
const timer = setTimeout(() => shutdown(), 120000);
timer.unref();
