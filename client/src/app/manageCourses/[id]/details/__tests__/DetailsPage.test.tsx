import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useCourseContext } from "@/context/CourseContext";
import { useAuth } from "@/context/AuthContext";
import api from "@/utils/axiosInstance";
import EditInfoPage from "../page";

jest.mock("@/context/CourseContext", () => ({ useCourseContext: jest.fn() }));
jest.mock("@/context/AuthContext", () => ({ useAuth: jest.fn(() => ({ user: { demo: false } })) }));
jest.mock("@/utils/axiosInstance", () => ({ __esModule: true, default: { put: jest.fn() } }));
jest.mock("react-hot-toast", () => ({ __esModule: true, default: { success: jest.fn(), error: jest.fn() } }));

const put = api.put as jest.Mock;
const start = "2026-01-10T00:00:00.000Z";
const end = "2026-04-30T00:00:00.000Z";

const renderWith = (dates: object) => {
  const course = { _id: "c1", title: "C", description: "d", price: "", visibility: "Public", students: [], tas: [], ...dates };
  (useCourseContext as jest.Mock).mockReturnValue({ course, fetchCourse: jest.fn() });
  render(<EditInfoPage />);
};
const toggle = () => fireEvent.click(screen.getByRole("switch", { name: "This course has start and end dates?" }));
const save = async () => {
  fireEvent.click(screen.getByRole("button", { name: "Complete Edit" }));
  await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
  expect(put.mock.calls[0][0]).toBe("/courses/c1");
  return put.mock.calls[0][1];
};

beforeEach(() => {
  jest.clearAllMocks();
  put.mockResolvedValue({ data: { title: "C" } });
});

describe("EditInfoPage dates", () => {
  it("shows stored dates as calendar days in labelled pickers", () => {
    renderWith({ startDate: start, endDate: end });
    expect(screen.getByRole("switch")).toHaveAttribute("aria-checked", "true");
    expect(screen.getByLabelText("Start Date")).toHaveValue("2026-01-10");
    const endInput = screen.getByLabelText("End Date");
    expect(endInput).toHaveAttribute("name", "endDate");
    expect(endInput).toHaveValue("2026-04-30");
  });

  it("turns the toggle on for an end date alone and keeps it on save", async () => {
    renderWith({ startDate: null, endDate: end });
    expect(screen.getByLabelText("End Date")).toHaveValue("2026-04-30");
    expect(await save()).toEqual(expect.objectContaining({ startDate: null, endDate: end }));
  });

  it("shows no pickers for a course without dates", () => {
    renderWith({});
    expect(screen.getByRole("switch")).toHaveAttribute("aria-checked", "false");
    expect(screen.queryByLabelText("End Date")).toBeNull();
  });

  it("clears both dates when the toggle is off", async () => {
    renderWith({ startDate: start, endDate: end });
    toggle();
    expect(await save()).toEqual(expect.objectContaining({ startDate: "", endDate: "" }));
  });

  it("sends the stored dates untouched and never the member lists", async () => {
    renderWith({ startDate: start, endDate: end });
    toggle();
    toggle();
    const body = await save();
    expect(body).toEqual(expect.objectContaining({ startDate: start, endDate: end }));
    expect(body).not.toHaveProperty("students");
    expect(body).not.toHaveProperty("tas");
  });

  it("sends an edited date with the other one unchanged", async () => {
    renderWith({ startDate: start, endDate: end });
    fireEvent.change(screen.getByLabelText("Start Date"), { target: { value: "2026-02-01" } });
    expect(await save()).toEqual(expect.objectContaining({ startDate: "2026-02-01", endDate: end }));
  });

  it("saves an edited end date with the start date unchanged", async () => {
    renderWith({ startDate: start, endDate: end });
    fireEvent.change(screen.getByLabelText("End Date"), { target: { value: "2026-05-15" } });
    expect(await save()).toEqual(expect.objectContaining({ startDate: start, endDate: "2026-05-15" }));
  });
});

describe("EditInfoPage prerequisites", () => {
  const chips = () => screen.queryAllByTestId("adder-object").map((chip) => chip.textContent);

  it("shows the stored prerequisites and saves additions and removals", async () => {
    renderWith({ prerequisites: ["HTML", "CSS"] });
    expect(chips()).toEqual(["HTML", "CSS"]);
    fireEvent.change(screen.getByPlaceholderText("Prerequisite Name"), { target: { value: " React " } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    fireEvent.click(screen.getAllByTestId("remove-object-button")[0]);
    expect(chips()).toEqual(["CSS", "React"]);
    expect(await save()).toEqual(expect.objectContaining({ prerequisites: ["CSS", "React"] }));
  });
});

describe("EditInfoPage for a demo account", () => {
  it("locks the visibility and says why", () => {
    (useAuth as jest.Mock).mockReturnValueOnce({ user: { demo: true } });
    renderWith({});
    expect(screen.getByLabelText("Course Visibility")).toBeDisabled();
    expect(screen.getByText("Demo accounts cannot change who can see the demo courses.")).toBeInTheDocument();
  });
});
