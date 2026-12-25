// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("../src/careerRequests.js", () => {
  throw new Error("Failed to fetch dynamically imported module");
});
import { CareerRequestToggle } from "../src/site/careers/CareerRequestToggle.js";
const reload = vi.fn();
const fetchPage = vi.fn();
beforeEach(() => {
  vi.stubGlobal("location", { href: "http://localhost/careers", reload });
  vi.stubGlobal("fetch", fetchPage);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});
async function clickRetry() {
  render(
    <CareerRequestToggle careerId="electrician" careerTitle="Electrician" />,
  );
  await userEvent.click(
    await screen.findByRole("button", { name: "Retry connection" }),
  );
  await waitFor(() => {
    expect(fetchPage).toHaveBeenCalledOnce();
  });
}
it("reloads the page to refetch a chunk that failed to load", async () => {
  fetchPage.mockResolvedValue({ ok: true });
  await clickRetry();
  await waitFor(() => {
    expect(reload).toHaveBeenCalledOnce();
  });
});
it.each([
  ["offline", () => Promise.reject(new Error("offline"))],
  ["server error", () => Promise.resolve({ ok: false })],
])("keeps the alert without reloading when the site is unreachable: %s", async (_name, respond) => {
  fetchPage.mockImplementation(respond);
  await clickRetry();
  expect(reload).not.toHaveBeenCalled();
  expect(screen.getByRole("alert")).toBeVisible();
  expect(
    screen.getByRole("button", { name: "Request Electrician" }),
  ).toBeDisabled();
});
