import User from '../models/User.js';
import { badRequest, forbidden, unauthorized, HttpError } from '../utils/httpError.js';
import * as v from '../utils/validate.js';
import { hashPassword, verifyPassword, signToken } from './authService.js';
import { isBlocked, recordFailure, clearFailures, retryAfterSeconds } from '../utils/throttle.js';

// Phone + 6 digit PIN login, for farmers who cannot get SMS codes or do not type email addresses.
// A PIN is far easier to guess than a password (a million combinations), so it is locked down harder:
// five wrong tries on a number lock that number for 15 minutes from every address, weak PINs are refused,
// and a number shared by several accounts cannot use it.
const MAX_FAILURES = 5;
const WEAK = new Set(['000000', '111111', '222222', '333333', '444444', '555555', '666666', '777777', '888888', '999999', '123456', '654321', '121212', '112233', '123123', '000001', '123321']);

const tenDigits = (phone) => v.phone(phone).slice(-10);
const validPin = (pin) => {
  const p = String(pin ?? '');
  if (!/^\d{6}$/.test(p)) throw badRequest('The PIN must be exactly 6 digits');
  if (WEAK.has(p)) throw badRequest('That PIN is too easy to guess. Pick one that is not a repeat or a simple run of numbers.');
  return p;
};

// Signed-in user sets or changes their PIN. Needs the account password (or the old PIN), so a borrowed phone cannot set one.
export const setPin = async (user, body = {}) => {
  const pin = validPin(body.pin);
  if (!user.phone || user.phone.length < 10) throw badRequest('Add your mobile number to your profile first');
  const dup = await User.countDocuments({ phone: new RegExp(`${user.phone.slice(-10)}$`) });
  if (dup > 1) throw badRequest('Another account uses this mobile number, so PIN login cannot be used here');

  const full = await User.findById(user._id).select('+passwordHash +pinHash');
  const okPassword = typeof body.password === 'string' && (await verifyPassword(body.password, full.passwordHash));
  const okOldPin = body.currentPin && full.pinHash && (await verifyPassword(String(body.currentPin), full.pinHash));
  if (!okPassword && !okOldPin) throw unauthorized('Enter your account password to set a PIN');

  full.pinHash = await hashPassword(pin);
  full.pinSet = true;
  await full.save();
  return { pinSet: true };
};

export const removePin = async (user, body = {}) => {
  const full = await User.findById(user._id).select('+passwordHash');
  if (typeof body.password !== 'string' || !(await verifyPassword(body.password, full.passwordHash))) throw unauthorized('Enter your account password to remove the PIN');
  await User.updateOne({ _id: user._id }, { $set: { pinSet: false }, $unset: { pinHash: 1 } });
  return { pinSet: false };
};

export const loginWithPin = async (body = {}) => {
  const phone = tenDigits(body.phone);
  if (phone.length !== 10) throw badRequest('Enter your 10 digit mobile number');
  const pin = String(body.pin ?? '');
  if (!/^\d{6}$/.test(pin)) throw badRequest('Enter your 6 digit PIN');

  const key = `pin:${phone}`; // by number, not address: a PIN must not be guessable from many places
  if (isBlocked(key, MAX_FAILURES)) throw new HttpError(429, 'Too many wrong PINs. Please wait about 15 minutes, or log in with a code or your password.', { retryAfterSeconds: retryAfterSeconds(key) });

  const users = await User.find({ phone: new RegExp(`${phone}$`) }).select('+pinHash');
  const user = users.length === 1 ? users[0] : null;
  const ok = Boolean(user?.pinHash) && (await verifyPassword(pin, user.pinHash));
  if (!ok) {
    recordFailure(key);
    // Same answer for an unknown number, a number without a PIN, and a wrong PIN
    throw unauthorized('The mobile number or PIN is wrong');
  }
  if (user.disabled) throw forbidden('This account has been suspended. Please contact AgriLoop support.');
  clearFailures(key);
  return { user: user.toPublic(), token: signToken(user) };
};
