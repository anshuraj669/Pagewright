// Cloudflare Pages Function: every shop's own website, at /s/<id>/.
import { handleShop } from "../../packages/shop-kit/server/shop-pages.js";

export const onRequest = ({ request, env }) => handleShop(request, env);
