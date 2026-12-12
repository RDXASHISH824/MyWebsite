import { onRequest as __api_admin___path___js_onRequest } from "C:\\Users\\Asus\\OneDrive\\Desktop\\MyWebsite\\functions\\api\\admin\\[[path]].js"
import { onRequestPost as __api_inquiries_js_onRequestPost } from "C:\\Users\\Asus\\OneDrive\\Desktop\\MyWebsite\\functions\\api\\inquiries.js"

export const routes = [
    {
      routePath: "/api/admin/:path*",
      mountPath: "/api/admin",
      method: "",
      middlewares: [],
      modules: [__api_admin___path___js_onRequest],
    },
  {
      routePath: "/api/inquiries",
      mountPath: "/api",
      method: "POST",
      middlewares: [],
      modules: [__api_inquiries_js_onRequestPost],
    },
  ]