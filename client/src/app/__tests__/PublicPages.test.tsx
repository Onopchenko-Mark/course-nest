import fs from "fs";
import path from "path";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import LandingPage from "../LandingPage";
import Privacy from "../privacy/page";
import NotFound from "../not-found";
import robots from "../robots";
import sitemap from "../sitemap";
import { useAuth } from "@/context/AuthContext";
import { PUBLIC_PATHS } from "@/constants/paths";
import { SITE_URL } from "@/utils/siteUrl";
import useLoadCourses from "@/hooks/useLoadCourses";

const replace = jest.fn();
jest.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));
jest.mock("@/context/AuthContext", () => ({ ...jest.requireActual("@/context/AuthContext"), useAuth: jest.fn() }));
jest.mock("@/hooks/useLoadCourses", () => jest.fn());
jest.mock("@/components/CourseCards/Card", () => function Card({ course }: { course: { title: string } }) {
  return <p>{course.title}</p>;
});

const login = jest.fn();
const signedIn = (user: object | null) => (useAuth as jest.Mock).mockReturnValue({ user, loading: false, login });
const hero = () => screen.getByRole("region", { name: "CourseNest" });

beforeEach(() => (useLoadCourses as jest.Mock).mockReturnValue({ courses: [], loadingCourses: true }));

describe("LandingPage", () => {
  it("describes CourseNest and links privacy, log in and sign up while courses load", () => {
    signedIn(null);
    render(<LandingPage />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("CourseNest");
    for (const name of ["For instructors", "For TAs", "For students"])
      expect(screen.getByRole("heading", { level: 2, name })).toBeInTheDocument();
    expect(screen.getByText("Loading courses...")).toBeInTheDocument();
    const footer = screen.getByRole("navigation", { name: "Footer" });
    expect([...footer.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual(["/privacy", "/login", "/signup", "https://github.com/Onopchenko-Mark/course-nest"]);
    expect(screen.getByRole("link", { name: "CourseNest source code on GitHub" })).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it("keeps the redirect spinner hidden behind CSS for a browser that was signed in", () => {
    signedIn(null);
    const { container } = render(<LandingPage />);
    expect(screen.getByRole("heading", { level: 1 }).closest(".landing-content")).not.toBeNull();
    expect(container.querySelector(".landing-checking")).toHaveTextContent("Opening your dashboard...");
  });

  it("tells an empty catalogue apart from a search with no match", () => {
    signedIn(null);
    (useLoadCourses as jest.Mock).mockReturnValue({ courses: [{ _id: "c1", title: "Intro" }], loadingCourses: false });
    render(<LandingPage />);
    expect(screen.getByText("Intro")).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText(/Find a public course/), { target: { value: "zzz" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(screen.getByText('No public courses match "zzz"')).toBeInTheDocument();
  });

  it("shows a failed load as an error with a retry, not as an empty catalogue", () => {
    signedIn(null);
    const refetch = jest.fn();
    (useLoadCourses as jest.Mock).mockReturnValue({ courses: [], loadingCourses: false, failed: true, refetch });
    render(<LandingPage />);
    expect(screen.getByRole("alert")).toHaveTextContent("Could not load public courses.");
    expect(screen.queryByText("No public courses yet")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it("searches the public courses when the search is submitted with Enter", () => {
    signedIn(null);
    (useLoadCourses as jest.Mock).mockReturnValue({ courses: [{ _id: "c1", title: "Intro" }], loadingCourses: false });
    render(<LandingPage />);
    fireEvent.change(screen.getByPlaceholderText(/Find a public course/), { target: { value: "zzz" } });
    fireEvent.submit(screen.getByRole("search"));
    expect(screen.getByText('No public courses match "zzz"')).toBeInTheDocument();
  });

  it("pitches CourseNest in one line with four highlights", () => {
    signedIn(null);
    render(<LandingPage />);
    expect(within(hero()).getByText(/from the first assignment to the final grade/)).toBeInTheDocument();
    const pills = within(screen.getByRole("list", { name: "Highlights" })).getAllByRole("listitem");
    expect(pills).toHaveLength(4);
    expect(pills[0]).toHaveClass("label");
  });

  it("offers sign up and log in in the hero when the demo is off", () => {
    signedIn(null);
    render(<LandingPage />);
    expect(within(hero()).getByRole("link", { name: "Sign up" })).toHaveAttribute("href", "/signup");
    expect(within(hero()).getByRole("link", { name: "Log in" })).toHaveAttribute("href", "/login");
    expect(screen.queryByRole("region", { name: /try the demo/i })).toBeNull();
  });

  describe("with NEXT_PUBLIC_DEMO=true", () => {
    beforeEach(() => (process.env.NEXT_PUBLIC_DEMO = "true"));
    afterEach(() => delete process.env.NEXT_PUBLIC_DEMO);

    it("shows the demo buttons instead of sign up and log in", () => {
      signedIn(null);
      render(<LandingPage />);
      const demo = within(hero()).getByRole("region", { name: /try the demo/i });
      expect(within(demo).getAllByRole("button").map((b) => b.textContent)).toEqual(["Instructor", "Student"]);
      expect(within(hero()).queryByRole("link", { name: "Sign up" })).toBeNull();
    });

    it("signs in as the chosen demo account and opens the dashboard", async () => {
      signedIn(null);
      login.mockImplementationOnce(async () => signedIn({ _id: "u1", username: "demo" }));
      const { rerender } = render(<LandingPage />);
      fireEvent.click(screen.getByRole("button", { name: "Instructor" }));
      await waitFor(() => expect(login).toHaveBeenCalledWith("instructor@demo.coursenest.dev", "coursenest-demo"));
      rerender(<LandingPage />);
      expect(replace).toHaveBeenCalledWith("/dashboard");
    });

    it("ignores a click while the session is still loading", () => {
      (useAuth as jest.Mock).mockReturnValue({ user: null, loading: true, login });
      render(<LandingPage />);
      fireEvent.click(screen.getByRole("button", { name: "Student" }));
      expect(login).not.toHaveBeenCalled();
    });
  });

  it("sends a signed-in user to the dashboard", () => {
    signedIn({ _id: "u1", username: "ann" });
    const { container } = render(<LandingPage />);
    expect(replace).toHaveBeenCalledWith("/dashboard");
    expect(container.querySelector(".landing-content")).toBeNull();
  });
});

describe("Privacy", () => {
  it("has the policy sections, the effective date and the contact link", () => {
    render(<Privacy />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Privacy Policy");
    expect(screen.getByText("Effective date: December 1, 2026")).toBeInTheDocument();
    for (const name of ["Who runs CourseNest", "What CourseNest stores", "Google sign-in", "Cookies", "Demo accounts"])
      expect(screen.getByRole("heading", { level: 2, name })).toBeInTheDocument();
    const contact = screen.getAllByRole("link", { name: "privacy@coursenest.dev" });
    expect(contact).toHaveLength(3);
    expect(contact[0]).toHaveAttribute("href", "mailto:privacy@coursenest.dev");
  });
});

describe("NotFound", () => {
  it("says the page is missing and links back home", () => {
    render(<NotFound />);
    expect(screen.getByRole("heading", { level: 1, name: "Page not found" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Back to CourseNest/ })).toHaveAttribute("href", "/");
  });
});

describe("robots and sitemap", () => {
  it("lists the public pages and keeps crawlers out of the app pages", () => {
    expect(sitemap().map(({ url }) => new URL(url).pathname).sort()).toEqual([...PUBLIC_PATHS].sort());
    const { rules, sitemap: map } = robots();
    expect(rules).toMatchObject({ allow: "/", disallow: expect.arrayContaining(["/dashboard", "/manageCourses"]) });
    expect(map).toBe(`${SITE_URL}/sitemap.xml`);
  });
});

describe("link preview image", () => {
  it("has alt text without a trailing newline, which Next.js would put in og:image:alt", () => {
    const alt = fs.readFileSync(path.join(__dirname, "../opengraph-image.alt.txt"), "utf8");
    expect(alt).toBe(alt.trim());
  });
});
