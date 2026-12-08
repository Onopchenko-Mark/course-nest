// Security regression suite (run: npm run test:security): each block is named after an access
// control or robustness hole the server once had, and checks that it stays closed.
// Contract: no session -> 401, logged in but not allowed -> 403, malformed
// ObjectId -> 400, well-formed but missing -> 404, no request may crash the process.
// The "already-secure regression guards" block covers rules that were never broken.
// Every "did not receive X" assertion has a positive control ("control: ...").
import "mocha";
import { expect } from "chai";
import { request } from "chai-http";
import mongoose from "mongoose";
import { once } from "events";
import { createServer } from "http";
import { Server } from "socket.io";
import { io } from "socket.io-client";
import { client, server, session } from "./setup.js";
import { createApp } from "../src/app.js";
import { createSessionMiddleware } from "../src/config/session.js";
import { attachSockets as setupSocket, SOCKET_OPTIONS } from "../src/features/documents/documents.socket.js";
import { CourseModel } from "../models/courseSchemas/courseSchema.js";
import { ExerciseModel } from "../models/courseSchemas/exerciseSchema.js";
import { GradeModel } from "../models/courseSchemas/gradeSchema.js";
import { DocumentModel } from "../models/documentSchema.js";

const SETTLE = 500; // ms to let socket events and debounced saves land
const run = Date.now().toString(36);
let counter = 0;
const uniq = () => `sec_${run}_${++counter}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The app runs in this process. A real server process dies on an unhandled
// rejection or uncaught exception (Node 15+), but mocha swallows rejections and
// double-reports exceptions, so each spec owns both and fails only itself.
let failRunning = null;
const crash = (kind) => (e) => failRunning?.(new Error(`server process would crash (${kind}): ${e}`));
const onUncaught = crash("uncaught exception");
process.on("unhandledRejection", crash("unhandled rejection"));
const spec = (title, fn) =>
  it(title, async () => {
    const mochaHandlers = process.listeners("uncaughtException");
    process.removeAllListeners("uncaughtException").on("uncaughtException", onUncaught);
    try {
      await new Promise((resolve, reject) => {
        failRunning = reject;
        fn().then(resolve, reject);
      });
    } finally {
      failRunning = null;
      process.removeListener("uncaughtException", onUncaught);
      mochaHandlers.forEach((h) => process.on("uncaughtException", h));
    }
  });

// Shared fixture: users by role plus ids that ":name" path params resolve to.
const f = {};
const fill = (path) => path.replace(/:(\w+)/g, (_, k) => f[k]);
const agentOf = (who) => (who === "anon" ? request.agent(server) : f[who].agent);
const send = (agent, method, path, body) => {
  const req = agent[method.toLowerCase()](fill(path));
  return body ? req.send(typeof body === "function" ? body() : body) : req;
};
const is2xx = (res, what) => expect(res.status, `${what}: ${res.text?.slice(0, 200)}`).to.be.within(200, 299);
// Staff may see member emails; nobody may see hashes or saved code.
const noSecrets = (res, staff = false) => {
  is2xx(res, "leak check");
  expect(res.text ?? "").not.to.match(staff ? /"(hash|savedCode)"/ : /"(hash|savedCode|email)"/);
};
const dropTestDb = () => {
  const testDb = new URL(process.env.MONGO_URI_TEST).pathname.slice(1);
  expect({ env: process.env.NODE_ENV, db: mongoose.connection.name }, "refusing to drop a non-test database")
    .to.deep.equal({ env: "test", db: testDb });
  return mongoose.connection.dropDatabase();
};

async function ok(req) {
  const res = await req;
  is2xx(res, "fixture");
  return res.body;
}
async function newUser() {
  const agent = request.agent(server);
  const name = uniq();
  const res = await agent.post("/api/signup").send({ username: name, email: `${name}@test.com`, password: "pw123456" });
  is2xx(res, "fixture: signup");
  const { user } = await ok(agent.get("/api/session"));
  return { agent, id: user._id, email: `${name}@test.com`, cookie: res.headers["set-cookie"][0].split(";")[0] };
}
async function newCourse(user, visibility = "Public") {
  const { _id } = await ok(user.agent.post("/api/courses").send({ title: uniq(), visibility }));
  await ok(user.agent.put(`/api/courses/status/${_id}`).send({ status: "Published" })); // stays joinable
  return _id;
}
const join = (user, courseId) => ok(user.agent.post(`/api/courses/${courseId}/join`));
const submit = (user, courseId, assignmentId, comment = "x") =>
  ok(
    user.agent
      .post(`/api/assignments/submit/${courseId}/${assignmentId}`)
      .field("submissionComments", comment)
      .attach("files", Buffer.from(comment), "s.txt")
  );
const alive = async () =>
  expect((await request.agent(server).get("/api/session")).status, "server alive").to.be.below(500);
// File DTOs carry `url` (/api/files/:fileId); a DTO without it falls back to the removed per-area
// GridFS path, so its access checks fail.
const setFileUrls = (key, file, area) => {
  for (const kind of ["view", "download"]) f[`${key}_${kind}`] = file.url ?? `/api/${area}/files/${kind}/${file.fileId}`;
};
const statuses = (s) => [s].flat().join("/");
// Another app instance on the same database, built as NODE_ENV=env would build it.
async function freshServer(env = "test") {
  process.env.NODE_ENV = env;
  const fresh = createServer(createApp({ session: createSessionMiddleware(client) })).listen(0, "127.0.0.1");
  process.env.NODE_ENV = "test";
  await once(fresh, "listening");
  return fresh;
}

// One HTTP expectation: `who` sends `method path` and must get `status`.
function rule(who, method, path, status, { body, check, note = "" } = {}) {
  spec(`${who} ${method} ${path}${note} -> ${statuses(status)}`, async () => {
    const agent = agentOf(who);
    const res = await send(agent, method, path, body);
    expect(res.status, res.text.slice(0, 200)).to.be.oneOf([status].flat());
    await check?.(res, agent);
    await alive();
  });
}
// One path, several callers: each must get its status (members act as positive controls).
function access(path, table, note = "") {
  const want = Object.entries(table);
  spec(`GET ${path}${note} -> ${want.map(([w, s]) => `${w} ${statuses(s)}`).join(", ")}`, async () => {
    const wrong = [];
    for (const [who, s] of want) {
      const { status } = await send(agentOf(who), "GET", path);
      if (![s].flat().includes(status)) wrong.push(`${who}: got ${status}, want ${statuses(s)}`);
    }
    expect(wrong).to.deep.equal([]);
    await alive();
  });
}

const sockets = [];
setupSocket(new Server(server, SOCKET_OPTIONS), session); // the socket tests need a real port
function openDoc(user, docId = f.courseId) {
  const s = io(`http://127.0.0.1:${server.address().port}`, {
    transports: ["websocket"],
    reconnection: false,
    forceNew: true,
    extraHeaders: { cookie: user.cookie },
  });
  s.seen = {};
  s.on("connect", () => (s.everConnected = true));
  s.onAny((ev, ...args) => (s.seen[ev] ??= []).push(JSON.stringify(args)));
  sockets.push(s);
  s.emit("get-document", docId);
  return sleep(SETTLE).then(() => {
    expect(s.everConnected, "control: socket connected").to.equal(true);
    return s;
  });
}
// Did socket `s` receive event `ev` (with `text` somewhere in its payload)?
const got = (s, ev, text = "") => (s.seen[ev] ?? []).some((a) => a.includes(text));
const memberDoc = async (user = f.instructor) => {
  const s = await openDoc(user);
  expect(got(s, "load-document"), "control: a member socket loads the document").to.equal(true);
  return s;
};
const docState = async () => JSON.stringify(await DocumentModel.findById(f.courseId, "title data").lean());

describe("security regression", function () {
  before(async function () {
    this.timeout(30000);
    // The sign-in operator test needs f.instructor as the first user, the {$ne:null} socket test
    // needs f.courseId as the first course.
    await dropTestDb();
    for (const who of ["instructor", "student", "classmate", "outsider", "otherInstructor"])
      f[who] = await newUser();
    f.courseId = await newCourse(f.instructor);
    f.otherCourseId = await newCourse(f.otherInstructor);
    f.takeoverCourseId = await newCourse(f.instructor);
    f.privateCourseId = await newCourse(f.instructor, "Private");
    await join(f.student, f.courseId);
    await join(f.classmate, f.courseId);
    const ins = f.instructor.agent;
    const mod = await ok(
      ins
        .post(`/api/modules/${f.courseId}`)
        .field("title", uniq())
        .attach("files", Buffer.from("m"), "m.txt")
        .attach("files", Buffer.from("<script>alert(1)</script>"), { filename: "x.html", contentType: "text/html" })
    );
    const modFiles = (await ok(ins.get(`/api/modules/${f.courseId}/${mod._id}`))).files;
    const modFile = (name) => modFiles.find((x) => x.filename === name);
    setFileUrls("modulesFile", modFile("m.txt"), "modules");
    setFileUrls("htmlFile", modFile("x.html"), "modules");
    const asg = await ok(
      ins
        .post(`/api/assignments/${f.courseId}`)
        .field("title", uniq())
        .field("total", "100")
        .attach("files", Buffer.from("a"), "a.txt")
    );
    f.assignmentId = asg._id;
    setFileUrls("assignmentsFile", (await ok(ins.get(`/api/assignments/${f.courseId}/${asg._id}`))).files[0], "assignments");
    f.submissionMarker = uniq();
    f.submissionId = (await submit(f.student, f.courseId, f.assignmentId, f.submissionMarker))._id;
    const subFile = (await ok(f.student.agent.get(`/api/assignments/submit/${f.courseId}/${f.assignmentId}`)))
      .submissionFiles[0];
    setFileUrls("submissionFile", subFile, "assignments");
    for (const kind of ["view", "download"]) f[`submissionViaModules_${kind}`] = `/api/modules/files/${kind}/${subFile.fileId ?? subFile._id}`;
    const code = (name) => [Buffer.from("print(1)"), { filename: name, contentType: "text/x-python-script" }];
    f.exerciseId = (
      await ok(
        ins
          .post(`/api/courses/${f.courseId}/exercises`)
          .field("title", uniq())
          .field("language", "python")
          .attach("starterCode", ...code("s.py"))
          .attach("testingCode", ...code("t.py"))
      )
    )._id;
    await ok(ins.post(`/api/announcements/${f.courseId}`).send({ title: uniq(), content: "x" }));
    f.announcementId = (await ok(ins.get(`/api/announcements/all/${f.courseId}`)))[0]._id;
  });
  after(async () => {
    sockets.forEach((s) => s.close());
    await dropTestDb();
  });

  describe("anonymous course takeover", () => {
    const instructorUnchanged = async () =>
      expect(String((await CourseModel.findById(f.takeoverCourseId)).instructor)).to.equal(f.instructor.id);
    rule("anon", "PUT", "/api/courses/:takeoverCourseId", 401, {
      note: " (edit + instructor reassign)",
      body: () => ({ title: uniq(), instructor: f.outsider.id }),
      check: instructorUnchanged,
    });
    rule("anon", "PUT", "/api/courses/status/:takeoverCourseId", 401, { body: { status: "Archived" } });
  });

  describe("password hashes and emails in course responses", () => {
    const leakFree = (staff) => ({
      note: ` (no hash/savedCode${staff ? "" : "/email"})`,
      check: (res) => {
        noSecrets(res, staff);
        expect(res.text, "control: the course is in the response").to.include(f.courseId);
      },
    });
    // Public+Published: non-members get either the auth error or a summary without members.
    const summaryOnly = {
      note: " (or 200 summary: no members, hash, savedCode, email)",
      check: (res) => {
        if (res.status !== 200) return;
        leakFree(false).check(res);
        expect([...(res.body.students ?? []), ...(res.body.tas ?? [])], "member lists").to.be.empty;
      },
    };
    rule("anon", "GET", "/api/courses/:courseId", [401, 200], summaryOnly);
    rule("outsider", "GET", "/api/courses/:courseId", [403, 200], summaryOnly);
    rule("anon", "GET", "/api/courses/:privateCourseId", 401);
    rule("outsider", "GET", "/api/courses/:privateCourseId", 403);
    rule("instructor", "GET", "/api/courses/:courseId", 200, leakFree(true));
    rule("student", "GET", "/api/courses/:courseId", 200, leakFree(false));
    rule("instructor", "PUT", "/api/courses/:courseId", 200, {
      ...leakFree(true),
      body: () => ({ title: uniq(), description: "sec", visibility: "Public", difficulty: "Beginner" }),
    });
    spec("join (student) and POST/DELETE members (instructor) responses leak nothing", async () => {
      const [joiner, added] = [await newUser(), await newUser()];
      noSecrets(await joiner.agent.post(`/api/courses/${f.courseId}/join`));
      const members = `/api/courses/${f.courseId}/members`;
      noSecrets(await f.instructor.agent.post(members).send({ email: added.email, role: "student" }), true);
      noSecrets(await f.instructor.agent.delete(`${members}/${added.id}`), true);
    });
  });

  describe("one request crashes the server", () => {
    for (const [who, method, path] of [
      ["outsider", "GET", "/api/modules/not-an-id"],
      ["outsider", "GET", "/api/announcements/all/not-an-id"],
      ["outsider", "GET", "/api/assignments/not-an-id"],
      ["outsider", "POST", "/api/documents/not-an-id"],
      ["anon", "GET", "/api/announcements/all/not-an-id"],
    ])
      rule(who, method, path, who === "anon" ? [400, 401] : [400, 403, 404]);
    // Documents live on sockets and have no REST routes, so 404 passes too.
    for (const method of ["POST", "DELETE"]) rule("anon", method, "/api/documents/:courseId", [401, 404]);
  });

  describe("document sockets ignore course membership", () => {
    spec("non-member get-document receives no load-document", async () => {
      const [, outsider] = await Promise.all([memberDoc(), openDoc(f.outsider)]);
      expect(got(outsider, "load-document"), "outsider received load-document").to.equal(false);
    });
    spec("non-member send-changes/update-title/save-document reach nobody and change nothing", async () => {
      const [a, b, outsider] = await Promise.all([memberDoc(), memberDoc(f.student), openDoc(f.outsider)]);
      const edit = (s, mark) => {
        const version = s.seen["load-document"] ? JSON.parse(s.seen["load-document"][0])[0].version : 0;
        s.emit("send-changes", { version, ops: [{ insert: mark }] });
        s.emit("update-title", mark);
        s.emit("save-document", { ops: [{ insert: `${mark}\n` }] });
        return sleep(SETTLE);
      };
      const m = uniq();
      await edit(b, m);
      expect([got(a, "receive-changes", m), got(a, "document-title-updated", m)], "control: member edits relay").to.deep.equal([true, true]);
      const saved = await docState();
      expect(saved.split(m).length - 1, "control: member title and data persist").to.equal(2);
      const x = uniq();
      await edit(outsider, x);
      expect({
        outsiderGotMemberChanges: got(outsider, "receive-changes", m),
        memberGotOutsiderChanges: got(a, "receive-changes", x),
        memberGotOutsiderTitle: got(a, "document-title-updated", x),
      }).to.deep.equal({ outsiderGotMemberChanges: false, memberGotOutsiderChanges: false, memberGotOutsiderTitle: false });
      expect(await docState(), "document changed by a non-member").to.equal(saved);
    });
    spec("non-member update-cursor and presence reach no member", async () => {
      const [a, b, outsider] = await Promise.all([memberDoc(), memberDoc(f.student), openDoc(f.outsider)]);
      b.emit("update-cursor", 1, f.courseId);
      outsider.emit("update-cursor", 2, f.courseId);
      await sleep(SETTLE);
      expect(got(a, "receive-cursors", f.student.id), "control: member cursor relays").to.equal(true);
      expect({
        cursor: got(a, "receive-cursors", f.outsider.id),
        presence: got(a, "active-users", f.outsider.id),
      }).to.deep.equal({ cursor: false, presence: false });
    });
    // f.courseId is the first document, so a membership-only fix still loads it through the operator.
    spec("member get-document with an object payload ({$ne: null}) is rejected", async () => {
      const [, s] = await Promise.all([memberDoc(), openDoc(f.instructor, { $ne: null })]);
      expect(got(s, "load-document"), "operator payload loaded a document").to.equal(false);
    });
  });

  describe("course files readable without login or membership", () => {
    for (const kind of ["view", "download"]) {
      for (const area of ["modules", "assignments"])
        access(`:${area}File_${kind}`, { anon: 401, outsider: 403, student: 200 }, ` (${area} file)`);
      access(`:submissionFile_${kind}`, {
        anon: 401, outsider: 403, classmate: 403, student: 200, instructor: 200,
      }, " (submission file)");
      // All uploads share one GridFS bucket: the old modules file path must not serve a submission file (404 is fine).
      access(`:submissionViaModules_${kind}`, {
        anon: [401, 404], outsider: [403, 404], classmate: [403, 404],
      }, " (submission file via the modules route)");
    }
  });

  describe("students read classmates' submissions", () => {
    const hidesSubmission = {
      note: " (no classmate submission)",
      check: (res) => {
        expect(res.text, "control: the assignment is in the response").to.include(f.assignmentId);
        expect(res.text).not.to.include(f.submissionId);
        expect(res.text).not.to.include(f.submissionMarker);
      },
    };
    rule("classmate", "GET", "/api/assignments/:courseId/:assignmentId", 200, hidesSubmission);
    rule("classmate", "GET", "/api/assignments/:courseId", 200, hidesSubmission);
  });

  describe("grade deletion is not scoped to the course", () => {
    spec("otherInstructor DELETE /api/assignments/grades/:otherCourseId/:studentId deletes only course B submissions", async () => {
      const victim = await newUser();
      const ib = f.otherInstructor.agent;
      const otherAssignment = await ok(ib.post(`/api/assignments/${f.otherCourseId}`).send({ title: uniq(), total: 10 }));
      await join(victim, f.courseId);
      await join(victim, f.otherCourseId);
      await submit(victim, f.courseId, f.assignmentId);
      await submit(victim, f.otherCourseId, otherAssignment._id);
      const counts = async () => ({
        A: await GradeModel.countDocuments({ student: victim.id, course: f.courseId }),
        B: await GradeModel.countDocuments({ student: victim.id, course: f.otherCourseId }),
      });
      expect(await counts(), "fixture: one submission per course").to.deep.equal({ A: 1, B: 1 });
      await ok(ib.delete(`/api/courses/${f.otherCourseId}/members/${victim.id}`));
      await ib.delete(`/api/assignments/grades/${f.otherCourseId}/${victim.id}`);
      expect(await counts(), "A must survive; B gone is the positive control").to.deep.equal({ A: 1, B: 0 });
    });
  });

  describe("non-members can submit", () => {
    rule("outsider", "POST", "/api/assignments/submit/:courseId/:assignmentId", 403, { body: { submissionComments: "x" } });
  });

  describe("uploaded HTML served inline", () => {
    spec("member GET of an uploaded .html file -> nosniff and not inline text/html", async () => {
      const res = await f.student.agent.get(f.htmlFile_view).buffer(true);
      expect(res.status, "control: a member can open the file").to.equal(200);
      const { "x-content-type-options": nosniff, "content-type": type = "", "content-disposition": disp = "" } = res.headers;
      expect({ nosniff, inlineHtml: /text\/html/i.test(type) && !/attachment/i.test(disp) })
        .to.deep.equal({ nosniff: "nosniff", inlineHtml: false });
    });
  });

  describe("announcement routes have no working auth", () => {
    for (const [method, path] of [
      ["GET", "/api/announcements/"],
      ["GET", "/api/announcements/all/:courseId"],
      ["GET", "/api/announcements/:announcementId"],
      ["POST", "/api/announcements/:courseId"],
      ["PATCH", "/api/announcements/:announcementId"],
      ["DELETE", "/api/announcements/:announcementId"],
    ])
      rule("anon", method, path, 401, method === "GET" ? {} : { body: { title: "x", content: "y" } });
    rule("outsider", "GET", "/api/announcements/:announcementId", 403);
  });

  describe("exercises ignore membership and course scope", () => {
    rule("outsider", "GET", "/api/courses/:courseId/exercises", 403);
    rule("outsider", "GET", "/api/courses/:courseId/exercises/:exerciseId", 403);
    rule("otherInstructor", "PATCH", "/api/courses/:otherCourseId/exercises/:exerciseId", [403, 404], {
      body: { description: "sec_tampered" },
      check: async () => expect((await ExerciseModel.findById(f.exerciseId)).description).not.to.equal("sec_tampered"),
    });
  });

  describe("input errors crash the server", () => {
    rule("instructor", "POST", "/api/courses/:courseId/exercises", 400, {
      note: " without files",
      body: { title: "x", language: "python" },
    });
    rule("instructor", "POST", "/api/assignments/:courseId", 400, {
      note: " with weight overflow and no title",
      body: { total: 10, weight: 150 },
    });
  });

  describe("sign-in operator injection", () => {
    // f.instructor is the first user and has this password, so an operator that got through would log in.
    rule("anon", "POST", "/api/signin", [400, 401], {
      note: " with email {$ne: null} (no session created)",
      body: { email: { $ne: null }, password: "pw123456" },
      check: async (res, agent) => expect((await agent.get("/api/session")).body.user, "session").to.equal(null),
    });
  });

  describe("send-changes without ops crashes the server", () => {
    spec("member send-changes without ops leaves the server running", async () => {
      const s = await memberDoc();
      s.emit("send-changes", {});
      await sleep(SETTLE);
      await alive();
    });
  });

  // Last: a regression here (e.g. an outsider deleting the document) would disturb the blocks above.
  describe("already-secure regression guards", () => {
    for (const who of ["student", "outsider"])
      rule(who, "PUT", "/api/courses/:courseId", 403, { body: () => ({ title: uniq() }) });
    rule("outsider", "GET", "/api/modules/:courseId", 403);
    for (const method of ["POST", "DELETE"]) rule("outsider", method, "/api/documents/:courseId", [403, 404]);
    rule("classmate", "PATCH", "/api/assignments/submit/:courseId/:assignmentId/:submissionId", [403, 404], {
      note: " (another student's submission)",
      body: { submissionComments: "sec_tampered" },
      check: async () =>
        expect((await GradeModel.findById(f.submissionId)).submissionComments).to.equal(f.submissionMarker),
    });
  });

  // After the guards: a regressed /integration drops the test database.
  describe("in-memory sessions, insecure cookie, /integration drops the database", () => {
    spec("a session survives a fresh app instance (Mongo-backed store)", async () => {
      const fresh = await freshServer();
      const res = await request.execute(fresh).keepOpen().get("/api/session").set("Cookie", f.student.cookie);
      fresh.close();
      expect([res.status, res.body.user?._id]).to.deep.equal([200, f.student.id]);
    });
    spec("production session cookie is Secure behind an https proxy", async () => {
      const fresh = await freshServer("production");
      const name = uniq();
      const res = await request
        .execute(fresh)
        .post("/api/signup")
        .set("X-Forwarded-Proto", "https")
        .send({ username: name, email: `${name}@test.com`, password: "pw123456" });
      fresh.close();
      expect(res.headers["set-cookie"]?.[0], "control: a session cookie is set").to.match(/^lms\.sid=.*; Secure/);
    });
    rule("anon", "GET", "/integration", 404);
  });
});
