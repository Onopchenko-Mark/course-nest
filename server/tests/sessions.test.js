// Sessions: Mongo-backed sessions survive a fresh app instance, cookie flags per
// environment, a new sid on sign-in, sign-out clears the cookie, /integration is gone and
// the reset script refuses outside NODE_ENV=test.
import "mocha";
import { expect } from "chai";
import { request } from "chai-http";
import { spawn } from "child_process";
import { once } from "events";
import { createServer } from "http";
import { createApp } from "../src/app.js";
import { createSessionMiddleware } from "../src/config/session.js";
import { client } from "./setup.js";

const servers = [];
async function serve(env = process.env.NODE_ENV) {
  const saved = process.env.NODE_ENV;
  process.env.NODE_ENV = env; // the session config and trust proxy are read at build time
  const server = createServer(createApp({ session: createSessionMiddleware(client) })).listen(0, "127.0.0.1");
  process.env.NODE_ENV = saved;
  await once(server, "listening");
  servers.push(server);
  return server;
}
let n = 0;
const signup = (req, headers = {}) => {
  const name = `sessions_${++n}`;
  return req.post("/api/signup").set(headers).send({ username: name, email: `${name}@test.com`, password: "pw123456" });
};
const sidOf = (res) => res.headers["set-cookie"]?.find((c) => c.startsWith("lms.sid="));
const pair = (res) => sidOf(res).split(";")[0];
const sessionWith = (server, cookie) => request.execute(server).keepOpen().get("/api/session").set("Cookie", cookie);

describe("sessions", () => {
  let server;
  before(async () => (server = await serve()));
  after(() => servers.forEach((s) => s.close()));

  it("a session cookie from instance A works on a fresh instance B", async () => {
    const res = await signup(request.execute(server).keepOpen());
    const other = await serve();
    const { status, body } = await sessionWith(other, pair(res));
    expect([status, body.user?.username]).to.deep.equal([200, res.body.username]);
  });

  it("cookie is lms.sid, HttpOnly, SameSite=Lax and not Secure outside production", async () => {
    const cookie = sidOf(await signup(request.execute(server).keepOpen()));
    expect(cookie).to.match(/HttpOnly/).and.match(/SameSite=Lax/).and.not.match(/; Secure/);
  });

  it("production config sets Secure behind a proxy that forwards https", async () => {
    const prod = await serve("production");
    const plain = await signup(request.execute(prod).keepOpen());
    expect([plain.status, sidOf(plain)], "control: no cookie over plain http").to.deep.equal([201, undefined]);
    const https = await signup(request.execute(prod).keepOpen(), { "X-Forwarded-Proto": "https" });
    expect(sidOf(https)).to.match(/; Secure/).and.match(/HttpOnly/).and.match(/SameSite=Lax/);
  });

  it("sign-in issues a new sid and retires the old one", async () => {
    const agent = request.agent(server);
    const up = await signup(agent);
    const old = pair(up);
    const signin = await agent.post("/api/signin").send({ email: `${up.body.username}@test.com`, password: "pw123456" });
    expect(pair(signin)).to.not.equal(old);
    expect((await agent.get("/api/session")).body.user, "control: new sid works").to.be.an("object");
    expect((await sessionWith(server, old)).body.user).to.equal(null);
  });

  it("sign-out destroys the session and clears the cookie", async () => {
    const agent = request.agent(server);
    const cookie = pair(await signup(agent));
    const out = await agent.post("/api/signout").send({});
    expect(out.status).to.equal(200);
    expect(sidOf(out)).to.match(/^lms\.sid=;.*Expires=Thu, 01 Jan 1970/);
    expect((await sessionWith(server, cookie)).body.user).to.equal(null);
  });

  it("GET /api/signout is not a route and keeps the session", async () => {
    const agent = request.agent(server);
    const cookie = pair(await signup(agent));
    const res = await agent.get("/api/signout");
    expect([res.status, res.type]).to.deep.equal([404, "application/json"]);
    expect((await sessionWith(server, cookie)).body.user).to.be.an("object");
  });

  it("sign-out refuses anything but JSON (a form post) and keeps the session", async () => {
    const agent = request.agent(server);
    const cookie = pair(await signup(agent));
    for (const req of [
      agent.post("/api/signout").type("form").send("a=1"),
      agent.post("/api/signout").set("Content-Type", "text/plain").send("x"),
      agent.post("/api/signout"),
    ]) {
      const res = await req;
      expect([res.status, res.body.message]).to.deep.equal([415, "Content-Type must be application/json"]);
      expect(sidOf(res)).to.equal(undefined);
      expect((await sessionWith(server, cookie)).body.user).to.be.an("object");
    }
  });

  it("GET /integration is gone (JSON 404)", async () => {
    const res = await request.execute(server).keepOpen().get("/integration");
    expect([res.status, res.type]).to.deep.equal([404, "application/json"]);
  });
});

describe("reset-test-db script", function () {
  this.timeout(20000);
  const uri = new URL(process.env.MONGO_URI_TEST);
  uri.pathname += "_reset";
  const db = client.db(uri.pathname.slice(1));
  const reset = async (NODE_ENV) => {
    const child = spawn(process.execPath, ["scripts/reset-test-db.js"], {
      cwd: new URL("..", import.meta.url),
      env: { ...process.env, NODE_ENV, MONGO_URI_TEST: uri.href },
    });
    const [code] = await once(child, "close");
    return code;
  };
  before(() => db.collection("marker").insertOne({}));
  after(() => db.dropDatabase());

  it("refuses unless NODE_ENV=test, then drops only MONGO_URI_TEST", async () => {
    expect(await reset("development")).to.equal(1);
    expect(await db.collection("marker").countDocuments(), "control: nothing dropped").to.equal(1);
    expect(await reset("test")).to.equal(0);
    expect(await db.collection("marker").countDocuments()).to.equal(0);
  });
});
