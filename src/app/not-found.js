import DocPage from "./doc-page";
const { notFoundHtml } = require("../../lib/layout");

/* Served by Next with a real 404 status, but through the site's real shell
   (lib/layout notFoundHtml) so the design matches every other page. */
export default function NotFound() {
  return <DocPage doc={notFoundHtml("")} />;
}
