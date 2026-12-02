import { postJson } from "@/shared/api";
import { ContactUsFormValues } from "../model/types/types";

export const contactFormApi = {
  /**
   * To the site's /api/contact: saved, then the shop is emailed. Throws
   * ApiError. `website` is the honeypot: always empty from people; a bot
   * that fills it gets a 204 and is dropped.
   */
  send: (data: ContactUsFormValues, captchaToken: string, website = ""): Promise<void> =>
    postJson<void>("/api/contact", { ...data, website, captchaToken }),
};
