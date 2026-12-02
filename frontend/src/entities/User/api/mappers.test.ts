import { toUser } from "./mappers";

const row = {
  id: "u1",
  name: "Олена",
  email: "o@example.com",
  phone: null,
  address: "Миколаїв",
  role: "customer" as const,
  created_at: "2026-11-16T10:00:00+00:00",
};

describe("toUser", () => {
  it("joins the profile and what Auth knows: the pending new address", () => {
    expect(toUser(row, { new_email: "new@example.com" })).toEqual({
      id: "u1",
      name: "Олена",
      email: "o@example.com",
      phone: null,
      address: "Миколаїв",
      role: "customer",
      createdAt: "2026-11-16T10:00:00+00:00",
      pendingEmail: "new@example.com",
    });
  });

  it("takes Auth's email when the profile's copy is missing", () => {
    expect(toUser({ ...row, email: null }, { email: "auth@example.com" })).toMatchObject({
      email: "auth@example.com",
      pendingEmail: null,
    });
  });
});
