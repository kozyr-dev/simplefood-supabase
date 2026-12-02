import type { Metadata } from "next";
import { ResetPassword } from "@/pages/resetPassword";

/* No index, and no referrer: the page is reached from an emailed link. */
export const metadata: Metadata = {
  title: "Новий пароль | Simple Food",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ link?: string | string[] }>;
}) {
  const { link } = await searchParams;
  return <ResetPassword linkInvalid={link === "invalid"} />;
}
