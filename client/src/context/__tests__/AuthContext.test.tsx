import fs from "fs";
import path from "path";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import toast from "react-hot-toast";
import { AuthProvider, useAuth } from "../AuthContext";
import { PUBLIC_PATHS, isPrivatePath } from "@/constants/paths";
import api, { setOnSignedOut } from "@/utils/axiosInstance";
import { hasIntent, saveIntent, takeIntent } from "@/utils/signInIntent";
import LoginPage from "@/app/(registration)/login/page";

const push = jest.fn();
const replace = jest.fn();
let pathname = "/";
const router = { push, replace };
jest.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => pathname }));
jest.mock("@/utils/axiosInstance", () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn() }, setOnSignedOut: jest.fn() }));
jest.mock("react-hot-toast", () => ({ __esModule: true, default: { error: jest.fn(), success: jest.fn() } }));

// GET /session without a session: a normal answer with no user, not an error.
const signedOut = { data: { user: null } };

const Status = () => <p>{useAuth().loading ? "checking" : "done"}</p>;

// Moving to another page: the previous render goes, sessionStorage stays.
const renderAt = async (path: string, session?: object) => {
  cleanup();
  pathname = path;
  if (session) (api.get as jest.Mock).mockResolvedValue({ data: session });
  else (api.get as jest.Mock).mockResolvedValue(signedOut);
  render(<AuthProvider><Status /></AuthProvider>);
  await waitFor(() => expect(screen.getByText("done")).toBeInTheDocument());
};

describe("AuthProvider signed out", () => {
  afterEach(() => sessionStorage.clear());

  it.each(["/", "/login", "/signup", "/privacy"])("stays on the public page %s without a toast", async (path) => {
    await renderAt(path);
    expect(push).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("sends a private page to the login page", async () => {
    await renderAt("/dashboard");
    expect(push).toHaveBeenCalledWith("/login");
  });

  it.each(["/no-such-page", "/dashboards", "/courses/c1", "/login/extra"])(
    "leaves the unknown URL %s to the 404 page, without a toast or a saved page",
    async (path) => {
      await renderAt(path);
      expect(push).not.toHaveBeenCalled();
      expect(toast.error).not.toHaveBeenCalled();
      expect(hasIntent()).toBe(false);
    }
  );

  it("shows no error on an unknown URL when the server cannot be reached", async () => {
    cleanup();
    pathname = "/no-such-page";
    (api.get as jest.Mock).mockRejectedValue(new Error("Network Error"));
    render(<AuthProvider><Status /></AuthProvider>);
    await waitFor(() => expect(screen.getByText("done")).toBeInTheDocument());
    expect(toast.error).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

  it("sends an action that needs a session to the login page", async () => {
    await renderAt("/");
    act(() => (setOnSignedOut as jest.Mock).mock.calls[0][0]());
    expect(push).toHaveBeenCalledWith("/login");
  });

  it("gives up on a pending intent back on the landing page, not on the sign-in pages", async () => {
    saveIntent({ join: "c1" });
    await renderAt("/signup");
    expect(hasIntent()).toBe(true);
    await renderAt("/");
    expect(hasIntent()).toBe(false);
  });
});

describe("AuthProvider after signing in", () => {
  const session = { user: { username: "sam" } };
  afterEach(() => sessionStorage.clear());

  it("goes back to the private page that sent the visitor to log in", async () => {
    await renderAt("/currentCourses/c1");
    expect(push).toHaveBeenCalledWith("/login");
    await renderAt("/login", session);
    expect(replace).toHaveBeenCalledWith("/currentCourses/c1");
    expect(hasIntent()).toBe(false);
  });

  it("joins the course the visitor tried to enrol in", async () => {
    saveIntent({ join: "c1" });
    (api.post as jest.Mock).mockResolvedValue({});
    await renderAt("/dashboard", session);
    expect(api.post).toHaveBeenCalledWith("courses/c1/join");
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/currentCourses"));
  });

  it("goes nowhere without a pending intent", async () => {
    await renderAt("/dashboard", session);
    expect(replace).not.toHaveBeenCalled();
  });
});

describe("AuthProvider logout", () => {
  const LogOut = () => {
    const { logout } = useAuth();
    return <button onClick={logout}>out</button>;
  };

  it("posts JSON to /signout and goes to the login page", async () => {
    cleanup();
    pathname = "/dashboard";
    (api.get as jest.Mock).mockResolvedValue({ data: { user: { username: "sam" } } });
    (api.post as jest.Mock).mockResolvedValue({});
    render(<AuthProvider><LogOut /></AuthProvider>);
    await act(async () => screen.getByText("out").click());
    expect(api.post).toHaveBeenCalledWith("/signout", {});
    expect(api.get).not.toHaveBeenCalledWith("/signout");
    expect(toast.success).toHaveBeenCalledWith("Logout success!");
    expect(push).toHaveBeenCalledWith("/login");
  });
});

describe("AuthProvider across navigations", () => {
  const seen: unknown[] = [];
  const loadings: boolean[] = [];
  // Shows the user and loading state, records them on each render, and offers logout and refreshUser.
  const Consumer = () => {
    const { user, loading, logout, refreshUser } = useAuth();
    seen.push(user);
    loadings.push(loading);
    return (
      <>
        <p>{loading ? "checking" : "done"}</p>
        <p>{user?.username ?? "nobody"}</p>
        <button onClick={logout}>logout</button>
        <button onClick={refreshUser}>refresh</button>
      </>
    );
  };
  const tree = () => <AuthProvider><Consumer /></AuthProvider>;
  // Renders at a path and waits for the first session check; the returned function changes the page.
  const start = async (path: string, session?: object) => {
    cleanup();
    seen.length = 0;
    loadings.length = 0;
    pathname = path;
    if (session) (api.get as jest.Mock).mockResolvedValue({ data: session });
    else (api.get as jest.Mock).mockResolvedValue(signedOut);
    const view = render(tree());
    await waitFor(() => expect(screen.getByText("done")).toBeInTheDocument());
    return (to: string) => {
      pathname = to;
      view.rerender(tree());
    };
  };
  const sessionCalls = () => (api.get as jest.Mock).mock.calls.filter(([url]) => url === "/session").length;
  afterEach(() => sessionStorage.clear());

  it("does not check the session again when moving between pages", async () => {
    const navigate = await start("/dashboard", { user: { username: "sam" } });
    const after = loadings.length;
    navigate("/currentCourses");
    navigate("/currentCourses/c1/grades");
    expect(sessionCalls()).toBe(1);
    expect(screen.getByText("done")).toBeInTheDocument();
    expect(loadings.slice(after)).not.toContain(true);
  });

  it("keeps the same user object across navigations", async () => {
    const navigate = await start("/dashboard", { user: { username: "sam" } });
    navigate("/currentCourses");
    navigate("/manageCourses");
    expect(new Set(seen.filter(Boolean)).size).toBe(1);
  });

  it("signed out, going back to the landing page drops a pending intent", async () => {
    saveIntent({ join: "c1" });
    const navigate = await start("/login");
    expect(hasIntent()).toBe(true);
    navigate("/");
    expect(hasIntent()).toBe(false);
    expect(sessionCalls()).toBe(1);
  });

  it("signed out, moving to a private page sends the visitor to log in", async () => {
    const navigate = await start("/");
    navigate("/dashboard");
    expect(push).toHaveBeenCalledWith("/login");
    expect(takeIntent()).toEqual({ path: "/dashboard" });
    expect(sessionCalls()).toBe(1);
  });

  it("signed out, moving to an unknown URL does nothing", async () => {
    const navigate = await start("/");
    navigate("/no-such-page");
    expect(push).not.toHaveBeenCalled();
    expect(hasIntent()).toBe(false);
  });

  it("signed out, moving between public pages does nothing", async () => {
    const navigate = await start("/login");
    navigate("/signup");
    navigate("/privacy");
    expect(push).not.toHaveBeenCalled();
    expect(hasIntent()).toBe(false);
  });

  it("a failed request after load does not sign the user out", async () => {
    const navigate = await start("/dashboard", { user: { username: "sam" } });
    (api.get as jest.Mock).mockRejectedValue(new Error("Network Error"));
    navigate("/currentCourses");
    expect(push).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
    expect(screen.getByText("sam")).toBeInTheDocument();
  });

  it("logout does not remember the page it left", async () => {
    const navigate = await start("/dashboard", { user: { username: "sam" } });
    (api.get as jest.Mock).mockResolvedValue({});
    fireEvent.click(screen.getByText("logout"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/login"));
    await waitFor(() => expect(screen.getByText("done")).toBeInTheDocument());
    navigate("/login");
    expect(hasIntent()).toBe(false);
  });

  it("refreshUser reloads the user without a loading state", async () => {
    await start("/dashboard", { user: { username: "sam" } });
    const after = loadings.length;
    (api.get as jest.Mock).mockResolvedValue({ data: { user: { username: "sammy" } } });
    fireEvent.click(screen.getByText("refresh"));
    expect(await screen.findByText("sammy")).toBeInTheDocument();
    expect(loadings.slice(after)).not.toContain(true);
    expect(push).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });

  it("refreshUser keeps the user when the reload fails", async () => {
    await start("/dashboard", { user: { username: "sam" } });
    (api.get as jest.Mock).mockRejectedValue(new Error("Network Error"));
    fireEvent.click(screen.getByText("refresh"));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(screen.getByText("sam")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it("refreshUser signs out when the server reports no session", async () => {
    await start("/dashboard", { user: { username: "sam" } });
    (api.get as jest.Mock).mockResolvedValue(signedOut);
    fireEvent.click(screen.getByText("refresh"));
    expect(await screen.findByText("nobody")).toBeInTheDocument();
    expect(push).toHaveBeenCalledWith("/login");
  });

  it("completes the partial user that signing in returns", async () => {
    const SignIn = () => {
      const { user, login } = useAuth();
      return <button onClick={() => login("sam@x.dev", "pw")}>{user?.profilePicture ?? "no picture"}</button>;
    };
    cleanup();
    pathname = "/login";
    (api.get as jest.Mock)
      .mockResolvedValueOnce(signedOut)
      .mockResolvedValue({ data: { user: { username: "sam", profilePicture: "data:x" } } });
    (api.post as jest.Mock).mockResolvedValue({ data: { username: "sam", email: "sam@x.dev" } });
    render(<AuthProvider><SignIn /></AuthProvider>);
    fireEvent.click(await screen.findByText("no picture"));
    expect(await screen.findByText("data:x")).toBeInTheDocument();
  });
});

describe("AuthProvider with the login page", () => {
  afterEach(() => sessionStorage.clear());

  it("goes back to the page that sent the visitor to log in, even when the full user arrives late", async () => {
    cleanup();
    replace.mockClear();
    pathname = "/login";
    saveIntent({ path: "/currentCourses/c1" });
    let completeUser: (value: unknown) => void = () => {};
    (api.get as jest.Mock).mockImplementation((url: string) => {
      if (url === "/auth/providers") return Promise.resolve({ data: { google: false } });
      return (api.get as jest.Mock).mock.calls.filter(([u]) => u === "/session").length === 1
        ? Promise.resolve(signedOut)
        : new Promise((resolve) => (completeUser = resolve));
    });
    (api.post as jest.Mock).mockResolvedValue({ data: { username: "sam", email: "sam@x.dev" } });
    render(<AuthProvider><LoginPage /></AuthProvider>);
    fireEvent.change(await screen.findByLabelText(/email/i), { target: { value: "sam@x.dev" } });
    fireEvent.submit(screen.getByTestId("login-form"));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/currentCourses/c1"));
    await act(async () => completeUser({ data: { user: { username: "sam", profilePicture: "data:x" } } }));
    expect(replace.mock.calls).toEqual([["/currentCourses/c1"]]);
  });
});

describe("AuthProvider session hint", () => {
  afterEach(() => {
    localStorage.clear();
    delete document.documentElement.dataset.session;
  });

  it("remembers a confirmed session", async () => {
    await renderAt("/", { user: { username: "sam" } });
    expect(localStorage.getItem("lms.sessionHint")).toBeTruthy();
  });

  it("forgets the session when the server reports none", async () => {
    localStorage.setItem("lms.sessionHint", String(Date.now()));
    document.documentElement.dataset.session = "1";
    await renderAt("/");
    expect(localStorage.getItem("lms.sessionHint")).toBeNull();
    expect(document.documentElement.dataset.session).toBeUndefined();
  });
});

describe("AuthProvider when the server ends the session", () => {
  it("forgets the user and goes to log in, without remembering the page", async () => {
    pathname = "/textEditor/d1";
    (api.get as jest.Mock).mockResolvedValue({ data: { user: { username: "sam" } } });
    const { result } = renderHook(useAuth, { wrapper: AuthProvider });
    await waitFor(() => expect(result.current.user).toEqual({ username: "sam" }));
    act(() => result.current.sessionEnded());
    expect(result.current.user).toBeNull();
    expect(push).toHaveBeenCalledWith("/login");
    expect(hasIntent()).toBe(false);
  });
});

describe("isPrivatePath", () => {
  it.each(["/dashboard", "/currentCourses", "/currentCourses/c1/grades", "/manageCourses/c1", "/createCourse", "/exploreCourses", "/textEditor/d1"])(
    "%s is private",
    (path) => expect(isPrivatePath(path)).toBe(true)
  );

  it.each(["/", "/login", "/signup", "/privacy", "/no-such-page", "/dashboards", "/currentCoursesX/c1"])(
    "%s is not",
    (path) => expect(isPrivatePath(path)).toBe(false)
  );

  // A new top-level page must be listed as private or added here as public, or a signed-out
  // visitor sees it without being sent to log in.
  it("covers every top-level route in src/app", () => {
    const routes = (dir: string): string[] =>
      fs
        .readdirSync(dir, { withFileTypes: true })
        .filter((e) => e.isDirectory() && !e.name.startsWith("_"))
        .flatMap((e) => (e.name.startsWith("(") ? routes(path.join(dir, e.name)) : [`/${e.name}`]));
    const unlisted = routes(path.join(__dirname, "../../app")).filter(
      (r) => !isPrivatePath(r) && !PUBLIC_PATHS.includes(r)
    );
    expect(unlisted).toEqual([]);
  });
});
