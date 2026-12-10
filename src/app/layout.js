/* Root layout: a bare shell only. Every page renders its own full document
   via src/app/doc-page.js (head tags are hoisted by React 19 into <head>),
   so no metadata is exported here - that would inject duplicate <title>/
   <meta> tags next to the page's own. */
export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
