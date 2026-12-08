import { AxiosError, AxiosResponse } from "axios";
import toast from "react-hot-toast";
import api, { setOnSignedOut } from "../axiosInstance";
import handleAxiosError from "../handleAxiosError";

jest.mock("react-hot-toast", () => ({ __esModule: true, default: { error: jest.fn() } }));

const onSignedOut = jest.fn();
let status = 401;

beforeAll(() => {
  setOnSignedOut(onSignedOut);
  api.defaults.adapter = (config) =>
    Promise.reject(new AxiosError("refused", "ERR_BAD_REQUEST", config, null, { status, data: { message: "refused" }, config } as AxiosResponse));
});

// Sends the request and handles its failure the way every caller does.
const fail = (url: string, as = 401) => {
  status = as;
  return api.post(url).catch(handleAxiosError);
};

describe("a refused request", () => {
  it("goes to the login page without a toast when there is no session", async () => {
    await fail("courses/1/join");
    expect(onSignedOut).toHaveBeenCalledTimes(1);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("toasts a wrong password and stays on the login form", async () => {
    await fail("/signin");
    expect(onSignedOut).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith("refused");
  });

  it("toasts other errors", async () => {
    await fail("courses/1/join", 403);
    expect(onSignedOut).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith("refused");
  });
});
