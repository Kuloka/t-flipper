import path from "path";
import { fileURLToPath } from "url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// https://vite.dev/config/
/** The script is the whole page. At the end, the picture in front of it shows before it has arrived. */
const scriptLast: Plugin = {
  name: "script-last",
  enforce: "post",
  generateBundle(_, bundle) {
    const page = bundle["index.html"];
    if (page?.type !== "asset") return;
    const html = String(page.source);
    const start = html.indexOf('<script type="module"');
    const end = html.indexOf("</script>", start) + 9;
    const script = html.slice(start, end);
    const rest = html.slice(0, start) + html.slice(end);
    const body = rest.lastIndexOf("</body>");
    page.source = rest.slice(0, body) + script + rest.slice(body);
  },
};

export default defineConfig({
  plugins: [react(), tailwindcss(), viteSingleFile(), scriptLast],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
});
