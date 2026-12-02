import { apiError, fakeResponse } from "@/shared/lib/testing/fakeResponse";
import { contactFormApi } from "./api";

const mockFetch = jest.fn();
global.fetch = mockFetch;

const message = { name: "Олена", email: "o@example.com", message: "Чи доставляєте ви в Корабельний район?" };

describe("contactFormApi.send", () => {
  beforeEach(() => {
    mockFetch.mockReset();
  });

  it("posts to the site's own route, with the captcha token and the empty honeypot field", async () => {
    mockFetch.mockResolvedValue(fakeResponse(204));

    await expect(contactFormApi.send(message, "token")).resolves.toBeUndefined();

    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe("/api/contact");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ ...message, website: "", captchaToken: "token" });
  });

  it("passes on what a bot typed into the honeypot (the route drops the message)", async () => {
    mockFetch.mockResolvedValue(fakeResponse(204));

    await contactFormApi.send(message, "token", "http://spam.example");

    expect(JSON.parse(mockFetch.mock.calls[0][1].body).website).toBe("http://spam.example");
  });

  it("throws the route's error, e.g. a 429", async () => {
    mockFetch.mockResolvedValue(fakeResponse(429, apiError(429, "TOO_MANY_REQUESTS"), { "Retry-After": "600" }));

    await expect(contactFormApi.send(message, "token")).rejects.toMatchObject({ status: 429, retryAfter: 600 });
  });
});
