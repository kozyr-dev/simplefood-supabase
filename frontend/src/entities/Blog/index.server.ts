import "server-only";
import { cache } from "react";
import { blogApi } from "./api/api";

/** A post, loaded once per server render (generateMetadata and the page). */
export const getBlogPost = cache(blogApi.get);
