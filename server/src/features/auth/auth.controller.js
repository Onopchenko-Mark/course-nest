import bcrypt from "bcrypt";
import { randomBytes, randomUUID } from "crypto";
import { readFile, unlink, writeFile } from "fs/promises";
import { fileTypeFromBuffer } from "file-type";
import { UserModel } from "../../../models/userSchema.js";
import { HttpError } from "../../lib/http-error.js";
import { logger } from "../../lib/logger.js";
import { createSession, destroyOtherSessions, SESSION_COOKIE } from "../../config/session.js";
import { disconnectOtherSessions, disconnectSession, renameUser } from "../documents/documents.socket.js";
import { google, googleEnabled, googleUser } from "./google.service.js";

const PROFILES = new URL("../../../images/profiles/", import.meta.url);
const DEFAULT_PICTURE = "defaultAvatar.png";
const IMAGES = ["image/png", "image/jpeg", "image/gif", "image/webp"];
// Compared against when no user (or a Google-only user) matches, so a miss takes as long as a wrong password.
const DUMMY_HASH = bcrypt.hashSync("no-such-user", 10);

const TAKEN = "User with that email/username already exists";
// One rule for signup and profile update; the caller's own record never conflicts.
async function assertFree({ username, email }, self) {
  const taken = [username && { username }, email && { email }].filter(Boolean);
  if (taken.length && (await UserModel.exists({ $or: taken, ...(self && { _id: { $ne: self } }) })))
    throw new HttpError(409, TAKEN);
}
// The unique indexes are the real guard; a lost race gets the same answer as the pre-check.
const takenOnDuplicate = (err) => {
  throw err.code === 11000 ? new HttpError(409, TAKEN) : err;
};

// Signs the user out everywhere else: other session rows first, then their open document sockets.
async function signOutElsewhere(req) {
  await destroyOtherSessions(req);
  disconnectOtherSessions(req.session.user._id, req.sessionID);
}

// Stores an uploaded profile picture under a new name after checking its bytes are an image.
async function savePicture(file) {
  const type = await fileTypeFromBuffer(file.buffer);
  if (!IMAGES.includes(type?.mime)) throw new HttpError(400, "Profile picture must be a PNG, JPEG, GIF or WebP image");
  const name = `${randomUUID()}.${type.ext}`;
  await writeFile(new URL(name, PROFILES), file.buffer);
  return name;
}

export async function signup(req, res) {
  const { username, email, password } = req.body;
  await assertFree({ username, email });
  const user = await UserModel.create({ username, email, hash: await bcrypt.hash(password, 10) }).catch(takenOnDuplicate);
  await createSession(req, user);
  res.status(201).json({ username });
}

export async function signin(req, res) {
  const { email, password } = req.body;
  const user = await UserModel.findOne({ email }).select("+hash");
  const matches = await bcrypt.compare(password, user?.hash ?? DUMMY_HASH);
  if (!user?.hash || !matches) throw new HttpError(401, "Invalid credentials");
  await createSession(req, user);
  res.json({ username: user.username, email: user.email });
}

export function signout(req, res, next) {
  disconnectSession(req.sessionID);
  req.session.destroy((err) => {
    if (err) return next(err);
    res.clearCookie(SESSION_COOKIE).json({ message: "Successfully signed out." });
  });
}

export const getStatus = (req, res) => res.json({ authenticated: Boolean(req.session.user) });

// Signed out is a normal answer here (user null), not an error, so a visitor's first page load
// logs no failed request. The profile picture is inlined as a data URL (the client renders it
// directly). Its type is read from the stored bytes, so older pictures get the right one.
export async function getSession(req, res) {
  const user = req.session.user && (await UserModel.findById(req.session.user._id).select("+hash"));
  if (!user) return res.json({ user: null });
  const picture = await readFile(new URL(user.profilePicture, PROFILES)).catch(() => null);
  const { _id, username, email, about } = user;
  const mime = picture && (await fileTypeFromBuffer(picture))?.mime;
  const profilePicture = picture && `data:${IMAGES.includes(mime) ? mime : "image/jpeg"};base64,${picture.toString("base64")}`;
  res.json({ user: { _id, username, email, about, profilePicture, hasPassword: Boolean(user.hash), hasGoogle: Boolean(user.googleId), demo: Boolean(user.demo) } });
}

export async function updateMe(req, res) {
  const { name, email, about, password, currentPassword } = req.body;
  const user = await UserModel.findById(req.user._id).select("+hash");
  if (!user) throw new HttpError(404, "User not found.");
  // Demo accounts are shared: nobody may lock the others out of them.
  if (user.demo && [name, email, password].some((v) => v !== undefined))
    throw new HttpError(403, "Demo accounts cannot change their username, email or password.");
  // The schema trims and lowercases, as the stored email is, so resending your own is no change.
  const emailChanged = email !== undefined && email !== user.email;
  // A Google-linked account keeps the email Google verified, or the owner of a new address could
  // never sign in with Google (googleUser only links accounts without a googleId).
  if (user.googleId && emailChanged) throw new HttpError(403, "Accounts that use Google sign-in cannot change their email.");
  await assertFree({ username: name, email }, user._id);
  // Password and email (the sign-in identifier) changes need the current password, so a session
  // alone cannot lock the owner out. A Google-only user (no hash) sets a first password without one.
  if ((password || emailChanged) && user.hash && !(await bcrypt.compare(currentPassword ?? "", user.hash)))
    throw new HttpError(403, "Current password is incorrect");

  const changes = Object.entries({ username: name, email, about }).filter(([, v]) => v !== undefined);
  const oldPicture = user.profilePicture;
  user.set(Object.fromEntries(changes));
  const renamed = user.isModified("username");
  if (password) user.hash = await bcrypt.hash(password, 10);
  const picture = req.file && (await savePicture(req.file));
  if (picture) user.profilePicture = picture;
  try {
    await user.save();
  } catch (err) {
    // A failed save must not leave an unreferenced file in the profiles volume.
    if (picture) await unlink(new URL(picture, PROFILES)).catch(() => {});
    takenOnDuplicate(err);
  }

  if (picture && oldPicture !== DEFAULT_PICTURE) await unlink(new URL(oldPicture, PROFILES)).catch(() => {});
  // A convenience cache only: stored and broadcast names are read from the database.
  req.session.user.username = user.username;
  if (renamed) renameUser(user._id, user.username);
  if (password) await signOutElsewhere(req);
  res.json({ message: "Profile updated successfully!" });
}

export const providers = (req, res) => res.json({ google: googleEnabled() });

// A random state (CSRF) and nonce (ID token replay) live in the session until the callback.
export function googleStart(req, res) {
  const [state, nonce] = [randomBytes(16).toString("hex"), randomBytes(16).toString("hex")];
  req.session.google = { state, nonce };
  res.redirect(google.authUrl(state, nonce));
}

// Every failure lands on the login page with a generic flag; details never reach the browser.
// Expected rejections (state, nonce, unverified email) are silent; anything else is logged.
export async function googleCallback(req, res) {
  const fail = () => res.redirect(`${process.env.FRONTEND_URL}/login?error=google`);
  const expected = req.session.google;
  delete req.session.google;
  const { code, state } = req.query;
  if (!expected || state !== expected.state || typeof code !== "string") return fail();
  try {
    const payload = await google.verifyCode(code);
    if (payload.nonce !== expected.nonce || payload.email_verified !== true) return fail();
    const { user, linked } = await googleUser(payload);
    await createSession(req, user);
    // Signup never verifies emails: linking removed the old password (googleUser); also drop its sessions.
    if (linked) await signOutElsewhere(req);
    res.redirect(`${process.env.FRONTEND_URL}/dashboard`);
  } catch (err) {
    logger.error(err);
    fail();
  }
}

export async function saveCode(req, res) {
  const { language, code } = req.body;
  const user = await UserModel.findByIdAndUpdate(req.user._id, { savedCode: code, savedLanguage: language });
  if (!user) throw new HttpError(404, "User not found.");
  res.json({ message: `Code for ${language} saved successfully` });
}

export async function getSavedCode(req, res) {
  const user = await UserModel.findById(req.user._id).select("+savedCode");
  if (!user) throw new HttpError(404, "User not found.");
  res.json({ savedCode: user.savedCode, savedLanguage: user.savedLanguage });
}
