import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App.js";
import "./index.css";

// Defense-in-depth: model/search-supplied URLs are rendered as plain anchors.
// Refuse script-bearing schemes even if the Content-Security-Policy is ever
// relaxed. (The production CSP already forbids inline script.)
document.addEventListener("click", (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const href = target.closest("a[href]")?.getAttribute("href")?.trim() ?? "";
  if (/^(?:javascript|data|vbscript):/i.test(href)) {
    event.preventDefault();
    event.stopPropagation();
  }
}, true);

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
