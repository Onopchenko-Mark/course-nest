// Security headers (helmet in createApp): API responses load and frame nothing, are same-site
// resources, never say they are Express, and keep CORS with credentials and the session cookie.
import "mocha";
import { expect } from "chai";
import { request } from "chai-http";
import { server } from "./setup.js";

const ORIGIN = process.env.FRONTEND_URL;
const agent = () => request.agent(server);

describe("security headers", () => {
  it("JSON responses and errors carry the strict set and no x-powered-by or HSTS", async () => {
    for (const path of ["/api/health", "/api/session", "/api/nope"]) {
      const { headers } = await agent().get(path);
      expect(headers, path).to.include({
        "content-security-policy": "default-src 'none';frame-ancestors 'none'",
        "cross-origin-resource-policy": "same-site",
        "x-content-type-options": "nosniff",
        "x-frame-options": "DENY",
        "referrer-policy": "no-referrer",
      });
      expect(headers, path).not.to.have.any.keys("x-powered-by", "strict-transport-security");
    }
  });

  it("a credentialed preflight from the frontend still passes CORS", async () => {
    const res = await agent().options("/api/users/me").set("Origin", ORIGIN).set("Access-Control-Request-Method", "PATCH");
    expect(res.status).to.equal(204);
    expect(res.headers).to.include({ "access-control-allow-origin": ORIGIN, "access-control-allow-credentials": "true" });
  });

  it("sign-up sets the session cookie that signs the next request in, and exposes Content-Disposition", async () => {
    const a = agent();
    const res = await a
      .post("/api/signup")
      .set("Origin", ORIGIN)
      .send({ username: "headers_user", email: "headers_user@test.com", password: "pw123456" });
    expect([res.status, res.headers["access-control-expose-headers"]]).to.deep.equal([201, "Content-Disposition"]);
    expect(res.headers["set-cookie"]?.[0]).to.match(/^lms\.sid=/);
    expect((await a.get("/api/session").set("Origin", ORIGIN)).body.user?.username).to.equal("headers_user");
  });

  it("refuses a state change from another origin but not a read", async () => {
    const evil = "https://evil.example";
    const res = await agent().post("/api/signup").set("Origin", evil).send({ username: "csrf_user", email: "csrf@test.com", password: "pw123456" });
    expect([res.status, res.body]).to.deep.equal([403, { message: "Cross-site request refused" }]);
    const read = await agent().get("/api/session").set("Origin", evil);
    expect([read.status, read.body]).to.deep.equal([200, { user: null }]);
  });
});
