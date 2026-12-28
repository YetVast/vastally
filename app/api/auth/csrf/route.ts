import { json } from "@/lib/api/responses";
import { signedInRoute } from "@/lib/api/route";
import { issueCsrfToken } from "@/lib/auth/csrf";

/** Token the browser must send back with every request that changes data. */
export const GET = signedInRoute(({ ctx }) => json({ csrfToken: issueCsrfToken(ctx.user) }));
