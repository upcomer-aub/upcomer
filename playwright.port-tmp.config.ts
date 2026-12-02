// Temporary, not committed: the base config on port 3100 (port 3000 is taken on this machine by another project).
import base from "./playwright.config";
const origin = "http://127.0.0.1:3100";
export default {
  ...base,
  use: { ...base.use, baseURL: origin },
  webServer: { ...(base.webServer as object), command: "npm run build && npx next start --port 3100", url: origin },
};
