// Auth middleware and user secrets (User fields are select:false): routes that once sat behind a
// mis-imported guard answer 401 when anonymous, course responses carry no hash or saved code at
// any depth, and the shared middleware chain (requireAuth -> loadCourse -> requireRole ->
// validate) behaves as specified. The auth feature: sign-in input, emails, usernames, profile
// pictures, password change and rename. Last, the end-to-end auth flow (user1/user2) from the
// original test.js.
import "mocha";
import { expect } from "chai";
import { request } from "chai-http";
import express from "express";
import { once } from "events";
import { createServer } from "http";
import { readdirSync, unlinkSync, writeFileSync } from "fs";
import { z } from "zod";
import { createApp } from "../src/app.js";
import { errorHandler } from "../src/middleware/errors.js";
import { validate } from "../src/middleware/validate.js";
import { requireAuth, loadCourse, loadCourseVia, requireMember, requireInstructor } from "../src/middleware/auth.js";
import { getCourseRole } from "../src/lib/courseRole.js";
import { AnnouncementModel } from "../models/courseSchemas/announcementSchema.js";
import { UserModel } from "../models/userSchema.js";
import { session } from "./setup.js";

// A probe app that wires the middleware the way feature routers will.
const probe = express().use(session, express.json());
probe.post("/c/:courseId", requireAuth(), loadCourse(), requireMember, validate({ body: z.object({ n: z.coerce.number() }) }),
  (req, res) => res.json({ user: req.user.username, role: req.courseRole, body: req.body }));
probe.get("/a/:announcementId", requireAuth("custom"), loadCourseVia(AnnouncementModel, "announcementId"), requireInstructor,
  (req, res) => res.json({ title: req.doc.title }));
probe.use(errorHandler);

const servers = [createServer(createApp({ session })), createServer(probe)].map((s) => s.listen(0, "127.0.0.1"));
await Promise.all(servers.map((s) => once(s, "listening")));
const [app, probeServer] = servers;
const anon = () => request.execute(app).keepOpen(); // execute() closes the server otherwise
const VALID = "17cb4c27783821d9764a1c2d"; // well-formed, matches no document
const f = {};
const keysDeep = (v) => (v && typeof v === "object" ? Object.entries(v).flatMap(([k, x]) => [k, ...keysDeep(x)]) : []);

async function newUser(name) {
  const agent = request.agent(app);
  const res = await agent.post("/api/signup").send({ username: `auth_${name}`, email: `auth_${name}@test.com`, password: "pw123456" });
  expect(res.status, "fixture: signup").to.equal(201);
  return { agent, cookie: res.headers["set-cookie"][0].split(";")[0], id: (await agent.get("/api/session")).body.user._id };
}

describe("auth middleware and user secrets", () => {
  before(async () => {
    for (const who of ["instructor", "student", "joiner", "outsider"]) f[who] = await newUser(who);
    const ins = f.instructor.agent;
    f.courseId = (await ins.post("/api/courses").send({ title: "auth_course", visibility: "Public" })).body._id;
    expect((await ins.put(`/api/courses/status/${f.courseId}`).send({ status: "Published" })).status).to.equal(200);
    expect((await f.student.agent.post(`/api/courses/${f.courseId}/join`)).status).to.equal(200);
    expect((await f.student.agent.post("/api/save-code").send({ language: "python", code: "secret()" })).status).to.equal(200);
    expect((await ins.post(`/api/announcements/${f.courseId}`).send({ title: "auth_ann", content: "x" })).status).to.equal(201);
    f.announcementId = (await ins.get(`/api/announcements/all/${f.courseId}`)).body[0]._id;
  });
  after(() => servers.forEach((s) => s.close()));

  describe("formerly open routes -> 401 when anonymous", () => {
    for (const route of [
      "GET /api/announcements/", "GET /api/announcements/all/:courseId", "GET /api/announcements/:announcementId",
      "POST /api/announcements/:courseId", "PATCH /api/announcements/:announcementId",
      "DELETE /api/announcements/:announcementId", "DELETE /api/announcements/all/:courseId",
      "POST /api/save-code", "GET /api/saved-code",
    ]) {
      const [method, path] = route.split(" ");
      it(route, async () => {
        const res = await anon()[method.toLowerCase()](path.replace(/:(\w+)/g, (_, k) => f[k])).send({ title: "t", content: "c" });
        expect([res.status, res.body]).to.deep.equal([401, { message: "Unauthorized: Please sign in." }]);
        expect((await anon().get("/api/session")).status, "server alive").to.be.below(500);
      });
    }
  });

  it("course responses contain no hash or savedCode at any depth", async () => {
    const ins = f.instructor.agent;
    const c = `/api/courses/${f.courseId}`;
    const responses = [
      await anon().get(c), await ins.get(c), await f.student.agent.get(c),
      await ins.put(c).send({ title: "auth_course2" }), await ins.put(`/api/courses/status/${f.courseId}`).send({ status: "Published" }),
      await f.joiner.agent.post(`${c}/join`), await ins.post(`${c}/members`).send({ email: "auth_outsider@test.com", role: "student" }),
      await ins.delete(`${c}/members/${f.outsider.id}`),
      await anon().get("/api/courses/public"), await f.student.agent.get("/api/courses/enrolled"), await ins.get("/api/courses/managing"),
    ];
    for (const res of responses) {
      expect(res.status, res.req.path).to.be.within(200, 201);
      expect(keysDeep(res.body).filter((k) => k === "hash" || k === "savedCode"), res.req.path).to.be.empty;
    }
    expect(keysDeep(responses[0].body), "control: users are populated").to.include("username");
  });

  it("sign-in and saved-code opt back in; toJSON drops hash even when selected", async () => {
    const signin = await anon().post("/api/signin").send({ email: "auth_student@test.com", password: "pw123456" });
    expect(signin.status).to.equal(200);
    expect((await f.student.agent.get("/api/saved-code")).body.savedCode).to.equal("secret()");
    const user = await UserModel.findById(f.student.id).select("+hash");
    expect(user.hash, "control: +hash loads it").to.match(/^\$2b\$/);
    expect(user.toJSON()).to.not.have.any.keys("hash", "__v");
  });

  describe("middleware chain (probe app)", () => {
    const call = (who, path) => {
      const req = request.execute(probeServer).keepOpen()[path.startsWith("/a/") ? "get" : "post"](path);
      return who ? req.set("Cookie", f[who].cookie) : req;
    };
    const cases = [
      [null, "/c/:courseId", 401, { message: "Unauthorized: Please sign in." }],
      ["outsider", "/c/:courseId", 403],
      ["student", `/c/${VALID}`, 404, { message: "Course not found" }],
      ["student", "/c/:courseId", 200, { user: "auth_student", role: "student", body: { n: 2 } }, { n: "2", extra: 1 }],
      ["instructor", "/c/:courseId", 400, undefined, { n: "x" }],
      [null, "/a/:announcementId", 401, { message: "custom" }],
      ["student", "/a/:announcementId", 403],
      ["instructor", `/a/${VALID}`, 404, { message: "Announcement not found" }],
      ["instructor", "/a/:announcementId", 200, { title: "auth_ann" }],
    ];
    for (const [who, path, status, body, send = {}] of cases)
      it(`${who ?? "anon"} ${path} -> ${status}`, async () => {
        const res = await call(who, path.replace(/:(\w+)/g, (_, k) => f[k])).send(send);
        expect(res.status, res.text).to.equal(status);
        if (body) expect(res.body).to.deep.equal(body);
      });

    it("getCourseRole handles populated refs and missing input", () => {
      const course = { instructor: { _id: "a" }, tas: [{ _id: "b" }], students: ["c"] };
      expect(["a", "b", "c", "d"].map((id) => getCourseRole(course, id))).to.deep.equal(["instructor", "ta", "student", null]);
      expect([getCourseRole(null, "a"), getCourseRole(course, undefined)]).to.deep.equal([null, null]);
    });
  });

  describe("auth feature", () => {
    const PROFILES = new URL("../images/profiles/", import.meta.url);
    const pictures = () => readdirSync(PROFILES);
    const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex"); // a PNG signature and IHDR
    const status = async (req) => (await req).status;

    it("sign-in with a non-string email or password is a 400 and creates no session", async () => {
      for (const body of [{ email: { $ne: null }, password: "pw123456" }, { email: "auth_student@test.com", password: 123 }]) {
        const agent = request.agent(app);
        const res = await agent.post("/api/signin").send(body);
        expect([res.status, res.body.message]).to.deep.equal([400, "Invalid credentials"]);
        expect((await agent.get("/api/session")).body).to.deep.equal({ user: null });
      }
    });

    it("emails are trimmed, lowercased and unique; usernames are unique at signup too", async () => {
      const taken = { message: "User with that email/username already exists" };
      const signup = (username, email) => anon().post("/api/signup").send({ username, email, password: "pw123456" });
      expect((await signup("auth_case", " AUTH_Student@Test.com ")).body).to.deep.equal(taken);
      expect((await signup("auth_student", "auth_other@test.com")).body).to.deep.equal(taken);
      const res = await anon().post("/api/signin").send({ email: " Auth_Student@TEST.com", password: "pw123456" });
      expect([res.status, res.body.email]).to.deep.equal([200, "auth_student@test.com"]);
      expect(await status(signup("auth_mixed", "Auth_Mixed@Test.com"))).to.equal(201);
    });

    it("profile update with your own username and email is not a conflict", async () => {
      const me = f.outsider.agent;
      const res = await me.patch("/api/users/me").send({ name: "auth_outsider", email: "AUTH_outsider@test.com", about: "mine" });
      expect(res.status, res.text).to.equal(200);
      expect((await me.get("/api/session")).body.user).to.include({ email: "auth_outsider@test.com", about: "mine" });
      expect(await status(me.patch("/api/users/me").send({ name: "auth_student" }))).to.equal(409);
    });

    it("anonymous PATCH /users/me is a 401 and writes no file", async () => {
      const before = pictures();
      const res = await anon().patch("/api/users/me").attach("profilePicture", PNG, "a.png");
      expect([res.status, res.body]).to.deep.equal([401, { message: "Unauthorized: Please sign in." }]);
      expect(pictures()).to.deep.equal(before);
    });

    it("a profile picture must be an image of at most 2 MB; a replaced picture is deleted", async () => {
      const me = f.joiner.agent;
      const before = pictures();
      const upload = (bytes, name = "p.png") => me.patch("/api/users/me").attach("profilePicture", bytes, name);
      expect(await status(upload(Buffer.from("<svg><script>alert(1)</script></svg>")))).to.equal(400);
      expect(await status(upload(Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024)])))).to.equal(413);
      expect(pictures(), "rejected uploads leave no file").to.deep.equal(before);
      for (let i = 0; i < 2; i++) expect(await status(upload(PNG))).to.equal(200);
      const added = pictures().filter((p) => !before.includes(p));
      added.forEach((p) => unlinkSync(new URL(p, PROFILES)));
      expect(added, "the second upload replaced the first").to.have.length(1);
    });

    it("the session sends the profile picture with its real type, whatever its file name", async () => {
      const { agent, id } = await newUser("picture");
      const type = async () => (await agent.get("/api/session")).body.user.profilePicture.split(";")[0];
      const GIF = Buffer.from("GIF89a");
      const before = pictures();
      expect(await type(), "default avatar").to.equal("data:image/png");
      expect(await status(agent.patch("/api/users/me").attach("profilePicture", GIF, "p.gif"))).to.equal(200);
      expect(await type()).to.equal("data:image/gif");
      // An older record: a picture stored under a name without the right extension.
      writeFileSync(new URL("auth_legacy_picture.jpg", PROFILES), PNG);
      await UserModel.updateOne({ _id: id }, { profilePicture: "auth_legacy_picture.jpg" });
      expect(await type()).to.equal("data:image/png");
      pictures().filter((p) => !before.includes(p)).forEach((p) => unlinkSync(new URL(p, PROFILES)));
    });

    it("a password change needs the current password and signs out the user's other sessions", async () => {
      const { agent } = await newUser("pwchange");
      const other = request.agent(app);
      expect(await status(other.post("/api/signin").send({ email: "auth_pwchange@test.com", password: "pw123456" }))).to.equal(200);
      for (const currentPassword of [undefined, "wrong"])
        expect(await status(agent.patch("/api/users/me").send({ password: "newpass99", currentPassword }))).to.equal(403);
      const user = async (req) => (await req).body.user;
      expect(await user(other.get("/api/session")), "control: other session alive").to.be.an("object");
      expect(await status(agent.patch("/api/users/me").send({ password: "newpass99", currentPassword: "pw123456" }))).to.equal(200);
      expect(await user(agent.get("/api/session")), "own session kept").to.be.an("object");
      expect(await user(other.get("/api/session")), "other session ended").to.equal(null);
      expect(await user(f.student.agent.get("/api/session")), "other users untouched").to.be.an("object");
      expect(await status(anon().post("/api/signin").send({ email: "auth_pwchange@test.com", password: "newpass99" }))).to.equal(200);
    });

    it("passwords shorter than 8 characters are a 400 at signup and on change", async () => {
      const res = await anon().post("/api/signup").send({ username: "auth_short", email: "auth_short@test.com", password: "1234567" });
      expect([res.status, res.body.message]).to.deep.equal([400, "Password must be at least 8 characters"]);
      expect(await status(f.joiner.agent.patch("/api/users/me").send({ password: "1234567", currentPassword: "pw123456" }))).to.equal(400);
    });

    it("a rename shows up in new announcements", async () => {
      const ins = f.instructor.agent;
      expect(await status(ins.patch("/api/users/me").send({ name: "auth_renamed" }))).to.equal(200);
      expect(await status(ins.post(`/api/announcements/${f.courseId}`).send({ title: "auth_renamed_ann", content: "x" }))).to.equal(201);
      const list = (await ins.get(`/api/announcements/all/${f.courseId}`)).body;
      expect(list.find((a) => a.title === "auth_renamed_ann").postedBy).to.equal("auth_renamed");
    });

    it("a rename reaches announcements posted from the user's other sessions", async () => {
      const other = request.agent(app);
      expect(await status(other.post("/api/signin").send({ email: "auth_instructor@test.com", password: "pw123456" }))).to.equal(200);
      expect(await status(f.instructor.agent.patch("/api/users/me").send({ name: "auth_renamed2" }))).to.equal(200);
      expect(await status(other.post(`/api/announcements/${f.courseId}`).send({ title: "auth_other_ann", content: "x" }))).to.equal(201);
      const list = (await other.get(`/api/announcements/all/${f.courseId}`)).body;
      expect(list.find((a) => a.title === "auth_other_ann").postedBy).to.equal("auth_renamed2");
      expect(list.find((a) => a.title === "auth_ann").postedBy, "older ones keep their byline").to.equal("auth_instructor");
    });

    it("an email change needs the current password; re-sending your own email does not", async () => {
      const { agent } = await newUser("emailchange");
      for (const currentPassword of [undefined, "wrong"]) {
        const res = await agent.patch("/api/users/me").send({ email: "auth_emailchange2@test.com", about: "x", currentPassword });
        expect([res.status, res.body.message]).to.deep.equal([403, "Current password is incorrect"]);
      }
      expect((await agent.get("/api/session")).body.user).to.include({ email: "auth_emailchange@test.com", about: "Hello!" });
      expect(await status(agent.patch("/api/users/me").send({ email: " AUTH_EmailChange@test.com " }))).to.equal(200);
      expect(await status(agent.patch("/api/users/me").send({ email: "", about: "y" }))).to.equal(200);
      expect(await status(agent.patch("/api/users/me").send({ email: "auth_emailchange2@test.com", currentPassword: "pw123456" }))).to.equal(200);
      expect((await agent.get("/api/session")).body.user.email).to.equal("auth_emailchange2@test.com");
      expect(await status(anon().post("/api/signin").send({ email: "auth_emailchange2@test.com", password: "pw123456" }))).to.equal(200);
    });

    describe("passwords are capped at 72 UTF-8 bytes (what bcrypt hashes)", () => {
      const cyr = (n) => "\u0436".repeat(n); // 2 bytes each
      const TOO_LONG = [400, "Password must be at most 72 bytes"];

      it("at signup", async () => {
        for (const password of [cyr(37), "a".repeat(73), "\u{1F600}".repeat(19)]) {
          const res = await anon().post("/api/signup").send({ username: "auth_long1", email: "auth_long1@test.com", password });
          expect([res.status, res.body.message]).to.deep.equal(TOO_LONG);
        }
        expect(await UserModel.exists({ email: "auth_long1@test.com" })).to.equal(null);
        for (const [n, password] of [[2, cyr(36)], [3, "a".repeat(72)]]) {
          const body = { username: `auth_long${n}`, email: `auth_long${n}@test.com`, password };
          expect(await status(anon().post("/api/signup").send(body))).to.equal(201);
          expect(await status(anon().post("/api/signin").send(body))).to.equal(200);
        }
        expect(await status(anon().post("/api/signin").send({ email: "auth_long2@test.com", password: cyr(35) + "\u0437" }))).to.equal(401);
      });

      it("on change, keeping the old password", async () => {
        const { agent } = await newUser("longpw");
        const res = await agent.patch("/api/users/me").send({ password: cyr(37), currentPassword: "pw123456" });
        expect([res.status, res.body.message]).to.deep.equal(TOO_LONG);
        expect(await status(agent.patch("/api/users/me").send({ password: "", about: "z" }))).to.equal(200);
        expect(await status(anon().post("/api/signin").send({ email: "auth_longpw@test.com", password: "pw123456" }))).to.equal(200);
      });
    });

    describe("usernames are unique in the database too", () => {
      const TAKEN = "User with that email/username already exists";
      before(() => UserModel.createIndexes()); // setup.js dropped the database after the models built them

      it("a sign-up or rename that loses the race is the usual 409 and stores nothing", async () => {
        const dup = await UserModel.create({ username: "auth_student", email: "auth_dup@test.com", hash: "x" }).catch((e) => e);
        expect(dup.code).to.equal(11000);
        const realExists = UserModel.exists;
        UserModel.exists = async () => null; // the other request has not committed yet
        try {
          const res = await anon().post("/api/signup").send({ username: "auth_student", email: "auth_race@test.com", password: "pw123456" });
          expect([res.status, res.body.message]).to.deep.equal([409, TAKEN]);
          const rename = await f.outsider.agent.patch("/api/users/me").send({ name: "auth_student" });
          expect([rename.status, rename.body.message]).to.deep.equal([409, TAKEN]);
        } finally {
          UserModel.exists = realExists;
        }
        expect(await UserModel.countDocuments({ username: "auth_student" })).to.equal(1);
        expect(await UserModel.exists({ email: "auth_race@test.com" })).to.equal(null);
        expect((await UserModel.findById(f.outsider.id)).username).to.equal("auth_outsider");
      });

      it("concurrent sign-ups with one username: one 201, one 409; case still differs", async () => {
        const up = (username, email) => anon().post("/api/signup").send({ username, email, password: "pw123456" });
        const both = await Promise.all([up("auth_race2", "auth_race2a@test.com"), up("auth_race2", "auth_race2b@test.com")]);
        expect(both.map((r) => r.status).sort()).to.deep.equal([201, 409]);
        expect(await UserModel.countDocuments({ username: "auth_race2" })).to.equal(1);
        expect(await status(up("auth_Race2", "auth_race2c@test.com"))).to.equal(201);
      });
    });

    it("a whitespace-only About is unchanged and the rest of the update applies", async () => {
      const { agent, id } = await newUser("blankabout");
      expect(await status(agent.patch("/api/users/me").send({ about: "kept" }))).to.equal(200);
      const res = await agent.patch("/api/users/me").send({ name: "auth_blankabout2", about: "   " });
      expect([res.status, res.body.message]).to.deep.equal([200, "Profile updated successfully!"]);
      expect(await status(agent.patch("/api/users/me").send({ about: " \n\t " }))).to.equal(200);
      expect((await agent.get("/api/session")).body.user).to.include({ about: "kept", username: "auth_blankabout2" });
      const before = pictures();
      expect(await status(agent.patch("/api/users/me").field("about", "   ").attach("profilePicture", PNG, "p.png"))).to.equal(200);
      const added = pictures().filter((p) => !before.includes(p));
      expect(added).to.deep.equal([(await UserModel.findById(id).lean()).profilePicture]);
      added.forEach((p) => unlinkSync(new URL(p, PROFILES)));
    });

    it("a failed save removes the newly written picture", async () => {
      const { agent } = await newUser("savefail");
      const before = pictures();
      const realSave = UserModel.prototype.save;
      UserModel.prototype.save = async () => {
        throw Object.assign(new Error("dup"), { code: 11000 });
      };
      try {
        expect(await status(agent.patch("/api/users/me").attach("profilePicture", PNG, "p.png"))).to.equal(409);
      } finally {
        UserModel.prototype.save = realSave;
      }
      expect(pictures()).to.deep.equal(before);
    });

    it("save-code needs a language and a code string", async () => {
      const res = await f.student.agent.post("/api/save-code").send({ code: { $ne: null } });
      expect([res.status, res.body.message]).to.deep.equal([400, "Language and code are required."]);
    });
  });

  // Order-dependent, as in the old test.js: user1 and user2 sign up, then reuse two agents.
  // Passwords gained a "pass" suffix for the 8-character minimum.
  describe("legacy auth flow", () => {
    const agents = [request.agent(app), request.agent(app)];
    const MISSING = "Missing required fields";
    const TAKEN = "User with that email/username already exists";
    const authenticated = async (agent) => (await agent.get("/api/auth/status")).body.authenticated;
    const signin = async (agent, email, password) => {
      const res = await agent.post("/api/signin").send({ email, password });
      expect([res.status, res.body.email]).to.deep.equal([200, email]);
      expect(await authenticated(agent)).to.equal(true);
    };
    const signout = async (agent) => {
      const res = await agent.post("/api/signout").send({});
      expect([res.status, res.body.message]).to.deep.equal([200, "Successfully signed out."]);
    };
    // PATCH /users/me as user1; returns the session user afterwards.
    const update = async (body, status = 200) => {
      const res = await agents[0].patch("/api/users/me").send(body);
      expect([res.status, res.body.message]).to.deep.equal([status, status === 200 ? "Profile updated successfully!" : TAKEN]);
      return (await agents[0].get("/api/session")).body.user;
    };

    for (const n of [1, 2])
      it(`register user${n}`, async () => {
        const res = await anon().post("/api/signup").send({ username: `user${n}`, email: `user${n}@test.com`, password: `user${n}pass` });
        expect(res.body.username).to.equal(`user${n}`);
      });
    for (const [what, body, message] of [
      ["missing email and password", { username: "userfail" }, MISSING],
      ["missing username and email", { password: "userfail" }, MISSING],
      ["missing username and password", { email: "userfail@test.com" }, MISSING],
      ["missing password", { username: "userfail", email: "userfail@test.com" }, MISSING],
      ["missing email", { username: "userfail", password: "userfail" }, MISSING],
      ["missing username", { email: "userfail@test.com", password: "userfail" }, MISSING],
      ["invalid email", { username: "userfail", email: "userfailattest.com", password: "userfail" }, "Invalid email format."],
      ["user exists", { username: "userfail", email: "user1@test.com", password: "userfail" }, TAKEN],
    ])
      it(`register user fail ${what}`, async () => expect((await anon().post("/api/signup").send(body)).body.message).to.equal(message));

    for (const n of [1, 2]) it(`signin user${n}`, () => signin(agents[n - 1], `user${n}@test.com`, `user${n}pass`));
    for (const [what, body] of [
      ["missing email", { password: "userfail" }], ["missing password", { email: "user1@test.com" }],
      ["invalid email", { email: "user1attest.com" }], ["invalid credentials", { email: "user1@test.com", password: "userfail" }],
    ])
      it(`signin user ${what}`, async () => expect((await anon().post("/api/signin").send(body)).body.message).to.equal("Invalid credentials"));

    it("signout everything", async () => {
      const agent = request.agent(app);
      await signout(agent);
      expect(await authenticated(agent)).to.equal(false);
    });
    it("signout user1 after signing in", async () => {
      const agent = request.agent(app);
      await signin(agent, "user1@test.com", "user1pass");
      await signout(agent);
      expect(await authenticated(agent)).to.equal(false);
    });

    it("update username only", async () => expect((await update({ name: "newuser1" })).username).to.equal("newuser1"));
    it("update email only", async () =>
      expect((await update({ email: "newuser1@test.com", currentPassword: "user1pass" })).email).to.equal("newuser1@test.com"));
    it("update about only", async () => expect((await update({ about: "new about me!" })).about).to.equal("new about me!"));
    it("update password only", async () => {
      await update({ password: "newuser1", currentPassword: "user1pass" });
      await signin(agents[0], "newuser1@test.com", "newuser1");
    });
    it("restore user1", async () => {
      const user = await update({ about: "new about me!", email: "user1@test.com", password: "user1pass", currentPassword: "newuser1" });
      expect(user.about).to.equal("new about me!");
    });
    it("update email fail", () => update({ email: "user2@test.com" }, 409));
    it("update username fail", () => update({ name: "user2" }, 409));

    it("update code", async () =>
      expect((await agents[0].post("/api/save-code").send({ language: "language1", code: "code1" })).status).to.equal(200));
    it("update code fail not authenticated", async () => {
      const res = await anon().post("/api/save-code").send({ code: "code1" });
      expect([res.status, res.body.message]).to.deep.equal([401, "Unauthorized: Please sign in."]);
    });

    for (const n of [1, 2])
      it(`signout user${n}`, async () => {
        await signout(agents[n - 1]);
        expect((await agents[n - 1].get("/api/session")).body).to.deep.equal({ user: null });
      });
    it("close agents", () => agents.forEach((agent) => agent.close()));
  });
});
