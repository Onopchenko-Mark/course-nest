"use client";
import { User } from "@/schema/user.types";
import api, { setOnSignedOut } from "@/utils/axiosInstance";
import handleAxiosError from "@/utils/handleAxiosError";
import { clearIntent, saveIntent, takeIntent } from "@/utils/signInIntent";
import { writeSessionHint } from "@/utils/sessionHint";
import { isPrivatePath } from "@/constants/paths";
import { useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import toast from "react-hot-toast";
import { usePathname } from "next/navigation";

type AuthContextType = {
  user: User | null;
  loading: boolean;
  // Resolves true once the account exists; errors are toasted here.
  signup: (username: string, email: string, password: string) => Promise<boolean>;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
  // Reloads the signed-in user from the server (e.g. after a profile save), without a loading state.
  refreshUser: () => Promise<void>;
  // The server refused or ended the session outside an API request (the document socket).
  sessionEnded: () => void;
};

const AuthContext = createContext<AuthContextType | null>(null);

// GET /session answers 200 with user null when signed out: only a user object signs in.
const sessionUser = async (): Promise<User | null> => (await api.get("/session")).data?.user ?? null;

export const AuthProvider = ({ children }: { children: React.ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const router = useRouter();
  const pathname = usePathname();

  // The page the visitor is on now, for results that arrive after a navigation.
  const pathRef = useRef(pathname);
  useEffect(() => {
    pathRef.current = pathname;
  }, [pathname]);

  // Sends a visitor without a session to log in, remembering the private page they were on.
  const toLogin = useCallback(() => {
    const path = pathRef.current;
    if (isPrivatePath(path)) saveIntent({ path: path + window.location.search });
    router.push("/login");
  }, [router]);

  // A page without a session: the landing page drops a pending intent, a private page sends the
  // visitor to log in, and any other page (public, or an unknown URL's 404) works signed out.
  const signedOutHere = useCallback(() => {
    const path = pathRef.current;
    if (path === "/") clearIntent();
    else if (isPrivatePath(path)) toLogin();
  }, [toLogin]);

  // The session check's answer: a user, or null when signed out.
  const applySession = useCallback(
    (next: User | null) => {
      setUser(next);
      if (!next) signedOutHere();
    },
    [signedOutHere]
  );

  // Reloads the signed-in user (after sign-in, or a profile save), without a loading state,
  // so protected pages are not swapped for the "Authorizing..." spinner.
  const refreshUser = useCallback(async () => {
    try {
      applySession(await sessionUser());
    } catch (error) {
      handleAxiosError(error); // keep the user we have
    }
  }, [applySession]);

  const signup = async (username: string, email: string, password: string) => {
    setLoading(true);
    try {
      const response = await api.post("/signup", {
        username,
        email,
        password,
      });
      setUser({ ...response.data });
      void refreshUser(); // /signup returns only part of the user
      return true;
    } catch (error) {
      handleAxiosError(error);
      return false;
    } finally {
      setLoading(false);
    }
  };

  const login = async (email: string, password: string) => {
    setLoading(true);
    try {
      const response = await api.post("/signin", {
        email,
        password,
      });
      setUser({ ...response.data });
      void refreshUser(); // /signin returns only part of the user
      toast.success("Login successful!");
    } catch (error) {
      handleAxiosError(error);
    }
    setLoading(false);
  };

  const logout = async () => {
    setLoading(true);
    try {
      // A JSON body: the server refuses sign-out without one (no cross-site form can send it).
      await api.post("/signout", {});
      setUser(null);
      toast.success("Logout success!");
      router.push("/login");
    } catch (error) {
      handleAxiosError(error);
    }
    setLoading(false);
  };

  // Check the session once, when the app loads (a page load or refresh). Client navigations
  // keep the user already known; a session that expires later is caught by the axios interceptor.
  useEffect(() => {
    sessionUser()
      .then(applySession)
      .catch((error) => {
        if (!isPrivatePath(pathRef.current)) signedOutHere();
        else handleAxiosError(error);
        setUser(null);
      })
      .finally(() => setLoading(false));
  }, [applySession, signedOutHere]);

  // Signed out, moving to another page applies that page's rule without asking the server again.
  // Only a real page change counts, so logging out does not remember the page it left.
  const lastPath = useRef(pathname);
  useEffect(() => {
    if (lastPath.current === pathname) return;
    lastPath.current = pathname;
    if (!loading && !user) signedOutHere();
  }, [pathname, loading, user, signedOutHere]);

  // Remember for the next page load whether this browser is signed in (see sessionHint.ts).
  useEffect(() => {
    if (!loading) writeSessionHint(!!user);
  }, [user, loading]);

  // Forgets the user and goes to log in, without remembering the page, like a fresh visit to /login
  const sessionEnded = useCallback(() => {
    setUser(null);
    router.push("/login");
  }, [router]);

  // A request refused for lack of a session (never signed in, or it expired)
  useEffect(() => {
    setOnSignedOut(() => {
      setUser(null);
      toLogin();
    });
  }, [toLogin]);

  // Once signed in (form, signup or Google), carry on with what sent the visitor to sign in.
  useEffect(() => {
    if (!user || loading) return;
    const { path, join } = takeIntent();
    if (join)
      api
        .post(`courses/${join}/join`)
        .catch(handleAxiosError)
        .finally(() => router.replace("/currentCourses"));
    else if (path) router.replace(path);
  }, [user, loading, router]);

  return (
    <AuthContext.Provider value={{ user, signup, login, logout, loading, refreshUser, sessionEnded }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
};
