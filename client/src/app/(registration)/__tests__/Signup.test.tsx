import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import SignupForm from "../signup/page";
import { useAuth } from "@/context/AuthContext";
import api from "@/utils/axiosInstance";
import { resetGoogleLoginCache } from "@/hooks/useGoogleLogin";

jest.mock("next/navigation", () => ({ useRouter: () => ({ replace: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: jest.fn() }));
jest.mock("@/utils/axiosInstance", () => ({ get: jest.fn() }));

const signup = jest.fn().mockResolvedValue(false);
const providers = (google: boolean) => (api.get as jest.Mock).mockResolvedValue({ data: { google } });

beforeEach(() => {
  (useAuth as jest.Mock).mockReturnValue({ user: null, loading: false, signup });
  providers(false);
  resetGoogleLoginCache();
});

const renderLoaded = async () => {
  render(<SignupForm />);
  await screen.findByRole("heading", { level: 1, name: "Create account" });
};

describe("SignupForm", () => {
  it("renders labelled username, email and password fields", async () => {
    await renderLoaded();
    expect(screen.getByLabelText(/username/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/email/i)).toBeInTheDocument();
    const password = screen.getByLabelText(/password/i);
    expect(password).toHaveAttribute("type", "password");
    expect(password).toBeRequired();
    expect(screen.getByText("Password").closest("label")).toHaveTextContent("Password*");
  });

  it("submits the typed password", async () => {
    await renderLoaded();
    fireEvent.change(screen.getByLabelText(/username/i), { target: { value: "alice" } });
    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: "alice@example.com" } });
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: "secret123" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign Up" }));
    await waitFor(() => expect(signup).toHaveBeenCalledWith("alice", "alice@example.com", "secret123"));
  });

  it("styles the Home link as small text and keeps the sm column width", async () => {
    await renderLoaded();
    expect(screen.getByRole("link", { name: "< Home" })).toHaveClass("text-sm");
    const form = screen.getByRole("heading", { name: "Create account" }).closest("form")!;
    expect(form).toHaveClass("sm:w-80");
    expect(form.className).not.toMatch(/lg:w-\[20vw\]/);
  });

  it("keeps the spinner until the providers check answers, then shows the Google button with the form", async () => {
    let answer: (value: unknown) => void = () => {};
    (api.get as jest.Mock).mockReturnValue(new Promise((resolve) => (answer = resolve)));
    render(<SignupForm />);
    expect(screen.getByText(/loading.../i)).toBeInTheDocument();
    answer({ data: { google: true } });
    await screen.findByRole("heading", { name: "Create account" });
    expect(screen.getByRole("link", { name: /continue with google/i })).toBeInTheDocument();
  });

  it("renders without the Google button when the server does not offer it", async () => {
    await renderLoaded();
    expect(screen.queryByRole("link", { name: /google/i })).not.toBeInTheDocument();
  });
});
