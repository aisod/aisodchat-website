import type { Instrumentation } from "next";
import { reportFailure } from "./lib/monitoring";

export const onRequestError: Instrumentation.onRequestError = async (error, _request, context) => {
  await reportFailure("server", context.routePath, error);
};
