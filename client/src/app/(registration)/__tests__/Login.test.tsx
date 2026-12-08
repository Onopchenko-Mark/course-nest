import { act, render, screen, fireEvent, waitFor } from "@testing-library/react";
import LoginPage from "../login/page";
import { useAuth } from "@/context/AuthContext";
import { useRouter } from "next/navigation";
import api from "@/utils/axiosInstance";
import { resetGoogleLoginCache } from "@/hooks/useGoogleLogin";
import "@testing-library/jest-dom";

// Mocking dependencies
jest.mock("next/navigation", () => ({
  useRouter: jest.fn(),
}));

jest.mock("@/context/AuthContext", () => ({
  useAuth: jest.fn(),
}));

jest.mock("@/utils/axiosInstance", () => ({ get: jest.fn() }));
const providers = (google: boolean) =>
  (api.get as jest.Mock).mockResolvedValue({ data: { google } });
// The form shows once the Google check has answered.
const renderLoaded = async () => {
  render(<LoginPage />);
  await screen.findByTestId("login-form");
};

describe("LoginPage", () => {
  let mockLogin: jest.Mock;
  let mockReplace: jest.Mock;

  beforeEach(() => {
    mockLogin = jest.fn().mockResolvedValue(undefined);
    mockReplace = jest.fn();

    (useAuth as jest.Mock).mockReturnValue({
      user: null,
      loading: false,
      login: mockLogin,
    });

    (useRouter as jest.Mock).mockReturnValue({ replace: mockReplace });
    providers(false);
    resetGoogleLoginCache();
    window.history.replaceState(null, "", "/login");
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  test("renders the login form correctly", async () => {
    (useAuth as jest.Mock).mockReturnValue({
      user: null,
      loading: false,
      login: mockLogin,
    });

    await renderLoaded();

    expect(
      screen.getByRole("heading", { level: 1, name: /welcome back!/i })
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/email/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/password/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /log in/i })).toBeInTheDocument();
  });

  test("displays loading spinner when loading is true", async () => {
    (useAuth as jest.Mock).mockReturnValue({
      user: null,
      loading: true,
      login: mockLogin,
    });

    await act(async () => render(<LoginPage />));

    expect(screen.getByText(/loading.../i)).toBeInTheDocument();
  });

  test("calls login function when form is submitted", async () => {
    (useAuth as jest.Mock).mockReturnValue({
      user: null,
      loading: false,
      login: mockLogin,
    });

    await renderLoaded();

    // Ensure inputs exist
    const emailInput = screen.getByLabelText(/email/i);
    const passwordInput = screen.getByLabelText(/password/i);
    const form = screen.getByTestId("login-form");

    fireEvent.change(emailInput, { target: { value: "test@example.com" } });
    fireEvent.change(passwordInput, { target: { value: "password123" } });

    expect(emailInput).toHaveValue("test@example.com");
    expect(passwordInput).toHaveValue("password123");

    fireEvent.submit(form);

    await waitFor(() => {
      expect(mockLogin).toHaveBeenCalledTimes(1);
      expect(mockLogin).toHaveBeenCalledWith("test@example.com", "password123");
    });
  });

  test("redirects when user is authenticated", async () => {
    (useAuth as jest.Mock).mockReturnValue({
      user: { email: "test@example.com" },
      loading: false,
      login: mockLogin,
    });

    render(<LoginPage />);

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith("/dashboard");
    });
  });

  test("leaves the redirect to a pending intent", async () => {
    sessionStorage.setItem("signInIntent", JSON.stringify({ join: "c1" }));
    (useAuth as jest.Mock).mockReturnValue({ user: { email: "test@example.com" }, loading: false, login: mockLogin });

    render(<LoginPage />);

    expect(await screen.findByText(/loading.../i)).toBeInTheDocument();
    expect(mockReplace).not.toHaveBeenCalled();
    sessionStorage.clear();
  });

  test("shows Continue with Google only when the server offers it", async () => {
    providers(true);
    render(<LoginPage />);
    const link = await screen.findByRole("link", { name: /continue with google/i });
    expect(link).toHaveAttribute("href", expect.stringMatching(/\/api\/auth\/google$/));
    expect(api.get).toHaveBeenCalledWith("/auth/providers", expect.objectContaining({ timeout: expect.any(Number) }));
  });

  test("keeps the spinner until the providers check answers, then shows the Google button with the form", async () => {
    let answer: (value: unknown) => void = () => {};
    (api.get as jest.Mock).mockReturnValue(new Promise((resolve) => (answer = resolve)));
    render(<LoginPage />);
    expect(screen.getByText(/loading.../i)).toBeInTheDocument();
    expect(screen.queryByTestId("login-form")).not.toBeInTheDocument();
    answer({ data: { google: true } });
    await screen.findByTestId("login-form");
    expect(screen.getByRole("link", { name: /continue with google/i })).toBeInTheDocument();
  });

  test("asks for the providers once per page load, so coming back shows the form at once", async () => {
    providers(true);
    const first = render(<LoginPage />);
    await screen.findByTestId("login-form");
    first.unmount();
    render(<LoginPage />);
    expect(screen.getByTestId("login-form")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /continue with google/i })).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledTimes(1);
  });

  test("shows the form without the Google button when the providers check fails", async () => {
    (api.get as jest.Mock).mockRejectedValue(new Error("down"));
    await renderLoaded();
    expect(screen.queryByRole("link", { name: /google/i })).not.toBeInTheDocument();
  });

  test("hides the Google button when the server does not offer it", async () => {
    await renderLoaded();
    expect(screen.queryByRole("link", { name: /google/i })).not.toBeInTheDocument();
  });

  test("hides the demo when NEXT_PUBLIC_DEMO is not true", async () => {
    await renderLoaded();
    expect(screen.queryByText(/try the demo/i)).not.toBeInTheDocument();
  });

  test("signs in as a demo account when NEXT_PUBLIC_DEMO is true", async () => {
    process.env.NEXT_PUBLIC_DEMO = "true";
    try {
      await renderLoaded();
      const demo = screen.getByRole("region", { name: /try the demo/i });
      expect(demo).toHaveTextContent(/demo data resets every night/i);
      fireEvent.click(screen.getByRole("button", { name: "Student" }));
      fireEvent.click(screen.getByRole("button", { name: "Instructor" }));
      await waitFor(() => {
        expect(mockLogin).toHaveBeenCalledWith("student@demo.coursenest.dev", "coursenest-demo");
        expect(mockLogin).toHaveBeenCalledWith("instructor@demo.coursenest.dev", "coursenest-demo");
      });
    } finally {
      delete process.env.NEXT_PUBLIC_DEMO;
    }
  });

  test("explains a failed Google sign-in", async () => {
    window.history.replaceState(null, "", "/login?error=google");
    await renderLoaded();
    expect(screen.getByRole("alert")).toHaveTextContent(/google sign-in did not work/i);
  });

  test("keeps the login column at least sm width on large screens", async () => {
    process.env.NEXT_PUBLIC_DEMO = "true";
    try {
      await renderLoaded();
      for (const el of [screen.getByTestId("login-form"), screen.getByRole("region", { name: /try the demo/i })]) {
        expect(el).toHaveClass("sm:w-80");
        expect(el.className).not.toMatch(/lg:w-\[20vw\]/);
      }
    } finally {
      delete process.env.NEXT_PUBLIC_DEMO;
    }
  });

  test("styles the Home link as small text", async () => {
    await renderLoaded();
    expect(screen.getByRole("link", { name: "< Home" })).toHaveClass("text-sm");
  });
});
