import { api, setToken, getToken } from './apiClient.js';

// Server-backed accounts (replaces the old localStorage user store in database.js)
export const login = async (email, password) => {
  const { user, token } = await api('/auth/login', { method: 'POST', body: { email, password }, anonymous: true });
  setToken(token);
  return user;
};

// Phone + SMS code login, for people who do not use email
export const requestOtp = (phone) => api('/auth/otp/request', { method: 'POST', body: { phone }, anonymous: true });
export const verifyOtp = async (phone, code) => {
  const { user, token } = await api('/auth/otp/verify', { method: 'POST', body: { phone, code }, anonymous: true });
  setToken(token);
  return user;
};

// Phone + 6 digit PIN login
export const loginWithPin = async (phone, pin) => {
  const { user, token } = await api('/auth/pin/login', { method: 'POST', body: { phone, pin }, anonymous: true });
  setToken(token);
  return user;
};

export const register = async (details) => {
  const { user, token } = await api('/auth/register', { method: 'POST', body: details, anonymous: true });
  setToken(token);
  return user;
};

// Restore the session on page load; null if not logged in or the token expired
export const currentUser = async ({ signal } = {}) => {
  const token = getToken();
  if (!token) return null;
  try {
    const { user } = await api('/auth/me', { signal });
    return getToken() === token ? user : null;
  } catch (error) {
    if (error.status !== 401) throw error;
    if (getToken() === token) setToken(null);
    return null;
  }
};

export const logout = () => setToken(null);
