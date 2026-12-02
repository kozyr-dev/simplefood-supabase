import { apiError, fakeResponse } from "@/shared/lib/testing/fakeResponse";
import { fetchPage } from "./fetchPage";

const mockFetch = jest.fn();
global.fetch = mockFetch;

describe("fetchPage", () => {
  beforeEach(() => mockFetch.mockReset());

  it("gets the sanitized page from the site's own route", async () => {
    mockFetch.mockResolvedValue(fakeResponse(200, { data: { slug: "про нас" } }));

    await expect(fetchPage("про нас")).resolves.toEqual({ slug: "про нас" });
    expect(mockFetch.mock.calls[0][0]).toBe(`/api/pages/${encodeURIComponent("про нас")}`);
  });

  it("throws ApiError 404 for an unknown page, status 0 offline", async () => {
    mockFetch.mockResolvedValueOnce(fakeResponse(404, apiError(404, "NOT_FOUND")));
    await expect(fetchPage("x")).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });

    mockFetch.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(fetchPage("x")).rejects.toMatchObject({ status: 0, code: "NETWORK_ERROR" });
  });
});
