import type { Metadata } from "next";
import { Account } from "@/pages/account";

export const metadata: Metadata = {
  title: "Особистий Кабiнет | Simple Food",
};

/** `?link=invalid`: /auth/confirm couldn't verify an emailed link. */
export default async function AccountPage({ searchParams }: { searchParams: Promise<{ link?: string | string[] }> }) {
  const { link } = await searchParams;
  return <Account linkInvalid={link === "invalid"} />;
}
