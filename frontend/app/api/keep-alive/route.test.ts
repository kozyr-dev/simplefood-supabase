/** @jest-environment node */
import { adminClient } from "@/shared/supabase/admin";
import { publicClient } from "@/shared/supabase/public";
import { GET } from "./route";

jest.mock("@/shared/supabase/public", () => ({ publicClient: jest.fn() }));
jest.mock("@/shared/supabase/admin", () => ({ adminClient: jest.fn() }));

const rpc = jest.fn();

const limit = jest.fn();
const request = (authorization?: string) =>
  new Request("http://localhost/api/keep-alive", { headers: authorization ? { authorization } : {} });

describe("GET /api/keep-alive", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (publicClient as jest.Mock).mockReturnValue({ from: () => ({ select: () => ({ limit }) }) });
    limit.mockResolvedValue({ data: [{ id: 1 }], error: null });
    (adminClient as jest.Mock).mockReturnValue({ rpc });
    rpc.mockResolvedValue({ data: 0, error: null });
    process.env.CRON_SECRET = "s3cret";
  });

  it("pings the database with Vercel Cron's secret (204)", async () => {
    const response = await GET(request("Bearer s3cret"));

    expect(response.status).toBe(204);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(limit).toHaveBeenCalledWith(1);
    expect(rpc).toHaveBeenCalledWith("prune_audit_log");
  });

  it.each([[undefined], ["Bearer wrong"], ["s3cret"]])(
    "refuses %p (401) without touching the database",
    async (auth) => {
      expect((await GET(request(auth))).status).toBe(401);
      expect(limit).not.toHaveBeenCalled();
    },
  );

  it("refuses everyone while CRON_SECRET is unset, even 'Bearer undefined'", async () => {
    delete process.env.CRON_SECRET;

    expect((await GET(request("Bearer undefined"))).status).toBe(401);
    expect((await GET(request("Bearer "))).status).toBe(401);
  });

  it("answers 500 when the database fails", async () => {
    const spy = jest.spyOn(console, "error").mockImplementation(() => undefined);
    limit.mockResolvedValue({ data: null, error: { code: "PGRST000", message: "x" } });

    expect((await GET(request("Bearer s3cret"))).status).toBe(500);
    spy.mockRestore();
  });

  it("answers 500 when pruning the audit log fails", async () => {
    const spy = jest.spyOn(console, "error").mockImplementation(() => undefined);
    rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "x" } });

    expect((await GET(request("Bearer s3cret"))).status).toBe(500);
    spy.mockRestore();
  });
});
