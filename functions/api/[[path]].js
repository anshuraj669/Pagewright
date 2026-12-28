// Cloudflare Pages Function: the owners' dashboard API and the shop directory.
import { handleApi } from "../../packages/shop-kit/server/api.js";

export const onRequest = ({ request, env }) => handleApi(request, env);
