import { contactFormApi } from "../../api/api";
import { ContactUsFormValues } from "../types/types";

export function UseSendContactForm() {
  return (data: ContactUsFormValues, captchaToken: string, website?: string): Promise<void> =>
    contactFormApi.send(data, captchaToken, website);
}
