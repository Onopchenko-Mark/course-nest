import axios from "axios";

const api = axios.create({
  baseURL: `${process.env.NEXT_PUBLIC_SERVER_URL}/api`,
  headers: {
    "Content-Type": "application/json",
  },
  withCredentials: true,
});

// Set by AuthProvider: sends a visitor without a session to the login page.
let onSignedOut = () => {};
export const setOnSignedOut = (handler: () => void) => {
  onSignedOut = handler;
};

// Any 401 means there is no session, except a wrong password on /signin.
// error.signedOut stops handleAxiosError from also toasting it.
api.interceptors.response.use(undefined, (error) => {
  const url = error.config?.url;
  if (error.response?.status === 401 && url !== "/signin") {
    error.signedOut = true;
    onSignedOut();
  }
  return Promise.reject(error);
});

export default api;
